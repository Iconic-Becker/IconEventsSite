import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { createApp } from "../server.js"
import { createEod, createEodFromEnv, personMatches } from "./eod.js"
import { createMemorySheet } from "./memory-sheet.js"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const NOW = () => new Date("2026-12-01T20:30:00.000Z")
const TOKENS = { joanne: "joanne-secret", hannah: "hannah-secret", chrissy: "chrissy-secret", dale: "dale-secret" }

function sheetWith(extraEod = []) {
  return createMemorySheet({
    "Open Items": [
      ["Week", "Person", "Event", "Item", "Text", "Status"],
      ["2026-11-30", "Joanne", "Summit", "M166 2", "Send the schedule", "not started"],
      ["2026-11-30", "Joanne", "Summit", "M170 1", "Confirm the rooming list", "In Progress"],
      ["2026-11-30", "Hannah and Chrissy", "Summit", "M181 3", "Collect the vendor invoice", "blocked"],
      ["2026-11-30", "Joanne", "Summit", "M190 4", "Archive the run of show", "done"],
      ["2026-11-30", "Dale", "Summit", "M200 1", "Send the call times", "not started"],
    ],
    EOD: [
      ["Date", "Name", "Worked on today", "SU items moved", "Top priority tomorrow", "Energy (1-5)", "Reply time (COT)"],
      ...extraEod,
    ],
    "Form Responses": [[
      "Submitted (COT)", "Date", "Name", "SU updates", "SU updates (JSON)", "Worked on today",
      "Top priority tomorrow", "Energy", "Need from Icon", "Resubmission", "EOD row",
    ]],
  })
}

function eodApp(sheet, overrides = {}) {
  return createEod({ sheet, tokens: TOKENS, now: NOW, cacheMs: 0, ...overrides })
}

async function withServer(eod, fn) {
  const app = createApp({ eod })
  await new Promise((resolveListen) => app.listen(0, "127.0.0.1", resolveListen))
  try {
    return await fn(`http://127.0.0.1:${app.address().port}`)
  } finally {
    await new Promise((resolveClose, rejectClose) => app.close((err) => (err ? rejectClose(err) : resolveClose())))
  }
}

async function post(base, body, extra = {}) {
  return fetch(`${base}/api/eod`, {
    method: "POST",
    headers: { "content-type": "application/json", ...extra.headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

function checkIn(overrides = {}) {
  return {
    p: "joanne",
    k: "joanne-secret",
    date: "2026-12-01",
    items: [
      { item: "M166 2", event: "Summit", status: "done", note: "" },
      { item: "M170 1", event: "Summit", status: "in progress", note: "Called the hotel" },
    ],
    workedOn: "Walked the floor plan",
    tomorrow: "Lock the run of show",
    energy: 4,
    need: "A yes on the deposit",
    ...overrides,
  }
}

test("a shared SU line matches each named person", () => {
  assert.equal(personMatches("Hannah and Chrissy", "hannah"), true)
  assert.equal(personMatches("Hannah and Chrissy", "chrissy"), true)
  assert.equal(personMatches("Hannah & Chrissy", "chrissy"), true)
  assert.equal(personMatches("Joanne", "hannah"), false)
  assert.equal(personMatches("Joanne", "joanne"), true)
})

test("GET refuses a missing or wrong token and returns no items", async () => {
  const sheet = sheetWith()
  await withServer(eodApp(sheet), async (base) => {
    const missing = await fetch(`${base}/api/eod/items`)
    const missingBody = await missing.json()
    assert.equal(missing.status, 401)
    assert.equal(missingBody.error, "This link is not valid. Ask Sciel for your personal link.")
    assert.equal(missingBody.items, undefined)
    assert.equal(JSON.stringify(missingBody).includes("M166"), false)

    const wrong = await fetch(`${base}/api/eod/items?p=joanne&k=nope`)
    const wrongBody = await wrong.json()
    assert.equal(wrong.status, 401)
    assert.equal(wrongBody.error, missingBody.error)
    assert.equal(JSON.stringify(wrongBody).includes("Send the schedule"), false)
    assert.equal(sheet.tabs.get("EOD").length, 1)
  })
})

test("GET returns that person's open items and hides done ones", async () => {
  await withServer(eodApp(sheetWith()), async (base) => {
    const joanne = await fetch(`${base}/api/eod/items?p=Joanne&k=joanne-secret`)
    const body = await joanne.json()
    assert.equal(joanne.status, 200)
    assert.equal(body.name, "Joanne")
    assert.equal(body.today, "2026-12-01")
    assert.equal(body.zone, "Colombia time")
    assert.deepEqual(body.items.map((item) => item.item), ["M166 2", "M170 1"])
    assert.equal(body.items[1].status, "in progress")
    assert.equal(JSON.stringify(body).includes("Archive the run of show"), false)
    assert.equal(JSON.stringify(body).includes("M181"), false)

    const hannah = await (await fetch(`${base}/api/eod/items?p=hannah&k=hannah-secret`)).json()
    assert.deepEqual(hannah.items.map((item) => item.item), ["M181 3"])
    const chrissy = await (await fetch(`${base}/api/eod/items?p=chrissy&k=chrissy-secret`)).json()
    assert.deepEqual(chrissy.items.map((item) => item.item), ["M181 3"])

    const dale = await (await fetch(`${base}/api/eod/items?p=dale&k=dale-secret`)).json()
    assert.equal(dale.today, "2026-12-02")
    assert.equal(dale.zone, "Korea time")
    assert.deepEqual(dale.items.map((item) => item.item), ["M200 1"])
  })
})

test("POST writes an EOD row and a form response, and a same-day resubmit updates only that row", async () => {
  const sheet = sheetWith([
    ["2026-12-01", "Joanne", "from the dm", "None tagged", "Leave this priority", 2, "2026-12-01 09:00"],
    ["2026-12-01", "Dale", "dale dm", "None tagged", "Dale priority", 5, "2026-12-01 09:05"],
  ])
  await withServer(eodApp(sheet), async (base) => {
    const first = await post(base, checkIn({ tomorrow: "Lock the run of show \u2014 tonight" }))
    const firstBody = await first.json()
    assert.equal(first.status, 200)
    assert.equal(firstBody.ok, true)
    assert.equal(firstBody.updated, false)

    const eod = sheet.tabs.get("EOD")
    assert.equal(eod.length, 4)
    assert.equal(eod[1][4], "Leave this priority")
    assert.equal(eod[2][4], "Dale priority")
    const written = eod[3]
    assert.deepEqual(written.slice(0, 2), ["2026-12-01", "Joanne"])
    assert.equal(written[2], "M170 1: Called the hotel\nWalked the floor plan")
    assert.equal(written[3], "M166 2 done; M170 1 in progress (Called the hotel)")
    assert.equal(written[4], "Lock the run of show - tonight")
    assert.equal(written[4].includes("\u2014"), false)
    assert.equal(typeof written[5], "number")
    assert.equal(written[5], 4)
    assert.equal(written[6], "2026-12-01 15:30")

    const form = sheet.tabs.get("Form Responses")
    assert.equal(form.length, 2)
    assert.equal(form[1][3], written[3])
    assert.deepEqual(JSON.parse(form[1][4]), [
      { item: "M166 2", from: "not started", status: "done", note: "" },
      { item: "M170 1", from: "in progress", status: "in progress", note: "Called the hotel" },
    ])
    assert.equal(form[1][5], "Walked the floor plan")
    assert.equal(form[1][8], "A yes on the deposit")
    assert.equal(form[1][9], "no")
    assert.equal(form[1][10], 4)

    const second = await post(base, checkIn({
      items: [
        { item: "M166 2", event: "Summit", status: "done", note: "" },
        { item: "M170 1", event: "Summit", status: "blocked", note: "Waiting on the list" },
      ],
      tomorrow: "Send the rooming list",
      energy: "5",
      workedOn: "",
      need: "",
    }))
    const secondBody = await second.json()
    assert.equal(second.status, 200)
    assert.equal(secondBody.updated, true)
    assert.equal(eod.length, 4)
    assert.equal(eod[1][4], "Leave this priority")
    assert.equal(eod[2][1], "Dale")
    // Open Items still says M166 is not started, so sending it as done again
    // counts as a move. The sheet is what the form diffs against.
    assert.equal(eod[3][3], "M166 2 done; M170 1 blocked (Waiting on the list)")
    assert.equal(eod[3][4], "Send the rooming list")
    assert.equal(eod[3][5], 5)
    assert.equal(form.length, 3)
    assert.equal(form[2][9], "yes")
    assert.equal(form[2][10], 4)
  })
})

test("an unchanged list is recorded as none tagged", async () => {
  const sheet = sheetWith()
  await withServer(eodApp(sheet), async (base) => {
    const res = await post(base, checkIn({
      items: [
        { item: "M166 2", status: "not started", note: "" },
        { item: "M170 1", status: "in progress", note: "" },
      ],
      workedOn: "",
      need: "",
    }))
    assert.equal(res.status, 200)
    const eod = sheet.tabs.get("EOD")
    assert.equal(eod[1][2], "")
    assert.equal(eod[1][3], "None tagged")
    assert.equal(sheet.tabs.get("Form Responses")[1][4], "[]")
  })
})

test("POST rejects a bad payload and does not write", async () => {
  const sheet = sheetWith()
  await withServer(eodApp(sheet), async (base) => {
    const cases = [
      [checkIn({ tomorrow: "   " }), 400, "Add your top priority for tomorrow."],
      [checkIn({ energy: 6 }), 400, "Pick an energy from 1 to 5."],
      [checkIn({ date: "2026-02-31" }), 400, "Pick a date."],
      [checkIn({ date: "2024-01-01" }), 400, "That date is outside the window for a check-in."],
      [checkIn({ items: [{ item: "M190 4", status: "done", note: "" }] }), 400, "One of these items is no longer on your list. Reload the page and try again."],
      [checkIn({ items: [{ item: "M166 2", status: "later", note: "" }] }), 400, "Pick a status for each item."],
    ]
    for (const [body, status, error] of cases) {
      const res = await post(base, body)
      const json = await res.json()
      assert.equal(res.status, status)
      assert.equal(json.error, error)
    }
    const garbage = await post(base, "{")
    assert.equal(garbage.status, 400)
    assert.equal(sheet.tabs.get("EOD").length, 1)
    assert.equal(sheet.tabs.get("Form Responses").length, 1)
  })
})

test("POST is limited per person and a bad token is limited per address", async () => {
  const sheet = sheetWith()
  await withServer(eodApp(sheet, { submitLimit: 2, authLimit: 2 }), async (base) => {
    assert.equal((await post(base, checkIn())).status, 200)
    assert.equal((await post(base, checkIn({ tomorrow: "Second" }))).status, 200)
    const limited = await post(base, checkIn({ tomorrow: "Third" }))
    assert.equal(limited.status, 429)
    assert.equal((await limited.json()).error, "Too many check-ins just now. Wait a little and try again.")
    assert.equal(sheet.tabs.get("EOD").length, 2)

    const bad = () => fetch(`${base}/api/eod/items?p=joanne&k=nope`)
    assert.equal((await bad()).status, 401)
    assert.equal((await bad()).status, 401)
    const blocked = await bad()
    assert.equal(blocked.status, 429)
    // A correct link still opens. The slowdown is on wrong guesses, so a
    // shared address does not lock out someone who has their own token.
    const stillGood = await fetch(`${base}/api/eod/items?p=hannah&k=hannah-secret`)
    assert.equal(stillGood.status, 200)
  })
})

test("a body over 32KB is refused", async () => {
  const sheet = sheetWith()
  await withServer(eodApp(sheet, { maxBody: 64 }), async (base) => {
    const res = await post(base, checkIn({ workedOn: "x".repeat(200) }))
    assert.equal(res.status, 413)
    assert.equal(sheet.tabs.get("EOD").length, 1)
  })
})

test("routes that are not the check-in stay closed", async () => {
  await withServer(eodApp(sheetWith()), async (base) => {
    const postedPage = await fetch(`${base}/`, { method: "POST" })
    assert.equal(postedPage.status, 405)
    const missing = await fetch(`${base}/api/nope`)
    assert.equal(missing.status, 404)
    const wrongMethod = await fetch(`${base}/api/eod/items`, { method: "POST" })
    assert.equal(wrongMethod.status, 405)
  })
})

test("mock mode serves sample items and is ignored on Railway", async () => {
  await withServer(createEodFromEnv({ EOD_MOCK: "1" }), async (base) => {
    const res = await fetch(`${base}/api/eod/items?p=joanne&k=dev`)
    const body = await res.json()
    assert.equal(res.status, 200)
    assert.equal(body.name, "Joanne")
    assert.ok(body.items.some((item) => item.item === "M166 2"))
    assert.ok(body.items.every((item) => item.status !== "done"))
  })

  await withServer(createEodFromEnv({
    EOD_MOCK: "1",
    RAILWAY_ENVIRONMENT: "production",
    EOD_TOKENS: JSON.stringify({ joanne: "real-token-value" }),
  }), async (base) => {
    const dev = await fetch(`${base}/api/eod/items?p=joanne&k=dev`)
    assert.equal(dev.status, 401)
    const real = await fetch(`${base}/api/eod/items?p=joanne&k=real-token-value`)
    assert.equal(real.status, 503)
    assert.equal((await real.json()).error, "Check-in is not set up yet.")
  })
})

test("the page and the api are kept out of search", () => {
  const robots = readFileSync(resolve(root, "public/robots.txt"), "utf8")
  assert.match(robots, /Disallow:\s*\/eod\b/)
  assert.match(robots, /Disallow:\s*\/api\//)
  const prerender = readFileSync(resolve(root, "prerender.js"), "utf8")
  assert.match(prerender, /path:\s*'\/eod'[\s\S]*sitemap:\s*false/)
  const page = readFileSync(resolve(root, "src/components/Eod.jsx"), "utf8")
  assert.equal(page.includes("\u2014"), false)
  const copy = readFileSync(resolve(root, "docs/EOD.md"), "utf8")
  assert.equal(copy.includes("\u2014"), false)
})

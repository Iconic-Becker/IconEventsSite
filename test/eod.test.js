import assert from "node:assert/strict"
import { createVerify, generateKeyPairSync } from "node:crypto"
import { Readable } from "node:stream"
import { afterEach, beforeEach, describe, it } from "node:test"
import {
  FORM_HEADER,
  MSG,
  buildMoved,
  buildUpdateJson,
  buildWorkedOn,
  canonicalStatus,
  displayName,
  formatCot,
  handleEodRequest,
  itemKey,
  normalizePrivateKey,
  parseOpenItems,
  personMatches,
  resetEodState,
  signServiceJwt,
  stripEmDashes,
  todayISO,
  timezoneFor,
} from "../eod.js"
import { handle } from "../server.js"

const NOW = Date.parse("2026-12-15T03:00:00.000Z")
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
const PEM = privateKey.export({ type: "pkcs8", format: "pem" })

function env(extra = {}) {
  return {
    EOD_TOKENS: JSON.stringify({
      joanne: "joanne-secret",
      hannah: "hannah-secret",
      chrissy: "chrissy-secret",
      juan: "juan-secret",
      dale: "dale-secret",
    }),
    GOOGLE_SA_EMAIL: "eod@example.iam.gserviceaccount.com",
    GOOGLE_SA_KEY: PEM.replace(/\n/g, "\\n"),
    EOD_SHEET_ID: "sheet-123",
    ...extra,
  }
}

function openRows() {
  return [
    ["Week", "Person", "Event", "Item", "Text", "Status"],
    ["15 Dec", "Joanne", "M166", "2", "Send the final schedule to the venue", "Not started"],
    ["15 Dec", "Joanne, Hannah", "M181", "3", "Chase the invoice", "Blocked"],
    ["15 Dec", "Joanne & Hannah", "M182", "1", "Shared with an ampersand", "In progress"],
    ["15 Dec", "Hannah", "M190", "1", "Hannah only", "In Progress"],
    ["15 Dec", "Joanne", "M200", "1", "Already done", "Done"],
    ["15 Dec", "Juanita", "M210", "1", "Not Juan", "Not started"],
    ["15 Dec", "Dale", "M220", "4", "Seoul day", "not started"],
  ]
}

function columnNumber(letters) {
  let n = 0
  for (const char of letters.toUpperCase()) n = n * 26 + (char.charCodeAt(0) - 64)
  return n
}

function parseRange(range) {
  const bang = range.lastIndexOf("!")
  let title = range.slice(0, bang)
  const cells = range.slice(bang + 1)
  if (title.startsWith("'") && title.endsWith("'")) title = title.slice(1, -1).replace(/''/g, "'")
  const match = cells.match(/^([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/i)
  if (!match) throw new Error(`bad range ${range}`)
  return {
    title,
    c1: columnNumber(match[1]),
    r1: match[2] ? Number(match[2]) : 1,
    c2: columnNumber(match[3] || match[1]),
    r2: match[4] ? Number(match[4]) : match[2] ? Number(match[2]) : 100000,
  }
}

function memorySheets(seed = {}) {
  const book = {
    "Open Items": openRows(),
    EOD: [
      ["Date", "Name", "Worked on today", "SU items moved", "Top priority tomorrow", "Energy (1-5)", "Reply time (COT)"],
      ["2026-12-14", "Joanne", "Typed by hand", "None tagged", "Leave this row alone", 3, "2026-12-14 09:00"],
    ],
    ...seed,
  }
  const calls = []

  function readRange(range) {
    const parsed = parseRange(range)
    const rows = book[parsed.title]
    if (!rows) {
      const err = new Error(`Unable to parse range: ${range}`)
      err.status = 400
      throw err
    }
    const values = []
    const last = Math.min(rows.length, parsed.r2)
    for (let r = parsed.r1; r <= last; r++) {
      const row = rows[r - 1] || []
      const slice = []
      for (let c = parsed.c1; c <= parsed.c2; c++) {
        const cell = row[c - 1]
        slice.push(cell == null ? "" : cell)
      }
      while (slice.length && slice[slice.length - 1] === "") slice.pop()
      values.push(slice)
    }
    return { values }
  }

  function writeRange(range, values) {
    const parsed = parseRange(range)
    if (!book[parsed.title]) throw new Error(`missing ${parsed.title}`)
    const rows = book[parsed.title]
    values.forEach((incoming, offset) => {
      const index = parsed.r1 - 1 + offset
      const row = rows[index] ? rows[index].slice() : []
      incoming.forEach((cell, cellOffset) => {
        row[parsed.c1 - 1 + cellOffset] = cell
      })
      rows[index] = row
    })
  }

  function lastUsed(rows) {
    for (let i = rows.length - 1; i >= 0; i--) {
      if ((rows[i] || []).some((cell) => String(cell ?? "") !== "")) return i + 1
    }
    return 0
  }

  const fetchImpl = async (url, options = {}) => {
    const href = String(url)
    calls.push({ url: href, options })
    if (href.startsWith("https://oauth2.googleapis.com/token")) {
      return json(200, { access_token: "ya29.test", expires_in: 3600 })
    }
    const header = options.headers && options.headers.Authorization
    if (header !== "Bearer ya29.test") return json(401, { error: "unauthorized" })
    const parsed = new URL(href)
    if (parsed.pathname.endsWith(":batchUpdate")) {
      const payload = JSON.parse(options.body)
      for (const request of payload.requests || []) {
        if (request.addSheet) book[request.addSheet.properties.title] = []
      }
      return json(200, {})
    }
    const valueMatch = decodeURIComponent(parsed.pathname).match(/\/values\/(.+)$/)
    if (!valueMatch) {
      if (parsed.searchParams.has("fields")) {
        return json(200, {
          sheets: Object.keys(book).map((title) => ({ properties: { title } })),
        })
      }
      return json(404, { error: "nope" })
    }
    let range = valueMatch[1]
    const append = range.endsWith(":append")
    if (append) range = range.slice(0, -":append".length)
    if ((options.method || "GET") === "GET") return json(200, readRange(range))
    const payload = JSON.parse(options.body)
    if (append) {
      const rows = book[parseRange(range).title]
      const next = lastUsed(rows) + 1
      const target = `${parseRange(range).title.includes(" ") ? `'${parseRange(range).title}'` : parseRange(range).title}!A${next}`
      writeRange(`${parseRange(range).title}!A${next}`, payload.values)
      const width = payload.values[0].length
      const endCol = String.fromCharCode(64 + width)
      const title = parseRange(range).title
      const quoted = title.includes(" ") ? `'${title}'` : title
      return json(200, { updates: { updatedRange: `${quoted}!A${next}:${endCol}${next}`, updatedRows: 1 } })
    }
    writeRange(range, payload.values)
    return json(200, { updatedRange: range })
  }

  return { fetchImpl, book, calls }
}

function json(status, body) {
  const text = JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return text
    },
  }
}

function mockReq({ method = "GET", url = "/", body = null, headers = {} }) {
  const stream = body == null ? Readable.from([]) : Readable.from([Buffer.isBuffer(body) ? body : Buffer.from(body)])
  stream.method = method
  stream.url = url
  stream.headers = headers
  stream.destroy = stream.destroy || (() => {})
  return stream
}

function mockRes() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    headersSent: false,
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers || {}
      this.headersSent = true
    },
    end(payload) {
      this.body = payload == null ? "" : String(payload)
    },
  }
}

async function request(options) {
  const res = mockRes()
  await handleEodRequest(mockReq(options), res, {
    env: options.env || env(),
    fetch: options.fetchImpl,
    now: options.now || (() => NOW),
  })
  return { status: res.statusCode, headers: res.headers, body: res.body ? JSON.parse(res.body) : null, raw: res.body }
}

const quiet = { error() {} }

describe("eod helpers", () => {
  it("names people and time zones from the link", () => {
    assert.equal(displayName("joanne"), "Joanne")
    assert.equal(timezoneFor("joanne"), "America/Bogota")
    assert.equal(timezoneFor("dale"), "Asia/Seoul")
    assert.equal(todayISO("America/Bogota", new Date(NOW)), "2026-12-14")
    assert.equal(todayISO("Asia/Seoul", new Date(NOW)), "2026-12-15")
    assert.equal(formatCot(new Date(NOW)), "2026-12-14 22:00")
  })

  it("matches shared names and not lookalikes", () => {
    assert.equal(personMatches("Joanne, Hannah", "hannah"), true)
    assert.equal(personMatches("Joanne & Hannah", "joanne"), true)
    assert.equal(personMatches("Joanne and Hannah", "hannah"), true)
    assert.equal(personMatches("Joanne/Hannah", "joanne"), true)
    assert.equal(personMatches("Joanne Becker", "joanne"), true)
    assert.equal(personMatches("Juanita", "juan"), false)
    assert.equal(personMatches("Hannah", "ann"), false)
  })

  it("builds item keys and hides done rows", () => {
    assert.equal(itemKey("M166", "2"), "M166 2")
    assert.equal(itemKey("M166", "M166 2"), "M166 2")
    const rows = parseOpenItems(openRows())
    const joanne = rows.filter((row) => personMatches(row.person, "joanne") && row.status !== "done")
    assert.deepEqual(
      joanne.map((row) => row.item),
      ["M166 2", "M181 3", "M182 1"]
    )
    assert.equal(joanne[0].text, "Send the final schedule to the venue")
    assert.equal(joanne[0].status, "not started")
    assert.equal(canonicalStatus("In Progress"), "in progress")
    assert.equal(rows.some((row) => row.item === "M200 1" && row.status === "done"), true)
  })

  it("strips em dashes and describes only what moved", () => {
    assert.equal(stripEmDashes("Ship it\u2014today"), "Ship it, today")
    const updates = [
      { item: "M166 2", from: "not started", status: "done", note: "" },
      { item: "M181 3", from: "blocked", status: "blocked", note: "waiting on invoice" },
      { item: "M182 1", from: "in progress", status: "in progress", note: "" },
    ]
    assert.equal(buildMoved(updates), "M166 2 done; M181 3 blocked (waiting on invoice)")
    assert.equal(buildMoved([updates[2]]), "None tagged")
    assert.equal(
      buildUpdateJson(updates),
      '[{"item":"M166 2","from":"not started","status":"done","note":""},{"item":"M181 3","from":"blocked","status":"blocked","note":"waiting on invoice"}]'
    )
    assert.equal(buildWorkedOn(updates, "Called the venue."), "M181 3: waiting on invoice\n\nCalled the venue.")
  })

  it("signs a service account jwt and accepts an escaped private key", () => {
    const key = normalizePrivateKey(PEM.replace(/\n/g, "\\n"))
    assert.match(key, /BEGIN PRIVATE KEY/)
    const jwt = signServiceJwt({ email: "eod@example.iam.gserviceaccount.com", key, nowSeconds: 1_700_000_000 })
    const [header, payload, signature] = jwt.split(".")
    const verifier = createVerify("RSA-SHA256")
    verifier.update(`${header}.${payload}`)
    verifier.end()
    assert.equal(verifier.verify(publicKey, Buffer.from(signature, "base64url")), true)
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString())
    assert.equal(claims.scope, "https://www.googleapis.com/auth/spreadsheets")
    assert.equal(claims.aud, "https://oauth2.googleapis.com/token")
  })
})

describe("eod http", () => {
  let restoreError = null
  beforeEach(() => {
    resetEodState()
    restoreError = console.error
    console.error = quiet.error
  })
  afterEach(() => {
    resetEodState()
    if (restoreError) console.error = restoreError
  })

  it("rejects a bad link with no sheet data", async () => {
    const sheets = memorySheets()
    const missing = await request({ url: "/api/eod/items", fetchImpl: sheets.fetchImpl })
    assert.equal(missing.status, 401)
    assert.equal(missing.body.error, MSG.invalid)
    assert.equal(missing.body.items, undefined)
    const wrong = await request({
      url: "/api/eod/items?p=joanne&k=nope",
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(wrong.status, 401)
    assert.equal(wrong.body.error, MSG.invalid)
    assert.equal(sheets.calls.length, 0)
  })

  it("returns open items for that person, including shared rows, and caches the read", async () => {
    const sheets = memorySheets()
    const joanne = await request({
      url: "/api/eod/items?p=joanne&k=joanne-secret",
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(joanne.status, 200)
    assert.equal(joanne.body.name, "Joanne")
    assert.equal(joanne.body.timezone, "America/Bogota")
    assert.equal(joanne.body.today, "2026-12-14")
    assert.deepEqual(
      joanne.body.items.map((item) => item.item),
      ["M166 2", "M181 3", "M182 1"]
    )
    assert.equal(joanne.body.items[0].text, "Send the final schedule to the venue")
    assert.equal(joanne.body.items[0].status, "not started")
    assert.equal(joanne.body.items.some((item) => item.item === "M200 1"), false)

    const hannah = await request({
      url: "/api/eod/items?p=hannah&k=hannah-secret",
      fetchImpl: sheets.fetchImpl,
    })
    assert.deepEqual(
      hannah.body.items.map((item) => item.item),
      ["M181 3", "M182 1", "M190 1"]
    )
    const reads = sheets.calls.filter((call) => call.url.includes("Open%20Items") || call.url.includes("Open Items"))
    assert.equal(reads.length, 1)

    const dale = await request({
      url: "/api/eod/items?p=dale&k=dale-secret",
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(dale.body.today, "2026-12-15")
    assert.equal(dale.body.timezone, "Asia/Seoul")
  })

  it("appends EOD and Form Responses, and does not touch a hand-typed row", async () => {
    const sheets = memorySheets()
    const posted = await request({
      method: "POST",
      url: "/api/eod",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        p: "joanne",
        k: "joanne-secret",
        date: "2026-12-14",
        workedOn: "Called the venue\u2014twice.",
        tomorrow: "Send the run of show",
        energy: 4,
        need: "A yes on the venue",
        items: [
          { item: "M166 2", status: "done", note: "" },
          { item: "M181 3", status: "blocked", note: "waiting on invoice" },
          { item: "M182 1", status: "in progress", note: "" },
        ],
      }),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(posted.status, 200)
    assert.equal(posted.body.ok, true)
    assert.equal(posted.body.resubmission, false)
    assert.deepEqual(sheets.book.EOD[1], [
      "2026-12-14",
      "Joanne",
      "Typed by hand",
      "None tagged",
      "Leave this row alone",
      3,
      "2026-12-14 09:00",
    ])
    assert.equal(sheets.book.EOD[2][0], "2026-12-14")
    assert.equal(sheets.book.EOD[2][1], "Joanne")
    assert.equal(sheets.book.EOD[2][2], "M181 3: waiting on invoice\n\nCalled the venue, twice.")
    assert.equal(sheets.book.EOD[2][3], "M166 2 done; M181 3 blocked (waiting on invoice)")
    assert.equal(sheets.book.EOD[2][4], "Send the run of show")
    assert.equal(sheets.book.EOD[2][5], 4)
    assert.equal(typeof sheets.book.EOD[2][5], "number")
    assert.equal(sheets.book.EOD[2][6], "2026-12-14 22:00")
    assert.deepEqual(sheets.book["Form Responses"][0], FORM_HEADER)
    assert.equal(sheets.book["Form Responses"][1][3], "M166 2 done; M181 3 blocked (waiting on invoice)")
    assert.equal(
      sheets.book["Form Responses"][1][4],
      '[{"item":"M166 2","from":"not started","status":"done","note":""},{"item":"M181 3","from":"blocked","status":"blocked","note":"waiting on invoice"}]'
    )
    assert.equal(sheets.book["Form Responses"][1][8], "A yes on the venue")
    assert.equal(sheets.book["Form Responses"][1][9], "No")
    assert.equal(sheets.book["Form Responses"][1][10], "3")
    const openWrites = sheets.calls.filter(
      (call) =>
        (call.url.includes("Open%20Items") || call.url.includes("Open Items")) &&
        call.options.method &&
        call.options.method !== "GET"
    )
    assert.equal(openWrites.length, 0)
    const appends = sheets.calls.filter((call) => call.url.includes(":append"))
    assert.ok(appends.every((call) => call.url.includes("valueInputOption=RAW")))
    assert.ok(appends.every((call) => call.url.includes("insertDataOption=INSERT_ROWS")))
  })

  it("overwrites only the EOD row this form wrote for that day", async () => {
    const sheets = memorySheets()
    const payload = {
      p: "joanne",
      k: "joanne-secret",
      date: "2026-12-14",
      workedOn: "First pass",
      tomorrow: "Send the run of show",
      energy: 3,
      need: "",
      items: [{ item: "M166 2", status: "not started", note: "" }],
    }
    const first = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify(payload),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(first.status, 200)
    const second = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify({ ...payload, workedOn: "Updated pass", energy: 5, tomorrow: "Lock the schedule" }),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(second.status, 200)
    assert.equal(second.body.resubmission, true)
    assert.equal(sheets.book.EOD.length, 3)
    assert.equal(sheets.book.EOD[1][2], "Typed by hand")
    assert.equal(sheets.book.EOD[2][2], "Updated pass")
    assert.equal(sheets.book.EOD[2][4], "Lock the schedule")
    assert.equal(sheets.book.EOD[2][5], 5)
    assert.equal(sheets.book["Form Responses"].length, 3)
    assert.equal(sheets.book["Form Responses"][2][9], "Yes")
    assert.equal(sheets.book["Form Responses"][2][10], "3")
  })

  it("does not overwrite an EOD row the pointer no longer matches", async () => {
    const sheets = memorySheets({
      EOD: [
        ["Date", "Name", "Worked on today", "SU items moved", "Top priority tomorrow", "Energy (1-5)", "Reply time (COT)"],
        ["2026-12-14", "Claire", "Typed by hand", "None tagged", "Leave this row alone", 3, "2026-12-14 09:00"],
      ],
      "Form Responses": [
        FORM_HEADER,
        ["2026-12-14 09:00", "2026-12-14", "Joanne", "None tagged", "[]", "", "Old", 2, "", "No", "2"],
      ],
    })
    const posted = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify({
        p: "joanne",
        k: "joanne-secret",
        date: "2026-12-14",
        tomorrow: "Send the run of show",
        energy: 2,
        items: [],
      }),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(posted.status, 200)
    assert.equal(sheets.book.EOD[1][1], "Claire")
    assert.equal(sheets.book.EOD[1][2], "Typed by hand")
    assert.equal(sheets.book.EOD[2][4], "Send the run of show")
    assert.equal(sheets.book["Form Responses"].at(-1)[10], "3")
  })

  it("rejects a future day, a bad energy, a missing priority, and an unknown item", async () => {
    const sheets = memorySheets()
    const base = {
      p: "joanne",
      k: "joanne-secret",
      date: "2026-12-14",
      tomorrow: "Send the run of show",
      energy: 4,
      items: [],
    }
    const future = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify({ ...base, date: "2026-12-15" }),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(future.status, 400)
    assert.equal(future.body.error, MSG.future)
    const dale = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify({ ...base, p: "dale", k: "dale-secret", date: "2026-12-15" }),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(dale.status, 200)
    const energy = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify({ ...base, energy: 9 }),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(energy.body.error, MSG.energy)
    const tomorrow = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify({ ...base, tomorrow: "   " }),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(tomorrow.body.error, MSG.tomorrow)
    const unknown = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify({ ...base, items: [{ item: "M190 1", status: "done", note: "" }] }),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(unknown.body.error, MSG.badItem)
  })

  it("rate limits a token after 10 check-ins in the hour", async () => {
    const sheets = memorySheets()
    const payload = JSON.stringify({
      p: "hannah",
      k: "hannah-secret",
      date: "2026-12-14",
      tomorrow: "Write the recap",
      energy: 2,
      items: [],
    })
    for (let i = 0; i < 10; i++) {
      const ok = await request({ method: "POST", url: "/api/eod", body: payload, fetchImpl: sheets.fetchImpl })
      assert.equal(ok.status, 200)
    }
    const blocked = await request({ method: "POST", url: "/api/eod", body: payload, fetchImpl: sheets.fetchImpl })
    assert.equal(blocked.status, 429)
    assert.equal(blocked.body.error, MSG.rate)
  })

  it("reports a weekday streak and still saves when that read fails", async () => {
    const sheets = memorySheets()
    const posted = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify({
        p: "joanne",
        k: "joanne-secret",
        date: "2026-12-14",
        tomorrow: "Send the run of show",
        energy: 4,
        items: [],
      }),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(posted.status, 200)
    assert.equal(posted.body.streak.current, 1)
    assert.equal(posted.body.streak.best >= 1, true)
    assert.equal(JSON.stringify(posted.body.streak).includes("claire"), false)

    resetEodState()
    const broken = memorySheets()
    const fetchImpl = async (url, options) => {
      const decoded = decodeURIComponent(String(url))
      if (decoded.includes("'!A:B") || decoded.endsWith("!A:B")) throw new Error("streak read failed")
      return broken.fetchImpl(url, options)
    }
    const saved = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify({
        p: "hannah",
        k: "hannah-secret",
        date: "2026-12-14",
        tomorrow: "Write the recap",
        energy: 3,
        items: [],
      }),
      fetchImpl,
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.body.ok, true)
    assert.equal(saved.body.streak, undefined)
  })

  it("refuses a body over 32 KB and a server that is not configured", async () => {
    const sheets = memorySheets()
    const huge = await request({
      method: "POST",
      url: "/api/eod",
      body: JSON.stringify({ p: "joanne", k: "joanne-secret", blob: "x".repeat(BODY_PAD()) }),
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(huge.status, 413)
    assert.equal(huge.body.error, MSG.tooBig)
    assert.equal(sheets.calls.length, 0)

    const bare = await request({
      url: "/api/eod/items?p=joanne&k=joanne-secret",
      env: { EOD_TOKENS: "", GOOGLE_SA_EMAIL: "", GOOGLE_SA_KEY: "", EOD_SHEET_ID: "" },
      fetchImpl: sheets.fetchImpl,
    })
    assert.equal(bare.status, 503)
    assert.equal(bare.body.error, MSG.setup)
  })
})

function BODY_PAD() {
  return 33 * 1024
}

describe("static server still serves the site", () => {
  it("keeps the 405 on ordinary POST and the 301 table", async () => {
    const post = mockRes()
    await handle(mockReq({ method: "POST", url: "/contact" }), post)
    assert.equal(post.statusCode, 405)
    assert.equal(post.headers.Allow, "GET, HEAD")

    const moved = mockRes()
    await handle(mockReq({ method: "GET", url: "/partners" }), moved)
    assert.equal(moved.statusCode, 301)
    assert.equal(moved.headers.Location, "/vendors")
  })
})

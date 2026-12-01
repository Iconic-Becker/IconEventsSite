// End of day check-in. The page at /eod posts here. Tokens and the sheet stay
// in the environment; this module only sees what the caller hands it.
import { createHash, timingSafeEqual } from "node:crypto"
import { createMemorySheet } from "./memory-sheet.js"
import { createGoogleSheet, readServiceKey } from "./sheets.js"

const SLUG = /^[a-z][a-z0-9-]{0,40}$/
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const STATUSES = ["done", "in progress", "blocked", "not started"]

// Dale files from Korea. Everyone else files from Colombia (COT, no daylight
// saving). Both zones are fixed offsets, and the date on the form follows
// the person's zone rather than whatever clock the phone happens to be set to.
const ZONES = {
  dale: { timeZone: "Asia/Seoul", note: "Korea time" },
}
const DEFAULT_ZONE = { timeZone: "America/Bogota", note: "Colombia time" }

const EOD_HEADERS = [
  "Date",
  "Name",
  "Worked on today",
  "SU items moved",
  "Top priority tomorrow",
  "Energy (1-5)",
  "Reply time (COT)",
]
const FORM_HEADERS = [
  "Submitted (COT)",
  "Date",
  "Name",
  "SU updates",
  "SU updates (JSON)",
  "Worked on today",
  "Top priority tomorrow",
  "Energy",
  "Need from Icon",
  "Resubmission",
  "EOD row",
]

// Sample rows for local mock mode only. They are not the live sheet.
const MOCK_OPEN = [
  ["Week", "Person", "Event", "Item", "Text", "Status"],
  ["2026-11-30", "Joanne", "Sample summit", "M166 2", "Send the final Friday and Saturday schedule to the venue", "not started"],
  ["2026-11-30", "Joanne", "Sample summit", "M170 1", "Confirm the hotel rooming list", "in progress"],
  ["2026-11-30", "Hannah and Chrissy", "Sample summit", "M181 3", "Collect the vendor invoice", "blocked"],
  ["2026-11-30", "Joanne", "Sample summit", "M190 4", "Archive the old run of show", "done"],
  ["2026-11-30", "Dale", "Sample summit", "M200 1", "Send the crew their call times", "not started"],
]

const DEV_TOKENS = { joanne: "dev", dale: "dev" }

const INVALID = "This link is not valid. Ask Sciel for your personal link."

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function send(res, status, body, extra = {}) {
  const payload = Buffer.from(JSON.stringify(body))
  if (res.writableEnded) return
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": payload.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    ...extra,
  })
  res.end(payload)
}

function quoteTab(title) {
  if (/[^A-Za-z0-9_]/.test(title)) return `'${title.replace(/'/g, "''")}'`
  return title
}

export function zoneFor(slug) {
  return ZONES[slug] || DEFAULT_ZONE
}

export function displayName(slug) {
  return slug.slice(0, 1).toUpperCase() + slug.slice(1)
}

// en-CA parts are numeric and zero padded. COT and Korea have no daylight
// saving, so this stays on the person's local calendar day.
export function zonedCalendar(now, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now)
  const get = (type) => parts.find((part) => part.type === type).value
  const date = `${get("year")}-${get("month")}-${get("day")}`
  let hour = get("hour")
  if (hour === "24") hour = "00"
  return { date, stamp: `${date} ${hour}:${get("minute")}` }
}

export function personMatches(cell, slug) {
  const parts = String(cell || "")
    .toLowerCase()
    .split(/\s*(?:,|&|\band\b)\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
  return parts.includes(slug)
}

export function normalizeSheetStatus(value) {
  const text = String(value || "").trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ")
  if (text === "done" || text === "complete" || text === "completed") return "done"
  if (text === "in progress" || text === "inprogress" || text === "doing") return "in progress"
  if (text === "blocked" || text === "stuck") return "blocked"
  return "not started"
}

// Published copy on the sheet cannot carry an em dash. Replace, do not drop
// the words on either side.
export function cleanText(value, { multiline = false, max = 300 } = {}) {
  if (typeof value !== "string") return { ok: false, error: "type" }
  let text = value.replace(/\u0000/g, "").replace(/\u2014/g, " - ").replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  if (multiline) text = text.replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n")
  else text = text.replace(/\s+/g, " ")
  text = text.trim()
  if (text.length > max) return { ok: false, error: "long" }
  return { ok: true, value: text }
}

function isRealDate(value) {
  const match = DATE.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function shiftDate(iso, days) {
  const [year, month, day] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day) + days * 86400000)
  return date.toISOString().slice(0, 10)
}

function parseEnergy(value) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5) return value
  if (typeof value === "string" && /^[1-5]$/.test(value)) return Number(value)
  return null
}

function parseStatus(value) {
  const text = typeof value === "string" ? value.trim().toLowerCase() : ""
  return STATUSES.includes(text) ? text : null
}

// Compare hashes so a short guess and a long guess take the same time, and so
// a missing name does not return faster than a wrong token.
function authenticate(tokens, name, secret) {
  const slug = String(name || "").trim().toLowerCase()
  const expected = SLUG.test(slug) ? tokens[slug] : undefined
  const left = createHash("sha256").update(expected || "eod-missing-token").digest()
  const right = createHash("sha256").update(String(secret || "")).digest()
  const same = timingSafeEqual(left, right)
  if (!expected || !same) return null
  return slug
}

function parseTokens(raw) {
  if (raw == null || String(raw).trim() === "") return { missing: true, tokens: null }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("shape")
    const tokens = {}
    for (const [key, value] of Object.entries(parsed)) {
      const slug = String(key).trim().toLowerCase()
      if (!SLUG.test(slug) || typeof value !== "string" || value.length === 0) continue
      tokens[slug] = value
    }
    return { missing: false, tokens }
  } catch {
    return { missing: false, tokens: null, error: true }
  }
}

function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"]
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0].trim()
  return req.socket?.remoteAddress || "unknown"
}

function readBody(req, max) {
  const declared = Number(req.headers["content-length"] || 0)
  if (Number.isFinite(declared) && declared > max) {
    return Promise.reject(new HttpError(413, "That check-in is too long to send."))
  }
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > max) {
        if (!settled) {
          settled = true
          reject(new HttpError(413, "That check-in is too long to send."))
        }
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => {
      if (!settled) resolve(Buffer.concat(chunks).toString("utf8"))
    })
    req.on("error", (err) => {
      if (!settled) reject(err)
    })
  })
}

function columnMap(headerRow) {
  const map = new Map()
  headerRow.forEach((cell, index) => map.set(String(cell || "").trim().toLowerCase(), index))
  return (name, fallback) => (map.has(name) ? map.get(name) : fallback)
}

function openItemsFor(rows, slug) {
  if (!rows || !rows.length) return []
  const col = columnMap(rows[0])
  const person = col("person", 1)
  const event = col("event", 2)
  const item = col("item", 3)
  const text = col("text", 4)
  const status = col("status", 5)
  const items = []
  for (const row of rows.slice(1)) {
    if (!row || !personMatches(row[person], slug)) continue
    const current = normalizeSheetStatus(row[status])
    if (current === "done") continue
    const id = String(row[item] || "").trim()
    if (!id) continue
    const label = cleanText(String(row[text] || ""), { max: 500 })
    items.push({
      item: id,
      event: String(row[event] || "").trim(),
      text: label.ok ? label.value : String(row[text] || "").trim(),
      status: current,
    })
  }
  return items
}

function suText(changes) {
  if (!changes.length) return "None tagged"
  return changes.map((change) => (change.note ? `${change.item} ${change.status} (${change.note})` : `${change.item} ${change.status}`)).join("; ")
}

function workedOnToday(changes, freeText) {
  const lines = changes.filter((change) => change.note).map((change) => `${change.item}: ${change.note}`)
  if (freeText) lines.push(freeText)
  return lines.join("\n")
}

function requireText(value, { multiline = false, max = 300, label }) {
  if (value == null || value === "") return ""
  const cleaned = cleanText(value, { multiline, max })
  if (!cleaned.ok && cleaned.error === "type") throw new HttpError(400, "That check-in could not be read.")
  if (!cleaned.ok) throw new HttpError(400, `That ${label} is too long. Shorten it and try again.`)
  return cleaned.value
}

async function ensureTab(sheet, title, headers, lastCol) {
  const range = `${quoteTab(title)}!A1:${lastCol}1`
  const rows = await sheet.getValues(range)
  if (rows === null) {
    await sheet.addTab(title)
    await sheet.update(`${quoteTab(title)}!A1:${lastCol}1`, [headers])
    return
  }
  const header = rows[0] || []
  if (header.every((cell) => cell == null || String(cell).trim() === "")) {
    await sheet.update(`${quoteTab(title)}!A1:${lastCol}1`, [headers])
  }
}

function createLimiter(windowMs) {
  const hits = new Map()
  return {
    tooMany(key, max) {
      const now = Date.now()
      const list = (hits.get(key) || []).filter((at) => now - at < windowMs)
      hits.set(key, list)
      return list.length >= max
    },
    mark(key) {
      const now = Date.now()
      const list = (hits.get(key) || []).filter((at) => now - at < windowMs)
      list.push(now)
      hits.set(key, list)
    },
  }
}

export function createEod(options) {
  const {
    sheet,
    tokens,
    now = () => new Date(),
    cacheMs = 60_000,
    submitLimit = 10,
    authLimit = 30,
    windowMs = 60 * 60 * 1000,
    maxBody = 32 * 1024,
  } = options

  const authHits = createLimiter(windowMs)
  const submitHits = createLimiter(windowMs)
  const locks = new Map()
  let openCache = null

  function withLock(key, fn) {
    const previous = locks.get(key) || Promise.resolve()
    const run = previous.then(fn, fn)
    locks.set(key, run.then(() => {}, () => {}))
    return run
  }

  async function loadOpenRows() {
    if (!sheet) throw new HttpError(503, "Check-in is not set up yet.")
    if (openCache && Date.now() - openCache.at < cacheMs) return openCache.rows
    const rows = await sheet.getValues(`${quoteTab("Open Items")}!A:F`)
    if (rows === null) throw new HttpError(503, "Your open items are not available yet.")
    openCache = { at: Date.now(), rows }
    return rows
  }

  function refuse(req) {
    const ip = clientIp(req)
    if (authHits.tooMany(ip, authLimit)) {
      return new HttpError(429, "Too many tries. Wait a little and try again.")
    }
    authHits.mark(ip)
    return new HttpError(401, INVALID)
  }

  async function items(req, url) {
    const slug = authenticate(tokens, url.searchParams.get("p"), url.searchParams.get("k"))
    if (!slug) throw refuse(req)
    const rows = await loadOpenRows()
    const zone = zoneFor(slug)
    return {
      name: displayName(slug),
      today: zonedCalendar(now(), zone.timeZone).date,
      zone: zone.note,
      items: openItemsFor(rows, slug),
    }
  }

  function validate(body, slug) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new HttpError(400, "That check-in could not be read.")
    }
    const zone = zoneFor(slug)
    const today = zonedCalendar(now(), zone.timeZone).date
    const date = typeof body.date === "string" ? body.date.trim() : ""
    if (!isRealDate(date)) throw new HttpError(400, "Pick a date.")
    if (date < shiftDate(today, -60) || date > shiftDate(today, 1)) {
      throw new HttpError(400, "That date is outside the window for a check-in.")
    }
    const tomorrow = requireText(body.tomorrow, { max: 240, label: "priority" })
    if (!tomorrow) throw new HttpError(400, "Add your top priority for tomorrow.")
    const energy = parseEnergy(body.energy)
    if (energy == null) throw new HttpError(400, "Pick an energy from 1 to 5.")
    const workedOn = requireText(body.workedOn, { multiline: true, max: 2000, label: "note" })
    const need = requireText(body.need, { max: 240, label: "note" })
    if (body.items != null && !Array.isArray(body.items)) throw new HttpError(400, "Those items could not be read.")
    const sent = Array.isArray(body.items) ? body.items : []
    if (sent.length > 40) throw new HttpError(400, "That check-in is too long to send.")
    const updates = sent.map((entry) => {
      if (!entry || typeof entry !== "object") throw new HttpError(400, "Those items could not be read.")
      const item = typeof entry.item === "string" ? entry.item.trim() : ""
      if (!item) throw new HttpError(400, "Those items could not be read.")
      const status = parseStatus(entry.status)
      if (!status) throw new HttpError(400, "Pick a status for each item.")
      const note = requireText(entry.note, { max: 300, label: "note" })
      const event = typeof entry.event === "string" ? entry.event.trim() : ""
      return { item, status, note, event }
    })
    return { date, tomorrow, energy, workedOn, need, updates }
  }

  function matchUpdates(open, updates) {
    const used = new Set()
    const changes = []
    for (const update of updates) {
      const index = open.findIndex((item, itemIndex) => {
        if (used.has(itemIndex)) return false
        if (item.item !== update.item) return false
        if (update.event && item.event !== update.event) return false
        return true
      })
      if (index === -1) {
        throw new HttpError(400, "One of these items is no longer on your list. Reload the page and try again.")
      }
      used.add(index)
      const current = open[index]
      if (update.status !== current.status || update.note) {
        changes.push({
          item: current.item,
          from: current.status,
          status: update.status,
          note: update.note,
        })
      }
    }
    return changes
  }

  async function findFormRow(date, name) {
    const rows = await sheet.getValues(`${quoteTab("Form Responses")}!A:K`)
    if (!rows) return null
    let found = null
    for (let index = 1; index < rows.length; index += 1) {
      const row = rows[index] || []
      const sameDay = String(row[1] || "") === date
      const samePerson = String(row[2] || "").trim().toLowerCase() === name.toLowerCase()
      const eodRow = Number(row[10])
      if (sameDay && samePerson && Number.isInteger(eodRow) && eodRow > 1) found = eodRow
    }
    return found
  }

  async function eodRowIsOurs(rowNumber, date, name) {
    const rows = await sheet.getValues(`EOD!A${rowNumber}:G${rowNumber}`)
    const row = rows && rows[0]
    if (!row) return false
    return String(row[0] || "") === date && String(row[1] || "").trim().toLowerCase() === name.toLowerCase()
  }

  async function save(slug, fields) {
    const name = displayName(slug)
    const changes = matchUpdates(openItemsFor(await loadOpenRows(), slug), fields.updates)
    const moved = suText(changes)
    const worked = workedOnToday(changes, fields.workedOn)
    const stamp = zonedCalendar(now(), "America/Bogota").stamp
    const eodValues = [fields.date, name, worked, moved, fields.tomorrow, fields.energy, stamp]

    return withLock(`${slug}\0${fields.date}`, async () => {
      // Count a real save, not a validation miss, and hold the lock first so
      // two submits for the same day cannot both append.
      if (submitHits.tooMany(slug, submitLimit)) {
        throw new HttpError(429, "Too many check-ins just now. Wait a little and try again.")
      }
      submitHits.mark(slug)
      await ensureTab(sheet, "EOD", EOD_HEADERS, "G")
      await ensureTab(sheet, "Form Responses", FORM_HEADERS, "K")
      const prior = await findFormRow(fields.date, name)
      const reuse = prior && await eodRowIsOurs(prior, fields.date, name)
      let eodRow
      if (reuse) {
        await sheet.update(`EOD!A${prior}:G${prior}`, [eodValues])
        eodRow = prior
      } else {
        const written = await sheet.append("EOD!A:G", [eodValues])
        eodRow = written.row
      }
      const formValues = [
        stamp,
        fields.date,
        name,
        moved,
        JSON.stringify(changes),
        fields.workedOn,
        fields.tomorrow,
        fields.energy,
        fields.need,
        reuse ? "yes" : "no",
        eodRow,
      ]
      await sheet.append(`${quoteTab("Form Responses")}!A:K`, [formValues])
      return { name, updated: Boolean(reuse) }
    })
  }

  async function handle(req, res, url) {
    try {
      if (url.pathname === "/api/eod/items") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "text/plain; charset=utf-8" })
          res.end("Method not allowed")
          return true
        }
        send(res, 200, await items(req, url))
        return true
      }

      if (url.pathname === "/api/eod") {
        if (req.method !== "POST") {
          res.writeHead(405, { Allow: "POST", "Content-Type": "text/plain; charset=utf-8" })
          res.end("Method not allowed")
          return true
        }
        let body
        try {
          const raw = await readBody(req, maxBody)
          body = raw ? JSON.parse(raw) : null
        } catch (err) {
          if (err instanceof HttpError) throw err
          throw new HttpError(400, "That check-in could not be read.")
        }
        const slug = authenticate(tokens, body && body.p, body && body.k)
        if (!slug) throw refuse(req)
        const fields = validate(body, slug)
        if (!sheet) throw new HttpError(503, "Check-in is not set up yet.")
        const saved = await save(slug, fields)
        send(res, 200, { ok: true, name: saved.name, updated: saved.updated })
        return true
      }

      return false
    } catch (err) {
      if (err instanceof HttpError) {
        send(res, err.status, { error: err.message })
        return true
      }
      console.error("eod failed:", err && err.message ? err.message : "unknown")
      const message = req.method === "GET"
        ? "We could not load your items. Try again in a minute."
        : "We could not save that. Try again in a minute."
      send(res, 500, { error: message })
      return true
    }
  }

  return { handle }
}

export function createEodFromEnv(env = process.env) {
  const mock = env.EOD_MOCK === "1" && !env.RAILWAY_ENVIRONMENT
  const parsed = parseTokens(env.EOD_TOKENS)
  if (parsed.error) console.error("EOD_TOKENS is not valid JSON. Every check-in link will be refused.")
  const tokens = parsed.tokens || (mock && parsed.missing ? { ...DEV_TOKENS } : {})

  let sheet = null
  if (mock) {
    sheet = createMemorySheet({
      "Open Items": MOCK_OPEN.map((row) => row.slice()),
      EOD: [EOD_HEADERS.slice()],
      "Form Responses": [FORM_HEADERS.slice()],
    })
  } else {
    const email = env.GOOGLE_SA_EMAIL || ""
    const keyRaw = env.GOOGLE_SA_KEY || ""
    const sheetId = env.EOD_SHEET_ID || ""
    if (email && keyRaw && sheetId) {
      const service = readServiceKey(keyRaw, email)
      sheet = createGoogleSheet({
        email: service.email || email,
        key: service.key,
        sheetId,
      })
    } else if (keyRaw.trim().startsWith("{") && sheetId) {
      try {
        const service = readServiceKey(keyRaw, email)
        if (service.email && service.key) {
          sheet = createGoogleSheet({ email: service.email, key: service.key, sheetId })
        }
      } catch (err) {
        console.error("GOOGLE_SA_KEY could not be read:", err && err.message ? err.message : "unknown")
      }
    }
  }

  return createEod({ sheet, tokens })
}

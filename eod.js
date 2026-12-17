/* End-of-day check-in API.
 *
 * Staff open /eod?p=<name>&k=<token>. This module checks the token, reads
 * their open standup items, and appends the check-in to the shared Google
 * Sheet. Nothing is written to disk on the host: the token list, the service
 * account, and the sheet id all come from the environment, and the short
 * cache and rate limit live in memory only.
 *
 * Env:
 *   EOD_TOKENS      JSON object, link name to secret. Example:
 *                   {"joanne":"...","hannah":"...","chrissy":"...","juan":"...","dale":"..."}
 *   GOOGLE_SA_EMAIL service account client email
 *   GOOGLE_SA_KEY   service account private key (PEM). Escaped \n is fine.
 *   EOD_SHEET_ID    spreadsheet id
 *
 * Sheet tabs:
 *   Open Items      Week | Person | Event | Item | Text | Status
 *   EOD             Date | Name | Worked on today | SU items moved |
 *                   Top priority tomorrow | Energy (1-5) | Reply time (COT)
 *   Form Responses  created, with a header row, if it is missing
 */
import { createHash, createSign, timingSafeEqual } from "node:crypto"
import { entriesFromSheet, streakSummary } from "./src/lib/eod-streaks.js"

export const MSG = {
  invalid: "This link is not valid. Ask Claire for your personal link.",
  tomorrow: "Add your top priority for tomorrow.",
  energy: "Pick an energy level from 1 to 5.",
  badItem: "That item is not on your list.",
  duplicateItem: "Each item can only be sent once.",
  badStatus: "Pick a status for each item.",
  note: "Keep each note to one line.",
  workedOn: "Shorten what you worked on today.",
  tomorrowLong: "Keep the top priority to one line.",
  need: "Keep what you need from Icon to one line.",
  rate: "Too many check-ins from this link. Try again in a little while.",
  tooBig: "This check-in is too long to send.",
  badJson: "The check-in could not be read. Try again.",
  setup: "The check-in is not set up yet. Tell Claire.",
  save: "The check-in could not be saved. Try again in a minute.",
  load: "The check-in could not be loaded. Try again in a minute.",
  date: "Pick a valid day.",
  future: "Pick today or an earlier day.",
  old: "That day is too far back to file from this form.",
  method: "That action is not available.",
  missing: "Not found.",
  tooMany: "That is too many items to send.",
}

export const EOD_HEADER = [
  "Date",
  "Name",
  "Worked on today",
  "SU items moved",
  "Top priority tomorrow",
  "Energy (1-5)",
  "Reply time (COT)",
]

export const FORM_HEADER = [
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

const STATUSES = new Set(["done", "in progress", "blocked", "not started"])
const BODY_LIMIT = 32 * 1024
const PAST_DAYS = 120
const RATE_LIMIT = 10
const RATE_WINDOW_MS = 60 * 60 * 1000
const OPEN_ITEMS_TTL_MS = 60 * 1000
const TOKEN_URL = "https://oauth2.googleapis.com/token"
const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets"

const OPEN_COLUMNS = ["week", "person", "event", "item", "text", "status"]

let tokenCache = { key: "", token: "", exp: 0 }
let openCache = { key: "", at: 0, rows: null }
let eodLogCache = { key: "", at: 0, entries: null }
let headersReadyFor = ""
const attempts = new Map()
const remembered = new Map()

export function resetEodState() {
  tokenCache = { key: "", token: "", exp: 0 }
  openCache = { key: "", at: 0, rows: null }
  eodLogCache = { key: "", at: 0, entries: null }
  headersReadyFor = ""
  attempts.clear()
  remembered.clear()
}

export function displayName(slug) {
  const name = String(slug || "").trim().toLowerCase()
  if (!name) return ""
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/* Dale files from Seoul. Everyone else files from Colombia, which is also
   the clock used for the Reply time column. */
export function timezoneFor(slug) {
  return String(slug || "").trim().toLowerCase() === "dale" ? "Asia/Seoul" : "America/Bogota"
}

export function safeEqual(a, b) {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  if (left.length !== right.length) {
    timingSafeEqual(left, left)
    return false
  }
  return timingSafeEqual(left, right)
}

export function normalizePrivateKey(raw) {
  let key = String(raw || "").trim()
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1)
  }
  return key.replace(/\\n/g, "\n").replace(/\r/g, "")
}

export function stripEmDashes(value) {
  return String(value ?? "")
    .replace(/\s*\u2014\s*/g, ", ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export function oneLine(value) {
  return stripEmDashes(value).replace(/\s+/g, " ").trim()
}

export function cleanProse(value) {
  return stripEmDashes(value)
}

/* A shared row names more than one person. Commas, slashes, ampersands and
   the word "and" all count. Matching is by whole word, so Juan does not
   pick up Juanita. */
export function personMatches(cell, slug) {
  const want = String(slug || "").trim().toLowerCase()
  if (!want) return false
  const parts = String(cell || "")
    .toLowerCase()
    .split(/\s*(?:,|\/|&|;|\+|\band\b)\s*/g)
    .map((part) => part.trim())
    .filter(Boolean)
  return parts.some((part) => part === want || part.split(/\s+/).includes(want))
}

export function itemKey(event, item) {
  const left = String(event || "").trim()
  const right = String(item || "").trim()
  if (!left) return right
  if (!right) return left
  const lower = right.toLowerCase()
  if (lower === left.toLowerCase() || lower.startsWith(`${left.toLowerCase()} `)) return right
  return `${left} ${right}`
}

export function canonicalStatus(raw) {
  const status = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
  if (["done", "complete", "completed", "finished"].includes(status)) return "done"
  if (["in progress", "inprogress", "doing", "started", "wip", "working", "ongoing"].includes(status)) {
    return "in progress"
  }
  if (["blocked", "stuck", "waiting", "on hold", "hold"].includes(status)) return "blocked"
  if (["not started", "notstarted", "todo", "to do", "open", "new", ""].includes(status)) {
    return "not started"
  }
  return "not started"
}

export function isISODate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false
  const [year, month, day] = String(value).split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function shiftISODate(iso, days) {
  const [year, month, day] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0")
  const dd = String(date.getUTCDate()).padStart(2, "0")
  return `${date.getUTCFullYear()}-${mm}-${dd}`
}

export function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date)
  const out = {}
  for (const part of parts) out[part.type] = part.value
  if (out.hour === "24") out.hour = "00"
  return out
}

export function todayISO(timeZone, date = new Date()) {
  const parts = zonedParts(date, timeZone)
  return `${parts.year}-${parts.month}-${parts.day}`
}

/* The EOD column is Reply time (COT) for the whole team, Dale included. */
export function formatCot(date = new Date()) {
  const parts = zonedParts(date, "America/Bogota")
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
}

export function dateProblem(iso, timeZone, now) {
  if (!isISODate(iso)) return MSG.date
  const today = todayISO(timeZone, now)
  if (iso > today) return MSG.future
  if (iso < shiftISODate(today, -PAST_DAYS)) return MSG.old
  return ""
}

export function parseOpenItems(values) {
  if (!Array.isArray(values) || values.length === 0) return []
  const header = values[0].map((cell) => String(cell ?? "").trim().toLowerCase())
  const index = {}
  for (const name of OPEN_COLUMNS) {
    const at = header.indexOf(name)
    if (at < 0) {
      const err = new Error(`Open Items is missing a ${name} column`)
      err.code = "BAD_SHEET"
      throw err
    }
    index[name] = at
  }

  const rows = []
  const seen = new Map()
  for (let i = 1; i < values.length; i++) {
    const row = values[i] || []
    const event = String(row[index.event] ?? "").trim()
    const item = String(row[index.item] ?? "").trim()
    const text = stripEmDashes(row[index.text] ?? "")
    const person = String(row[index.person] ?? "").trim()
    const week = String(row[index.week] ?? "").trim()
    if (!event && !item && !text && !person) continue
    let key = itemKey(event, item)
    if (!key) continue
    const count = (seen.get(key) || 0) + 1
    seen.set(key, count)
    if (count > 1) key = `${key} (${count})`
    rows.push({
      item: key,
      event,
      text,
      person,
      week,
      status: canonicalStatus(row[index.status]),
    })
  }
  return rows
}

export function signServiceJwt({ email, key, nowSeconds }) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url")
  const payload = Buffer.from(
    JSON.stringify({
      iss: email,
      scope: SHEETS_SCOPE,
      aud: TOKEN_URL,
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    })
  ).toString("base64url")
  const unsigned = `${header}.${payload}`
  const signer = createSign("RSA-SHA256")
  signer.update(unsigned)
  signer.end()
  return `${unsigned}.${signer.sign(key).toString("base64url")}`
}

function a1(title, cells) {
  return `'${String(title).replace(/'/g, "''")}'!${cells}`
}

export function rowFromUpdatedRange(updatedRange) {
  const match = String(updatedRange || "").match(/!\$?[A-Z]+\$?(\d+)/i)
  return match ? match[1] : ""
}

/* Human column. Only a status change or a note is listed. */
export function buildMoved(updates) {
  const parts = []
  for (const update of updates) {
    if (update.status === update.from && !update.note) continue
    parts.push(update.note ? `${update.item} ${update.status} (${update.note})` : `${update.item} ${update.status}`)
  }
  return parts.length ? parts.join("; ") : "None tagged"
}

export function buildUpdateJson(updates) {
  const rows = updates
    .filter((update) => update.status !== update.from || update.note)
    .map((update) => ({
      item: update.item,
      from: update.from,
      status: update.status,
      note: update.note || "",
    }))
  return JSON.stringify(rows)
}

/* Item notes first, then the free-text "what else" answer. */
export function buildWorkedOn(updates, freeText) {
  const notes = updates.filter((update) => update.note).map((update) => `${update.item}: ${update.note}`)
  const free = cleanProse(freeText)
  return [notes.join("\n"), free].filter(Boolean).join("\n\n")
}

function send(res, status, body, extra = {}) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extra,
  })
  res.end(payload)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (err) => {
      if (settled) return
      settled = true
      reject(err)
    }
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        const err = new Error("too large")
        err.code = "TOO_LARGE"
        fail(err)
        req.removeAllListeners("error")
        req.on("error", () => {})
        req.destroy()
      } else {
        chunks.push(chunk)
      }
    })
    req.on("end", () => {
      if (settled) return
      settled = true
      resolve(Buffer.concat(chunks))
    })
    req.on("error", fail)
  })
}

function configError(env) {
  const missing = ["EOD_TOKENS", "GOOGLE_SA_EMAIL", "GOOGLE_SA_KEY", "EOD_SHEET_ID"].filter((key) => !env[key])
  if (missing.length) {
    console.error(`eod is missing env: ${missing.join(", ")}`)
    return MSG.setup
  }
  return ""
}

export function tokenTable(raw) {
  let parsed
  try {
    parsed = JSON.parse(String(raw || "").trim().replace(/^\uFEFF/, ""))
  } catch {
    console.error("eod: EOD_TOKENS is not valid JSON")
    return null
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    console.error("eod: EOD_TOKENS must be a JSON object")
    return null
  }
  const table = {}
  for (const [key, value] of Object.entries(parsed)) {
    table[String(key).trim().toLowerCase()] = String(value ?? "")
  }
  return table
}

function authenticate(table, name, token) {
  const slug = String(name || "").trim().toLowerCase()
  const expected = slug && Object.prototype.hasOwnProperty.call(table, slug) ? table[slug] : ""
  const given = String(token ?? "")
  if (!expected || !given || !safeEqual(given, expected)) return null
  return { slug, name: displayName(slug), timezone: timezoneFor(slug) }
}

function rateLimited(token, nowMs) {
  const key = createHash("sha256").update(String(token)).digest("hex")
  const recent = (attempts.get(key) || []).filter((at) => nowMs - at < RATE_WINDOW_MS)
  if (recent.length >= RATE_LIMIT) {
    attempts.set(key, recent)
    return true
  }
  recent.push(nowMs)
  attempts.set(key, recent)
  return false
}

function createSheets(env, fetchImpl, now) {
  const sheetId = env.EOD_SHEET_ID
  const root = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`

  async function accessToken() {
    const cacheKey = `${env.GOOGLE_SA_EMAIL}\n${sheetId}`
    if (tokenCache.key === cacheKey && tokenCache.token && tokenCache.exp > now() + 60_000) {
      return tokenCache.token
    }
    const assertion = signServiceJwt({
      email: env.GOOGLE_SA_EMAIL,
      key: normalizePrivateKey(env.GOOGLE_SA_KEY),
      nowSeconds: Math.floor(now() / 1000),
    })
    const response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
      signal: AbortSignal.timeout(15000),
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`google token ${response.status}: ${text.slice(0, 300)}`)
    const data = JSON.parse(text)
    if (!data.access_token) throw new Error("google token response had no access_token")
    tokenCache = {
      key: cacheKey,
      token: data.access_token,
      exp: now() + (Number(data.expires_in) || 3600) * 1000,
    }
    return tokenCache.token
  }

  async function call(url, options = {}) {
    const token = await accessToken()
    const response = await fetchImpl(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
      signal: options.signal || AbortSignal.timeout(15000),
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`sheets ${response.status}: ${text.slice(0, 400)}`)
    return text ? JSON.parse(text) : {}
  }

  return {
    get: (range) => call(`${root}/values/${encodeURIComponent(range)}`),
    update: (range, values) =>
      call(`${root}/values/${encodeURIComponent(range)}?valueInputOption=RAW`, {
        method: "PUT",
        body: JSON.stringify({ values }),
      }),
    append: (range, values) =>
      call(`${root}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
        method: "POST",
        body: JSON.stringify({ values }),
      }),
    meta: () => call(`${root}?fields=sheets.properties(title,sheetId)`),
    addSheet: (title) =>
      call(`${root}:batchUpdate`, {
        method: "POST",
        body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }),
      }),
  }
}

async function loadOpenItems(sheets, sheetId, nowMs) {
  if (openCache.key === sheetId && openCache.rows && nowMs - openCache.at < OPEN_ITEMS_TTL_MS) {
    return openCache.rows
  }
  const data = await sheets.get(a1("Open Items", "A:F"))
  const rows = parseOpenItems(data.values || [])
  openCache = { key: sheetId, at: nowMs, rows }
  return rows
}

/* Date and name only. One read, kept for about a minute, and the row just
   written is added in memory so the streak includes it without a second fetch. */
async function loadEodLog(sheets, sheetId, nowMs) {
  if (eodLogCache.key === sheetId && eodLogCache.entries && nowMs - eodLogCache.at < OPEN_ITEMS_TTL_MS) {
    return eodLogCache.entries
  }
  const data = await sheets.get(a1("EOD", "A:B"))
  const entries = entriesFromSheet(data.values || [])
  eodLogCache = { key: sheetId, at: nowMs, entries }
  return entries
}

function withLoggedEntry(entries, date, name) {
  const who = String(name || "").trim().toLowerCase()
  if (!who || entries.some((entry) => entry.date === date && entry.name === who)) return entries
  const next = entries.concat([{ date, name: who }])
  if (eodLogCache.entries === entries) eodLogCache = { ...eodLogCache, entries: next }
  return next
}

async function ensureSheets(sheets, sheetId) {
  if (headersReadyFor === sheetId) return
  const meta = await sheets.meta()
  const titles = new Set((meta.sheets || []).map((sheet) => sheet.properties && sheet.properties.title))
  if (!titles.has("EOD")) throw new Error("EOD tab is missing")
  if (!titles.has("Open Items")) throw new Error("Open Items tab is missing")
  if (!titles.has("Form Responses")) {
    try {
      await sheets.addSheet("Form Responses")
    } catch (err) {
      if (!/already exists/i.test(err.message || "")) throw err
    }
  }
  const formHead = await sheets.get(a1("Form Responses", "A1:K1"))
  if (!String(formHead.values?.[0]?.[0] || "").trim()) {
    await sheets.update(a1("Form Responses", "A1:K1"), [FORM_HEADER])
  }
  const eodHead = await sheets.get(a1("EOD", "A1:G1"))
  if (!String(eodHead.values?.[0]?.[0] || "").trim()) {
    await sheets.update(a1("EOD", "A1:G1"), [EOD_HEADER])
  }
  headersReadyFor = sheetId
}

function cellRowNumber(value) {
  const text = String(value ?? "").trim()
  if (/^\d+$/.test(text)) return text
  return rowFromUpdatedRange(text)
}

function findPrevious(values, date, name) {
  if (!values || values.length < 2) return null
  const header = values[0].map((cell) => String(cell ?? "").trim().toLowerCase())
  let dateCol = header.indexOf("date")
  let nameCol = header.indexOf("name")
  let rowCol = header.findIndex((cell) => cell.replace(/\s+/g, " ") === "eod row")
  if (dateCol < 0) dateCol = 1
  if (nameCol < 0) nameCol = 2
  if (rowCol < 0) rowCol = 10
  let found = null
  for (let i = 1; i < values.length; i++) {
    const row = values[i] || []
    const rowDate = String(row[dateCol] ?? "").trim()
    const rowName = String(row[nameCol] ?? "").trim().toLowerCase()
    if (rowDate === date && rowName === name.toLowerCase()) {
      const rowNumber = cellRowNumber(row[rowCol])
      if (rowNumber) found = { rowNumber }
    }
  }
  return found
}

function memoryKey(sheetId, name, date) {
  return `${sheetId}\n${name.toLowerCase()}\n${date}`
}

async function writeEod(sheets, rowValues, rowNumber) {
  if (rowNumber && /^\d+$/.test(String(rowNumber))) {
    const existing = await sheets.get(a1("EOD", `A${rowNumber}:B${rowNumber}`))
    const got = existing.values?.[0] || []
    const dateOk = String(got[0] ?? "").trim() === String(rowValues[0])
    const nameOk = String(got[1] ?? "").trim().toLowerCase() === String(rowValues[1]).toLowerCase()
    if (dateOk && nameOk) {
      await sheets.update(a1("EOD", `A${rowNumber}:G${rowNumber}`), [rowValues])
      return String(rowNumber)
    }
  }
  const appended = await sheets.append(a1("EOD", "A:G"), [rowValues])
  const written = rowFromUpdatedRange(appended.updates && appended.updates.updatedRange)
  if (!written) throw new Error("sheets append did not return a row")
  return written
}

function visibleItems(rows, slug) {
  return rows
    .filter((row) => row.status !== "done" && personMatches(row.person, slug))
    .map((row) => ({ item: row.item, text: row.text, status: row.status }))
}

function prepareUpdates(submitted, rows, slug) {
  if (submitted == null) return { updates: [] }
  if (!Array.isArray(submitted)) return { error: MSG.badJson }
  if (submitted.length > 80) return { error: MSG.tooMany }
  const owned = new Map(rows.filter((row) => personMatches(row.person, slug)).map((row) => [row.item, row]))
  const seen = new Set()
  const updates = []
  for (const raw of submitted) {
    if (!raw || typeof raw !== "object") return { error: MSG.badItem }
    const key = oneLine(raw.item)
    if (!key || !owned.has(key)) return { error: MSG.badItem }
    if (seen.has(key)) return { error: MSG.duplicateItem }
    seen.add(key)
    const status = String(raw.status ?? "")
      .trim()
      .toLowerCase()
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
    if (!STATUSES.has(status)) return { error: MSG.badStatus }
    const note = oneLine(raw.note || "")
    if (note.length > 280) return { error: MSG.note }
    updates.push({ item: key, from: owned.get(key).status, status, note })
  }
  return { updates }
}

function parseEnergy(value) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5) return value
  if (typeof value === "string" && /^[1-5]$/.test(value.trim())) return Number(value.trim())
  return null
}

async function readOpen(sheets, env, nowMs) {
  try {
    return await loadOpenItems(sheets, env.EOD_SHEET_ID, nowMs)
  } catch (err) {
    console.error(`eod open items: ${err.message}`)
    return null
  }
}

async function getItems(req, res, env, fetchImpl, now) {
  const setup = configError(env)
  if (setup) return send(res, 503, { error: setup })
  const table = tokenTable(env.EOD_TOKENS)
  if (!table) return send(res, 503, { error: MSG.setup })

  const url = new URL(req.url || "/", "http://localhost")
  const person = authenticate(table, url.searchParams.get("p"), url.searchParams.get("k"))
  if (!person) return send(res, 401, { error: MSG.invalid })

  const sheets = createSheets(env, fetchImpl, now)
  const rows = await readOpen(sheets, env, now())
  if (!rows) return send(res, 500, { error: MSG.load })

  return send(res, 200, {
    name: person.name,
    timezone: person.timezone,
    today: todayISO(person.timezone, new Date(now())),
    items: visibleItems(rows, person.slug),
  })
}

async function postCheckin(req, res, env, fetchImpl, now) {
  const declared = Number(req.headers["content-length"] || 0)
  if (Number.isFinite(declared) && declared > BODY_LIMIT) {
    req.destroy()
    return send(res, 413, { error: MSG.tooBig })
  }

  let raw
  try {
    raw = await readBody(req)
  } catch (err) {
    if (err.code === "TOO_LARGE") return send(res, 413, { error: MSG.tooBig })
    throw err
  }

  let body
  try {
    body = JSON.parse(raw.toString("utf8") || "")
  } catch {
    return send(res, 400, { error: MSG.badJson })
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { error: MSG.badJson })

  const setup = configError(env)
  if (setup) return send(res, 503, { error: setup })
  const table = tokenTable(env.EOD_TOKENS)
  if (!table) return send(res, 503, { error: MSG.setup })
  const person = authenticate(table, body.p, body.k)
  if (!person) return send(res, 401, { error: MSG.invalid })

  const nowMs = now()
  const nowDate = new Date(nowMs)
  const date = String(body.date || "").trim()
  const dateMessage = dateProblem(date, person.timezone, nowDate)
  if (dateMessage) return send(res, 400, { error: dateMessage })

  const tomorrow = oneLine(body.tomorrow)
  if (!tomorrow) return send(res, 400, { error: MSG.tomorrow })
  if (tomorrow.length > 280) return send(res, 400, { error: MSG.tomorrowLong })

  const energy = parseEnergy(body.energy)
  if (!energy) return send(res, 400, { error: MSG.energy })

  const workedOn = cleanProse(body.workedOn || "")
  if (workedOn.length > 4000) return send(res, 400, { error: MSG.workedOn })
  const need = oneLine(body.need || "")
  if (need.length > 280) return send(res, 400, { error: MSG.need })

  const sheets = createSheets(env, fetchImpl, now)
  try {
    await ensureSheets(sheets, env.EOD_SHEET_ID)
  } catch (err) {
    console.error(`eod sheet setup: ${err.message}`)
    return send(res, 500, { error: MSG.save })
  }

  const rows = await readOpen(sheets, env, nowMs)
  if (!rows) return send(res, 500, { error: MSG.save })
  const prepared = prepareUpdates(body.items, rows, person.slug)
  if (prepared.error) return send(res, 400, { error: prepared.error })

  if (rateLimited(body.k, nowMs)) return send(res, 429, { error: MSG.rate })

  const moved = buildMoved(prepared.updates)
  const worked = buildWorkedOn(prepared.updates, workedOn)
  const submitted = formatCot(nowDate)
  const eodValues = [date, person.name, worked, moved, tomorrow, energy, submitted]

  let formValues = []
  try {
    const form = await sheets.get(a1("Form Responses", "A:K"))
    formValues = form.values || []
  } catch (err) {
    console.error(`eod form responses read: ${err.message}`)
    return send(res, 500, { error: MSG.save })
  }

  const previous =
    findPrevious(formValues, date, person.name) ||
    (remembered.get(memoryKey(env.EOD_SHEET_ID, person.name, date))
      ? { rowNumber: remembered.get(memoryKey(env.EOD_SHEET_ID, person.name, date)) }
      : null)

  let eodRow
  try {
    eodRow = await writeEod(sheets, eodValues, previous && previous.rowNumber)
  } catch (err) {
    console.error(`eod write: ${err.message}`)
    return send(res, 500, { error: MSG.save })
  }
  remembered.set(memoryKey(env.EOD_SHEET_ID, person.name, date), eodRow)

  const formRow = [
    submitted,
    date,
    person.name,
    moved,
    buildUpdateJson(prepared.updates),
    worked,
    tomorrow,
    energy,
    need,
    previous ? "Yes" : "No",
    eodRow,
  ]
  try {
    await sheets.append(a1("Form Responses", "A:K"), [formRow])
  } catch (err) {
    console.error(`eod form responses write: ${err.message}`)
    return send(res, 500, { error: MSG.save })
  }

  let streak = null
  try {
    const log = await loadEodLog(sheets, env.EOD_SHEET_ID, nowMs)
    streak = streakSummary({
      entries: withLoggedEntry(log, date, person.name),
      name: person.name,
      submittedDate: date,
      daleToday: todayISO("Asia/Seoul", nowDate),
      othersToday: todayISO("America/Bogota", nowDate),
    })
  } catch (err) {
    console.error(`eod streak: ${err.message}`)
  }

  const payload = { ok: true, name: person.name, resubmission: Boolean(previous) }
  if (streak) payload.streak = streak
  return send(res, 200, payload)
}

export async function handleEodRequest(req, res, deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch
  const env = deps.env || process.env
  const now = deps.now || Date.now
  const url = new URL(req.url || "/", "http://localhost")
  const path = url.pathname.replace(/\/+$/, "") || "/"
  const method = req.method || "GET"

  try {
    if (path === "/api/eod/items") {
      if (method !== "GET") return send(res, 405, { error: MSG.method }, { Allow: "GET" })
      return await getItems(req, res, env, fetchImpl, now)
    }
    if (path === "/api/eod") {
      if (method !== "POST") return send(res, 405, { error: MSG.method }, { Allow: "POST" })
      return await postCheckin(req, res, env, fetchImpl, now)
    }
    return send(res, 404, { error: MSG.missing })
  } catch (err) {
    console.error(`eod: ${err && err.message ? err.message : err}`)
    if (res.headersSent) return undefined
    const message = method === "POST" ? MSG.save : MSG.load
    return send(res, 500, { error: message })
  }
}

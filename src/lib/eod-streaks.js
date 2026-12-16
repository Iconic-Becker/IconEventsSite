/* Weekday check-in streaks.
 *
 * Monday through Friday count. Saturday and Sunday are skipped: they do not
 * add a day and they do not break the run. The number shown is the run that
 * ends on the day just filed. A late filing for an earlier day is included,
 * so it can close a gap.
 *
 * Dates in the sheet are calendar dates. Dale's "today" is Seoul. Everyone
 * else's is Bogota. That only affects whose streak is still live for the
 * team line. The result never includes another person's name.
 */

const MILESTONES = {
  5: "Five weekdays in a row. That is a real run.",
  10: "Ten weekdays straight. You are on a tear.",
  20: "Twenty weekdays. Extraordinary.",
  50: "Fifty weekdays. The streak is legendary.",
}

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
}

export function shiftISODate(iso, days) {
  const [year, month, day] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0")
  const dd = String(date.getUTCDate()).padStart(2, "0")
  return `${date.getUTCFullYear()}-${mm}-${dd}`
}

export function isISODate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false
  const [year, month, day] = String(value).split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function isWeekday(iso) {
  if (!isISODate(iso)) return false
  const [year, month, day] = iso.split("-").map(Number)
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return dow >= 1 && dow <= 5
}

function canonicalName(name) {
  return String(name || "").trim().toLowerCase().replace(/\s+/g, " ")
}

function isDale(name) {
  return canonicalName(name).split(" ")[0] === "dale"
}

function sheetSerialToISO(serial) {
  const whole = Math.round(Number(serial))
  if (!Number.isFinite(whole) || whole < 20000 || whole > 80000) return ""
  const date = new Date(Date.UTC(1899, 11, 30) + whole * 86400000)
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, "0")
  const day = String(date.getUTCDate()).padStart(2, "0")
  const iso = `${year}-${month}-${day}`
  return isISODate(iso) ? iso : ""
}

function fromParts(year, month, day) {
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
  return isISODate(iso) ? iso : ""
}

/* ISO first. Then a written month, then a Sheets date serial, then a slash
   date. Ambiguous slashes follow day-first, which is how Bogota writes them. */
export function parseSheetDate(value) {
  if (typeof value === "number") return sheetSerialToISO(value)
  const text = String(value ?? "").trim()
  if (!text) return ""
  if (isISODate(text)) return text
  if (/^\d{5}(\.0+)?$/.test(text)) return sheetSerialToISO(Number(text))

  let match = text.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/)
  if (match) {
    const month = MONTHS[match[2].toLowerCase()]
    if (month) return fromParts(Number(match[3]), month, Number(match[1]))
  }
  match = text.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/)
  if (match) {
    const month = MONTHS[match[1].toLowerCase()]
    if (month) return fromParts(Number(match[3]), month, Number(match[2]))
  }
  match = text.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/)
  if (match) return fromParts(Number(match[1]), Number(match[2]), Number(match[3]))
  match = text.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/)
  if (match) {
    const first = Number(match[1])
    const second = Number(match[2])
    const year = Number(match[3])
    if (first > 12) return fromParts(year, second, first)
    if (second > 12) return fromParts(year, first, second)
    return fromParts(year, second, first)
  }
  return ""
}

export function entriesFromSheet(values) {
  if (!Array.isArray(values) || values.length === 0) return []
  const header = (values[0] || []).map((cell) => String(cell ?? "").trim().toLowerCase())
  let dateCol = header.indexOf("date")
  let nameCol = header.indexOf("name")
  let start = 1
  if (dateCol < 0 || nameCol < 0) {
    dateCol = 0
    nameCol = 1
    start = header[0] === "date" ? 1 : 0
  }
  const entries = []
  for (let i = start; i < values.length; i++) {
    const row = values[i] || []
    const date = parseSheetDate(row[dateCol])
    const name = canonicalName(row[nameCol])
    if (!date || !name) continue
    entries.push({ date, name })
  }
  return entries
}

export function streakEndingOn(dates, endDate) {
  if (!isISODate(endDate)) return 0
  let cursor = endDate
  let count = 0
  for (let guard = 0; guard < 800; guard++) {
    if (!isWeekday(cursor)) {
      cursor = shiftISODate(cursor, -1)
      continue
    }
    if (!dates.has(cursor)) break
    count += 1
    cursor = shiftISODate(cursor, -1)
  }
  return count
}

/* Today stays open until this person files it. A missing weekday before
   today still ends the run. */
export function currentStreak(dates, asOf) {
  if (!isISODate(asOf)) return 0
  const start = isWeekday(asOf) && !dates.has(asOf) ? shiftISODate(asOf, -1) : asOf
  return streakEndingOn(dates, start)
}

export function bestStreak(dates) {
  let best = 0
  for (const date of dates) {
    if (!isWeekday(date)) continue
    const run = streakEndingOn(dates, date)
    if (run > best) best = run
  }
  return best
}

export function milestoneFor(count) {
  return MILESTONES[count] || ""
}

function datesFor(entries, name) {
  const want = canonicalName(name)
  const dates = new Set()
  for (const entry of entries) {
    if (entry.name === want) dates.add(entry.date)
  }
  return dates
}

function groups(entries) {
  const byName = new Map()
  for (const entry of entries) {
    if (!byName.has(entry.name)) byName.set(entry.name, new Set())
    byName.get(entry.name).add(entry.date)
  }
  return byName
}

export function streakSummary({ entries, name, submittedDate, daleToday, othersToday }) {
  const who = canonicalName(name)
  const list = Array.isArray(entries) ? entries.slice() : []
  if (isISODate(submittedDate) && who) list.push({ date: submittedDate, name: who })
  const mine = datesFor(list, who)
  const current = streakEndingOn(mine, submittedDate)
  const best = Math.max(bestStreak(mine), current)
  let teamTop = 0
  for (const [person, dates] of groups(list)) {
    const asOf = isDale(person) ? daleToday : othersToday
    const live = currentStreak(dates, asOf)
    if (live > teamTop) teamTop = live
  }
  if (current > teamTop) teamTop = current
  return {
    current,
    best,
    teamTop,
    milestone: milestoneFor(current),
  }
}

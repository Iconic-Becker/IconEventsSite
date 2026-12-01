// An in-memory stand-in for the Sheets values API. Tests and local mock
// mode both use it, so a check-in can be exercised with no Google credentials
// and no network. Cell values are stored as given (numbers stay numbers),
// which is what valueInputOption RAW does on the real sheet.

function columnIndex(letters) {
  let n = 0
  for (const char of letters) n = n * 26 + (char.charCodeAt(0) - 64)
  return n - 1
}

function parseRange(range) {
  const bang = range.lastIndexOf("!")
  if (bang === -1) throw new Error(`Bad range ${range}`)
  const title = range.slice(0, bang).replace(/^'/, "").replace(/'$/, "").replace(/''/g, "'")
  const cells = range.slice(bang + 1)
  const match = cells.match(/^([A-Z]+)(\d+)?:([A-Z]+)(\d+)?$/)
  if (!match) throw new Error(`Bad range ${range}`)
  return {
    title,
    c1: columnIndex(match[1]),
    r1: match[2] ? Number(match[2]) : 1,
    c2: columnIndex(match[3]),
    r2: match[4] ? Number(match[4]) : null,
  }
}

function sliceRow(row, c1, c2) {
  const out = []
  for (let c = c1; c <= c2; c += 1) {
    if (row[c] === undefined) break
    out.push(row[c])
  }
  return out
}

export function createMemorySheet(initial = {}) {
  const tabs = new Map()
  for (const [title, rows] of Object.entries(initial)) {
    tabs.set(title, rows.map((row) => row.slice()))
  }

  return {
    tabs,

    async addTab(title) {
      if (!tabs.has(title)) tabs.set(title, [])
    },

    async getValues(range) {
      const { title, c1, r1, c2, r2 } = parseRange(range)
      if (!tabs.has(title)) return null
      const rows = tabs.get(title)
      const last = r2 == null ? rows.length : r2
      const out = []
      for (let r = r1; r <= last; r += 1) {
        const row = rows[r - 1]
        if (!row) continue
        out.push(sliceRow(row, c1, c2))
      }
      return out
    },

    async update(range, values) {
      const { title, c1, r1 } = parseRange(range)
      if (!tabs.has(title)) throw new Error(`Missing tab ${title}`)
      const rows = tabs.get(title)
      values.forEach((valueRow, offset) => {
        const rowNumber = r1 + offset
        while (rows.length < rowNumber) rows.push([])
        const row = rows[rowNumber - 1].slice()
        valueRow.forEach((cell, index) => {
          row[c1 + index] = cell
        })
        rows[rowNumber - 1] = row
      })
      return { row: r1 }
    },

    async append(range, values) {
      const { title, c1 } = parseRange(range)
      if (!tabs.has(title)) throw new Error(`Missing tab ${title}`)
      const rows = tabs.get(title)
      const start = rows.length + 1
      values.forEach((valueRow, offset) => {
        const row = []
        valueRow.forEach((cell, index) => {
          row[c1 + index] = cell
        })
        rows.push(row)
      })
      return { row: start, rows: values.length }
    },
  }
}

// Google Sheets via a service account. Node's crypto signs the JWT, so the
// server stays dependency free. The sheet id and the key come from the
// environment; nothing here is a credential.
import { createSign } from "node:crypto"

const TOKEN_URL = "https://oauth2.googleapis.com/token"
const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets"

function b64url(value) {
  return Buffer.from(value).toString("base64url")
}

// `iat` is unix seconds. The key is a PEM string (PKCS8, what Google issues).
export function signServiceJwt(email, privateKey, iat) {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))
  const payload = b64url(JSON.stringify({
    iss: email,
    scope: SHEETS_SCOPE,
    aud: TOKEN_URL,
    iat,
    exp: iat + 3600,
  }))
  const unsigned = `${header}.${payload}`
  const signer = createSign("RSA-SHA256")
  signer.update(unsigned)
  signer.end()
  return `${unsigned}.${signer.sign(privateKey).toString("base64url")}`
}

// Railway stores a multiline key either with real newlines or with the two
// characters \n. Pasting the whole JSON key works too.
export function readServiceKey(raw, email) {
  let text = String(raw || "").trim()
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    text = text.slice(1, -1)
  }
  if (text.startsWith("{")) {
    const parsed = JSON.parse(text)
    return {
      email: email || parsed.client_email || "",
      key: String(parsed.private_key || ""),
    }
  }
  return { email: email || "", key: text.replace(/\\n/g, "\n") }
}

function rowFromUpdatedRange(updatedRange) {
  const match = String(updatedRange || "").match(/![A-Z]+(\d+)/)
  if (!match) throw new Error("Sheets did not say which row was written")
  return Number(match[1])
}

export function createGoogleSheet({ email, key, sheetId, fetchImpl = fetch, now = () => new Date() }) {
  let cached = null

  async function accessToken() {
    const nowMs = now().getTime()
    if (cached && cached.until > nowMs + 60_000) return cached.token
    const assertion = signServiceJwt(email, key, Math.floor(nowMs / 1000))
    const res = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    })
    if (!res.ok) throw new Error(`Google auth failed (${res.status})`)
    const json = await res.json()
    if (!json.access_token) throw new Error("Google auth failed (no token)")
    cached = { token: json.access_token, until: nowMs + (Number(json.expires_in) || 3600) * 1000 }
    return cached.token
  }

  async function request(url, { method, body }) {
    const token = await accessToken()
    const res = await fetchImpl(url, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    // A missing tab is a 400 with this phrase. Callers create the tab.
    if (res.status === 400 && /Unable to parse range/i.test(text)) return null
    if (!res.ok) throw new Error(`Sheets request failed (${res.status})`)
    if (!text) return {}
    return JSON.parse(text)
  }

  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`

  return {
    async addTab(title) {
      const created = await request(`${base}:batchUpdate`, {
        method: "POST",
        body: { requests: [{ addSheet: { properties: { title } } }] },
      })
      if (created === null) throw new Error("Sheets request failed (400)")
    },

    async getValues(range) {
      const res = await request(`${base}/values/${encodeURIComponent(range)}`, { method: "GET" })
      if (res === null) return null
      return res.values || []
    },

    async update(range, values) {
      const url = `${base}/values/${encodeURIComponent(range)}?valueInputOption=RAW`
      const res = await request(url, { method: "PUT", body: { values } })
      if (res === null) throw new Error("Sheets request failed (400)")
      return { row: rowFromUpdatedRange(res.updatedRange) }
    },

    async append(range, values) {
      const url = `${base}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`
      const res = await request(url, { method: "POST", body: { values } })
      if (res === null) throw new Error("Sheets request failed (400)")
      const updatedRange = res.updates && res.updates.updatedRange
      return { row: rowFromUpdatedRange(updatedRange), rows: values.length }
    },
  }
}

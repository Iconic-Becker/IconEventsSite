import assert from "node:assert/strict"
import { createVerify, generateKeyPairSync } from "node:crypto"
import test from "node:test"
import { createGoogleSheet, readServiceKey, signServiceJwt } from "./sheets.js"

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
})

test("the service account jwt is an RS256 assertion for sheets", () => {
  const token = signServiceJwt("sheets@example.iam.gserviceaccount.com", privateKey, 1_700_000_000)
  const [header, payload, signature] = token.split(".")
  assert.equal(JSON.parse(Buffer.from(header, "base64url").toString()).alg, "RS256")
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString())
  assert.equal(claims.iss, "sheets@example.iam.gserviceaccount.com")
  assert.equal(claims.aud, "https://oauth2.googleapis.com/token")
  assert.equal(claims.scope, "https://www.googleapis.com/auth/spreadsheets")
  assert.equal(claims.exp, claims.iat + 3600)
  const verifier = createVerify("RSA-SHA256")
  verifier.update(`${header}.${payload}`)
  verifier.end()
  assert.equal(verifier.verify(publicKey, Buffer.from(signature, "base64url")), true)
})

test("a private key with escaped newlines or a json blob both parse", () => {
  const pem = "-----BEGIN PRIVATE KEY-----\nline\n-----END PRIVATE KEY-----\n"
  assert.equal(readServiceKey(pem.replace(/\n/g, "\\n"), "a@b.c").key, pem)
  const fromJson = readServiceKey(JSON.stringify({ client_email: "a@b.c", private_key: pem }), "")
  assert.equal(fromJson.email, "a@b.c")
  assert.equal(fromJson.key, pem)
})

test("writes use RAW and a bearer token from the signed assertion", async () => {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, options })
    if (String(url).includes("oauth2.googleapis.com")) {
      return { ok: true, status: 200, json: async () => ({ access_token: "ya29.test", expires_in: 3600 }), text: async () => "" }
    }
    if (String(url).includes(":append")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ updates: { updatedRange: "EOD!A2:G2" } }),
      }
    }
    return { ok: false, status: 500, text: async () => "no" }
  }
  const sheet = createGoogleSheet({
    email: "sheets@example.iam.gserviceaccount.com",
    key: privateKey,
    sheetId: "sheet-id",
    fetchImpl,
    now: () => new Date("2026-12-01T20:30:00.000Z"),
  })
  const written = await sheet.append("EOD!A:G", [["2026-12-01", "Joanne", "", "None tagged", "Tomorrow", 4, "2026-12-01 15:30"]])
  assert.equal(written.row, 2)
  const append = calls.find((call) => String(call.url).includes(":append"))
  assert.ok(append.url.includes("valueInputOption=RAW"))
  assert.equal(append.options.headers.authorization, "Bearer ya29.test")
  const body = JSON.parse(append.options.body)
  assert.equal(body.values[0][5], 4)
  assert.equal(typeof body.values[0][5], "number")
})

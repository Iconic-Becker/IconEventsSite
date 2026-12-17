import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"

const store = new Map()
globalThis.window = {
  sessionStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  },
}
const { markEnquirySent, claimEnquiryConversion } = await import("../src/lib/conversion.js")

beforeEach(() => store.clear())

test("a sent enquiry counts once", () => {
  markEnquirySent()
  assert.equal(claimEnquiryConversion(), true)
  assert.equal(claimEnquiryConversion(), false, "a refresh must not count again")
})

test("a visit with no send counts nothing", () => {
  assert.equal(claimEnquiryConversion(), false)
})

test("a stale token counts nothing", () => {
  markEnquirySent()
  assert.equal(claimEnquiryConversion(Date.now() + 11 * 60 * 1000), false)
})

test("blocked storage counts nothing and does not throw", () => {
  const saved = window.sessionStorage
  window.sessionStorage = { getItem() { throw new Error("blocked") }, setItem() { throw new Error("blocked") }, removeItem() {} }
  assert.doesNotThrow(() => markEnquirySent())
  assert.equal(claimEnquiryConversion(), false)
  window.sessionStorage = saved
})

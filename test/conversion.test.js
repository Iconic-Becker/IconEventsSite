import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"

globalThis.window = {}
const { countEnquiry, countEnquiryDetails } = await import("../src/lib/conversion.js")
const { isEmail, isPhone, isReachable } = await import("../src/lib/reply-to.js")

beforeEach(() => { window.dataLayer = undefined })

test("a lead pushes both conversion events, once each", () => {
  countEnquiry()
  assert.deepEqual(window.dataLayer.map((e) => e.event), ["enquiry_submitted", "generate_lead", "form_submit_success"])
})

test("the optional answers are not a second conversion", () => {
  countEnquiryDetails()
  assert.deepEqual(window.dataLayer.map((e) => e.event), ["enquiry_details_added"])
})

test("email or phone in one field", () => {
  assert.equal(isEmail("a@b.co"), true)
  assert.equal(isPhone("(305) 306-2001"), true)
  assert.equal(isPhone("305"), false)
  assert.equal(isPhone("a@b.co"), false)
  assert.equal(isReachable("not an address"), false)
  assert.equal(isReachable(" a@b.co "), true)
})

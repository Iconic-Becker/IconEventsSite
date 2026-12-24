import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"

globalThis.window = {}
const { countEnquiry, countEnquiryDetails } = await import("../src/lib/conversion.js")
const { isEmail, isPhone, isReachable, contactProblem } = await import("../src/lib/reply-to.js")

beforeEach(() => { window.dataLayer = undefined })

test("a lead pushes both conversion events, once each", () => {
  countEnquiry()
  assert.deepEqual(window.dataLayer.map((e) => e.event), ["enquiry_submitted", "generate_lead", "form_submit_success"])
})

test("the optional answers are not a second conversion", () => {
  countEnquiryDetails()
  assert.deepEqual(window.dataLayer.map((e) => e.event), ["enquiry_details_added"])
})

test("what counts as an email address and as a phone number", () => {
  assert.equal(isEmail("a@b.co"), true)
  assert.equal(isPhone("(305) 306-2001"), true)
  assert.equal(isPhone("305"), false)
  assert.equal(isPhone("a@b.co"), false)
  assert.equal(isReachable("not an address"), false)
  assert.equal(isReachable(" a@b.co "), true)
})

test("email and phone are separate fields, and one of them is enough", () => {
  assert.equal(contactProblem("", ""), "missing")
  assert.equal(contactProblem("  ", " "), "missing")
  assert.equal(contactProblem("a@b.co", ""), null)
  assert.equal(contactProblem("", "(305) 306-2001"), null)
  assert.equal(contactProblem(" a@b.co ", "305 306 2001"), null)
})

test("a field that is filled in has to be usable, even when the other one is", () => {
  assert.equal(contactProblem("not an address", "(305) 306-2001"), "email")
  assert.equal(contactProblem("a@b.co", "305"), "phone")
  // A phone number typed into the email field is not an email address.
  assert.equal(contactProblem("305 306 2001", ""), "email")
  // And an address typed into the phone field is not a phone number.
  assert.equal(contactProblem("", "a@b.co"), "phone")
})

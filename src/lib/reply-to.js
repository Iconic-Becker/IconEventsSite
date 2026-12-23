/* The conversation takes "email or phone" in one field. Everything that is
   not an email address is treated as a phone number. Kept apart from
   enquiry.js so it can be tested without Vite. */

export function isEmail(contact) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.trim())
}

// Enough digits to be a number someone can call back.
export function isPhone(contact) {
  return !contact.includes("@") && contact.replace(/\D/g, "").length >= 7
}

export function isReachable(contact) {
  return isEmail(contact) || isPhone(contact)
}

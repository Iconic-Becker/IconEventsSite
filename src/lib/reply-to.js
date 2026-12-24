/* Who to reply to. The conversation asks for an email address and a phone
   number in two separate fields (Iconic, Dec 2026); one of the two is
   enough, and whatever is filled in has to be usable. Kept apart from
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

/* What is wrong with the two fields, or null when a person can be reached:
   "missing" when both are empty, otherwise the first field that is filled
   in but unusable. */
export function contactProblem(email, phone) {
  const e = email.trim()
  const p = phone.trim()
  if (!e && !p) return "missing"
  if (e && !isEmail(e)) return "email"
  if (p && !isPhone(p)) return "phone"
  return null
}

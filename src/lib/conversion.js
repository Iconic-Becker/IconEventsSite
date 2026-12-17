/* The enquiry conversion, counted on the thank you page rather than the form.

   The form sends the visitor to /thank-you with a full page load, so every
   tag and pixel sees an ordinary page view of a fixed URL and nothing has to
   be configured for a single page app. A conversion event pushed just before
   that load could be lost as the page unloads, so the form leaves a one-time
   token instead and the thank you page pushes the events once it has loaded.

   The token is what keeps the count honest: a refresh, the back button, a
   bookmark or a bot that never sent anything reaches the page with no token
   and counts nothing. */

const KEY = "iconic:enquiry-sent"
// Long enough for a slow connection, short enough that a token left behind
// by a failed load cannot count a visit much later.
const MAX_AGE_MS = 10 * 60 * 1000

export const THANK_YOU_PATH = "/thank-you"

/* Call only once the endpoint has confirmed delivery. */
export function markEnquirySent() {
  try {
    window.sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    // Storage blocked: the page view of /thank-you still counts, the event
    // does not. Nothing to do about it here.
  }
}

/* True at most once per sent enquiry. Reading the token spends it. */
export function claimEnquiryConversion(now = Date.now()) {
  try {
    const sentAt = Number(window.sessionStorage.getItem(KEY))
    window.sessionStorage.removeItem(KEY)
    return sentAt > 0 && now - sentAt >= 0 && now - sentAt < MAX_AGE_MS
  } catch {
    return false
  }
}

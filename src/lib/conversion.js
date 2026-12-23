/* The enquiry conversion.

   Counted the moment the lead reaches us: when a visitor taps Continue on the
   second question and the endpoint confirms delivery. That is the point the
   screen promises a person will reply, and many visitors stop there, so it
   cannot wait for the thank you page. Nothing unloads at that moment, so the
   events are never lost to a page change.

   Trigger on these event names in GTM. generate_lead is GA4's own lead event,
   which the SEO team's reporting expects; enquiry_submitted is kept so
   nothing already wired to it has to change. */

export const THANK_YOU_PATH = "/thank-you"

function push(event) {
  window.dataLayer = window.dataLayer || []
  window.dataLayer.push(event)
}

export function countEnquiry() {
  push({ event: "enquiry_submitted" })
  push({ event: "generate_lead" })
}

/* Not a conversion: the visitor also answered the optional questions. Useful
   for seeing how many go past the required one. */
export function countEnquiryDetails() {
  push({ event: "enquiry_details_added" })
}

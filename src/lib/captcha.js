/* The human check on the enquiry: hCaptcha, shown at the point the lead is
   sent, which is the only place a check can stop a bot's lead arriving.

   Web3Forms, which delivers the form, supports hCaptcha on its free plan
   with a site key it shares across its users; the token travels with the
   submission as "h-captcha-response". Set VITE_HCAPTCHA_SITEKEY to use a
   key of our own (a paid Web3Forms plan takes the matching secret).

   What this does and does not stop. The page will not send a lead without
   a solved check, so anything that fills the form in is stopped. A script
   posting straight to the form endpoint never loads this page; only
   Web3Forms can refuse that, with "hCaptcha" switched on for the form in
   its dashboard. Do not switch that on while the second email
   (sendLeadDetails), the message form and the vendor form send without a
   token: it would reject all three.

   The script is fetched only when a visitor reaches the question that
   needs it, so no page pays for it on load. */

export const CAPTCHA_SITEKEY =
  import.meta.env.VITE_HCAPTCHA_SITEKEY || "50b2fe65-b00b-4b9e-ad62-3ba471098be2"

const SRC = "https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off&onload=__iconicCaptchaReady"

let loading = null

/* Resolves with the hcaptcha object. Rejects if the script cannot be
   fetched (a blocker, a strict network), and can be tried again. */
export function loadCaptcha() {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"))
  if (window.hcaptcha?.render) return Promise.resolve(window.hcaptcha)
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      window.__iconicCaptchaReady = () => resolve(window.hcaptcha)
      const script = document.createElement("script")
      script.src = SRC
      script.async = true
      script.onerror = () => {
        loading = null
        script.remove()
        reject(new Error("The human check failed to load."))
      }
      document.head.appendChild(script)
    })
  }
  return loading
}

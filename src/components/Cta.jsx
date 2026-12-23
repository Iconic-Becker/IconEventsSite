import { CTA } from "../content.js"
import { useVoice } from "../voice.jsx"
import { CONTACT_PHONE } from "../lib/contact.js"
import Conversation from "./Conversation.jsx"

function Eyebrow({ text }) {
  return (
    <div className="font-sans text-xs font-bold uppercase tracking-[0.28em] text-brass">
      {text ?? CTA.eyebrow}
    </div>
  )
}

// Wrap the first occurrence of `phrase` in a brass accent span.
function accent(text, phrase) {
  const i = text.indexOf(phrase)
  if (i === -1) return text
  return (
    <>
      {text.slice(0, i)}
      <span className="text-brass">{phrase}</span>
      {text.slice(i + phrase.length)}
    </>
  )
}

export function TextField({ label, optional = false, ...props }) {
  return (
    <label className="block">
      <span className="flex flex-wrap items-baseline gap-x-3 font-sans text-[11px] font-bold uppercase tracking-[0.14em] text-brass">
        {label}
        {optional && <span className="normal-case tracking-normal text-onyx/45">Optional</span>}
      </span>
      <input
        {...props}
        className="mt-2 min-h-12 w-full border border-onyx/25 bg-transparent px-4 font-sans text-base text-onyx placeholder-onyx/40 outline-none transition focus:border-brass"
      />
    </label>
  )
}

/* Anything sent sooner than this after the form appeared is a script. Used by
   the message form in Contact.jsx; the conversation keeps its own. */
export const MIN_FILL_MS = 3000

/* ── Start a Conversation ─────────────────────────────────────────────
   Full-height, patterned close: the heading, then the enquiry as a short
   conversation (Conversation.jsx). eyebrow and title override the homepage
   copy, so a case study can close on its own line above it. `aside` sits
   under the lead, above the form (the About page uses it).

   /get-a-quote does not come through here: there the conversation is the
   whole page, so QuotePage renders Conversation itself. */
export default function Cta({ modal = false, eyebrow, title, aside, home = false, lead, leadSecondary }) {
  const { t } = useVoice()
  const f = CTA.form

  const pattern = {
    backgroundImage: "url(/images/patterns/pattern-white.webp)",
    backgroundSize: "440px auto",
    backgroundRepeat: "repeat",
  }

  return (
    <div
      id="contact"
      className={`relative flex items-center overflow-hidden bg-onyx ${modal ? "py-6 sm:py-8" : "min-h-screen py-16 sm:py-24"}`}
    >
      {/* brand pattern across the whole background */}
      <div className="pointer-events-none absolute inset-0 opacity-[0.05]" style={pattern} aria-hidden="true" />
      <div className="relative z-10 mx-auto w-full max-w-4xl px-5 sm:px-6">
        {eyebrow !== false && <Eyebrow text={eyebrow} />}
        <h2 className={`mt-6 max-w-4xl font-serif font-semibold leading-[1.02] text-bone ${modal ? "text-4xl sm:text-5xl" : "text-5xl sm:text-6xl lg:text-7xl"}`}>
          {title ?? accent(t(CTA.title), "about the room")}
        </h2>
        <p className="mt-5 max-w-xl font-sans text-lg text-bone/65">{lead ?? (home ? "Begin with the vision call. No pricing is discussed. We are establishing whether your event is one we can build." : t(CTA.formLead))}</p>
        {(leadSecondary || home) && <p className="mt-5 max-w-xl font-sans text-lg text-bone/65">{leadSecondary ?? "A minute of answers is enough to start."}</p>}
        {aside}
        <div className={modal ? "mt-6" : "mt-10"}>
          <Conversation />
        </div>
        <p className="mt-5 max-w-xl font-sans text-xs leading-relaxed text-bone/45">{t(f.reassurance)}</p>
        {home && (
          <p className="mt-5 font-sans text-xs text-bone/45">
            Iconic Events works from Miami and Las Vegas. Call <a href={`tel:${CONTACT_PHONE.tel}`} className="underline underline-offset-4">{CONTACT_PHONE.display}</a>.
          </p>
        )}
        {/* Vendors land on this section too, and the conversation is written
            for clients. Send them somewhere that fits. */}
        {!modal && (
          <p className="mt-6 font-sans text-xs text-bone/45">
            Supplying rather than booking?{" "}
            <a
              href="/vendors"
              className="font-bold uppercase tracking-[0.14em] text-brass underline underline-offset-4 transition hover:text-bone"
            >
              Join the vendor list
            </a>
          </p>
        )}
      </div>
    </div>
  )
}

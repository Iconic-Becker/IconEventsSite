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
   copy, so a case study can close on its own line above it. */
export default function Cta({ modal = false, split = false, eyebrow, title, aside, home = false, lead, leadSecondary }) {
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
      className={`relative bg-onyx ${
        // No overflow-hidden when split: it would stop the pitch column from
        // sticking while the form scrolls past it.
        split ? "lg:grid lg:min-h-[calc(100svh-4.5rem)] lg:grid-cols-2" : `flex items-center overflow-hidden ${modal ? "py-6 sm:py-8" : "min-h-screen py-16 sm:py-24"}`
      }`}
    >
      {/* brand pattern across the whole background */}
      <div className="pointer-events-none absolute inset-0 opacity-[0.05]" style={pattern} aria-hidden="true" />
      {/* `split` is the contact page: two halves of the screen, the pitch on
          the dark left and the form filling the bone right half, edge to edge
          (Iconic's call). The wrapper dissolves (lg:contents) so the halves
          are the grid's own columns. Each half's outer padding lines its
          content up with the 72rem container the rest of the site uses.
          Below lg it stacks, pitch first. */}
      <div className={`relative z-10 w-full ${split ? "lg:contents" : "mx-auto max-w-4xl px-5 sm:px-6"}`}>
        <div className={split ? "px-5 py-16 sm:px-6 lg:sticky lg:top-24 lg:self-start lg:py-24 lg:pl-[max(1.5rem,calc(50vw-34.5rem))] lg:pr-16" : ""}>
        {eyebrow !== false && <Eyebrow text={eyebrow} />}
        <h2 className={`mt-6 max-w-4xl font-serif font-semibold leading-[1.02] text-bone ${modal ? "text-4xl sm:text-5xl" : "text-5xl sm:text-6xl lg:text-7xl"}`}>
          {title ?? accent(t(CTA.title), "about the room")}
        </h2>
        <p className="mt-5 max-w-xl font-sans text-lg text-bone/65">{lead ?? (home ? "Begin with the vision call. No pricing is discussed. We are establishing whether your event is one we can build." : t(CTA.formLead))}</p>
        {(leadSecondary || home) && <p className="mt-5 max-w-xl font-sans text-lg text-bone/65">{leadSecondary ?? "A minute of answers is enough to start."}</p>}
        {/* Only the split page passes this: the left column is tall enough to
            need more than a heading next to a long form. */}
        {aside}
        </div>
        <div className={split ? "relative bg-bone px-5 py-12 text-onyx sm:px-10 lg:py-24 lg:pl-16 lg:pr-[max(1.5rem,calc(50vw-34.5rem))]" : ""}>
        <div className={split ? "" : modal ? "mt-6" : "mt-10"}>
          <Conversation />
        </div>
            <p className={`mt-5 max-w-xl font-sans text-xs leading-relaxed ${split ? "border-t border-onyx/15 pt-5 text-onyx/55" : "text-bone/45"}`}>
              {t(f.reassurance)}
            </p>
            {home && (
              <p className="mt-5 font-sans text-xs text-bone/45">
                Iconic Events works from Miami and Las Vegas. Call <a href={`tel:${CONTACT_PHONE.tel}`} className="underline underline-offset-4">{CONTACT_PHONE.display}</a>.
              </p>
            )}
        {/* Vendors land on this section too, and the conversation is written
            for clients. Send them somewhere that fits. */}
        {!modal && (
          <p className={`mt-6 font-sans text-xs ${split ? "text-onyx/55" : "text-bone/45"}`}>
            Supplying rather than booking?{" "}
            <a
              href="/vendors"
              className={`font-bold uppercase tracking-[0.14em] text-brass underline underline-offset-4 transition ${split ? "hover:text-onyx" : "hover:text-bone"}`}
            >
              Join the vendor list
            </a>
          </p>
        )}
        </div>
      </div>
    </div>
  )
}

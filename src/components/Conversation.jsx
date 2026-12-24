import { Fragment, useEffect, useRef, useState } from "react"
import { sendLead, sendLeadDetails, ENQUIRY_EMAIL } from "../lib/enquiry.js"
import { contactProblem } from "../lib/reply-to.js"
import { loadCaptcha, CAPTCHA_SITEKEY } from "../lib/captcha.js"
import { countEnquiry, countEnquiryDetails, THANK_YOU_PATH } from "../lib/conversion.js"
import { CONTACT_PHONE } from "../lib/contact.js"
import { responsive } from "../lib/img.js"
import Icon from "./Icon.jsx"

/* The enquiry, as a short conversation: four moments, one at a time, and
   only the second is required (Iconic's design, Dec 2026). It replaced a
   fourteen field brief.

   1. What the event is. One tap.
   2. Who to reply to, and where: a name, an email address and a phone
      number, the last two in separate fields and one of them enough. Then
      the human check (lib/captcha.js). Continue sends the lead and counts
      the conversion, because the screen promises a person will reply even
      if the visitor stops here. The check sits on this step and not the
      last one because this is where the lead is sent: a check after it
      would stop nothing.
   3. When. One tap.
   4. What people should say when they walk out.

   Steps 3 and 4 follow in a second email when answered. Finishing goes to
   /thank-you.

   Each step is three things and no more: how far along this is with a word
   of encouragement, the question, the answer. Nothing is labelled required
   or optional; a step that can be skipped has a Skip.

   Two layouts, one form:
   - `page` (/get-a-quote): the conversation is the page. The photograph
     fills one half of the screen with the page's one line over it, the
     question sits in the other, and there is no box around anything.
   - otherwise a panel, for the foot of the homepage and the other pages:
     photo beside the question when it has the room, above it when not.

   Corners stay sharp, as everywhere on the site. */

/* Anything sent sooner than this after the panel appeared is a script:
   nobody picks an event and types a name and contact in three seconds. */
const MIN_FILL_MS = 3000

const EVENTS = [
  { label: "Summit or conference", phrase: "a summit or conference" },
  { label: "Launch", phrase: "a launch" },
  { label: "Retreat or mastermind", phrase: "a retreat or mastermind" },
  { label: "Customer or VIP event", phrase: "a customer or VIP event" },
  { label: "Not sure yet", phrase: null },
]

const TIMINGS = [
  { label: "Next 3 months", phrase: "in the next 3 months" },
  { label: "3 to 6 months", phrase: "3 to 6 months from now" },
  { label: "6 to 12 months", phrase: "6 to 12 months from now" },
  { label: "Later", phrase: "a year or more from now" },
  { label: "Just exploring", phrase: null },
]

/* One per question: the photo that sets the room for it, and the word that
   keeps the visitor company on the way through. */
const STEPS = [
  { cheer: "Let\u2019s begin", photo: { src: "/images/gallery/g33.webp", pos: "50% 45%" } },
  { cheer: "Great start", photo: { src: "/images/gallery/g26.webp", pos: "50% 50%" } },
  { cheer: "You\u2019re almost there", photo: { src: "/images/gallery/g32.webp", pos: "42% 30%" } },
  { cheer: "Last one", photo: { src: "/images/gallery/g3.webp", pos: "25% 40%" } },
]

// Warm, low key: the photo sets the room without competing with the question.
const TONE = { filter: "grayscale(1) sepia(0.5) brightness(0.78) contrast(1.05)" }

// Long enough to see the choice land, short enough not to feel like a wait.
const ADVANCE_MS = 280
// The question on screen leaves before the next one arrives.
const LEAVE_MS = 220

/* The answers as one sentence, for the second email. */
function noteParts(event, timing) {
  const what = event?.phrase ?? "an event"
  if (timing && !timing.phrase) return [["We are exploring "], [what, true], ["."]]
  if (timing) return [["We are planning "], [what, true], [", "], [timing.phrase, true], ["."]]
  return [["We are planning "], [what, true], ["."]]
}

/* Words that rise into place one after another. The sentence itself is on
   the parent as its label; these spans are decoration. */
function Words({ text, from = 0, className }) {
  return text.split(" ").map((word, i) => (
    <Fragment key={i}>
      <span className={`word ${className ?? ""}`} style={{ "--i": from + i }}>{word}</span>{" "}
    </Fragment>
  ))
}

/* The photos, stacked, the current one faded up and drifting slowly. Only
   the ones seen so far and the next are in the page, so the next is already
   loaded when its question arrives and the last two cost nothing to a
   visitor who never gets that far. */
function Photos({ shown, seen, sizes }) {
  return STEPS.map(({ photo }, i) =>
    i <= seen + 1 ? (
      <img
        key={photo.src}
        {...responsive(photo.src, sizes)}
        alt=""
        aria-hidden="true"
        loading={i === 0 ? "eager" : "lazy"}
        className={`conv-drift absolute inset-0 h-full w-full object-cover transition-opacity duration-[1100ms] ease-out motion-reduce:transition-none ${
          i === Math.min(shown, 3) ? "is-on opacity-100" : "opacity-0"
        }`}
        style={{ ...TONE, objectPosition: photo.pos }}
      />
    ) : null
  )
}

/* On the page the line over the photograph is the headline, so the question
   is set a clear step below it: two lines of display type side by side read
   as two headlines (Iconic, Dec 2026). In the panel the question is the
   only large type there is, and keeps its size. */
function Question({ as: Tag = "h3", id, headingRef, text, big }) {
  return (
    <Tag
      id={id}
      ref={headingRef}
      tabIndex={-1}
      aria-label={text}
      className={`font-serif font-medium text-bone outline-none focus-visible:outline-none! ${big ? "text-[1.9rem] leading-[1.12] sm:text-[2.1rem] xl:text-[2.3rem]" : "text-4xl leading-[1.04] @3xl:text-[2.75rem]"}`}
    >
      <span aria-hidden="true">
        <Words text={text} />
      </span>
    </Tag>
  )
}

/* One tap answers. Each is a full width row with a rule under it and an
   arrow at the end, so it reads as something to press, not a line of text.
   The chosen one fills with brass from the left before the step moves on. */
function Options({ options, chosen, onPick, labelledBy, big }) {
  return (
    <ul className="mt-8 border-t border-bone/15" aria-labelledby={labelledBy}>
      {options.map((option, i) => {
        const on = chosen?.label === option.label
        return (
          <li key={option.label} className="step-row border-b border-bone/15" style={{ "--i": i }}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onPick(option)}
              className={`group relative flex w-full items-center justify-between gap-4 bg-[linear-gradient(var(--color-brass),var(--color-brass))] bg-no-repeat pr-3 text-left font-serif transition-all duration-300 ease-out ${
                big ? "min-h-[3.4rem] text-[1.35rem] xl:text-[1.45rem]" : "min-h-[3.25rem] text-xl @3xl:text-2xl"
              } ${
                on
                  ? "bg-[length:100%_100%] pl-4 text-onyx"
                  : "bg-[length:0%_100%] pl-1 text-bone/85 hover:bg-[length:2px_100%] hover:pl-5 hover:text-bone"
              }`}
            >
              {option.label}
              {on ? (
                <span aria-hidden="true" className="font-sans text-base">&#10003;</span>
              ) : (
                <Icon name="arrow" className="h-4 w-4 shrink-0 text-brass opacity-50 transition duration-300 group-hover:translate-x-1 group-hover:opacity-100" />
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/* A label, a line to write on, and a brass rule that draws itself under the
   line when the field is in use. */
function Field({ label, hint, hintId, order = 0, ...props }) {
  return (
    <label className="step-row block" style={{ "--i": order }}>
      <span className="font-sans text-[11px] font-bold uppercase tracking-[0.18em] text-bone/60">{label}</span>
      <span className="relative block">
        <input
          {...props}
          aria-describedby={hint ? hintId : undefined}
          className="peer min-h-12 w-full border-b border-bone/25 bg-transparent font-sans text-lg text-bone outline-none focus-visible:outline-none! aria-[invalid=true]:border-[#e8897f]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px origin-left scale-x-0 bg-brass transition-transform duration-500 ease-out peer-focus:scale-x-100"
        />
      </span>
      {hint && <span id={hintId} className="mt-2 block font-sans text-xs text-bone/50">{hint}</span>}
    </label>
  )
}

/* The human check: hCaptcha's own checkbox, in its dark dress. The box holds
   its height before the widget arrives so nothing below it jumps. */
function Captcha({ onToken, onFail }) {
  const box = useRef(null)
  useEffect(() => {
    let id = null
    let gone = false
    loadCaptcha()
      .then((hcaptcha) => {
        if (gone || !box.current) return
        id = hcaptcha.render(box.current, {
          sitekey: CAPTCHA_SITEKEY,
          theme: "dark",
          callback: (token) => onToken(token),
          "expired-callback": () => onToken(""),
          "chalexpired-callback": () => onToken(""),
          "error-callback": () => onFail(),
        })
      })
      .catch(() => {
        if (!gone) onFail()
      })
    return () => {
      gone = true
      onToken("")
      if (id !== null) {
        try {
          window.hcaptcha.remove(id)
        } catch {
          /* already gone with the page */
        }
      }
    }
  }, [onToken, onFail])
  return <div ref={box} className="min-h-[78px]" />
}

function Quiet({ onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group inline-flex min-h-11 items-center gap-2 font-sans text-xs font-bold uppercase tracking-[0.16em] text-bone/55 transition hover:text-bone"
    >
      {children}
    </button>
  )
}

function Back({ onClick }) {
  return (
    <Quiet onClick={onClick}>
      <Icon name="arrow" className="h-3.5 w-3.5 rotate-180 transition group-hover:-translate-x-1" />
      Back
    </Quiet>
  )
}

function Skip({ onClick, label = "Skip" }) {
  return (
    <Quiet onClick={onClick}>
      {label}
      <Icon name="arrow" className="h-3.5 w-3.5 transition group-hover:translate-x-1" />
    </Quiet>
  )
}

function Pill({ children, disabled, type = "button", onClick }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="conv-sheen group relative flex min-h-[3.5rem] w-full items-center justify-center gap-2 overflow-hidden bg-brass px-8 font-sans text-sm font-bold uppercase tracking-[0.16em] text-onyx transition hover:brightness-110 disabled:opacity-60"
    >
      {children}
      {!disabled && <Icon name="arrow" className="h-4 w-4 transition group-hover:translate-x-1" />}
    </button>
  )
}

/* Back on the left, Skip on the right. In the panel they sit on its floor,
   so the panel keeps its shape; on the page they follow the answer. */
function Foot({ pin, children }) {
  return (
    <div className={`step-row flex items-center justify-between gap-4 ${pin ? "mt-auto pt-8" : "pt-6"}`} style={{ "--i": 3 }}>
      {children}
    </div>
  )
}

export default function Conversation({ page = false, heading, footer }) {
  const [step, setStep] = useState(0)
  const [shown, setShown] = useState(0)
  const [seen, setSeen] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [event, setEvent] = useState(null)
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [captcha, setCaptcha] = useState("")
  const [captchaDown, setCaptchaDown] = useState(false)
  // Bumped to throw the used check away and draw a fresh one.
  const [captchaRound, setCaptchaRound] = useState(0)
  const captchaFailed = useRef(() => setCaptchaDown(true)).current
  const [timing, setTiming] = useState(null)
  const [outcome, setOutcome] = useState("")
  const [botcheck, setBotcheck] = useState("")
  const [tried, setTried] = useState(false)
  const [status, setStatus] = useState("idle")
  const shownAt = useRef(0)
  const bot = useRef(false)
  const moved = useRef(false)
  const bodyRef = useRef(null)
  const headingRef = useRef(null)

  useEffect(() => {
    shownAt.current = Date.now()
  }, [])

  /* After every move but the first render: put focus on the new question, so
     a screen reader announces it, and bring the question back into view if
     the visitor had scrolled past it on a phone. */
  useEffect(() => {
    if (!moved.current) return
    const top = bodyRef.current?.getBoundingClientRect().top ?? 0
    if (top < 0) bodyRef.current.scrollIntoView({ block: "start" })
    headingRef.current?.focus({ preventScroll: true })
  }, [step])

  /* The photo starts changing at once; the question on screen leaves first,
     then the next one arrives. */
  function go(next) {
    moved.current = true
    setShown(next)
    setSeen((s) => Math.max(s, next))
    // Fetch the human check while the question before it is still leaving.
    if (next === 1) loadCaptcha().catch(() => {})
    setLeaving(true)
    setTimeout(() => {
      setStep(next)
      setLeaving(false)
    }, LEAVE_MS)
  }

  function pickEvent(option) {
    setEvent(option)
    setTimeout(() => go(1), ADVANCE_MS)
  }

  function pickTiming(option) {
    setTiming(option)
    setTimeout(() => go(3), ADVANCE_MS)
  }

  const nameOk = name.trim().length > 0
  const contactIssue = contactProblem(email, phone)
  const problem = !nameOk
    ? "Your name, so we know who to ask for."
    : contactIssue === "missing"
      ? "An email address or a phone number, so we can reach you."
      : contactIssue === "email"
        ? "That email address does not look right."
        : contactIssue === "phone"
          ? "That phone number looks too short."
          : !captcha && !captchaDown
            ? "Tick the box above, so we know you are a person."
            : null

  async function sendContact(e) {
    e.preventDefault()
    setTried(true)
    // No lead leaves this page without a solved check.
    if (problem || !captcha) return
    /* Bots: the hidden field is filled, or this came too fast. They carry on
       through the questions as a person would, but nothing is sent, nothing
       is counted, and they never reach /thank-you. */
    if (botcheck || Date.now() - shownAt.current < MIN_FILL_MS) {
      bot.current = true
      go(2)
      return
    }
    setStatus("loading")
    try {
      await sendLead({ name, email, phone, event: event?.label, captcha })
      countEnquiry()
      setStatus("idle")
      go(2)
    } catch (error) {
      console.error("Enquiry failed to send:", error)
      setStatus("error")
      // A check can be spent only once; a second try needs a new one.
      setCaptcha("")
      setCaptchaRound((n) => n + 1)
    }
  }

  async function finish(withOutcome) {
    const said = withOutcome ? outcome.trim() : ""
    if (bot.current) {
      go(4)
      return
    }
    if (timing || said) {
      setStatus("loading")
      const note = noteParts(event, timing).map(([text]) => text).join("") + (said ? ` People should walk out saying "${said}"` : "")
      try {
        await sendLeadDetails({ name, email, phone, event: event?.label, timing: timing?.label, outcome: said, note })
        countEnquiryDetails()
      } catch (error) {
        // The lead itself is already in; only the extra answers are lost.
        console.error("Enquiry details failed to send:", error)
      }
    }
    // A full page load, so every pixel sees a plain page view of the URL.
    window.location.assign(THANK_YOU_PATH)
  }

  const current = STEPS[step]
  const QTag = page ? "h2" : "h3"
  const motion = `${leaving ? "step-out" : "step-in"} mt-8 flex flex-1 flex-col`

  const body = (
    <>
      {current && (
        <p className="flex items-center gap-4 font-sans text-[11px] font-bold uppercase tracking-[0.2em]">
          <span className="sr-only">Question {step + 1} of 4.</span>
          <span aria-hidden="true" className="tabular-nums text-brass">
            0{step + 1}<span className="text-bone/35"> / 04</span>
          </span>
          <span aria-hidden="true" className="relative h-px flex-1 bg-bone/15">
            <span
              className="absolute inset-y-0 left-0 bg-brass transition-[width] duration-700 ease-out motion-reduce:transition-none"
              style={{ width: `${(step + 1) * 25}%` }}
            />
          </span>
          <span key={step} className="cheer whitespace-nowrap text-bone/75">{current.cheer}</span>
        </p>
      )}

      {step === 0 && (
        <div key="event" className={motion}>
          <Question as={QTag} big={page} id="q-event" headingRef={headingRef} text="What are you bringing people together for?" />
          <Options big={page} options={EVENTS} chosen={event} onPick={pickEvent} labelledBy="q-event" />
          <Foot pin={!page}>
            <span />
            <Skip onClick={() => go(1)} />
          </Foot>
        </div>
      )}

      {step === 1 && (
        <form key="contact" onSubmit={sendContact} noValidate className={motion}>
          <Question as={QTag} big={page} id="q-contact" headingRef={headingRef} text="Who should we reply to, and where?" />
          {status === "error" && (
            <p role="alert" className="mt-6 border-l-2 border-[#e8897f] pl-4 font-sans text-sm leading-relaxed text-[#e8897f]">
              That didn&rsquo;t send. Try again, or call {CONTACT_PHONE.display} or email{" "}
              <a href={`mailto:${ENQUIRY_EMAIL}`} className="underline underline-offset-2">{ENQUIRY_EMAIL}</a>.
            </p>
          )}
          <div className="mt-8 space-y-6">
            <Field
              label="Your name"
              order={0}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
              aria-invalid={tried && !nameOk}
            />
            {/* Two fields, never one: an address goes in the first, a number
                in the second. Side by side on the page's desktop layout,
                where there is the width; stacked everywhere else. */}
            <div className={`grid gap-6 ${page ? "lg:grid-cols-2 lg:gap-5" : ""}`}>
              <Field
                label="Email"
                order={1}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                inputMode="email"
                aria-invalid={tried && nameOk && (contactIssue === "missing" || contactIssue === "email")}
              />
              <Field
                label="Phone"
                order={1}
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
                inputMode="tel"
                aria-invalid={tried && nameOk && (contactIssue === "missing" || contactIssue === "phone")}
              />
            </div>
          </div>
          <p className="step-row mt-3 font-sans text-xs text-bone/50" style={{ "--i": 1 }}>Either one is enough.</p>
          <div className="step-row mt-6" style={{ "--i": 2 }}>
            {captchaDown ? (
              <p role="alert" className="border-l-2 border-[#e8897f] pl-4 font-sans text-sm leading-relaxed text-[#e8897f]">
                The human check did not load, so this cannot send. Refresh the page, or call{" "}
                <a href={`tel:${CONTACT_PHONE.tel}`} className="underline underline-offset-2">{CONTACT_PHONE.display}</a> or email{" "}
                <a href={`mailto:${ENQUIRY_EMAIL}`} className="underline underline-offset-2">{ENQUIRY_EMAIL}</a>.
              </p>
            ) : (
              <Captcha key={captchaRound} onToken={setCaptcha} onFail={captchaFailed} />
            )}
          </div>
          {tried && problem && (
            <p role="alert" className="mt-4 font-sans text-sm text-[#e8897f]">{problem}</p>
          )}
          {/* Honeypot. Hidden from people and screen readers; bots fill it. */}
          <input
            type="checkbox"
            name="botcheck"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            checked={Boolean(botcheck)}
            onChange={(e) => setBotcheck(e.target.checked ? "on" : "")}
            className="hidden"
          />
          <div className="step-row mt-6" style={{ "--i": 3 }}>
            <Pill type="submit" disabled={status === "loading" || captchaDown}>
              {status === "loading" ? "Sending…" : "Continue"}
            </Pill>
            <p className="mt-4 font-sans text-xs leading-relaxed text-bone/50">
              When you click Continue, we receive your name and contact details, so a person can reply even if you stop here.{" "}
              <a href="/privacy" className="text-bone/70 underline underline-offset-4 transition hover:text-bone">
                Privacy Policy
              </a>
            </p>
          </div>
          <Foot pin={!page}>
            <Back onClick={() => go(0)} />
            <span />
          </Foot>
        </form>
      )}

      {step === 2 && (
        <div key="timing" className={motion}>
          <Question as={QTag} big={page} id="q-timing" headingRef={headingRef} text="When are you thinking?" />
          <Options big={page} options={TIMINGS} chosen={timing} onPick={pickTiming} labelledBy="q-timing" />
          <Foot pin={!page}>
            <span />
            <Skip onClick={() => go(3)} />
          </Foot>
        </div>
      )}

      {step === 3 && (
        <form
          key="outcome"
          onSubmit={(e) => {
            e.preventDefault()
            finish(true)
          }}
          className={motion}
        >
          <Question as={QTag} big={page} id="q-outcome" headingRef={headingRef} text="What should people say when they walk out?" />
          <label className="step-row relative mt-8 block" style={{ "--i": 0 }}>
            <span className="sr-only">What should people say when they walk out?</span>
            <input
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              maxLength={200}
              placeholder="“I finally know my next move.”"
              className={`peer min-h-14 w-full border-b border-bone/25 bg-transparent font-serif italic text-brass placeholder-bone/35 outline-none focus-visible:outline-none! ${page ? "text-[1.35rem] xl:text-[1.45rem]" : "text-xl @3xl:text-2xl"}`}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-px origin-left scale-x-0 bg-brass transition-transform duration-500 ease-out peer-focus:scale-x-100"
            />
          </label>
          <div className="step-row mt-8" style={{ "--i": 1 }}>
            <Pill type="submit" disabled={status === "loading"}>
              {status === "loading" ? "Sending…" : "Finish"}
            </Pill>
          </div>
          <Foot pin={!page}>
            <Back onClick={() => go(2)} />
            <Skip onClick={() => finish(false)} label={status === "loading" ? "Sending…" : "Skip and finish"} />
          </Foot>
        </form>
      )}

      {/* Only a bot sees this: people go on to /thank-you. */}
      {step === 4 && (
        <div role="status" className="step-in flex flex-1 flex-col justify-center">
          <QTag ref={headingRef} tabIndex={-1} className="font-serif text-4xl font-medium outline-none focus-visible:outline-none! sm:text-5xl">
            Huzzah. We&rsquo;ve got it.
          </QTag>
          <p className="mt-4 font-sans text-base text-bone/65">A director will be in touch within 48 hours.</p>
        </div>
      )}
    </>
  )

  /* /get-a-quote: the photograph is half the screen, edge to edge, with the
     page's one line set over the foot of it; the conversation is the other
     half, straight on the page. On a phone the photograph is the top of the
     page and the conversation follows it. Each half's outer padding lines
     its content up with the 72rem container the rest of the site uses. */
  if (page) {
    const [lead, accent] = heading
    const leadWords = lead.split(" ").length
    return (
      <section
        aria-label="Start a conversation"
        className="conversation relative bg-onyx text-bone lg:grid lg:min-h-[calc(100svh-4.5rem)] lg:grid-cols-2"
      >
        <div className="relative flex h-[40svh] min-h-[19rem] flex-col justify-end overflow-hidden lg:h-auto lg:min-h-0">
          <Photos shown={shown} seen={seen} sizes="(min-width: 1024px) 50vw, 100vw" />
          {/* the foot darkens for the line of type; on desktop the inner edge melts into the other half */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-onyx via-onyx/55 via-40% to-onyx/10" aria-hidden="true" />
          <div className="pointer-events-none absolute inset-0 hidden bg-gradient-to-r from-transparent from-70% to-onyx lg:block" aria-hidden="true" />
          <h1
            aria-label={`${lead} ${accent}`}
            className="relative px-5 pb-7 font-serif text-[2.7rem] font-semibold leading-[1.02] text-bone sm:px-6 sm:text-6xl lg:pb-16 lg:pl-[max(1.5rem,calc(50vw-34.5rem))] lg:pr-14 xl:text-[4.5rem]"
          >
            <span aria-hidden="true">
              <Words text={lead} />
              <Words text={accent} from={leadWords} className="text-brass" />
            </span>
          </h1>
        </div>

        <div className="flex flex-col px-5 pb-8 pt-9 sm:px-6 lg:pb-9 lg:pl-16 lg:pr-[max(1.5rem,calc(50vw-34.5rem))] lg:pt-20 xl:pl-20">
          {/* Top aligned, so the count and the question start at the same
              height on every step however long the answer below them is. */}
          <div ref={bodyRef} className="flex flex-1 scroll-mt-28 flex-col">
            {body}
          </div>
          {footer && <p className="mt-10 border-t border-bone/10 pt-5 font-sans text-xs text-bone/50">{footer}</p>}
        </div>
      </section>
    )
  }

  return (
    <section
      aria-label="Start a conversation"
      className="conversation @container relative overflow-hidden border border-bone/15 bg-[#101615] text-bone shadow-[0_30px_90px_rgba(0,0,0,0.55)]"
    >
      <div className="@3xl:grid @3xl:min-h-[36rem] @3xl:grid-cols-2">
        {/* a full 16:9 above the question, or the whole left half beside it */}
        <div className="relative aspect-[16/9] overflow-hidden @3xl:aspect-auto" aria-hidden="true">
          <Photos shown={shown} seen={seen} sizes="(min-width: 1024px) 450px, 100vw" />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent from-55% to-[#101615] @3xl:bg-gradient-to-r @3xl:from-60%" />
        </div>
        <div ref={bodyRef} className="relative flex min-h-[27rem] scroll-mt-24 flex-col px-6 pb-4 pt-6 @3xl:px-10 @3xl:pb-6 @3xl:pt-10">
          {body}
        </div>
      </div>
    </section>
  )
}

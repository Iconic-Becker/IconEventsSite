import { useEffect, useState } from "react"

const STATUSES = [
  ["done", "Done"],
  ["in progress", "In progress"],
  ["blocked", "Blocked"],
  ["not started", "Not started"],
]

function longDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return ""
  const [year, month, day] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day, 12))
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date)
}

function Shell({ children }) {
  return (
    <div className="min-h-screen bg-bone text-onyx">
      <header className="bg-tidepool">
        <div className="mx-auto flex max-w-lg items-center px-5 py-4">
          <img src="/logos/IE_logo_white.png" alt="Iconic Events" className="h-8 w-auto" />
        </div>
      </header>
      <main className="mx-auto w-full max-w-lg px-5 pb-16 pt-8">{children}</main>
    </div>
  )
}

function FieldLabel({ children, hint }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-3 font-sans text-[11px] font-bold uppercase tracking-[0.14em] text-brass">
      {children}
      {hint && <span className="normal-case tracking-normal text-onyx/45">{hint}</span>}
    </span>
  )
}

const fieldClass =
  "mt-2 min-h-12 w-full min-w-0 border border-onyx/25 bg-transparent px-4 font-sans text-base text-onyx outline-none transition focus:border-tidepool"

export default function Eod() {
  const [phase, setPhase] = useState("loading")
  const [error, setError] = useState("")
  const [name, setName] = useState("")
  const [zone, setZone] = useState("")
  const [date, setDate] = useState("")
  const [items, setItems] = useState([])
  const [workedOn, setWorkedOn] = useState("")
  const [tomorrow, setTomorrow] = useState("")
  const [energy, setEnergy] = useState(null)
  const [need, setNeed] = useState("")
  const [sending, setSending] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const previousTitle = document.title
    document.title = "End of day | Iconic Events"
    let robots = document.querySelector('meta[name="robots"]')
    const created = !robots
    if (!robots) {
      robots = document.createElement("meta")
      robots.setAttribute("name", "robots")
      document.head.appendChild(robots)
    }
    const previousRobots = robots.getAttribute("content")
    robots.setAttribute("content", "noindex, nofollow")
    return () => {
      document.title = previousTitle
      if (created) robots.remove()
      else if (previousRobots) robots.setAttribute("content", previousRobots)
    }
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const person = (params.get("p") || "").trim()
    const token = params.get("k") || ""
    if (!person || !token) {
      setPhase("invalid")
      return undefined
    }
    let cancelled = false
    setPhase("loading")
    setError("")
    ;(async () => {
      try {
        const res = await fetch(`/api/eod/items?${new URLSearchParams({ p: person, k: token })}`, {
          headers: { accept: "application/json" },
        })
        const data = await res.json().catch(() => ({}))
        if (cancelled) return
        if (res.status === 401 || res.status === 429) {
          setPhase(res.status === 401 ? "invalid" : "error")
          setError(data.error || "")
          return
        }
        if (!res.ok) {
          setError(data.error || "We could not load your items. Try again in a minute.")
          setPhase("error")
          return
        }
        setName(data.name || "")
        setZone(data.zone || "")
        setDate(data.today || "")
        setItems((data.items || []).map((item) => ({ ...item, note: "" })))
        setPhase("ready")
      } catch {
        if (!cancelled) {
          setError("We could not load your items. Check your connection and try again.")
          setPhase("error")
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [attempt])

  function setItem(index, patch) {
    setItems((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)))
  }

  async function onSubmit(event) {
    event.preventDefault()
    if (sending) return
    if (!tomorrow.trim()) {
      setError("Add your top priority for tomorrow.")
      return
    }
    if (!energy) {
      setError("Pick an energy from 1 to 5.")
      return
    }
    setSending(true)
    setError("")
    const params = new URLSearchParams(window.location.search)
    try {
      const res = await fetch("/api/eod", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          p: (params.get("p") || "").trim(),
          k: params.get("k") || "",
          date,
          items: items.map(({ item, event: itemEvent, status, note }) => ({
            item,
            event: itemEvent,
            status,
            note,
          })),
          workedOn,
          tomorrow,
          energy,
          need,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 401) {
        setPhase("invalid")
        return
      }
      if (!res.ok) {
        setError(data.error || "We could not save that. Try again in a minute.")
        return
      }
      if (data.name) setName(data.name)
      setPhase("success")
    } catch {
      setError("We could not save that. Check your connection and try again.")
    } finally {
      setSending(false)
    }
  }

  if (phase === "invalid") {
    return (
      <Shell>
        <h1 className="max-w-[18ch] font-serif text-4xl font-semibold leading-tight text-onyx">
          This link is not valid. Ask Sciel for your personal link.
        </h1>
      </Shell>
    )
  }

  if (phase === "loading") {
    return (
      <Shell>
        <p className="font-serif text-3xl font-semibold text-onyx">Opening your check-in.</p>
      </Shell>
    )
  }

  if (phase === "error") {
    return (
      <Shell>
        <h1 className="font-serif text-4xl font-semibold leading-tight text-onyx">We could not open your check-in.</h1>
        <p className="mt-4 font-sans text-base leading-relaxed text-onyx/70">{error}</p>
        <button
          type="button"
          onClick={() => setAttempt((value) => value + 1)}
          className="mt-8 min-h-12 bg-tidepool px-6 font-sans text-sm font-bold uppercase tracking-[0.16em] text-bone"
        >
          Try again
        </button>
      </Shell>
    )
  }

  if (phase === "success") {
    return (
      <Shell>
        <p className="font-sans text-xs font-bold uppercase tracking-[0.22em] text-tidepool">End of day</p>
        <h1 className="mt-3 max-w-[16ch] font-serif text-4xl font-semibold leading-tight text-onyx">
          Thanks, {name}. You&rsquo;re done for today.
        </h1>
        <p className="mt-4 font-sans text-base leading-relaxed text-onyx/70">
          If something else comes up, send it again. Today&rsquo;s entry will update.
        </p>
        <button
          type="button"
          onClick={() => setPhase("ready")}
          className="mt-8 font-sans text-sm font-bold uppercase tracking-[0.14em] text-tidepool underline decoration-brass underline-offset-4"
        >
          Edit today&rsquo;s check-in
        </button>
      </Shell>
    )
  }

  return (
    <Shell>
      <p className="font-sans text-xs font-bold uppercase tracking-[0.22em] text-tidepool">End of day</p>
      <h1 className="mt-3 font-serif text-[2.35rem] font-semibold leading-[0.98] text-onyx sm:text-5xl">
        Hi {name}. Quick end of day.
      </h1>
      {date && <p className="mt-3 font-serif text-2xl text-onyx/80">{longDate(date)}</p>}

      <form onSubmit={onSubmit} noValidate autoComplete="off" className="mt-8">
        <label className="block">
          <FieldLabel>Date</FieldLabel>
          <input
            type="date"
            name="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className={fieldClass}
          />
        </label>
        {zone && (
          <p className="mt-2 font-sans text-sm leading-relaxed text-onyx/60">
            Set to {zone}. Change it if this is a late entry.
          </p>
        )}

        <section className="mt-10">
          <h2 className="font-serif text-3xl font-semibold text-onyx">Your SU items this week</h2>
          {items.length === 0 ? (
            <p className="mt-4 bg-tidepool-tint px-4 py-5 font-sans text-base text-onyx">No open SU items this week.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {items.map((item, index) => (
                <li key={`${item.event}-${item.item}-${index}`} className="bg-tidepool-tint px-4 py-4">
                  {item.event && (
                    <p className="font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-tidepool/70">
                      {item.event}
                    </p>
                  )}
                  <p className="mt-2 break-words font-serif text-2xl font-semibold leading-snug text-onyx">
                    <span className="whitespace-nowrap">{item.item}</span>
                    <span className="text-tidepool/40"> · </span>
                    {item.text}
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-2" role="group" aria-label={`Status for ${item.item}`}>
                    {STATUSES.map(([value, label]) => {
                      const selected = item.status === value
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setItem(index, { status: value })}
                          className={`min-h-11 px-2 font-sans text-sm leading-tight ${selected ? "bg-tidepool text-bone" : "border border-onyx/20 bg-bone text-onyx"}`}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                  <label className="mt-3 block">
                    <span className="sr-only">Note for {item.item}</span>
                    <input
                      type="text"
                      value={item.note}
                      onChange={(event) => setItem(index, { note: event.target.value })}
                      placeholder="Optional note"
                      className="min-h-11 w-full min-w-0 border border-onyx/15 bg-bone px-3 font-sans text-base text-onyx outline-none placeholder:text-onyx/40 focus:border-tidepool"
                    />
                  </label>
                </li>
              ))}
            </ul>
          )}
        </section>

        <label className="mt-10 block">
          <FieldLabel hint="Optional">What else did you work on today?</FieldLabel>
          <textarea
            name="workedOn"
            rows={4}
            value={workedOn}
            onChange={(event) => setWorkedOn(event.target.value)}
            className={`${fieldClass} min-h-28 py-3`}
          />
        </label>

        <label className="mt-8 block">
          <FieldLabel hint="Required">Top priority tomorrow</FieldLabel>
          <input
            type="text"
            name="tomorrow"
            required
            value={tomorrow}
            onChange={(event) => setTomorrow(event.target.value)}
            className={fieldClass}
          />
        </label>

        <fieldset className="mt-8">
          <legend>
            <FieldLabel hint="Required">Energy today</FieldLabel>
          </legend>
          <p className="mt-2 font-sans text-sm text-onyx/60">1 is drained. 5 is great.</p>
          <div className="mt-3 grid grid-cols-5 gap-2" role="group" aria-label="Energy today">
            {[1, 2, 3, 4, 5].map((value) => {
              const selected = energy === value
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setEnergy(value)}
                  className={`min-h-12 font-sans text-lg ${selected ? "bg-tidepool text-bone" : "border border-onyx/25 bg-transparent text-onyx"}`}
                >
                  {value}
                </button>
              )
            })}
          </div>
        </fieldset>

        <label className="mt-8 block">
          <FieldLabel hint="Optional">Anything you need from Icon?</FieldLabel>
          <input
            type="text"
            name="need"
            value={need}
            onChange={(event) => setNeed(event.target.value)}
            className={fieldClass}
          />
        </label>

        {error && (
          <p role="alert" className="mt-6 font-sans text-sm leading-relaxed text-[#a3271f]">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={sending}
          className="mt-8 min-h-12 w-full bg-tidepool px-4 font-sans text-sm font-bold uppercase tracking-[0.16em] text-bone disabled:opacity-60"
        >
          {sending ? "Sending" : "Submit"}
        </button>
      </form>
    </Shell>
  )
}

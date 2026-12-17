import { NUMBERS } from "../content.js"

// The numbers bar, straight after About Us: three figures and nothing else.
// Dark against About's bone, so the two read as a pair.
export default function Numbers() {
  return (
    <section aria-label="Iconic Events in numbers" className="border-b border-bone/10 bg-onyx py-10 sm:py-14">
      <dl className="mx-auto grid max-w-6xl grid-cols-1 gap-y-8 px-5 sm:grid-cols-3 sm:gap-0 sm:px-6">
        {NUMBERS.map(({ value, label }, i) => (
          <div key={label} className={`flex flex-col ${i > 0 ? "sm:border-l sm:border-brass/25 sm:pl-8" : ""}`}>
            <dt className="mt-2 font-sans text-[11px] uppercase leading-snug tracking-[0.14em] text-bone/55">{label}</dt>
            <dd className="order-first font-serif text-4xl font-semibold leading-none text-brass sm:text-6xl">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/* Daily hello for the check-in.
 *
 * One line per person per calendar day, in that person's timezone (the same
 * `today` the form already uses). A refresh keeps it. The next day, and a
 * different person, land somewhere else in the pool.
 *
 * {name} is the first name from the personal link. No em dashes. */

export const GREETINGS = [
  "Hello {name}, you look wonderful today.",
  "I hope your day was filled with rainbows. If not, it is probably Madan's fault.",
  "{name}, you made it. That already counts.",
  "Hey {name}. The inbox can wait.",
  "{name}, gold star. You showed up.",
  "Hello {name}. Today you are the calm one.",
  "{name}, the day is done and you are still standing.",
  "Hi {name}. Nothing is on fire. Probably.",
  "{name}, you handled today like someone with a plan.",
  "Good evening, {name}. The group chat can miss you.",
  "{name}, this is your official pat on the back.",
  "Hey {name}. Madan says hi. I did not ask him to.",
  "{name}, you are off duty the moment you hit submit.",
  "Hello {name}. Your future self says thank you.",
  "{name}, that was a day. You can put it down now.",
  "Hi {name}. The hard part was opening this.",
  "{name}, if today had a score, you would be winning.",
  "Hello {name}. The spreadsheet believes in you.",
  "{name}, take the win. You closed the day.",
  "Hey {name}. Tomorrow's coffee is already proud of you.",
  "{name}, you are allowed to be done.",
  "Hello {name}. Madan is not in charge of your evening.",
  "{name}, nice work staying kind out there.",
  "Hi {name}. The venue will still be there tomorrow.",
  "{name}, you brought the good energy. I checked.",
  "Hello {name}. The day was long. You outlasted it.",
  "{name}, log it and go find a snack.",
  "Hey {name}. This is the friendly part of the spreadsheet.",
  "{name}, you look like someone who answered the emails.",
  "Hello {name}. Rainbows were requested. Madan is looking into it.",
  "{name}, the team is glad you were in it today.",
  "Hi {name}. Put the day on the shelf. It will keep.",
  "{name}, thank you for being the steady one.",
  "Hello {name}. Nothing else needs you for ten whole minutes.",
  "{name}, consider the laptop closed in spirit.",
  "Hey {name}. Today you were the grown-up in the room.",
  "{name}, that morning smile was a public service.",
  "Hello {name}. If the day wobbled, you did not.",
  "{name}, file the day and keep the evening.",
  "Hi {name}. You are done being useful. Enjoy it.",
  "{name}, Madan took the blame for the weather. You are welcome.",
  "Hello {name}. Soft landing. You earned it.",
  "{name}, the checklist is quietly proud of you.",
  "Hey {name}. Tomorrow can start without you for a bit.",
  "{name}, you showed up. That is the whole trick.",
  "Hello {name}. I saved you a good chair in my imagination.",
  "{name}, today is filed under handled.",
  "Hi {name}. Go be a person, not a task list.",
]

export function hashDay(value) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function greetingIndex(name, isoDate) {
  const who = String(name || "").trim()
  const day = String(isoDate || "")
  if (!who || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return -1
  return hashDay(`${day}|${who.toLowerCase()}`) % GREETINGS.length
}

export function greetingFor(name, isoDate) {
  const index = greetingIndex(name, isoDate)
  if (index < 0) return ""
  const who = String(name || "").trim()
  return GREETINGS[index].replaceAll("{name}", who)
}

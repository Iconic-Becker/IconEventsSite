import { useEffect } from "react"
import SiteFooter from "./SiteFooter.jsx"
import SiteHeader from "./SiteHeader.jsx"
import Conversation from "./Conversation.jsx"
import { CONTACT_EMAIL } from "../lib/contact.js"

/* /get-a-quote: the page is the form. One line, "Tell us about the room you
   want to build", set over the photograph, and the conversation beside it.
   No pitch, no list of what happens next, no box (Iconic, Dec 2026). The
   brass tab under the nav and every "Start a conversation" button land here.
   /contact is the short page for everything else.

   It is the same Conversation the homepage closes on, in its page layout, so
   there is one form, one validation path and one submit. */

const TITLE = "Get a Quote | Iconic Events"
const DESCRIPTION =
  "Tell Iconic Events about the room you want to build. Event production, stage design and experience architecture for live in person events."

export default function QuotePage() {
  useEffect(() => {
    document.title = TITLE
    const meta = document.querySelector('meta[name="description"]')
    if (meta) meta.setAttribute("content", DESCRIPTION)
  }, [])

  return (
    <main className="min-h-screen bg-onyx text-bone">
      <SiteHeader />
      <Conversation
        page
        heading={["Tell us about the room", "you want to build."]}
        footer={
          <>
            Rather write to us directly?{" "}
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="font-bold text-brass underline underline-offset-4 transition hover:text-bone"
            >
              {CONTACT_EMAIL}
            </a>
          </>
        }
      />
      <SiteFooter />
    </main>
  )
}

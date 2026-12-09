# End of day check-in

Private page at `/eod`. It is not in the nav, not in the sitemap, marked noindex, and disallowed in `robots.txt` (along with `/api/`). A refresh resolves because the page is prerendered with the rest of the site.

Merging to `main` deploys the site on Railway. Review the pull request before it merges. The page is unlisted, so it can sit on production once the variables below are set, and it can be tried with one test token first.

The link is personal: `/eod?p=<name>&k=<token>`. A missing or wrong token shows "This link is not valid. Ask Sciel for your personal link." and no items.

## Railway variables

Set these on `iconic-events-lander` > `IconEventsSite` > Variables. Put the private key in as a secret. Do not paste it into Slack or chat.

| Variable | What it is |
|---|---|
| `GOOGLE_SA_EMAIL` | Service account email, like `something@project.iam.gserviceaccount.com`. |
| `GOOGLE_SA_KEY` | The service account private key (PEM). Real line breaks or the two characters `\n` both work. Pasting the whole JSON key works too. |
| `EOD_SHEET_ID` | The spreadsheet id from the EOD Log URL, the long id between `/d/` and `/edit`. |
| `EOD_TOKENS` | JSON object. Each key is a lowercase name, each value is that person's secret. |

`EOD_TOKENS` shape, one entry per person. Generate each secret with `openssl rand -hex 24` so it is safe inside a URL:

```json
{"joanne":"...","hannah":"...","chrissy":"...","juan":"...","dale":"..."}
```

Joanne's link is `https://www.iconic.events/eod?p=joanne&k=THEIR_TOKEN`. The name in the link is locked to that token. Rotating a link means changing that one value.

Dale's date defaults to Korea time. Everyone else defaults to Colombia time (COT). The name has to match the Person column on the Open Items tab. A shared cell such as "Hannah and Chrissy" shows for both of them.

Do not set `EOD_MOCK` on Railway. The server ignores it when `RAILWAY_ENVIRONMENT` is set, which Railway sets for you.

## Google setup (once)

1. In Google Cloud, any project in the Iconic Workspace, enable the Google Sheets API.
2. Create a service account and a JSON key.
3. Open the Iconic Events EOD Log spreadsheet. Share it with the service account email as Editor.
4. The `EOD` tab is the existing log. Row 1 stays: Date, Name, Worked on today, SU items moved, Top priority tomorrow, Energy (1-5), Reply time (COT).
5. Add an `Open Items` tab. Row 1: Week, Person, Event, Item, Text, Status. Sciel rebuilds this tab from the weekly SU list. The form only reads it. Done rows are hidden. Status can be `done`, `in progress`, `blocked`, or `not started`.
6. You do not have to create `Form Responses`. The server adds that tab the first time someone submits.

## What a submission writes

Nothing is stored on Railway. The server talks to Sheets with the service account (a JWT signed in Node, no extra packages).

`EOD` gets one row per person per day, in the same seven columns as today, so the Weekly tab keeps working.

- Date is the date they picked, as text `YYYY-MM-DD`. It defaults to their local day and can be changed for a late entry (up to 60 days back, or tomorrow).
- SU items moved lists only items they changed or noted, for example `M166 2 done; M181 3 blocked (waiting on the invoice)`. If nothing moved, the cell is `None tagged`.
- Worked on today is those notes plus the optional "what else" text.
- Energy is a number from 1 to 5.
- Reply time (COT) is when they submitted, `YYYY-MM-DD HH:mm` in Colombia time.
- Text is written as literal text (`valueInputOption` RAW), so Sheets does not reinterpret dates.
- Em dashes in what they typed are replaced before anything is written.

Sending again for the same date updates that day's EOD row. The server only updates a row it wrote itself, which it finds from Date + Name plus the row number stored on `Form Responses`. A row someone typed by hand, or a DM that Sciel logged, is left as it is.

`Form Responses` keeps every submit, including resubmits:

Submitted (COT), Date, Name, SU updates, SU updates (JSON), Worked on today, Top priority tomorrow, Energy, Need from Icon, Resubmission, EOD row.

The JSON column is the list Sciel can parse, for example `[{"item":"M166 2","from":"not started","status":"done","note":""}]`. "Worked on today" on this tab is the free text answer only. Resubmission is `yes` or `no`.

Open Items are cached for about 60 seconds. Each token can save 10 check-ins an hour. A wrong token is refused, and repeated guesses from one address are slowed down. The body limit is 32KB.

## Check it on a laptop

```bash
npm install
npm test
npm run build
EOD_MOCK=1 npm start
```

Then open `http://localhost:3000/eod?p=joanne&k=dev` (or `p=dale`). Mock mode keeps rows in memory, invents a few sample items, and does not call Google. It resets when the process stops.

`npm run dev` is the Vite site only. The API is served by `node server.js`, which is what Railway runs.

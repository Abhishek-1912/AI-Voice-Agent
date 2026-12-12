# Vaani (temporary name): what we are building

Date: 12 December 2026. Status: **draft, waiting for approval.**

**In one line:** a product where any business can make an AI that talks to its customers on the phone,
in Telugu, Hindi or English. Like outpero.com and enablecalls.com.

"Version 1" means **the first release**: the smallest product we can sell.

## Two parts

1. **Marketing website.** Anyone can open it. It explains the product and brings us customers.
2. **The app.** A business logs in and uses it.

## Version 1: we build this now

### Marketing website

| Page or section | What it shows |
|-----------------|---------------|
| Home | What the product does, with a "Start" or "Book a demo" button |
| How it works | 3 steps: describe the job, test it, go live |
| Who it is for | Clinics, schools, real estate, shops and others |
| Languages | Telugu, Hindi, English |
| Pricing | Price per minute and phone number fee |
| Demo form | Name, business and phone number; we get the request |
| Legal pages | Terms, privacy, refund, contact |

The website must only promise things the product really does.

### The app

1. **Login.** Each business sees only its own data.
2. **Make an AI caller.** Write what it should say and ask. Pick language and voice. Start from a ready
   example if wanted.
3. **Test it** by talking to it in the browser.
4. **Real phone calls**, both outgoing and incoming.
5. **Add customers** one by one, from an Excel/CSV file, or automatically from a website form.
6. **Call many customers** from a list, only in allowed hours.
7. **See every call:** recording, what was said, short summary.
8. **Pay for minutes** online. Calls stop when the balance is zero.
9. **Dashboard:** how many calls, how many answered, what happened.

## Later (not in version 1)

WhatsApp messages, calendar booking, connecting to other business software (CRM), passing a live call to
a staff member, a mobile app, reseller accounts, more languages.

## Order of work

1. **Voice test:** talk to the AI in the browser. If Telugu does not sound good, fix this first.
2. **Login and AI caller setup.**
3. **Real phone calls, call history and counting minutes.**
4. **Customer lists and calling many.**
5. **Marketing website**, then try it with 2 or 3 paying businesses (bank transfer at first).
6. **Online payment and dashboard**, then anyone can sign up.

## What you already have

Read from the code on 12 December 2026; not run.

- A marketing home page with product, real estate, languages, pricing, trust and demo sections.
  It needs changing from real estate to all businesses. It has no legal pages.
- App screens for dashboard, leads, calls, AI caller, campaigns and billing.
- Leads and calls are saved in a database.
- Missing: login, separate data for each business, and the whole voice part.

## Money

- **Our price (proposed):** ₹5 per minute, plus a phone number fee and GST.
- **Our cost (a guess until tested):** ₹2 to ₹3.30 per minute.

## Safety rules

- Call only people who agreed to be called. Stop if they ask.
- The AI says it is an AI and that the call is recorded.
- Never tell a caller something is booked unless it really is.
- No calls to real customers until a lawyer and the phone company confirm the government (TRAI) rules.
- Recordings are deleted after 90 days (proposed).

## Technical choices (for the builder)

- Two folders: `frontend/` (the existing Next.js website and app) and `backend/` (our server code).
- PostgreSQL database, `better-auth` for login. The few database files already in `frontend/` move to
  `backend/` when we build the backend API.
- Voice: our own separate Python service in `backend/` using the open-source tool Pipecat (to be checked in step 1).
  We chose this over renting a ready platform (faster, but less profit and not ours) and over building
  speech AI ourselves (too costly).
- Speech and AI model: Sarvam. Phone line: Plivo, Vobiz or VoiceLink, chosen before step 3.
- Every record carries the business's id, proved by a test that one business cannot read another's.
- Secret keys stay in a local settings file and are never committed.

## Needed from you

- Before step 1: a Sarvam account and key.
- Before step 3: a registered business and a phone provider account.

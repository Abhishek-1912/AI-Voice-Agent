# Deleting a business or an account

## Business

Only an **owner** can ask, on Business info, by typing the exact business name. The server checks the role and the
name; hiding the form is not what protects it. Admins and members cannot.

| When | What happens |
|---|---|
| Immediately | Marked as waiting. Nobody can open or change it, and no call can start. Running calls are ended. The lead webhook gets a new key and stops answering. Open invitations are deleted. People with no other business are signed out. Owners get an email. |
| For 30 days | Nothing is removed. An owner can restore it on the Account page (`/account`). Everything returns except invitations and the old webhook link. The 90-day removal of old recordings and transcripts continues as usual. |
| After 30 days | The next maintenance run starts permanent deletion. From then on it cannot be cancelled. |
| Permanent deletion | 1. In one database transaction: recordings are queued, minute records are copied to `billing_records`, and the business row is deleted, which removes contacts, calls and transcripts, appointments, AI callers, business details, memberships, invitations and usage rows. 2. The voice service removes each recording and any unsent call report. 3. When none are left, the deletion is marked complete. |

**The job** (`purgeDueBusinesses`) runs when the voice service asks for maintenance: every hour, or every minute
while that fails. It needs no browser. It can run any number of times: rows are removed once, under a lock, and
recordings that could not be removed stay queued and are tried again. `business_deletions` shows `started_at`,
`completed_at`, `attempts`, `last_error` and how many rows were removed.

**Kept afterwards**

| Table | Contents |
|---|---|
| `billing_records` | deletion number, old business number, call start time, seconds |
| `business_deletions` | numbers, the requesting user's internal id, dates, counts |

No names, numbers, emails or words from calls. No page of the app reads these tables: only someone with database
access can.

## Account

On the Account page, with the password. It is **immediate** and has no recovery period.

* Refused while the person is the only owner of any business, including one waiting to be deleted. They add
  another owner on Team, or delete the business and wait for it to finish.
* Removes the user, password, sessions, memberships, invitations to their email, pending verification links and
  demo enquiries with their email. Records `account_deletions` (internal id and date).
* Keeps one thing: a SHA-256 hash of the email in `welcome_grants` if the free joining credit was given, so that
  signing up again does not give it again. It is not the address, but someone with database access who already
  knows an address can check whether it was used. Say so in the privacy notice.
* Businesses they shared keep their data. Contact names or "lead owner" text typed into a business stay with it.

The database itself refuses any change that would leave a business without an owner, including a manual one.

## Not covered

* Database backups, server logs, and copies held by Sarvam and the email provider.
* Demo enquiries made with a different email.
* The app has no campaigns, API keys, knowledge documents or integrations beyond the lead webhook. When they are
  added, they must be blocked in the same places and removed by this job.
* With object storage, the voice service's delete removes the stored copy; the job waits until that succeeds. A
  bucket with versioning would keep old versions: leave it off, or add a rule that removes them.
* Backups keep what was deleted until they age out (`BACKUP_KEEP_DAYS`, 14 days). Say so in the privacy notice,
  and after restoring a backup, delete again what had been deleted since it was made.
* Jobs and call events go with the call. Redis holds unsent call reports until they are delivered.

## Decisions still needed

* How long `billing_records` and the deletion records must be kept (ask your accountant). Nothing removes them.
* How long database backups are kept, and that a restored backup must have later deletions applied again.
* A contact address for data requests, shown on the privacy page.
* A lawyer's review of this against the DPDP Act and the telecom rules.

# Architecture

```mermaid
flowchart LR
  B[Browser] -- HTTPS --> W[Website: Next.js<br/>pages, permissions, limits, job runner]
  B <-- "WebRTC audio, direct or through TURN" --> V
  B -. short-lived link .-> S[(Private S3 storage<br/>recordings)]
  W --> P[(PostgreSQL<br/>calls, events, jobs, minutes)]
  W -- shared secret --> V[Voice services, one or more<br/>FastAPI + Pipecat]
  V -- reports --> W
  V <--> R[(Redis<br/>lines, owners, heartbeats, totals)]
  V --> S
  V --> A[Sarvam: speech, model, voice]
  T[TURN server] --- B
  T --- V
  M[Monitor] -.-> W
  M -.-> V
  M -- alerts --> O[Email / chat]
  K[Backups] -.-> P
  K -.-> R
```

## A call

1. The browser asks the website for the relay addresses, then sends its offer.
2. The website checks permission and the business's daily limits, records the call (`CREATED`) and passes it on.
3. A voice service picks the least busy one, takes a line in Redis (business, total and per-service limits in one
   step) and connects the audio. The call is `RINGING`, then `ACTIVE`.
4. Every few seconds it writes a small journal file and the audio so far to disk, and publishes a copy to Redis.
5. When the call ends it reports to the website, which in one transaction stores the call, the minutes and a job.
6. The job books the appointment, asks for the summary and notes the lead. It is retried if it fails.
7. The recording is uploaded to storage.

A phone call differs only in how the audio travels: Plivo asks the website, which records the call as above and
answers with a one-time WebSocket address on the voice service. See `PLIVO.md`.

## When something fails

| Failure | What happens |
|---|---|
| Browser closes or vanishes | The voice service ends the call and reports it |
| Website down | Reports are kept and sent again; jobs wait in the database |
| Voice service restarts | Its unfinished calls are reported as failed, with the time used |
| Voice service dies | Another one notices within about 20 seconds and reports them; recordings still on its disk wait for it |
| Speech provider refuses | A call in which the AI never spoke is saved as failed |
| Redis restarts or is down | Running calls continue; no new calls until it is back; lines are rebuilt by the running calls |
| Summary provider down | The job retries, then gives up; `jobs:retry` runs it again |
| Storage down | Recordings stay on disk and are uploaded later; deletions are asked again |

## Replaceable parts

Speech to text, the model and text to speech are adapters in `backend/providers/`, chosen by settings. An own
speech model is another adapter; the call handling, limits and storage do not change.

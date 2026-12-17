# Incoming phone calls through Plivo

Someone rings a business's number, Plivo asks the website what to do, and the audio goes to the voice service over a
WebSocket. The same AI employee, notice, limits, wallet charge, transcript and recording as a browser call.
Only incoming calls: nothing here can start a call.

Tested with a scripted Plivo only. No real Plivo call has been made yet.

## What must be public

| Address | Served by |
|---|---|
| `https://<website>/api/telephony/plivo/answer` | the website |
| `wss://<voice>/plivo/stream/…` | the voice service |

Forward **only** `/plivo/stream/` to the voice service; its `/live/…` paths stay private. With Nginx:

    location /plivo/stream/ {
        proxy_pass http://172.17.0.1:8766;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 700s;
    }

One voice service takes the phone calls: the address handed out is only known to the service that handed it out.

## Settings

| Name | Where | Value |
|---|---|---|
| `PLIVO_AUTH_TOKEN` | website and voice service | the Auth Token from the Plivo console |
| `PLIVO_STREAM_URL` | voice service | `wss://<voice>/plivo/stream` |
| `BETTER_AUTH_URL` | website | the public website address, exactly as given to Plivo |

Keep the token in the `.env` files. Never commit it or paste it into a chat.

## In the Plivo console

1. Create the account in the **India data region**. This cannot be changed later, and other regions cannot rent
   Indian numbers.
2. Complete KYC. Numbers can be rented only once it shows Approved.
3. Rent a number (Phone Numbers).
4. Voice → Applications → new application:
   - **Answer URL:** `https://<website>/api/telephony/plivo/answer`, method **POST**.
   - No query text in the address, and no Hangup URL needed.
5. Attach the number to that application.
6. If you use a subaccount, use the subaccount's Auth Token.

## In the app

1. The business asks for a number on **Phone numbers**; the owner gives it the Plivo number on the owner page.
2. The business chooses which AI employee answers phone calls, and publishes it.
3. The wallet needs a balance.

Then ring the number from your own phone.

## Before customers

- Ask Plivo where call audio must be processed for Audio Streaming on Indian numbers. Their documents do not say.
- A lawyer must confirm the TRAI rules.
- Plivo charges for the number and the minutes, apart from what the app charges the business.

## Sources

[Signature validation](https://www.plivo.com/docs/voice/concepts/signature-validation),
[Stream XML](https://www.plivo.com/docs/voice-agents/audio-streaming/xml/stream),
[stream messages](https://www.plivo.com/docs/voice-agents/audio-streaming/concepts/audio-streaming-reference),
[Indian numbers](https://www.plivo.com/docs/numbers/rent-india-numbers).

# How to turn this on: calendars you sign into, voice, barcodes, the house, and routines

These sit on the same nightly pass. Apply `supabase/migrations/20261214150000_hermes_oauth_and_routines.sql` after the feeds migration. This does not change billing.

## Google and Outlook calendars

1. Google: in Google Cloud, add the scope `https://www.googleapis.com/auth/calendar.readonly` to the OAuth client you already use for Gmail, or create a separate client. Put its id and secret in `GOOGLE_CALENDAR_CLIENT_ID` and `GOOGLE_CALENDAR_CLIENT_SECRET`. If you leave those blank, Hermes uses `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`.
2. Outlook: in Microsoft Entra, create an app with the delegated permission `Calendars.Read` and a redirect URL `https://www.hotmessexpress.lol/api/calendar-oauth-callback`. Set `OUTLOOK_CLIENT_ID` and `OUTLOOK_CLIENT_SECRET`.
3. `ENCRYPTION_KEY` must already be set. That is the same key that locks other household secrets. The refresh token is stored encrypted. The app never sends it back to the browser.
4. Sign in as an admin, open Settings → Integrations → Calendars, and press Connect Google or Connect Outlook.

Hermes only reads events. It cannot create or edit them.

## Voice memos

On the share screen, choose a voice recording. Hermes transcribes it with the household Gemini key and throws the audio away. If you turned cloud scanning off, voice notes are refused. Type the note instead.

## Barcodes

On the share screen, type or scan a barcode. Hermes looks it up on Open Food Facts (no key) and adds the product to the shared pantry. The morning card also mentions it. This is different from a grocery email, which stays on your private list until you opt into shared lists.

## Home Assistant

The existing `/api/ha-webhook` still creates the immediate task and notification. It also queues battery, door, and leak alerts for the morning card. Send `event: "leak"` with an optional `area` or `device`. No new webhook secret.

## Medication, maintenance, and payday

In Settings → Integrations, the calendar card can save a routine. A daily medication is `cadence: "daily"`. A payday or a furnace filter is a weekday. Medication notes stay visible only to the person who entered them.

## Place reminders

Settings → General → On-phone place reminders. The spot is saved in this phone's storage. It is not uploaded. The reminder can show while the app is open. It does not run in the background after you leave the app, because that would need a separate phone permission and a native geofence service.

## Not done on purpose

Hermes does not open random recipe links. A recipe becomes shopping items when the ingredient list is in the email or the share. Opening arbitrary links from mail would let a message point the server at a private address.

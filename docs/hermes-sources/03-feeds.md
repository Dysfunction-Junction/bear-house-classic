# How to turn this on: calendars, closures, weather, and recalls

These feeds ride the nightly pass you already have. There is no new scheduled job.

## Apply the migration

Run `supabase/migrations/20261214140000_hermes_feeds.sql` in the Supabase SQL editor. This PR does not apply it for you.

No new environment variable. The National Weather Service, openFDA, and the USDA recall list are free and do not need a key.

## Calendars

In Settings → Integrations → Calendars, closures, and alerts, paste an https link that ends in a calendar file (ICS). School, league, church, and city trash calendars usually offer one. Choose "Calendar (ICS)" or "Trash calendar (ICS)".

Hermes reads events in the next two weeks and puts them on the morning card.

The link has to be public https. A link to your own computer, or to a private network address, is rejected.

## School closures

Find the district's RSS or alerts feed. Paste it and choose "School closures (RSS)". Hermes keeps items that say closed, late start, delay, or cancel.

## Trash day without a link

If the city has no calendar file, press "Remind me on today's weekday" on the weekday the truck comes. Change the phone's idea of today first if you are setting this up on the wrong day, or add the weekday from the API later. The reminder is a weekday, not your location.

## Severe weather

The nightly pass asks api.weather.gov for severe alerts at a home point you save. That point is the same kind of home latitude and longitude you already type for the weather widget. It is not live GPS, and this screen does not read the phone's location.

Saving the point is `savePlace` on `/api/hermes-feeds` with the numbers you type. The settings card above does not send the phone's GPS.

## Food recalls

If a pantry item name shows up in an ongoing FDA or USDA recall, the morning card says so. Nothing is recalled unless the name matches something you already stored in the pantry.

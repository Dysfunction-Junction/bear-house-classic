# How to turn this on: share sheet and photos

Use this when the thing you want on the morning card is a text, a link, or a picture of a flyer. It does not need the forwarding address.

## Phone share sheet

The Android app accepts Share → HotMessExpress for a text or a picture.

1. Rebuild the Android app so it picks up the new share target (`android/app` and `HermesSharePlugin`).
2. Share a text or a photo into the app while you are signed in.
3. The app sends the text, or reads the photo, and queues a short note.
4. Tomorrow's Pickups card shows it after the nightly pass.

The picture is not saved. A household that has turned Hermes cloud scanning off (`minors_cloud` is not "masked") cannot use photo reading. Type the note instead. The default is masked, which allows one read of the picture.

The share screen does not ask for location and does not send location anywhere.

## Installed website

If you installed the site to your home screen, the browser share sheet can send a title, text, and link to `/share-target`. That only works for text and links. For a photo, use the "Photo of a flyer" button on that screen, or the Android app.

## What you do not have to set up

No new environment variable. Photo reading uses the Gemini key the household already has for vision. If that key is missing, the photo button says so and the picture is not kept.

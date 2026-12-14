# How to turn this on: opus model tier

Production already allows the hidden Hermes chat tier `opus`. This file is the same change, written down so a fresh database matches production.

You do this once, in the Supabase SQL editor (or `supabase db push` if you use the CLI against a database you mean to change). Do not skip it on a new project. Re-running it is safe: it drops the old check and adds it again.

Allowed values after this runs: `haiku`, `sonnet`, `gemini-flash`, `gemini-pro`, `opus`.

Nothing else turns on. The tier stays hidden in the app until someone sends the secret chat phrase you already set up. No new environment variable.

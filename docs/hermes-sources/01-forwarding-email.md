# How to turn this on: forwarding email

This is the backbone. Bills, school mail, package notices, and invites get forwarded to a private address that belongs to your household. The nightly pass (the same job that already runs inside finance-sync, around 06:37 UTC) reads what arrived and puts items on the morning Pickups card.

The raw email is not saved. Hermes keeps a short quote so you can see where an item came from, then that quote is cleared after the pass.

Email items are visible only to the adult who turned the address on, unless that person has changed their Hermes email visibility to the whole household.

## What you set up

You need a free Cloudflare account. Vercel Hobby cannot receive email by itself. Cloudflare Email Routing is free and can own just a subdomain, so you do not have to move the whole hotmessexpress.lol website.

### 1. Apply the database migration

In the Supabase SQL editor, run `supabase/migrations/20261214130000_hermes_inbound.sql`.

That creates the inbox table and the queue the nightly pass reads. It does not read your mail by itself.

### 2. Add two environment variables on Vercel

Do this in the Vercel project settings. Do not put the secret in the repo.

- `HERMES_INBOUND_EMAIL_SECRET` — a long random string. Generate one with `openssl rand -hex 32`. The same value goes in the Cloudflare worker.
- `HERMES_INBOUND_EMAIL_DOMAIN` — `in.hotmessexpress.lol` unless you pick another subdomain.

Redeploy after saving them so the API can see them.

### 3. Receive mail on a subdomain

In Cloudflare:

1. Add the site, or add the subdomain `in.hotmessexpress.lol` as a zone if the main site stays on Vercel.
2. Turn on Email Routing for that zone.
3. Create a catch-all route that sends every message to an Email Worker (below), not to a personal inbox.
4. Point the subdomain's MX records at the Cloudflare values Email Routing shows you. Leave the website's A and CNAME records for `hotmessexpress.lol` alone.

### 4. Paste this worker

Create a Cloudflare Email Worker and set the secret `HERMES_INBOUND_EMAIL_SECRET` to the same value as on Vercel. The worker uses the free `postal-mime` package to read the text of the message.

```js
import PostalMime from 'postal-mime';

export default {
  async email(message, env) {
    const parsed = await PostalMime.parse(await new Response(message.raw).arrayBuffer());
    const payload = JSON.stringify({
      to: message.to,
      from: message.from,
      subject: parsed.subject || '',
      text: parsed.text || '',
      messageId: parsed.messageId || '',
    });
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(env.HERMES_INBOUND_EMAIL_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
    const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
    await fetch('https://www.hotmessexpress.lol/api/hermes-inbound-email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hermes-signature': hex },
      body: payload,
    });
  },
};
```

The worker must sign the exact text it sends. The API rejects anything else.

### 5. Turn it on in the app

Sign in as an admin. Open Settings, then Integrations, then Forwarding inbox, then Turn on. Copy the address it shows. It looks like `h<random>@in.hotmessexpress.lol`.

Forward (or set a filter for) the mail you want Hermes to see. Useful mail includes:

- bills and "amount due"
- subscription renewals
- grocery receipts (Kroger and similar)
- package tracking
- vehicle registration and insurance
- SignUpGenius, Evite, and party invites
- camp registration deadlines
- payday or direct deposit notices
- recipe emails that include an ingredient list

Hermes does not open random links in those emails. A recipe becomes shopping items only when the ingredient list is in the message. Ingredients you already have in the pantry are skipped when the nightly pass knows the pantry names.

### 6. Look the next morning

The card is the Hermes morning pickups card. Bills show up as something to approve. They are not paid automatically. Grocery lines go to your private pantry until you turn on Hermes "shared lists from private sources".

If you think the address leaked, press New address. The old one stops working.

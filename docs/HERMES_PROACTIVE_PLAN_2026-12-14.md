# Proactive Hermes Plan (Bear House Classic)

**Date:** 2026-12-14  
**Status:** Committed 2026-12-29 as written. Not checked against the code since it was written.  
**Goal:** Turn Hermes inside Bear House Classic into a calm, proactive household brain (like Meta Muse) that quietly tracks what you didn't think about — focused on **personal subscriptions**, **home upkeep**, **remembering to buy stuff**, and **remembering pretty much anything** — while keeping running costs near **$0/month** and protecting AI usage from rate limits.

---

## The Core Strategy: "Python First, AI Last"

The best way to keep costs at basically **$0** and avoid AI rate limits is to stop asking AI to do math, dates, and pattern spotting. Every piece of incoming info goes through a 4-step funnel:

1. **Privacy Check First (No AI):** Strip out passwords, account numbers, private medical notes, and kids' private info before anything else sees it.
2. **Python Parses Everything It Can (No AI, $0, Exact Accuracy):** Python reads receipts, emails, bank charges, calendars, warranties, and recurring dates. Roughly **80–90% of household stuff gets handled right here** with zero AI calls and zero guesswork.
3. **Free Phone Tools Next (No Cloud AI):** Quick voice notes use your phone's built-in voice-to-text, and clean printed flyers/receipts can use your phone's built-in text reader first.
4. **AI Only for the Messy 10–20% (Strictly Budgeted):** Cloud AI only steps in when Python says *"This is messy or handwritten — I need help understanding it."*

### AI Cost & Rate-Limit Guardrails
- **Fingerprint every item** so Hermes never wastes an AI call reading the same email, receipt, or photo twice.
- **Bundle small items together** instead of making a separate AI call for every single message.
- **Hard hourly and daily AI budgets** per household (staying on free-tier AI for background work).
- **Graceful slow-down:** If a free AI service temporarily pushes back with a rate limit, Hermes never loses your note — Python saves it immediately and finishes any extra smart sorting on the next quiet window.

---

## Reusable Ideas from Your Other Projects

*(Keep Bear House Classic completely separate from your personal desktop systems — only borrow and adapt the best ideas and lightweight helpers.)*

- **Exocortex:** Knowing *when* to speak up vs. stay quiet, learning which nudges you approve vs. ignore, and learning what time of day each parent actually checks their phone.
- **Foundry:** Deterministic privacy and safety checks before any cloud AI sees family data.
- **Pattern Analyzer:** Spotting repeat habits (like regular grocery staples) and quietly retiring old reminders you stop using.
- **I Have ADHD:** Short, calm, action-first messages with numbered steps and zero fluff.
- **Home Assistant Server:** Looking at recent smart-home history (not just right-now status) to spot patterns like doors left open or missed routines.
- **Gut-Instinct & SecondGuess:** On-device phone nudges that respect private apps and ask for a quick tap before acting.
- **2nd Helpings & Oakridge Procurement:** Rotating meal ideas and spotting grocery price jumps.

---

## The 5-Phase Plan

### Phase 1: The Python Parsing Brain & AI Guardrails (Foundation)
*Build the accurate, $0-cost parsing layer and lock down AI spending and rate limits before turning up proactivity.*
- Add a lightweight Python helper inside Bear House to cleanly parse:
  - Forwarded emails and Gmail messages (stripping out ads, legal footers, and junk so only the real facts remain)
  - Store receipts and Walmart/Target/Instacart order emails (item names, quantities, prices)
  - Bank transactions (spotting repeating charges, exact day-of-month patterns, and price jumps)
  - Dates, return windows, free-trial end dates, and warranty expiration dates
- Put item fingerprinting, batching, hard hourly/daily AI caps, and graceful rate-limit fallbacks in place.

### Phase 2: Instant 5-Second "Brain Dump" (Fixing Capture)
*Let you dump anything into Hermes in under 5 seconds and see it sorted right away instead of waiting until tomorrow morning.*
- **Instant sorting:** When you snap a photo, share a screenshot, forward an email, or leave a voice note, Python parses it immediately (calling AI only if needed) and replies within a few seconds: *"Added dentist Tuesday at 3 and milk to groceries — [Undo]."*
- **Finish voice notes:** Hook up voice capture so spoken dumps actually become tasks, reminders, and shopping items right away, with your phone's built-in voice-to-text as a free backup so it never blocks on missing keys.
- **One-tap phone shortcut:** Quick home-screen buttons on your phone for **Talk**, **Snap**, and **Scan**.
- **Groceries upgrade:** Snap a full receipt (or forward an order email) to stock the pantry and cross items off the shopping list in one shot, plus an **"Out of this"** toggle on the barcode scanner for empty boxes.
- **Guided email auto-forwarding:** A 2-minute walkthrough in Settings to set up one-time auto-forwarding for schools, doctors, utilities, and store orders.

### Phase 3: Your 4 "Silent Watches" (The Muse Magic)
*Hermes quietly tracks the things you didn't think to write down — powered mostly by Python math, not AI.*
1. **Personal Subscriptions Watch (Python math, private to you):**
   - Automatically detects every recurring bank charge, flags price increases or double charges, catches free-trial emails and reminds you 2 days before billing, and sends one calm monthly *"Still using these?"* check-in.
2. **Home & Car Upkeep Watch (Python dates + weather + calendar):**
   - Ships with a smart starter checklist (air filters, smoke detector batteries, gutters, oil changes, registration, warranties).
   - Automatically resets due dates when a matching receipt/purchase shows up.
   - Waits for a dry, open weekend on your calendar before suggesting outdoor or bigger chores.
3. **Remembering to Buy Stuff Watch (Habit math in Python):**
   - Tracks how often your household buys repeat staples (dog food, paper towels, coffee, dish soap) and quietly suggests adding them *before* you run out.
   - Checks upcoming meals, birthdays, and school events 2–3 days ahead so you have time to actually shop.
4. **"Remember Anything" External Brain Watch:**
   - Automatically tracks return windows (*"Amazon return closes in 4 days"*), expiration dates, and promises you dropped in via voice/chat.
   - Saves quiet facts from past receipts and notes (filter sizes, paint colors, last oil change, warranty dates) so you can just ask Hermes months later and get a straight answer.

### Phase 4: Timely Phone Alerts & One-Tap Answers (Waking Hermes Up)
*Stop making you remember to open the app — let Hermes tap you gently at the right moment.*
- **Real phone pushes on a smart schedule:**
  - **Urgent alerts right away:** Leaks, door left open, school closure, severe weather, free trial ending tomorrow.
  - **Short daily pulses:** One morning check-in and an optional late-afternoon check-in (using the short, action-first **I Have ADHD** writing style — never a wall of text).
- **One-tap buttons right on the notification:** **Done**, **Snooze**, **Approve**, or **Drop** without opening the app.
- **One-tap "Quiet / Sick Day / Vacation" pause button** so Hermes instantly backs off when life is chaotic.

### Phase 5: Learning Your Habits & Staying Out of Your Way
*Port the learning and timing brains from Exocortex & Pattern Analyzer so Hermes gets quieter and sharper every week.*
- **Learns what you like vs. ignore:** Every Approve, Dismiss, or Undo teaches Hermes what you actually want. Things you always approve can become automatic (with easy undo); things you ignore fade away on their own.
- **Learns *when* you actually look at your phone** (for each parent separately) instead of firing at a fixed clock time.
- **Reads household stress & presence:** Pulls back non-urgent chores during stressful weeks (from mood logs) and avoids double-nagging both parents once one person handles something.

---

## Expected Running Cost
- **Hosting & Python parsing:** **$0/month** (runs inside your existing Bear House hosting + database setup).
- **Phone alerts:** **$0/month** (uses the push notification system Bear House already has).
- **AI usage:** **$0/month** on the free tier for almost all households, because Python handles ~80–90% of the parsing, fingerprints stop repeat reads, batching shrinks calls, and strict hourly/daily caps prevent runaway usage or surprise bills. *(If Bear House is on Vercel's free Hobby plan, a free external timer can wake it up a couple extra times a day for daytime pulses at $0 cost.)*

---

## Open Decisions Before Starting Phase 1
1. **Hosting plan check:** Is Bear House on Vercel's free Hobby plan or the paid Pro plan? (Decides whether scheduled daytime wake-ups run inside Vercel or via a free timer.)
2. **Subscriptions privacy:** Should personal subscription alerts default to **just the person whose bank/email it came from**, with an optional "Share with partner" tap? *(Recommended: yes.)*
3. **Rollout order:** Build **Phase 1 + Phase 2** first (Python parser + instant brain dump + AI caps) so you feel the upgrade right away, then roll out the 4 Silent Watches one by one?

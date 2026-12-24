# Hermes object memory: phased plan

Source: the "Object-Location Memory (Experiments 1-2)" plan, worked out in OpenCode with the Hermes persona, then tuned.
Each phase is one pull request, works on its own, and is used before the next one starts.

| Phase | What you can do after it | Who | Status |
|---|---|---|---|
| 1 | Save, move, find, list and forget shared objects | Adults | Done, PR #119 |
| 3 | Keep an object private | Adults | Done, PR #120. Built before phase 2, so adults can hide something before children can look |
| 2 | Save and find shared objects | Children | Done, PR #121 |
| 4 | Undo a wrong report, see past places, use a second name | Adults | Only if missed in use |
| 5 | See a "possible" camera sighting and confirm it | Adults | Only when there is a camera feed |

## Rules for every phase

1. A move adds a sighting. It never overwrites one.
2. The current location is the newest sighting, worked out when asked. It is never stored.
3. Every answer says who reported it and how long ago.
4. If two objects match, Hermes asks which one.
5. Lookups are never stored. A run in the same turn gets a fixed goal, not the user's words.
6. Forget works only when the user's whole message is a command to forget the object by its full name, such as "forget the spare keys". Anything else in the message stops it, because it could cancel or change the command. The model cannot pick a name the user did not say. It removes the object and all its sightings together.
7. The chat server bypasses row-level security, so each database function checks the member's household and role.
8. A camera sighting is never the current location until a person confirms it.

## Phase 1 details

- Migration: `supabase/migrations/20261224150000_hermes_objects.sql` (two tables, three functions for the server).
- Code: `api/_hermesObjects.ts`, called from `api/_hermesChatTurn.ts`.
- "My keys" from Sam is saved as "Sam's keys", so two adults' keys stay separate.
- The same report from the same person within 2 minutes counts as a retry and is not added twice.
- Hermes holds back a save in a private turn, or when the message sounds secret ("don't tell Sam", "this is a surprise"). For a short answer such as "the sock drawer" it also checks the message before. The reason is that phase 1 objects are visible to all adults.
- Known limit: that check reads the user's words. "His gift is in the closet" has no secrecy word, so only the tool instructions stop that save. Phase 3 gives such objects a private place to go.
- "Spare key" and "spare keys" are one object. "Car" is never given as the answer for "car keys".
- If the model drops the "my" that the user said, the server puts it back.
- If a member leaves, shared sightings stay and show "a former member".

Forget does not cover saved chat history on a device, provider backups, or separate items such as a task called "find the keys". The forget reply mentions chat history.

Release order: apply the migration to production, then merge to `master`, which deploys. Both need owner approval.
Rollback: revert the merge. The two tables can stay, because nothing else uses them.

## Phase 2 details

- Migration: `supabase/migrations/20261224170000_hermes_objects_children.sql`. The function signatures do not change.
- A child can save, move, find and list shared objects. A child cannot forget one.
- A child cannot keep a private object. If the message sounds secret, Hermes saves nothing and says why.
- The database never tells a child that a private object exists.
- An adult account on a child screen gets no object tools, because the database would answer it as an adult.

## Phase 3 details

- Migration: `supabase/migrations/20261224160000_hermes_private_objects.sql`. One owner column: empty means shared. The save function has a new parameter with a default, so the older server code keeps working until the deploy.
- An object is saved privately when the model marks it private, when the turn is private, or when the message sounds secret or mentions a gift. Hermes then says "Only you can see this."
- The database leaves other people's private objects out of every answer. They cannot be found, listed, suggested as a similar name, or deleted by ID.
- A private object stays private when its owner later reports a new place without saying "private".
- If a name could mean a private object ("the watch" for a private "Sam's watch"), Hermes saves nothing in that turn and asks which one. Only the user's next message can answer. "The shared watch" means the one the family can see.
- If the user says the full name of a private object, it stays private, whatever name the model passes on.
- If the message just before asked for secrecy, the save is private and the reply says so.
- After a private object is named in a turn, later steps of that turn cannot write to a shared list. If the message itself sounds secret or mentions a gift, nothing in the same reply can either.
- Chat text is not stored on the server. The dashboard chat keeps the last 50 messages on the device, per person.
- One person can have a private object with the same name as a shared one. Hermes then shows both, and asks which one to forget. If an older shared location still exists after a private save, Hermes says so.
- To share a private object, forget it and save it again.
- If the owner leaves the household, their private objects are deleted.

## Known limits

- "My scooter" and "the scooter" are two objects. Use the same name each time.
- A secrecy request makes the next save private too, even if it is about something else. The reply says so.
- "My keys are in the shared keys bowl" can save a shared copy, because it contains the words "shared keys".
- "Don't tell Dana" on an earlier line of a long message is missed if the next message names a new object.

## Before starting phase 4 or 5

Use the earlier phases for two weeks. Build only what was missed.

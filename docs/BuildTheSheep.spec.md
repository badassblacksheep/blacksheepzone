# Build the Sheep

**Status** — Proposed v1 for implementation  
**Product** — Black Sheep Zone work-party board  
**Entry point** — `/build` on the existing camp host, whose documented hostname is `badassblacksheep.org`

## 1. Purpose

A volunteer looking at BAAABS should be able to point at a piece of the sheep, find the work party making it, and claim a job. After the party, Skippo should be able to record what the crew finished once and see that result on the model and in the plan for the next session. The board must also serve a campmate who just wants to see what’s happening Saturday and help.

The reference story is a SODO session to cut and deburr six panels. A volunteer takes one of two open deburring spots. At closeout, Skippo marks four panels finished and adds a shop photo. The model shows those four as finished. The other two are available to schedule again. A shade-structure practice day uses the same signup flow with zero panels.

**MUST** identifies a v1 acceptance requirement. **SHOULD** identifies a preferred implementation choice. Paths shown below describe user-visible behavior. The implementing agent may choose internal routes and table names.

## 2. People and visibility

| Actor | May read | May change |
| --- | --- | --- |
| Visitor | Published event summaries, broad location such as “SODO, Seattle,” role counts, panel progress and published recaps | Follow the existing invitation/contact path |
| Signed-in member | Public views, own signup, and arrival instructions for a party they have joined | Claim, switch or release their own role before the party begins |
| Organizer | All party details, including the roster grouped by role | Create, edit, publish, cancel and close parties, record results, publish a recap |

V1 MUST use the camp board’s existing member session and owner flag. Skippo is the organizer. A public response, including model data and image metadata, MUST omit attendee identities, contact fields, exact shop address and arrival instructions. A volunteer gets a confirmation with the time, their role, arrival instructions and a link back to manage the signup. Private details MUST require authorization on every read.

## 3. Party workflow

| State | How it is reached | Required behavior |
| --- | --- | --- |
| Draft | Organizer creates a party | Visible only to organizer. Editable before publication. |
| Published | Organizer publishes a valid draft | Listed on `/build`. Accepts signups until the start time. Remains available for closeout afterward. |
| Closed | Organizer commits results for a published party after it starts | Readable recap at the original event URL. Roster and outcomes retained. |
| Cancelled | Organizer cancels a published party before closeout | Original URL displays cancellation. Signups become inactive, panel assignments are released, and fabrication progress is unchanged. |

**EV-1 · Publish.** A party MUST have a title, description of the work, start and end instants, display time zone, broad location, and at least one named role with positive integer capacity. End MUST follow start. Default to `America/Los_Angeles`. Store unambiguous instants and show the local date, time and zone. Arrival instructions and panel assignments are optional. Zero panels is a valid party.

**EV-2 · Discover.** The board MUST list upcoming published parties in start-time order with roles and seats remaining. Each party has a stable, shareable URL that survives title changes and closeout. A full party remains readable. A quiet week shows an explicit empty state and a link to recent recaps.

**EV-3 · Sign up.** One member may hold one seat per party. Role availability equals capacity minus active signups for that role. Claim, switch and release MUST be atomic. Repeating a successful claim for the same role MUST return the existing signup. If a switch cannot secure the destination seat, the member keeps their original seat. Reject capacity reductions below active signups. The organizer can see who is coming and what each person signed up to do.

**EV-4 · Reflect changes.** After a successful action, the acting member MUST see confirmed server counts. Other open event pages SHOULD refresh counts within 30 seconds while connected. If another member claimed the last seat, show that the role filled, refresh available roles and leave the volunteer free to choose another. A failed request MUST never display a confirmed seat.

## 4. The model and the fabrication record

**PN-1 · Use real panel IDs.** The BAAABS Panel Workshop owns panel identifiers, geometry and model revisions. The camp board owns scheduled work and physical progress. Consume a matching register and model from a known BAAABS revision. Store the revision with each assignment. Read the panel total from that register. The design target of 206 is context for the reader. Workshop-selectable equipment such as the DJ booth is outside the panel inventory.

**PN-2 · Navigate both ways.** Choosing a party MUST highlight all its assigned panels together and list their IDs. Choosing a panel on the model or in the list MUST show its fabrication status, any upcoming party working on it, and a link into the existing workshop using `the_build.html#<panel-id>`. A volunteer can reach the same event and claim a role using only keyboard-accessible HTML. With WebGL unavailable, the list, workshop links and signup MUST still work.

**PN-3 · Distinguish scheduling from completion.** Use separate visual treatments for the selected party’s panels and finished panels so both facts can be visible together. Provide a legend and text labels. For this first board, **finished** means the organizer accepted that panel’s cut and deburr work. Installation is a later milestone. Publishing a party or joining a role changes zero fabrication results.

**PN-4 · Close out a session.** For each assigned panel, the organizer MUST choose `finished` or `unfinished`. Saving closeout MUST record all outcomes, release reservations and close the party in one transaction. A repeated submit MUST yield the same recap and totals. Finished panels advance the model’s progress. Unfinished panels retain their event history and appear in the organizer’s **Carry forward** list. From that list the organizer can attach them to a chosen draft for the next applicable session. Publishing MUST reject a finished panel or a panel already reserved by another published party.

**PN-5 · Publish a photo.** The board MUST let the organizer attach a shop photo and caption to the recap. The photo is optional for closeout and becomes public only when explicitly published. Serve a metadata-stripped copy with a text description. A failed photo upload MUST leave recorded outcomes intact and permit a retry.

**PN-6 · Survive model revisions.** Historic recaps MUST retain the IDs and revision the crew worked from. A retired, split, merged or geometrically changed panel MUST be flagged for organizer review before an old completion is applied to the new geometry. Never infer fabrication from a similar name or an alias alone. If the current model is unavailable, show the saved IDs and last recorded status and keep role signup operational.

## 5. Implementation contract

Extend the existing camp application in `badassblacksheep/blacksheepzone`. Its server uses Node.js 24+, SQLite and server-rendered HTML. Start with `board/app.mjs` (routes and session checks), `board/store.mjs` (schema and transactions), `board/views.mjs` (HTML) and `test/`. Add a Build link to camp navigation. Preserve existing invitations, topics, messages and roster data through the migration.

| Persisted record | Required identity and relationships |
| --- | --- |
| Party | Stable ID, state, owner, schedule and display zone, public description/location, private arrival instructions |
| Role | Stable ID, parent party, name and capacity |
| Signup | Member and party, selected role belonging to that party, active/inactive state. Enforce at most one active seat per member and party. |
| Panel assignment | Party, catalog revision and canonical panel ID, plus closeout outcome. Retain prior assignments when work carries forward. |
| Published recap media | Parent party, stored image reference, text description and publication state. Include stored media in the camp backup. |

Enforce permissions, state transitions, capacity and assignment conflicts on the server. A capacity check and reservation MUST share a SQLite write transaction. The model SHOULD consume a small read-only projection of public panel IDs, revision, progress and event links. Load 3D assets after the HTML event list. Reuse the workshop’s mapping between model surfaces and IDs. Use the asset references for the selected revision to handle future model releases.

**Integration references** — [Camp application](https://github.com/badassblacksheep/blacksheepzone) · [Hosting and backups](https://github.com/badassblacksheep/blacksheepzone/blob/main/docs/hosting.md) · [Panel Workshop](https://baaabs.org/the_build.html) · [Workshop source and asset references](https://github.com/badassblacksheep/baaabs/blob/main/site/the_build.html)

## 6. Acceptance scenarios

Run the existing camp-board tests alongside new coverage for these scenarios. Use isolated fixtures for the six panel IDs, three volunteers and example Saturday. Production starts with real organizer-entered events.

| ID | Exercise | Pass condition |
| --- | --- | --- |
| A1 | Publish a party with six current panels and two deburring seats. Find it first from the event list, then from one panel. | Both routes reach the same event. Six panels highlight and the role shows two openings. |
| A2 | A member claims a seat and refreshes. Two other members then race for the last seat. | The first member holds one seat across refreshes. Exactly one competing claim succeeds. Capacity ends at zero openings. |
| A3 | A signed-up member tries switching to a full role, then releases their original role twice. | Failed switch preserves the original seat. Release restores exactly one opening. |
| A4 | Close the six-panel party with four finished and two unfinished. Retry closeout, publish a photo and carry the two into a later draft. | Four distinct panels show finished. The recap retains six outcomes and one published photo. The next draft contains the two unfinished IDs. |
| A5 | Publish and fill a zero-panel shade practice. Cancel it before the start. | Signup works without a model selection. The event link shows cancellation, reservations are inactive and panel totals are unchanged. |
| A6 | Inspect event HTML, progress data and media as a visitor. As a member, directly request another signup’s private details and an organizer write route. | Public responses expose only public fields. Both unauthorized operations are denied without changing state. |
| A7 | Disable WebGL, restart the server and reopen a party. | IDs, outcomes and counts survive. A volunteer can find the event, claim a remaining seat and open the workshop link using the text interface. |
| A8 | Load a new catalog revision in which a finished panel splits into two IDs. | The old recap remains readable. Neither child inherits completion automatically. The organizer sees the unresolved revision change. |

Ship the first usable slice as a zero-panel party with member signup and an organizer roster. Then deliver panel selection, closeout, recap media and carry-forward against the same event records. V1 is complete when the reference story and A1–A8 pass.

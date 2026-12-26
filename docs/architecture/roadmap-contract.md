# One personal library, two independent apps

**Personal edition:** one person's private library on one device. No employer accounts, cross-device sync or automatic migration. [Roadmap](roadmap.md) is optional for larger plans. Bearing works alone for remembering a parcel, seeing what's coming up or keeping Friday night free.

```mermaid
flowchart LR
    P[Paired local tools] -->|Source records| I[Inbox]
    T[Future list adapter] -->|Source records| I
    I --> S[Personal library]
    B[Bearing: Today and Upcoming] <-->|Personal API| S
    R[Roadmap: projects and week] <-->|Personal API| S
    C[Calendar] -->|Busy intervals only| B
```

`npm run build` then `npm start`. In Bearing, open [Upcoming](decisions.md#personal-day) → **Connect library** and enter the **Library code**. In `/roadmap`, enter the **Roadmap code**. Credentials are per tab and not saved across reloads. Disconnecting returns Bearing to its separate browser workspace; it doesn't delete the local database. [Local senders](../integrations/api.md#multiple-personal-senders) and [Calendar](../integrations/connectors.md) use separate grants. [Polling adapters](../integrations/connectors.md#polling-adapters-proposal) come later.

**Switch, don’t copy.** Click the nameplate or press **Alt + /**. The other view opens once inside the same tab. A plain flip preserves each view’s unfinished form, focus and scroll position; **See in Roadmap / Bearing** asks to inspect a particular task by stable ID. Neither navigation action books work, resets focus time or commits a draft. Finish or explicitly discard a conflicting edit before opening a different task. Close the tab or reload and unsubmitted forms are lost.

**Without the library:** the Desk overview in Roadmap shows this tab’s local task and project names and status, including the sample. It’s read-only. Drafts, reminder text, time and review notes are not in this projection. Only the connected library shares editable tasks. The two views are trusted code on the same origin, not a security boundary against scripts running on that origin. No codes, names or IDs go into the URL or Back history.

**Example.** Accept “Return parcel” without a project. Put it in a short block in Bearing. Later link it to a move in Roadmap. The same task now appears in both places. Completing it once closes both appearances. Removing the block does not delete the task.

The standalone [sketch fixture](../../roadmap/prototype/sample.json) uses fictional data. Reload resets it unless you choose tab or browser retention on Projects. Browser retention refuses to overwrite a plan changed in another tab. No existing Bearing work is imported or migrated. The apps use the same [task update](../../common/models/task-update.ts) fields: `current`, `next`, optional `priority`, `at` and `source`. These are committed notes about one task, not a project log or a priority algorithm. Sharing the format does **not** connect the stores. A future shared service must bind canonical task IDs, never join by equal titles.

## Where the boundary goes

- **One private library per space.** Local capture, filed work, requests and history have stable IDs independent of titles and paths. Week and Today place references, not copies. An installation can use either client alone. No server, employer connection or cross-device sync is assumed.
- **Roadmap** owns grouping, outcomes, relationships, scope decisions, rough timing, weekly selection and asks. **Bearing** owns daily selection, order, focus, breaks, interruptions, resume cues, daily wins and reflection. Those private details don't become project history by default.
- **Shared:** inbox decisions and canonical task status, including reopening, waits, [Eisenhower choices and archive](decisions.md#check-in-without-unblocking). These apply to the same task, not similarly named Desk work. Both apps refresh on return and poll while visible. Writes check the displayed revision rather than overwriting a newer decision. Weekly reflections, private follow-ups and daily bookings stay in Bearing.

### Current seams, not promises

In connected mode **C** captures into the shared inbox. In browser-only mode [quick capture](../../bearing/inbox/inbox.ts) keeps the active project as context. The [v1 task document](../../common/models/tasks.schema.json) is a snapshot of Bearing projects, not the personal library or inbox. Browser saving isn't a transaction across apps or a secure company store.

The [local sender protocol](../integrations/api.md) accepts source records and proposals. A receipt is **not** acceptance, assignment or completion. It isn't bidirectional sync. Browser envelope IDs are stable across revisions; their removable traces are not canonical task IDs. [Calendar](../integrations/connectors.md) contributes availability only, never proof of work or writable meetings. A weekly busy strip would require approved coverage for that period; today's coverage isn't a week.

## Personal library API

**One local service, not a service per screen.** Keep the versioned JSON contract independent of storage. For the connected edition, use one transactional writer over SQLite, already used for [intake](../../server/database/store.ts). Keep source snapshots, human decisions and tasks in separate tables within that transaction boundary. Do not mirror two mutable JSON files. Keep the isolated sample and existing browser saves separate until an explicit, reversible import. No silent migration.

### Who may do what

| Caller | Interface | Authority |
|---|---|---|
| Local script, shortcut helper or assistant | Existing `/v1/sources/{sourceId}/records` on the private socket | Publish its own evidence. Optional proposals are separate. No library reads or personal decisions. |
| Bearing and Roadmap | `/local/library/v1` on the same loopback origin as the installed apps | Read authorized views and issue named personal actions. Never receive integration credentials. |
| Future approved adapter | A host-bound `poll` call, not an HTTP route | Return **either** source evidence **or** a bounded availability observation for its own connection. No command access. |

Use an explicit local grant for the personal API. Neither a sender key nor today's inbox/Calendar web code inherits it. Bind the library to the grant, never to a caller-supplied path. Serve the connected clients from the trusted origin, not via permissive CORS to a preview. Keep private drafts, timers, reflections, daily order and raw busy intervals out of Roadmap and out of sender receipts.

### Stable operations, separate owners

Both endpoints take JSON and a same-origin `Authorization: Bearer` grant. `POST /local/library/v1/query` accepts `{"op":"day.candidates"}` for Bearing or `{"op":"week.plan"}` for Roadmap. These are the two installed read models. Send `revision` and `sourceRevision` back together for `204` when unchanged. `POST /local/library/v1/command` applies one named action. The [typed requests](../../common/models/library.ts) are the current wire fields. Roadmap can edit inbox and task records, not private dates, cues, blocks, routines or personal reflections.

`tasks.review` takes `input: {id, revision, decision}`. Decisions are `{kind: "classify", period: "week" | "month", quadrant: "do" | "plan" | "delegate" | "drop"}` or `{kind: "check" | "archive" | "restore"}`. Each decision increments the task revision. A check acknowledges a due wait, not completion. Archive detaches live placements without exposing their contents to Roadmap. Restore does not restore bookings. If another client has since restored and rearchived the task, the earlier Undo no longer applies.

The table describes the wider design, **not** additional installed query names. Project paths and week assignments are task attributes in the personal edition; the larger planning studies below aren't synced.

| Owner | Read models | Representative actions and boundaries |
|---|---|---|
| Intake | `inbox.list`, `inbox.item` | `inbox.capture`, `inbox.resolve` (create task, link, make reminder, defer or dismiss). A title alone suffices. Origin is context, never assignment. |
| Tasks | `tasks.get`, `tasks.search` | `tasks.create`, `tasks.update`, `tasks.complete`, `tasks.reopen`. One task ID, optional home, shared readiness and current/next update. |
| Planning | `projects.overview`, `week.plan` | Group, link or select task IDs; use the [relationship and week rules](#candidate-record-design--review-keys-s01s10). No daily rank. |
| Routines | `routines.list`, `routines.occurrences` | `routines.save`, `routines.pause`, `occurrences.move`, `occurrences.skip`, `occurrences.progress`, `occurrences.complete`. The rule is not a task to finish. |
| Reminders | `reminders.list` | `reminders.set`, `reminders.snooze`, `reminders.dismiss`. Standalone or linked by ID. No notification delivery. |
| Bearing | `day.candidates`, `upcoming.list` | Combine the above for a local date or range. `day.place`, `day.remove`, `day.keepFree` change the private plan, not the source. Bearing alone owns focus and break controls. |

**What fits in a block?** `day.place` takes an ordered list of task IDs or occurrence keys and one time budget. A short block is a placement, not a parent task. Reject duplicates and recheck readiness when starting each item. A routine occurrence needs no project or shadow task: first placement or action records its [stable key](decisions.md#a-weekend-not-a-deadline) atomically. `day.keepFree` records a local time range excluding optional suggestions; calendar changes cannot clear it. A reminder takes a date or a time with a zone, optional subject reference and its own ID. It never consumes a block.

**A decision, not a chain of requests.** A human selects **Make task** on a parcel capture. Illustrative personal command (not a sender payload):

```json
{
  "commandId": "c-219",
  "op": "inbox.resolve",
  "input": {
    "id": "cap-17", "revision": 3,
    "decision": { "kind": "createTask", "task": { "title": "Return parcel" } }
  }
}
```

Return `{"commandId":"c-219","revision":48,"result":{"taskId":"t-31","captureId":"cap-17"}}`. Create the task, record the decision, advance the revision and persist the receipt together or not at all. For a sender capture, also pass the current `input.source` (`envelopeId`, `generation`, `version`). Bearing's **Add to Today** sets `decision.today` without booking time.

- **Reads** return `{revision, sourceRevision, data}` with per-record revisions. Requery on return, after a change and on reconnect. Passage of local time can change eligibility without any write. Reads never create occurrences, acknowledge reminders or claim progress.
- **Writes** check authority first. Within the transaction, look up the command ID and exact normalized request **before** testing current revisions. Same request: return its original receipt, even after a source update. Different request under that ID: reject. For a new command validate the affected revisions and current invariants. On conflict write nothing, return the affected IDs and refresh while keeping the draft. A new decision gets a new ID. Undo is a guarded new decision. Never cache imported message bodies in receipts.
- **One inbox, many origins.** The writer resolves `(sourceId, externalId)` to the stable envelope ID, not the display label. For an open envelope use `closedVersion` or zero as its generation. Enforce one capture per envelope and generation, one winning decision per piece. A continuous edit advances evidence and requires review without creating another personal task. A terminal update detaches source text, not personal work. Reissue after closure needs a fresh decision. Revalidate any proposal's grant, version and expiry at use.
- **Adding a source** should require a pairing or an adapter, not edits in Today, Upcoming and Roadmap. **Adding a view** should require a query, not another copy of the records. New kinds of observation require explicit semantics and a consumer; never load arbitrary plugin code into a page or give plugins a database handle.

### Acceptance cases before connecting real data

| Try to break it | Required result |
|---|---|
| Two tools submit `parcel-17`; one retries after a lost response. | Two sources, two candidates, not three. Only an explicit link makes them evidence for one task. |
| File in both apps at once, then retry the winner after the source changes. | One task. Losing editor retains its text and sees the decision. Winner gets its original task ID. The newer evidence still needs review. |
| Migrate an accepted task with refreshed v5 evidence. Closure v6 and reopen v7 happened between reads. | A trace is not proof of review. Preserve the local task and pending decisions, mark unknown review state and present the new generation without automatic relinking. |
| Put one errand in Week and a short block, then move it into a project. | Same task through all three actions. Count its effort once per plan. The block targets that task, not whichever loose task is current. |
| Stop a three-item block after one item. Dismiss a reminder about the second. | One done, two open, no replacement block and no extra task for the reminder. |
| Keep Friday night free, then a booking is cancelled. Confirm 20 minutes on Saturday. | No Friday suggestion. Sunday offers up to the remaining 40 minutes, not another hour. Skip the rest: no Monday backlog and no completion credit. |
| Disconnect Calendar with a read in flight while saving a reminder. | Late intervals cannot reappear. A local save never waits for the provider. The reminder remains visible without a notification. |

[Personal planning cases](decisions.md#personal-day). Only extract a plugin host when a second real pull source needs one. Keep the current sender protocol and calendar working independently throughout.

## Candidate record design · review keys S01–S10

The first mock stored a path string, a month and a handful of flags per task. Splitting the caption on `/` confused *where it is shown* with *what the task is*. The following alternatives and choices are proposals for review, not a deployed schema.

| ID | Fact and cardinality | Why this separation; what would falsify it |
| --- | --- | --- |
| S01 | Each entity has a stable local ID and a space. Titles, readable paths, provider IDs and array offsets are not keys. In the real store each mutable record has a revision. | Rename or reparent Kubernetes without losing selections. No cross-space memberships. A provider can change the source ID on move. |
| S02 | A group has one nullable parent ID, display kind, title, owner if known, current note, next change, and optionally a planned window. Example: initiative → theme/project → category → subcategory. An area is ongoing. Small projects and loose buckets can stand alone. Reject cycles and unknown parents. | A tree gives one dependable navigation route. Levels are semantic, not mandatory form pages. If a whole branch needs two independently governed parents, reconsider the tree rather than copying its tasks. |
| S03 | A task has one home group or Unfiled and zero or more **distinct** secondary group references. A query sees a task if any placement is within the scope. Return each ID once, keeping matching paths for the table. Count unique tasks across a union, never sum child totals. | One policy appears twice; there is only one completion. A home move doesn't delete secondary references. Removing a reference can't delete work. If separate people can complete or roll back different parts, create separate task IDs linked to the same origin. |
| S04 | Only `requires` blocks starting or finishing. Every direct prerequisite must be Done. Reject self-links, cycles and new unfinished requirements on completed work. Containment, secondary placement, `arose from` and `related` never imply order. | Planning and assignment are independent of readiness. Completing the last prerequisite does not start the task or lift a manual hold. A reopened prerequisite gates future transitions without rewriting prior work. |
| S05 | A task owns its title, description, optional current/next notes, estimate, optional owner ID and zero or more tags. People have stable IDs, display names and short handles. Tags are space-local identities with a distinct display label; canonicalize trimmed case-insensitive duplicates, disallow empty values. Don't use a tag for status, authorizations or a second owner. | An unassigned task must be searchable. An owner isn't necessarily the person chasing or advising. If two people share initials, expose the full disambiguating names. A filtered insertion doesn't inherit tags implicitly. |
| S06 | Work goes from Ready to Doing to Done, with explicit reopening. A blocking hold records reason and prior stage. Project Waiting as the visible lane while any genuine block remains. A declined capture, dropped result or parked group isn't Done. | A waiting card cannot be moved past a required sign-off. Clearing the last block restores its stage, not completion. An independent outbound ask stays open even if its related task finishes. |
| S07 | Each request has its own ID, result, recipient, follower, ask date, optional promise date and current disposition. A request may block named tasks. Incoming conversations, reading actions, check-in questions and sent asks are separate records; source evidence is linked by ID and revision. | Two people expecting answers ≠ two implementations. A skipped conversation doesn't move a deadline. A new promise replaces a check; a reply isn't receipt. A question doesn't silently become a task. |
| S08 | A planning intention is absent, `quarter(year, q)`, `month(year, m)` or a closed inclusive `range(from, to)` of local dates with `from ≤ to`. An actual due date is separate. Week references a set of IDs and outcomes for a dated week; the day belongs to Bearing. | Q2 has no implied first or last work day. A range intersecting the viewport is clipped and marked as continuing. A parent window is not an aggregate child deadline. Membership in Week doesn't rewrite month, deadline or planned effort. |
| S09 | Board order is a view fact keyed by board scope and status, not task priority. Explicit ordering only in the full unfiltered column of that scope. In a filtered board permit only status changes, appending to the full destination. Show the consequence first. Fallback for a new appearance is creation order after explicitly ranked items. | Reordering a shared task in Nomad doesn't reorder Kubernetes, the weekly plan or the user's daily list. A status edit still changes the task everywhere. A move and undo cover status and affected ordering together. |
| S10 | A dated change records entity ID, fields changed and effective time. A review baseline preserves scope and state then, including tasks since removed. A membership change is not itself new work. Session state (route, filters, active occurrence, drafts, folds and cursor) is separate and private. | A new work item opened and dropped between reviews vanishes from a snapshot difference. Shared counts and explanations must survive reopening and later edits. No fabricated history for imported snapshots. |

**Example query.** Scope = Relay, owner = Me, tag = `credentials`. If policy is the only match, the board has one card, Table has two placements, both platform overviews name a match, and Relay has one matching task. Time zoom may put it outside the viewport; explain where it went. Clearing the filter restores the other tasks without recapturing data. With no owner selected, *all* owners match; **Unassigned** matches only the absence of an owner.

**Proof obligations.** Identity, ancestry, visible projections and no accidental daily placement are testable in the design sketch. The complete store, source revision policy, transactions, arbitrary prerequisite graphs, migration and review history require an independently reviewed implementation. Do not treat a visual walkthrough as evidence these exist.

### Weekly joins, not labels on a task (S05, S07–10)

The [second review cases](roadmap.md#worked-decisions--second-review) are normative for these projections. For one dated week store a set of chosen outcomes, each with an ID, group and desired change. `selection(weekId, taskId, outcomeId | standalone)` is unique on the triple. A task may explicitly serve two outcomes. Group membership never selects it for an outcome. Removing a single association leaves every other one intact; an all-week removal lists the affected outcomes first. `unexpected(weekId, taskId)` is a separate, deliberate fact, not inferred from UI activity. Show it outside the plan only when no selection remains.

Sum `remainingMinutes` once per distinct selected unfinished task. Each such task lacking an estimate contributes one unknown, as does each selected outcome with no chosen actions. A selected outcome whose actions are all done needs review; it adds neither minutes nor an invented task. A typed first move explicitly creates a task in the previewed group and selects it in the same operation. A private starter in Bearing has no such effect. A reading task is independent from the disposition of its request.

`question`, `outgoing ask`, `reply owed` and a blocking `requirement` have separate identities. An outgoing ask may pursue a required result or merely seek advice. Stopping the ask cannot satisfy its requirement. After withdrawal keep the requirement unresolved until explicitly satisfied or waived. Week's Follow-ups reads open questions, asks and replies across the space, not just its selected task IDs. Keep a source or affected task reference even when the work is filed, done or removed from Week.

## Minimum vocabulary, not a field form

| Fact | Invariant |
| --- | --- |
| Capture and evidence | Save text first. Keep a local capture ID, source reference and last reviewed revision when available. Each piece records a disposition and the IDs it created or informed. Still undecided is a real state, not inferred from the absence of any link. |
| Work | A stable item can start as an idea. A group can be a finite effort, ongoing responsibility or filing bucket. A task is an independently finishable result. Findings, questions and decisions can explain work without inflating task totals. Preserve identity when clarifying. |
| Placement and links | One optional home; other memberships are references. No parent cycles. `Arose from`, `requires` and `related` answer different queries. Reject self-links and prerequisite cycles. Link an additional prerequisite explicitly; a historical origin doesn't block anything. |
| People and requests | Optional owner, follower and advisers. A request names the wanted result, recipient, requester if known, ask date, whose turn, promise, next check and disposition. A mention isn't an assignment. Two reporters can need two replies for one fix. A request can hold up one action, not the entire project. |
| Calendar and intention | Precision-preserving soft window (quarter, month or range), optional real due date, dated week selection, daily placement and next check are independent. Never synthesize a deadline from a window. Store local planning dates with space time zone; event timestamps are instants. |
| Change history | Date meaningful edits, decisions and corrections. Preserve period selections and membership changes, not just their current values. No keystrokes, screen monitoring or activity-based scoring. |

## Handoff rules to test

A discussion question belongs to the work, not to a calendar occurrence. A skipped check-in leaves the question intact. An incoming request may link to a private reading task: finishing the read does not close the request, claim a response or start an outgoing follow-up clock. Only a recorded ask starts that clock.

| Action | Visible result | Must not happen |
| --- | --- | --- |
| Capture from either tool | One inbox item, same space, source cue when known. Restore focus. | No project assignment from whichever window happened to be open. |
| File in either inbox | One disposition per decided piece, optionally several resulting IDs. Keep remaining pieces visible. Existing daily-only work can stay local or be explicitly linked. | No re-triage of decided pieces, name-based merge, automatic week selection or timer start. |
| Put an outcome on Week | Store a reference and optional text for the desired change. An existing task can be selected directly. | Don't schedule its children, change the project rank or mark it started. |
| Choose weekly work in Bearing | Read the shared week selection and task by ID. Bearing alone chooses whether and where to place it in today's order. Undo removes only the new placement. | No second import, automatic start, change of focus or implicit weekly promise. Roadmap never writes daily rank. |
| Break a large outcome down in Bearing | A starter stays a private prompt. A distinct action can be recorded as a linked task under the outcome. | A starter, elapsed timer, note or meeting can't finish the task. Don't count both the parent outcome and the action as tasks. |
| Remove from this week | End just the selected weekly placement; keep its history and the original task, Today placement, due dates and requests. | Don't park the shared result or drop it everywhere. |
| Finish either side's **same task** | Record one completion on its actual date. Update board and counts. Reconcile daily selection safely as below. Reopen is a new change. | No second checkbox, automatic parent sign-off, silent cancellation of requests or award for unrelated work. |
| Record a reply | Acknowledgment or a changed promise leaves the request open. Only receipt of the wanted result or explicit withdrawal closes it. Re-evaluate the affected action, not its siblings. | A response is not necessarily delivery. A supplied sample doesn't finish verification. |
| Finish all known tasks | Show what changed and leave any wider outcome available for human review. | Never infer that a whole system is safe, a release shipped, or an ongoing duty ended. |

### Where today's behavior would need to change

- **Capture:** [receipts](../../bearing/inbox/receipts.ts) currently consume whole items and refresh linked evidence in place. A higher open revision than the last reviewed one should flag the same capture for **Review change**, even after filing. Collapse repeated deliveries to the latest revision, preserve local work and unresolved pieces, and invalidate obsolete previews. Respect termination and reissue: remove withdrawn evidence; a reopened source requires new review. Don't assume the old link or retain a hidden history of removed payloads.
- **Placement:** [daily rank](../../bearing/planning/priorities.ts) belongs to a step; [bookings](../../bearing/planning/day.ts) belong to projects. Prefer an existing explicit project mapping. Otherwise use one reusable Bearing group for loose work, retaining the roadmap path separately. Never create a project per ticket. A waiting task offers its blockers instead of a ready action. If Main is already won, keep the win by default: offer **Do as extra** or explicitly **Extend Main**. A closed day requires explicit reopening in Bearing, otherwise leave it closed.
- **Return:** carry the local editor draft and caret, item ID, originating branch, query and position across a detour. Resume the paused edit after a brief queue interruption; after an incident show the last move alongside changed obligations and offer resume or switch. Don't require a note. If the work moved or closed, preserve the draft for recovery; don't reopen the item automatically. Restore across restarts only with durable private saving enabled.
- **Concurrent changes:** commit shared facts independently of an active UI. Don't simulate [Finish](../../bearing/projects/steps.ts) against whichever task is on screen. During duty, regroup, a break, a dirty edit or a closed day, keep the daily snapshot and return point intact. Show a pending change at the next safe transition, read the latest status once and reconcile by ID before choosing the next action. If the current task or last Main finished, pause at the safe boundary and offer a next move. Don't alter closed-day history, run day recovery by opening Roadmap, replay a celebration, or charge a late delivery to a new day.
- **Readiness:** a private hold, an open blocking request and an unmet prerequisite are distinct. Resuming locally can remove only the private hold. Derive readiness from the remainder, not a single string on a daily step. Removing a dependency requires a deliberate change, not dragging the card to Ready.

## Time, history and counting rules

- **Week assumption for review:** Monday start in the space's local calendar. Preserve the last agreed selection and show changes since then. Midweek starts need no retroactive plan. Unfinished selections remain reviewable across several missed weeks. Re-selecting refers to the same work in the new period. A change to a future week doesn't rewrite a past one.
- **Time:** sum remaining estimates for unique unfinished actions explicitly selected for the week, not all visible children. A selected outcome without a selected action counts as one unknown. Show unknowns alongside the total. Never add parent and child estimates. In the example only the draft has an estimate; the second outcome is unknown. A related wait and an unplanned incident aren't in the plan total. Show the change before moving selected work. Don't deduct overlapping duties and busy time twice or claim spare focus hours. Stale or incomplete availability is unknown. Manual planning still works.
- **Checks:** move forward three configured working dates after the local ask date; the ask date doesn't count. Default Monday–Friday, no implied holiday knowledge. A specific agreed date or manually chosen next check replaces the default. Seven calendar days since asking is an age cue on an open, due request, not a second alarm. On non-working days surface at the next eligible review. Snooze moves the next check, not the ask date. Resolved or withdrawn requests stop prompting. Reassigning preserves the first request's disposition and creates the new one deliberately.
- **Progress:** count distinct accepted tasks in the selected scope, including completed tasks, excluding declined, dropped and merely proposed items. For a selected project include deferred work in its scope and label it separately. Group totals overlap. The historical year plate had five Kubernetes memberships and three Nomad memberships. The current seven-task comparison has four each, one completed task shared: seven distinct, one done. Don't combine fixtures. Filters show their scope; never silently change the whole-project denominator.
- **Comparison:** use membership and status as of each endpoint, plus intervening changes. Distinguish added scope from a reference added to a second bucket. Name new, finished, reopened, moved, dropped or reinstated work, including a task added and dropped between snapshots. A short state note or a decision can be the most significant change. Don't compare people or infer speed from percentages.

## Storage and adapter decisions before code

1. Use one authoritative write path per space. An operation carries a stable retry ID and expected record revisions; apply related changes and their history atomically. A retry returns the original result. Detect conflicting edits from another tab; preserve the draft and offer inspection rather than last-write-wins. Notify readers after commit; refresh on return. Failed storage must not show success. Undo is a new explicit change, not an overwrite of later edits.
2. Preview an opt-in migration of existing daily data. Preserve old IDs inside the new space, daily-only records, completion dates and pending captures. Back up with consent, validate references and counts before cutover, and keep the old save recoverable on failure. Don't use the old daily JSON export as a full backup. Agree the lossless export, version upgrade, deletion and restore contract before moving private data.
3. Keep demo, personal and any approved work library separate. No automatic cross-space links, search, prompts, import, shared recent items or notifications containing private text. No real work data until the storage, access, retention and export policy is acceptable. Initials are presentation, not anonymization.
4. Future adapters need permission, stable scoped source keys, revision/freshness information, explicit unlinking and a removal policy. Without a trustworthy match, show a fresh candidate. Closing or deleting an external record doesn't close local work. Disconnect removes provider-derived material per policy, including cached history; preserve only independently authorized local facts. No chat scraping, outbound messages, auto-detected queue duty or external writes in this design.

**Rejected:** two mirrored lists with independent status, forcing every daily step into a project, or using the calendar as the plan. All require reconciliation when a task moves, a request changes, or the person drops everything for an incident.

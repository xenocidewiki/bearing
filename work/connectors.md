# Google Calendar · busy times only

The [file sample](boards.html) never connects. The optional local service reads **your primary calendar**. It sees a meeting and a break marked busy the same way. No titles, attendees, location, event writes or activity monitoring. Keep Google reminders: this is a periodic check, not an alarm.

## Connect

1. Use your own personal test account. In a dedicated Google Cloud project, enable Calendar API and [create a Desktop app OAuth client](https://developers.google.com/identity/protocols/oauth2/native-app#creatingcred). Never put the downloaded JSON in the repo or a prompt. Do not connect an employer account without approval.
2. Run `npm start` from the project root (Node 22.18+, Unix). In another terminal, install the downloaded client file in the private directory the service created. Use a fresh destination; `install` replaces an existing file.

   ```sh
   install -m 600 /path/to/downloaded-client.json "${BEARING_HOME:-$HOME/.bearing}/google.json"
   ```

3. Open the printed local address. **Sample day → Start my own day → Day plan (`G`) → Google Calendar**. Enter the terminal's web code, not an intake key. Select **Connect calendar → Continue to Google**. Verify the account and the single [calendar.freebusy permission](https://developers.google.com/workspace/calendar/api/auth) in the browser. Return to the tab. Sign-in times out after five minutes.
4. The strip marks **Busy** with transition time on either side. Click **GCal on** for the last check or to refresh. Set regular breaks to **Busy** in Google; `U` changes Pomodoro rests independently.

Bearing checks today's work window plus the configured transition margins about every two minutes during work hours, including without a running timer. A changed window refits movable work. A conflict pauses focus at the boundary or immediately if discovered late. Cancellations never start work. **Check GCal** means availability is unverified; check the time yourself. A day spanning a clock change needs a manual window on one side of it. The current trial follows the device zone.

**End day** stops checks. Closing the tab or switching to the sample stops reads from that tab. The terminal holds a single Google login in memory until disconnect or exit. Browser access expires after 30 idle minutes; restart if needed. Stopping the service forgets tokens but doesn't revoke Google permission. Use **Disconnect** to request revocation for the project, which can affect other clients. If unconfirmed, [remove access at Google](https://myaccount.google.com/permissions). The downloaded client file stays on disk. Busy ranges and Google tokens aren't saved with the workspace.

Task senders use the separate [private intake API](api.md). No Google Tasks connection is required or included. For explicit queue self-claims, see [SOC pickup cues](api.md#soc-pickup-cues). These use a separate, pickup-only grant. A provider-specific adapter requires authorized event access; the app does not inspect browser activity, read tickets or claim work.

## Polling adapters (proposal)

**Later, not a plugin runtime today.** The [personal library](roadmap-contract.md#personal-library-api) needs two distinct results. A shopping list item can be reviewed in the inbox. A busy hour changes what fits, not what you owe. Neither can act as the user.

A connection binds one reviewed adapter version, account slot, selected resource, allowed result type and permission grant. The host supplies a scoped provider client, bounds and cancellation; the adapter translates the provider's data. One source has one writer: push **or** pull. No discovery of arbitrary scripts, database access, personal command API, outbound actions or background surveillance.

| Contract | Host supplies | Adapter returns |
|---|---|---|
| `inbox.poll` | Full or incremental pass, last committed checkpoint, cancellation | Validated source observations with stable external ID, provider revision and explicit lifecycle, then a proposed checkpoint. No local task IDs or commands. |
| `availability.poll` | Exact requested `[from,to)` in epoch milliseconds, cancellation | Verified coverage, completeness and busy intervals in the same units. No event titles, people, inbox items or writes. |
| Either fails | Host retains the last successful boundary | Typed failure: transient (optional retry-after), permission, configuration or invalid result. Failure is not an empty result. |

1. **Host runs the clock.** One pass in flight per connection. Coalesce refreshes, bound requests and respect cooldowns even on manual refresh. On disconnect, changed selection or authorization, invalidate the generation and cancel. Check the live grant, generation, pass and requested bounds again **at commit**. Discard late replies even if cancellation failed. No network call inside a database transaction.
2. **Adapter understands the provider.** Follow all pages, reconcile ambiguous revisions against authoritative state, never sort opaque ETags. The host validates the normalized result and assigns a local evidence version only for a confirmed change. Don't invent a v1 sender counter from timestamps. Publish a complete pass and checkpoint atomically. A failed last page publishes neither. Missing from a delta means nothing; missing from a full list means unavailable pending reconciliation, not deleted.
3. **Availability is ephemeral.** An explicit complete empty result can free its own range. A missing calendar, partial result, stale read or failed request cannot. Keep relevant constraints marked uncertain, allow manual planning and suspend automatic fitting. Union coverage-compatible busy ranges and apply margins once. A refresh never fills an open evening or interrupts to suggest chores.
4. **Make a provider replaceable.** Check equivalence with repeated results, late disconnect, partial coverage, an interrupted multi-page scan and two sources using the same ID. New providers for an existing result type must pass the same cases without changing the daily planner. Keep today's Google login and busy data in memory; additional scopes, persistent credentials and background operation are separate decisions.

<details>
<summary>Extended connector design — not the current prototype</summary>

The design below explores multiple calendars, weekly windows, Google Tasks and longer-term storage. The running trial is described above.

## First connection

Show the actual data boundary and check workplace permission **before** sign-in. Use separate desktop OAuth clients and consent actions in one dedicated Bearing project. Explain that Google revocation can affect both connections on the same account; separate clients don't isolate withdrawal. Request exactly one scope per client:

| Switch | Scope | What Bearing reads |
|---|---|---|
| Calendar | `https://www.googleapis.com/auth/calendar.freebusy` | Paste the primary work calendar ID from Calendar settings; optionally add other owned IDs (five total, no groups). Only busy ranges, never events. |
| Tasks | `https://www.googleapis.com/auth/tasks.readonly` | Choose **one** work list. Google permits reading more than that list. Show names for selection only; fetch task fields only from the confirmed list. |

Use the [installed-app flow](https://developers.google.com/identity/protocols/oauth2/native-app): system browser, authorization code, fresh PKCE S256 and single-use random state bound to client and exact ephemeral loopback redirect. Close that listener on success, cancellation or timeout; it isn't the inbound API. Check granted scope before reading. Use TLS to fixed provider endpoints, bearer access tokens in headers, refresh tokens in the OS credential store. Decline or policy denial leaves manual mode intact. No automatic sign-in prompts. See [provider evidence and limitations](integration-evidence.md); timings and retention below are product choices. All examples are fictional.

Bind each connection to a new opaque local account slot, not an email, list name or `@default`. Refreshing a token preserves that binding. A new browser authorization cannot prove identity with these scopes: confirm account and selection again, clear old Calendar coverage and use a fresh Tasks namespace. Offer an explicit review to relink matching items to existing personal tasks, not a bulk overwrite. Ordinary network recovery requires no relinking.

## Calendar → a private constraint

**When.** Poll while enabled, running and within the user's configured workday, even with no timer running. Refresh on morning open or workday start, then about every 120 seconds (±5 seconds). Also refresh on wake, reconnect, changed hours/zone/selection, manual refresh and before proposing a block on stale data. Stop at **Close day**, workday end, sleep, quit or disconnect; no catch-up burst or device-activity checks. Opening **Week** explicitly reads once across the remaining selected week, with transition padding. Disclose that it crosses off-hours; keep only constraints within work windows and treat future days as provisional. No background week polling.

**Coverage.** Plan over `[now, close)` within work windows. Start the read at the earlier of now and the previous successful check within this workday; include the missed portion on recovery, or use today's opening if there is earlier work but no checkpoint. Apply a lookback equal to the post-busy transition and read ahead beyond close by the pre-busy setup margin. Disclose this padding before opt-in. Merge and apply margins **before** clipping to individual work windows, including split shifts and weekly edges; discard off-hours detail. With five minutes of transition an 08:59 busy end blocks until 09:04; an event at 17:03 consumes 16:58–17:00. If edge coverage isn't authorized or available, don't auto-fit the uncertain edge. A fresh check can catch a crossed boundary but not events created and removed unseen.

`POST https://www.googleapis.com/calendar/v3/freeBusy` · JSON request, then relevant response at 09:18:

```json
{"timeMin":"2026-12-21T09:11:00-05:00","timeMax":"2026-12-21T17:05:00-05:00","timeZone":"America/New_York","items":[{"id":"work@example.org"},{"id":"second@example.org"}]}
```

```json
{"timeMin":"2026-12-21T14:11:00Z","timeMax":"2026-12-21T22:05:00Z","calendars":{"work@example.org":{"busy":[{"start":"2026-12-21T09:35:00-05:00","end":"2026-12-21T10:00:00-05:00"}]},"second@example.org":{"busy":[{"start":"2026-12-21T15:00:00Z","end":"2026-12-21T15:30:00Z"}]}}}
```

1. Verify bounds cover the request and each selected ID has a valid result with no errors. An explicit empty busy list is different from a missing calendar. Reject unexpected group expansion. Parse offsets to instants; invalid or inverted ranges make the result incomplete. Clip to coverage, sort and union overlapping **and touching** half-open intervals across calendars. Use returned times for all-day busy periods and recurring exceptions; don't reconstruct recurrence. Free-marked meetings are invisible.
2. Apply [transition margins and capacity rules](decisions.md) once around the union. Keep recent busy ends through their transition even when the event has left the planning window. Compare old and new constraints clipped to the **same remaining horizon**, including any residual margin. Time passing alone isn't a change. Replace coverage, don't append meetings or add cancellation minutes to a counter. Same result updates freshness only.
3. In the example a new 09:35–10:00 joins 10:00–10:30. With five minutes each side: **“Busy at 09:35. Stop by 09:30?”** Next possible start 10:35, not 10:30. Show one quiet conflict in place; offer **Pause** or **End session** without taking focus. Refit only affected future movable blocks. Keep explicit choices, recovery and slack; show any remaining conflict. If the first range moves or disappears, the second still stands. Freed space is optional; never restart, backfill or duplicate work.
4. Already started? Offer to stop **now**, not at a fictional earlier time. Pass actual busy overlaps, not margins, to [session reconciliation](sessions.md) as uncertainty only. A late cancellation cannot prove someone worked through the gap or undo a correction. An unchanged union needs no new prompt.

**Time zones.** Anchor hours and date-only commitments to the chosen IANA work zone, initially confirmed from the device. Resolve each local day's boundaries separately; never add 24 hours. Measure durations between instants. For a nonexistent or repeated configured boundary, show the gap or both offsets and require a manual window for that day until resolved. A normal window spanning a clock change uses actual elapsed minutes. On travel keep the labeled work zone until explicitly changed; invalidate future coverage on zone or wall-clock jumps and recheck affected plans. Never reinterpret past elapsed time or shift a source date to yesterday.

**Trust.** Show last complete check in local time. Today's map is stale after three minutes, immediately on failure, connectivity loss or wake, or outside verified coverage. A 200 with one `notFound`, missing ID or `internalError` is **partial**. Show known new conflicts alongside still-relevant last-known constraints as uncertain, without replacing the complete snapshot or declaring cancellations. “One calendar unavailable · last complete 09:16. Pick a window yourself.” No automatic fit, freed capacity or automatic move until the whole selection succeeds again. Allow manual work throughout. On recovery compare once against the last complete map; a changed selection needs a fresh baseline.

## Tasks → a candidate, not a command

Use the [Tasks v1 field selector](https://tasks.googleapis.com/$discovery/rest?version=v1). These are GETs relative to `https://tasks.googleapis.com/tasks/v1` with no body; encode path components and query values on the wire.

- Picker only: `/users/@me/lists?fields=nextPageToken,items(id,title)`.
- Selected list: `/lists/L7/tasks?maxResults=100&showCompleted=true&showHidden=true&showDeleted=true&showAssigned=false&fields=nextPageToken,items(id,etag,updated,title,status,deleted,hidden,due,deadline(date),webViewLink)`.

```json
{"items":[{"id":"T4","etag":"r9","updated":"2026-12-21T14:12:00Z","title":"Confirm review owner","status":"needsAction","due":"2026-12-21T00:00:00Z","deadline":{"date":{"year":2026,"month":12,"day":23}}},{"id":"T8","etag":"b3","updated":"2026-12-21T14:13:00Z","deleted":true}],"nextPageToken":"pageB"}
```

`T4` is scheduled Dec 21 and due **by date** Dec 23, with no hour. Take the written day of `due` as `scheduledDate`, not a converted instant. Accept only complete valid `deadline.date` values; partial dates are unknown, not overdue. No inferred estimate, priority, dependency or recurring series. A missing title displays “Untitled task.” Render text literally; open only validated Google Tasks HTTPS web links on request, never fetch previews or store API URLs. `T8` is deleted, not finished.

**Pull cycle.** Full scan on activation, first workday open and reconnection. While the day is active, check changes every 15 minutes or on request, adding `updatedMin` set to the previous successful pass's **start** in UTC minus five minutes. On a suspect clock do a full scan. The overlap limits boundary misses; it isn't a delivery guarantee. Daily full scans repair missed changes. After 30 minutes without success or any failure, label the list last known, never imply a deadline is verified or hide a personal commitment.

- For both GETs follow `nextPageToken` as `pageToken` with identical filters, even after empty pages. Stage the selected list pass privately. Only commit records and checkpoint together after the final page. On interruption discard staging; restart from the last committed checkpoint. A rejected page token triggers a fresh full pass, not an endless page retry. Repeated tokens or malformed pages fail the pass.
- Key by `(sourceId, externalId)` where `sourceId` binds adapter, account slot and concrete list ID. Equal revision and data: no-op. Compare `updated` as instants, never sort ETags. Don't roll back on an older result. For contradictory pages, equal timestamps with different revisions or indeterminate ordering, hold the affected item for a fresh [single-task GET](https://developers.google.com/workspace/tasks/reference/rest/v1/tasks/get) at `/lists/L7/tasks/T4` with the same item fields. Apply the authoritative current read if consistent and not older; otherwise mark unresolved, retain local work and retry on full reconciliation. Never advance past an unresolved change without recording that hold.
- `deleted` wins over status. `completed` closes upstream even if hidden; `needsAction` is open. Hidden, unknown or contradictory states never become new suggestions. Ignore unrelated terminal history. Missing in a delta means nothing. Missing after a whole successful scan means **unavailable**, not deleted: hold out of suggestions, recheck the individual record, keep unavailable on 404. A missing list is a connection problem, not mass removal. A confirmed return clears unavailability; reopening after a terminal state requires review before suggesting again.

## Which version wins?

**Before accepting a source-only item**, offer an optional short personal action, e.g. “Confirm the scope owner.” Save it only if permitted and explicitly chosen, separate from the source. Otherwise warn that a vanished title-only item can become an unidentified reference; use a neutral label and keep only authorized personal content. Never silently preserve imported text in a cue. Show the same choice on unlink while source data is still available. Consent to keep a personal note is not consent to keep the original.

| Situation | Local result |
|---|---|
| Same record again | Replace its source fields only, including cleared optional values. Never duplicate acceptance, progress or prompts. A different list, account, sender or occurrence is a different key. |
| Spoken ask, repeated title, matching link, or apparent list move | Offer **Link** or **Keep separate** at review. Nothing merges by similarity. Linking adds references to one `taskId`; choose one lifecycle owner explicitly. Show conflicting dates before confirming. Other references are evidence only. Unlinking never splits history automatically. |
| Personal edits during sync | Source owns its own title, link, dates and status. Local alias, personal order, project, acceptance, deferral, dismissal, readiness, blockers, purpose, action, cue and history survive. Personal field overrides win for display and planning until cleared; show changed source values beside overrides. A separate promise stays visible. Surface a material conflict at the next natural decision, not on every poll. |
| Authoritative completion or deletion | Remove from suggestions, keep the current session untouched and offer reconciliation. Completion is upstream status, not local effort. Deletion leaves a missing reference. Keep local history, release the task or explicitly continue as locally owned; never silently promote another reference. |
| Local task or evidence-only source | A verbal commitment stays locally owned even if evidence disappears. Finishing here can retire a linked task locally without claiming the tracker changed. Repeated open snapshots don't undo that choice. |

## Failure and removal

**One in-flight pass per connector.** Coalesce triggers, bound each request to 20 seconds and discard late results from superseded passes or old settings. Never hold local writes over network calls. On 401 refresh once and replay once; invalid grant or repeat denial stops access pending explicit reconnection. Offline waits for connectivity. For timeouts, 5xx, transient per-calendar errors, 429 and quota-related 403, retry with jittered exponential delay starting at 15 seconds, capped at 15 minutes; respect longer `Retry-After`. Even manual refresh respects the cooldown. Stop automatic retries on invalid selection, policy or permission errors; explain how to fix or disconnect. No retry survives removal.

**Private storage defaults.** Encrypt the local database and journals with a device-bound key in the OS credential store; no cloud backup, analytics or content logs. Keep only last check, error category and next retry for diagnosis. Keep busy maps in memory until close or quit; persist only uncertainty on affected session slices. Keep closed session detail and past private blocks 30 days, clearing expired data on open and daily. Keep user-authored progress, corrections saved as notes, commitments and return cues until removed. Keep only current source fields while linked or awaiting review; drop terminal or dismissed source text and links, retaining minimal key, revision, status and suppression while connected. Never copy titles into historical logs. Inbound replay metadata follows [its own retention contract](api.md).

**Export** previews a versioned local JSON file with personal tasks, projects, ordering, plans, retained sessions, corrections, notes and provenance. Imported titles, links and external IDs require explicit inclusion. Exclude credentials, busy maps and retry state; warn that the file contains work data and is outside Bearing's control.

**Disconnect or erase.** Preview affected commitments and explain the [project-wide effect for that account](https://developers.google.com/identity/protocols/oauth2/native-app#tokenrevoke), including possible reconnection of the other Google client. On confirmation stop reads immediately. For each grant being retired, follow [Google's revocation policy](https://developers.google.com/identity/protocols/oauth2/policies#handle-user-tokens-securely): submit the refresh token (or access token if needed) via HTTPS form POST to `https://oauth2.googleapis.com/revoke`, not a logged URL. A 200 acknowledges the request, not instantaneous propagation. Delete credentials permanently. Invalidate potentially affected coverage and recheck the other connection before trusting it; never promise independent provider revocation. Don't conflate a local pause with removal.

**Offline or revocation unconfirmed:** don't retain a credential behind the person's back to retry. Explain “Removed here; Google access not confirmed revoked.” Give the account-side recovery action before local erasure: open [Google account permissions](https://myaccount.google.com/permissions) for each affected account, remove Bearing and check it is gone once online. Finish local deletion regardless. Detected external revocation stops reads and clears credentials and live availability. Disconnect removes that connection's selection, caches, checkpoints and imported fields; retain personal commitments marked unlinked for review, not silently accepted replacements. Reconnect only on request.

**Delete** previews linked history and removes selected local data, including indexes and derived copies. For a connected item, offer dismissal to suppress reimport or full erasure with a warning that a later pull may rediscover it. Disconnect first for durable removal. **Erase all** stops integrations, retires inbound access, removes stores, journals, credentials and local keys. No action deletes upstream records, user exports or independent device backups.
</details>

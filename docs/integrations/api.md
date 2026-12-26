# A local handoff, not a remote control

**Local intake · v1.** A tool can tell Bearing “this report needs review” and offer “compare the first mismatched row.” It cannot discover what you're doing, put that report on today's plan or start a clock. The return message says only whether Bearing received the submission.

[OpenAPI 3.1](openapi.yaml) defines the sender POSTs. Use [connectors](connectors.md) for read-only pull and source ownership, [decisions](../architecture/decisions.md) for local choices and [sessions](../architecture/sessions.md) for timing. No provider writes, including Google Calendar or Tasks.

## Read your own tasks

**Shift+B → Export → Download JSON** saves a [version 1 task document](../../common/models/tasks.schema.json) on your machine. This is a snapshot of Bearing project tasks, not a backup of the workspace or the personal library. Context, hold reasons and source IDs can be confidential. The export excludes scratch drafts, private Contact and Follow up reminders, reflection, messages, links, time logs, calendar and pending inbox items. It never goes to senders. There is no task-read endpoint for senders.

For another view, read `taskDocument(state)` in [the task export](../../bearing/projects/task-document.ts). Follow `activeProjectId` → `currentTaskId`. Preserve array order within a project and use `parentId` for subprojects. A first step belongs to its task; completing it doesn’t complete that task. Across projects, sort tasks with `mainRank` numerically, lowest first, skipping held and done tasks when choosing work. Use IDs, not titles or array positions, to apply edits to the live workspace.

## Multiple personal senders

Pair each independent publisher separately. A local assistant and a parcel script can both use `parcel-17` without sharing credentials, counters or control over each other's entries. Both use the same **records** endpoint. No plugin, project setup or proposal permission is required. Use the [pair and send instructions](#send-a-first-item) below with one of these bodies per tool:

```json
{"externalId":"parcel-17","version":1,"lifecycle":"open","title":"Return parcel","estimateMinutes":10}
```

```json
{"externalId":"parcel-17","version":1,"lifecycle":"open","title":"Print return label","scheduledDate":"2027-04-09"}
```

Retry the same body after a lost receipt. To change the first entry, only the first publisher sends version 2 with the complete replacement. Revoking one publisher leaves the other running. These are suggestions to review, not bookings or alarms. Do not send a `repeat` field, command or reminder action to v1.

For decisions shared with Roadmap, use **Upcoming → Connect library** with the Library code from `npm start`. Use the separate Roadmap code at `/roadmap`. Both clients read the same submissions. A decision in the original **Connect API** browser inbox is local to that workspace, not a decision in the [personal library](../architecture/roadmap-contract.md#personal-library-api). Choose one workflow for real invoices. Never give a sender any of the three browser codes.

## Send a first item

Use a Unix desktop with Node 22.18+ and run these commands from the project root. The service uses Node's built-in SQLite. It is **off by default**.

1. Run `npm start` in a private foreground terminal. Open the printed address (normally `http://127.0.0.1:47372/`), choose **Inbox → Connect API** and enter the printed **web code**. Leave the terminal open. This code can read the inbox and manage an optional Calendar session; never give it to a tool.
2. In a second private terminal run `npm run --silent source -- pair 'Desk assistant' --host tasks.example --proposals`. This prints a JSON object containing `sourceId` and a one-time display of `key`. Give only this **source key** and its ID to the trusted sender. Omit `--host` to prohibit links and `--proposals` to allow records only. Do not paste credentials into a prompt or a terminal with logging or shell tracing enabled.
3. Try this Bash example. Supply the ID and then the key at the prompts, not on the command line. The source label comes from pairing. This example uses a fictional host; choose a real approved host before pairing for real work.

```bash
read -r -p 'Source ID: ' source_id
read -rs -p 'Source key: ' source_key; echo
{
  builtin printf '%s\n' "$source_key"
  builtin printf '%s' '{"externalId":"R-17","version":1,"lifecycle":"open","title":"Compare totals","description":"Look at both reports.\nUse the December sheet.","link":"https://tasks.example/items/R-17","context":"At desk","estimateMinutes":20}'
} | npm run --silent source -- send "$source_id" records
unset source_key
```

The CLI prints `{"status":200,"code":"recorded"}`. Look in the connected inbox. `send ID proposals` uses the same input format: a key line ending with LF, then the complete JSON body. Use the matching version and an `issuedAt` set to the current UTC second. The CLI makes one attempt, without queueing or retrying. A production helper should supply the key directly from its credential store into the pipe or the HTTP header. Do not put secrets in shell history, process arguments, URLs, config files or logs.

**File a request.** Open the inbox item → **Add as task** → choose a project or subproject. The task keeps the sender, details and reference under **Source**, without replacing the project’s own source. Updates change that evidence, not your wording, notes, timer or calendar. A withdrawal removes the evidence; a later reissue returns to the inbox. Choose **New project** instead if this request needs its own goal and time.

**Manage a pairing** with `npm run --silent source --` followed by one command:

| Command | Result |
| --- | --- |
| `list` | Local labels, IDs, host, enabled, proposal and pickup flags, and expiry (Unix milliseconds or null). No keys or work data. |
| `pair LABEL --pickups [--expires INSTANT]` | [Pickup-only sender](#soc-pickup-cues). No records, proposals or host. |
| `pair LABEL [--host HOST] [--proposals] [--expires INSTANT]` | New source. Use a plain label (1–120 characters), one lowercase DNS hostname and optionally a future timestamp such as `2027-06-01T00:00:00Z`. The host is fixed at pairing. |
| `rotate ID [--proposals] [--expires INSTANT]` | New key for the same source, including after revocation. No proposal permission or expiry unless explicitly set again. |
| `disable-proposals ID` | Keep record delivery; cancel pending offers. |
| `revoke ID` | Stop delivery; keep the latest snapshots and guards. |
| `purge ID --confirm` | Revoke and erase this source, including guards. This cannot be undone. |

**Stop** with Ctrl+C. Use the same `BEARING_HOME` for both terminals and your sender (default `~/.bearing`); `PORT` changes only the loopback page. Choose a short, canonical absolute path with an existing, trusted parent, no symlinks, and an owner-only `0700` directory (created if absent). The full socket path must fit in 103 UTF-8 bytes. SQLite (`intake.sqlite`) and a separate random digest secret (`guard.key`) are private `0600` files. Keep the directory out of sync services and shared folders. This uses OS file permissions, not an OS keychain or database encryption. Protect the disk and backups accordingly. A missing or mismatched guard key alongside an existing store stops startup; never replace it to bypass a failure.

**Separate listeners.** Only `$BEARING_HOME/intake.sock` accepts sender POSTs. The browser uses `127.0.0.1` for the board, `GET /local/inbox` and optional [Calendar controls](connectors.md). Use the exact printed host and port, not an alias or proxy. The page sends `Authorization: Bearer <web code>` from memory, never in URLs or cookies. Access expires on exit or after 30 idle minutes, independently for inbox and Calendar; restart for a new code. Invalid codes receive 401.

The browser inbox returns `{"items":[...]}` with an opaque stable `id`, paired `source` label, last snapshot `received` instant, complete `record`, optional `closedVersion` for reopened work and optional live `proposal` per item. Reuse the exact `ETag` in `If-None-Match` for 304 when unchanged. Purging removes items from this feed, not independent browser copies, accepted work, backups or a sender's outbox. The browser never posts task decisions, notes or sessions.

## SOC pickup cues

Use the manual **SOC item** button or **Alt+Q** unless you have an approved, authoritative event source. Never submit operational data as ordinary records for this feature: those reach the shared library. The installed receiver is provider-neutral; no ticketing account, screen watcher or remote webhook is included.

1. Pair a dedicated local sender: `npm run --silent source -- pair 'Queue' --pickups`. This grant cannot deliver records or proposals. Ordinary keys cannot send pickups. Rotation preserves the pickup-only scope. Store its key in the sender's OS credential store.
2. On **My day**, enable **Preferences → SOC pickup cues** with the **Web code**, then turn on **SOC cover**. It listens only for this tab. The first successful read establishes a baseline, not a backlog. **Mute cues** disconnects this tab, not coverage. Revoke the sender to stop deliveries.
3. A read-only adapter must verify a fresh, explicit claim or acknowledgement **by the paired actor**, using immutable provider identity and event revision. Assignment by someone else, a mention, a page open or a shift is not a self-claim. Establish a baseline before emitting events. Deduplicate upstream, reconcile out-of-order events and emit a withdrawal for the current claim on closure, reassignment or uncertainty. Never infer elapsed time.
4. Send `POST /v1/sources/{sourceId}/pickups` over the private socket or use `send ID pickups` with the same key-line/JSON input as records. Example body: `{"version":7,"event":"self-claim","issuedAt":"2026-12-22T12:00:00Z"}`. Substitute the verified event time. To withdraw, send a newer version with `event:"withdrawn"` and the time of withdrawal. One foreground signal per sender; no case, person, title, link, provider ID or free text. Keep one increasing counter per sender, not per case. Never deliver an old withdrawal for a different current claim.
5. Each new version requires an instant within the last 15 minutes, not in the future. An identical retry returns 202 without renewing or reoffering it. A changed tie or older version returns 409. Rate limit: 60 submissions per rolling minute. A newer event supersedes the previous ticket. Only the latest version, keyed digest, pending random ticket and expiry are needed; no pickup history. Purge removes the guard too.
6. While covering, Bearing checks about every 15 seconds when visible. The Desk prompt is a suggestion, not an alarm. **Dismiss** and **Handle as SOC** both atomically spend the same current ticket; a withdrawn, expired, previously used or revoked ticket cannot interrupt work. Only explicit Handle parks the draft and starts a response now. No automatic claims, messages, timers or backdating. Roadmap, task exports and the regular inbox never receive these cues. If disconnected, handle work manually.

## Who can send

- **Off by default.** Start manually. Pair one trusted desktop tool or same-user local helper with one specific tool/account/list in Bearing. Review the fields and allowed HTTPS link host (none by default). Send a minimal task description only when useful, not people, message bodies, attachments or secrets. A source is either push or pull, never two writers. A local helper must already have permission to read the chosen items; Bearing gives it no provider access.
- Bearing issues a new opaque `sourceId` and one random 256-bit key (unpadded base64url). Show the key once for local transfer; store it in the sender's OS credential store, retain only a verifier in Bearing, compare in constant time. Never put it in a URL, command line, log or ordinary config. Grant `records:write` for this source and, only by separate choice, `proposals:create` as well. No read, admin, calendar or session permissions.
- **Desktop Unix profile.** HTTP/1.1 via a short, paired Unix socket path in a user-owned `0700` directory, socket `0600`, same OS user on both ends. The included sender checks directory and socket ownership and permissions before sending. Node does not expose portable Unix peer credentials: same-user access relies on OS path permissions, not peer-ID attestation. Other clients must also refuse symlinks and unsafe paths, and should check peer identity where available. `http://bearing.invalid/v1` supplies only the logical authority and prefix. Use a socket-aware client (e.g. [libcurl's Unix socket option](https://curl.se/libcurl/c/CURLOPT_UNIX_SOCKET_PATH.html)); no DNS, TCP fallback, proxies, redirects, cookies, browser origins, CORS or tunnels. A generated HTTP client alone isn't enough. This isn't isolation from a compromised user account.
- No listener when disabled or quit. No webhooks, cloud-to-desktop forwarding, browser-only clients, plug-in runtime, polling for private results or callbacks. Without a compatible sender, capture manually or use an approved pull connector. No application needs to stay online just to work locally.

## A handoff on the wire

Send `POST /v1/sources/src_0123456789abcdef0123456789abcdef/records` or replace the last segment with `proposals`. Use `Host: bearing.invalid`, `X-Bearing-Key` containing the paired secret and `Content-Type: application/json`. No query parameters. Each row below is a whole JSON body, in order. Responses are JSON with `Cache-Control: no-store`. Times in this illustration start at 09:10 UTC.

| POST | Request | HTTP and response |
| --- | --- | --- |
| records | `{"externalId":"R-17","version":1,"lifecycle":"open","title":"Compare totals"}` | 200 `{"code":"recorded"}` |
| records | `{"externalId":"R-17","version":2,"lifecycle":"open","title":"Compare the two reports","dueAt":"2026-12-22T14:00:00+01:00"}` | 200 `{"code":"recorded"}` |
| records · lost reply, restart, retry | `{"externalId":"R-17","version":2,"lifecycle":"open","title":"Compare the two reports","dueAt":"2026-12-22T14:00:00+01:00"}` | 200 `{"code":"recorded"}` |
| records · late | `{"externalId":"R-17","version":1,"lifecycle":"open","title":"Compare totals"}` | 409 `{"code":"stale_version"}` |
| records · disputed tie | `{"externalId":"R-17","version":2,"lifecycle":"completed"}` | 409 `{"code":"version_conflict"}` |
| proposals | `{"externalId":"R-17","version":2,"intent":"suggest","issuedAt":"2026-12-21T09:10:00Z","action":"Find the first row with different totals."}` | 202 `{"code":"received"}` |
| proposals · retry after dismissal | `{"externalId":"R-17","version":2,"intent":"suggest","issuedAt":"2026-12-21T09:10:00Z","action":"Find the first row with different totals."}` | 202 `{"code":"received"}` |
| records · skipped 3 | `{"externalId":"R-17","version":4,"lifecycle":"completed"}` | 200 `{"code":"recorded"}` |
| records | `{"externalId":"R-17","version":5,"lifecycle":"deleted"}` | 200 `{"code":"recorded"}` |

**Alternative at version 2:** send `{"externalId":"R-17","version":2,"intent":"start","issuedAt":"2026-12-21T09:10:00Z"}` **instead of** `suggest` → 202 `{"code":"received"}`. Sending both → second returns 409 `{"code":"proposal_conflict"}`. Neither receipt means the person has seen it.

## What commits

**One identity:** `(sourceId, externalId)`; exact case, stable for life. Never match by title or URL. A new occurrence or reused upstream ID needs a fresh external ID. Each identity has its own increasing positive integer `version`. The operation plus identity plus version is the idempotency key; don't generate a new one on timeout. No separate request ledger or request-ID header.

**Records.** Send current snapshots, not patches. `open` requires a title. Optional `description` is 1–2,000 Unicode code points of nonblank plain text. LF and tab are allowed there; no other controls, invisible formatting or Unicode line separators. Single-line fields never allow tabs or line breaks. The byte limit still applies to the entire JSON body. Missing optional fields clear the previous source values; no local field changes. `scheduledDate` is a day to consider, not a deadline. Use either a whole `deadline` day or a known-offset `dueAt` instant, never both. `order` (smaller first within this source), `importance`, `context` and `estimateMinutes` are hints, not commitments. Equal order conveys no preference. Personal overrides and decisions win locally.

| Against the stored version | Rule |
| --- | --- |
| First or higher, even with gaps | Replace the source snapshot. Intermediate states are unknown; infer no completion, elapsed time or deletion. Invalidate the prior proposal. Even a first `deleted` or `completed` stores an ID/version/lifecycle guard. |
| Equal | Same decoded object → same receipt, no new effects or freshness bump. Different object → `version_conflict`; keep the committed state. Never break a tie by arrival time, importance or lifecycle. |
| Lower | `stale_version`, including a formerly successful retry. Never resurrect an older snapshot. |

An open submission is a candidate, not permission to accept, merge or reopen personal work. A later genuine reopen returns for review. `completed` and `deleted` carry **only** the three required fields; discard source text. Only the chosen lifecycle authority can withdraw linked work from suggestions; reconcile active work privately without stopping it. Secondary records are evidence only. Deletion isn't completion. Neither claims effort, removes personal history or closes a local commitment.

**Proposals.** First check this source's record. Missing or future version → `record_required` (publish the matching snapshot first); older → `stale_version`; equal but terminal → `record_closed`. One slot per open version across both intents. Compare an occupied slot before checking age: exact replay gets the same 202 even after dismissal, use or expiry; any change, including just `issuedAt`, gives `proposal_conflict`. For a new slot require `issuedAt ≤ local now < issuedAt + 15 minutes`, else `outside_window`. Don't refresh the timestamp or invent a version to get another turn.

`suggest` offers the optional action or asks Bearing to surface a next move for this record locally. `start` offers the task for a session. Show at most one quiet option alongside its item when the person chooses to review it; no foregrounding, alert, forced ordering or change to Now. Respect dismissal, deferral, blocks and local readiness without signaling them back. At use, recheck source, version, expiry, permission and personal eligibility. Let the person accept the task separately, edit or ignore the move, then explicitly **Begin** or **Switch** under the normal session rules. Discard stale offers, including ones left open on screen. Never queue a delayed start.

**Atomicity and restart.** The permission check, version/slot comparison, snapshot and proposal guard share one durable transaction; acknowledgement follows commit. Concurrent ties get one commit and the same rules as retries. Equality ignores JSON member order, escaping and whitespace outside strings; decoded values compare exactly, including text and timestamp spelling. The store keeps keyed digests of the latest decoded record and current proposal separately, using canonical JSON ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)). It retains only the current guard and current fields, never a payload history. Permission withdrawal, key changes and expiry discard offer text but retain its spent guard until a higher version. Expiry is checked on restart and before returning items. Personal use and dismissal are local to the browser: the read-only bridge cannot observe them, erase a snapshot on dismissal or arbitrate gestures between independent workspaces. Never reconstruct missing guards by assuming an empty source.

## Sender and recovery

One publisher maintains a durable per-ID counter and a small protected local outbox. Persist the next version and complete snapshot together **before** sending. If upstream events are unordered, treat them as hints to reread authoritative state serially, not as versions. Never sort opaque revisions or use delivery timestamps. If current state can't be established, hold for review. Send proposals only after their snapshot is acknowledged, never as a background campaign.

No internet is needed for a local transfer. If Bearing is shut, keep the latest undelivered snapshot **and the most recent observed terminal transition preceding a later open**, even if other updates coalesce. Serialize deliveries per identity, acknowledging that terminal version before sending the later open. For example, after open v1, deliver observed completion v2 before reopening v3; this restores review rather than auto-resuming accepted work. Resolve any version conflict before proceeding. Drop expired proposals. A state never observed by the sender or between two pulls cannot be reconstructed; don't infer it from a version gap.

On reconnect, compare known IDs with authoritative current records, including explicit removals. Never infer deletion from silence, partial lists or lost permission. The browser shows when a record was received; connection status does not verify the upstream state. Keep working manually if disconnected. Lost counters, restored databases or uncertain identity require stopping delivery and reconciling the authoritative set with the person, not guessing a winning version.

| Failure | Sender action |
| --- | --- |
| 400 `malformed`, 413 `too_large`, 415 `unsupported_media`, 422 `invalid_record` | Correct the request; no partial writes. |
| 401 `unauthorized` | Stop. Missing, wrong, expired and revoked keys look alike; re-pair locally if wanted. |
| 403 `forbidden` | Stop. Wrong namespace, unknown other source and missing permission look alike. Never probe. |
| 409 as above | Discard known superseded deliveries; otherwise reread the source and resolve disagreements before publishing a genuinely newer snapshot. Drop closed, conflicting or expired offers. |
| 409 `source_full` | At 10,000 distinct IDs including terminal guards, reject new IDs only. Review scope locally; never evict a guard to make space. |
| 429 `rate_limited`, 503 `unavailable`, timeout or lost connection | Retry unchanged after `Retry-After` seconds when supplied, otherwise exponential backoff with jitter (1 s to 5 min); pause when disconnected. Never assume a timeout rolled back. |

**Receiver limits.** Authenticate before any source lookup or replay. Rate-limit per source, including retries: 60 records and 6 proposals per rolling minute. Admit one uncompressed UTF-8 JSON object up to 8,192 bytes. Reject malformed framing, duplicate keys and invalid Unicode; reject unknown fields, nulls and coercion. Enforce schema bounds, whole-number values without rounding, real calendar dates and RFC 3339 instants as profiled in the schema, even if a validator treats `format` as advisory. Render text literally. Parse links and require the exact approved host, no credentials, query, fragment or dot segments. Never fetch links; open only by deliberate choice. Return fixed error codes only. No payloads, keys, paths or IDs in logs.

**Revocation and erasure.** Check the live grant at commit, even on existing connections. Rotate or revoke just this source's key locally, or withdraw only proposal permission; cancel its pending offers immediately. Other sources and local work continue. A replacement key for the same source inherits guards, never old permissions by default. **Disconnect this tab** stops browser reads only. Senders can still submit. Stop the service with Ctrl+C, or revoke one source to stop its deliveries. On explicit purge revoke first, retire the namespace permanently, erase source data, keys and guards, and clear the sender's outbox separately. Never replay an old queue into a new pairing. Private history and its export/deletion controls stay local, inaccessible here.

**Compatibility.** `/v1` fixes these meanings. Add only optional, negotiated sender fields within v1; don't send unknown fields to older receivers. Breaking changes need a new major path and explicit migration preserving guards. Never fall back to an unauthenticated or network endpoint.

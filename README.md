# Bearing + Roadmap

A single-person workspace for one trusted computer. **Roadmap** is for choosing projects and a week. **Bearing** is for choosing today’s work, writing, focusing and getting back after interruptions. They run together; no account or hosted service is required.

## Start locally

Use Unix and a supported Node 24 LTS release. In the project directory:

```sh
npm ci
npm run build
npm start
```

Open [Bearing](http://127.0.0.1:47372/) or [Roadmap](http://127.0.0.1:47372/roadmap) using the exact address printed. Keep the terminal private. The home defaults to `~/.bearing`; use `BEARING_HOME` for a different [private directory](docs/integrations/api.md#send-a-first-item), `PORT` for a different loopback port. Use one server per home. If startup fails, check ownership, permissions and port use **before** changing anything. Don’t remove `guard.key`, replace the database or point another instance at live storage.

- **Try switching before connecting:** click the rotating nameplate or use **Alt + /** (Option + / on Mac). A plain flip resumes where you left off. **Task update → See in Roadmap** highlights the matching Desk task. **See in Bearing** inspects it without starting work. The Desk overview shows titles, project names and status in this tab; it doesn’t copy tasks into the library. To use Bearing offline, open `dist/bearing/index.html` after building. App switching needs the local server.
- **Share a list:** in Bearing, **Upcoming → Connect library** with the **Library code**. In Roadmap, **Connect Roadmap** with the separate **Roadmap code**. Neither app forwards credentials. Use the **Web code** only for optional inbox, Calendar or pickup access. Codes are kept in memory, expire after 30 idle minutes per permission or on restart, and never belong in links, issues or a sender. Save work before reloading or restarting.
- **Choose a week:** adding to **My week** doesn’t add a deadline, book time or reorder Main. If Bearing’s Today is empty, one eligible weekly task and its next action are offered. Pick **Today** to commit. Old intentions stay put until you choose **Move to this week** in Roadmap’s review.
- **Check blocked work:** after three local calendar days, **Task review → Checks** raises the urgency of checking a wait or follow-up. **Checked** restarts the reminder without unblocking, changing importance or messaging anybody. Old undated waits start counting on first use. It’s an in-app reminder, not a background alarm.
- **Clear the backlog:** **Task review → Week / Month** is always available. Bearing nudges at the end of the week or month. Swipe right to keep the suggestion, left to archive. On a focused card use arrows, **1–4** for the matrix or **Space** to skip. “Let go” is a label; archive is explicit. **Undo archive** or find the item under **Archive → Restore**. Restoring doesn’t recreate bookings. Main, active rounds, save points and the last task on Desk have safeguards.

**Storage:** the sample is disposable. My day and its private drafts stay in the tab unless you opt into plain-text browser storage. The connected personal library and local intake are stored on disk even if browser saving is off. Neither a task export nor a database backup includes all browser work. No cross-device sync. See [the data boundary](docs/architecture/roadmap-contract.md), [Bearing controls](docs/architecture/design.md) and [the review rules](docs/architecture/decisions.md).

## Run both apps with Docker

Use a trusted Docker Engine 28+ or current Docker Desktop with Compose v2 or newer. Leave loopback ports 47372 (apps) and 47371 (optional Calendar callback) free. Stop native serving first. Set `TZ` to the same IANA zone as the browser for day boundaries, repeating work and reviews. Compose defaults to UTC.

```sh
export TZ=America/New_York   # replace with your local zone
# Use the same project directory/name on subsequent runs.
docker compose up --build -d --wait
docker compose exec -T bearing cat /run/bearing/codes
```

Use the same links and controls as above. The second command shows private codes only to the operator; don't send it to logs. Codes rotate on container recreation. One non-root container serves both apps, SQLite and the optional local integrations. The read-only image contains no user workspace; `bearing-data` holds the private home. This starts a **separate library** from a native install. Don't run a second writer, share Docker access, expose the socket over TCP, change to host networking, proxy these ports, or put the service on a public network. This is not a multi-user web deployment.

```sh
docker compose ps
docker compose down    # stops and removes the service, keeps the named volume
```

**Before upgrading:** stop the writer. Take a private, encrypted, offline backup of the whole named volume (or native home), including SQLite side files, the matching guard key and any installed OAuth client. Exclude the transient socket. Keep the previous image digest and configuration. Test restoring into a separate stopped volume with the original ownership (UID/GID 1000 in Docker), directory mode `0700`, file mode `0600`. Verify known non-sensitive tasks with a fresh connection before retiring the backup. Never use `down -v`, volume pruning or a live database copy for upgrades. Roll back the image **and** its corresponding stopped backup together.

## Integrations and delivery

[Local senders](docs/integrations/api.md) use a write-only Unix socket and per-source credentials. [SOC pickup cues](docs/integrations/api.md#soc-pickup-cues) need an approved tool reporting explicit self-claims. No provider is connected by default. [Calendar](docs/integrations/connectors.md) reads primary busy times only. In Docker the socket stays inside the private home: substitute `docker compose exec -T bearing node server/source.js` for `npm run --silent source --`. Use native mode for a host-side socket adapter. To provision a reviewed Calendar desktop client without putting it in a build context:

```sh
docker compose exec -T bearing sh -c 'umask 077; set -C; cat > "$BEARING_HOME/google.json"' < /private/path/google.json
```

## Repository layout

- [bearing/](bearing/) — daily desk, projects, planning, focus, interruptions and [worlds](bearing/worlds/). Start at [main.ts](bearing/main.ts).
- [roadmap/](roadmap/) — [connected library](roadmap/library/) and the separate [planning prototype](roadmap/prototype/). [main.ts](roadmap/main.ts) loads only the selected app.
- [common/](common/) — shared models, library commands, review rules, navigation, controls and styles.
- [server/](server/) — [local service](server/main.ts), API, SQLite storage, Calendar and SOC integrations.
- [tests/](tests/) — tests by owner, with cross-app browser journeys in [e2e/](tests/e2e/).
- [scripts/](scripts/) — build, import checks and container smoke test. `dist/` is generated, not committed.
- [docs/](docs/) — [architecture](docs/architecture/), [integrations](docs/integrations/) and [deployment](docs/deployment/).

Run all commands from the repository root. `npm run check` type-checks the project and enforces the import boundary: each app and the server may import their own code and `common/`, never each other. `common/` cannot depend on any of them.

`npm run build` checks and bundles both clients. `npm test` runs model and server tests. For browser journeys, install Chromium with `npx playwright install chromium` and run `npm run test:ui`. The isolated Docker smoke check is `node scripts/smoke-compose.mjs`. The separate `npm run preview:roadmap` design study uses fictional data, not your connected library.

See [private GitHub delivery and release gates](docs/deployment/release.md) before sharing any code or images. Review artwork, fonts, engine source, dependency licenses and private material first. Nothing publishes on push.

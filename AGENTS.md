# Working on Bearing and Roadmap

These instructions apply to the whole repository. Both apps run on one trusted computer for one person. Start with the [README](README.md) for setup and the [data boundary](docs/architecture/roadmap-contract.md) before changing how the apps share work.

## Where changes belong

- **[Bearing](bearing/main.ts)** owns today’s desk, projects, planning, focus and interruptions. Keep world-specific code in `bearing/worlds/<world>/`. Bearing must also work offline from `dist/bearing/index.html` without a server.
- **[Roadmap](roadmap/main.ts)** owns longer-term planning. The installed `/roadmap` opens `roadmap/library/`. The standalone study starts in `roadmap/prototype/`. Never initialize the study or load its sample data into the connected workspace.
- **[Common](common/)** owns shared contracts, library commands, priorities, navigation, components and styles. Share a rule here rather than implementing it differently in each app. Keep single-app behavior with its owner.
- **[Server](server/main.ts)** owns request validation and permissions in `server/api/`, SQLite in `server/database/`, and Calendar and SOC adapters in `server/integrations/`. Serve only the explicit [asset allowlist](server/assets.ts), never a source directory.

Bearing, Roadmap and the server may each import their own code and `common/`, never each other. `common/` must not import any of them. This includes type-only imports, dynamic imports and CSS. Move shared contracts to `common/models/` rather than weakening the [boundary check](scripts/check-boundaries.mjs).

## Coding conventions

- Use strict TypeScript with erasable syntax, ES modules, explicit `.ts` extensions for relative imports and `import type` for types. Follow the neighboring module’s style. Use `.mjs` for Node tooling and Playwright specs.
- Use the single root `package.json` and `package-lock.json`. Edit source, not `dist/`. Keep the vendored arcade worker, corresponding source and license notices together; the normal build does not regenerate the worker.
- Preserve task IDs, revisions and existing saved data. Keep private Desk drafts out of the shared library. Switching apps must not start work, copy tasks or discard an edit. Choosing a week does not schedule a task for today.
- For API changes, update the affected clients and [API contract](docs/integrations/api.md) together. For UI changes, preserve keyboard access, focus restoration and narrow-screen behavior.

## Verification

Run commands from the repository root on Unix with Node 24 LTS. Use `npm ci` for a fresh checkout. Choose checks that exercise the change and its callers:

| Change | Check |
| --- | --- |
| Types, imports or module moves | `npm run check` checks boundaries, TypeScript and the worker. |
| Client code, styles or served assets | `npm run build` includes the checks and rebuilds both clients. Rebuild before browser or asset tests. |
| Model or server behavior | Run the relevant files, e.g. `node --test tests/server/store.test.ts`. `npm test` runs all model and server tests. |
| Browser behavior | Install Chromium once with `npx playwright install chromium`. Run the relevant specs, e.g. `npm run test:ui -- paired.spec.mjs` for switching. `npm run test:ui` runs all journeys. |
| Container, packaging or startup | With Docker Compose and loopback ports 47371–47372 free, run `node scripts/smoke-compose.mjs`. It creates and removes its own test project. |
| Documentation only | Check local links, paths and commands against the files they describe. |

Use `npm start` for the installed apps and `npm run preview:roadmap` only for the fictional study. Exercise the actual surface you changed. Test offline Bearing separately when changing its assets or startup. See [CI](.github/workflows/ci.yml) for the full check sequence.

## Privacy and Git

- Use fictional fixtures and a disposable, private `BEARING_HOME` outside the checkout for manual testing. Never run a second writer against a live home, remove `guard.key`, or delete a personal Docker volume.
- Keep the service on loopback. Keep Web, Library and Roadmap codes separate. Never put codes, sender keys, OAuth credentials or personal data in URLs, logs, screenshots, commits or issues.
- Keep `local/`, research, exports, databases, user game data and generated artifacts out of Git. Check [.gitignore](.gitignore) and the separate [Docker allowlist](.dockerignore) when adding files. The prototype fixture is bundled; use fictional data only.
- Preserve unrelated edits. Commit only files and hunks for the task. Report checks run and any gaps. Push only when requested, respect branch protections and never force-push. A source push is not permission to tag, publish an image or change visibility. Follow the [release checklist](docs/deployment/release.md) for distribution.

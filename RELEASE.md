# Releasing Bearing and Roadmap

Start with a **private source repository**. The second decision is whether to distribute an image to specific people. Neither decision authorizes making code, images, issues or screenshots public. This checklist is not a license or a statement of clearance.

## Before anything leaves the machine

- **Review the audience and rights.** Get approval for this code and a licensing decision for the project itself; `private: true` in `package.json` only guards npm publishing. Review names, logos, text, scenes and art, including Middle-earth, Star Wars, Portal/GLaDOS and DOOM, even when rendered in ASCII. Obtain permission or replace disputed material before distribution. A private repository is not a workaround for missing rights.
- **Keep the notices and source.** `work/arcade.js` is a vendored worker, not part of the normal UI rebuild. Review it together with all of `work/engine/`, including `COPYING`, `THIRD-PARTY.txt`, `doomgeneric-src.tar.gz`, the worker and build instructions. Verify provenance, corresponding source and GPL obligations for each delivery channel. No user game files (WADs, packs, extracted art or recordings). Retain the OFL notices alongside Geist, JetBrains Mono and Pixelify Sans in `work/fonts/`.
- **Review the supply chain.** Check `package-lock.json` registry URLs, integrity hashes, install scripts, dependency changes and advisories. Review licenses and attribution for bundled dependencies (including Dagre/Graphlib, Floating UI, Tailwind and Fontsource), the Node/Debian base and the built image. Supply all required notices and source to recipients before release. Review pinned Actions revisions and update the Node patch and Docker base digest together. Do not regenerate the lockfile in CI.
- **Separate private material.** Keep `BEARING_HOME`, database and side files, `guard.key`, `google.json`, sender keys, unlock codes, `.env`, exports, backups and Docker volumes outside the source tree. Exclude research, reviews, trials, logs, screenshots, traces and local design captures. Review fixtures and documentation for real names, work details and internal links. `work/preview/sample.json` is compiled into the client: use fictional examples only. Do not upload a workspace archive or a container snapshot.

## Select the source

Use an authorized GitHub account (`gh auth status`). Run the following from a **separate clean parent directory**. Pick one path, substituting the approved owner and repository name. Never replace a remote, force-push, or import an unrelated history to publish this folder.

**New destination:** create an empty private repository, then work in its clone.

```sh
gh repo create OWNER/bearing --private --clone
cd bearing
```

**Existing destination:** confirm the owner, private visibility and default branch first. For an existing project, start a review branch from the current default branch; reconcile files rather than overwriting its policies, license or workflows.

```sh
gh repo view OWNER/bearing --json nameWithOwner,visibility,defaultBranchRef
gh repo clone OWNER/bearing
cd bearing
git switch -c review/bearing-release
```

Copy only the reviewed files below into the clone. Review any extra project licenses, notices and documentation separately and include those required for distribution. Keep the real source, tests, engine archive, fonts and lockfile. `npm run build` regenerates `work/bearing.js`, `work/bearing.css` and `work/preview/build/`.

```sh
git add -- .gitignore .dockerignore Dockerfile compose.yaml README.md RELEASE.md DESIGN.md \
  package.json package-lock.json tsconfig.json \
  .github/workflows/ci.yml .github/workflows/release.yml .github/scripts/smoke-compose.mjs \
  work/src work/tests work/e2e work/boards.html work/tasks.schema.json \
  work/preview/build.mjs work/preview/index.html work/preview/sample.json \
  work/fonts work/arcade.js work/engine \
  work/openapi.yaml work/api.md work/connectors.md work/decisions.md work/sessions.md \
  work/roadmap-contract.md work/roadmap.md \
  work/roadmap-inbox.svg work/roadmap-week.svg work/roadmap-year.svg
git status --short --ignored
git ls-files
git diff --cached --stat
git diff --cached
```

Inspect binary and archive contents separately. Check links to local studies and exclude or redact private references rather than including research to satisfy a link. Scan the selected files **and existing Git history** with an approved secret scanner in redacted mode. `.gitignore` does not protect tracked files or history. Stop on a disclosure, revoke/rotate credentials and resolve the exposure before sharing. Check `.dockerignore` independently: only reviewed build inputs should enter Docker.

## Check and push the source

Use a disposable checkout with Node **24.24.0**, Docker Engine and Compose v2 on Linux, with loopback ports 47371 and 47372 free. Run the browser dependency installer on a disposable runner; it can install system packages.

```sh
npm ci
npm run build
npm test
./node_modules/.bin/playwright install --with-deps chromium
npm run test:ui -- --forbid-only --workers=2
node .github/scripts/smoke-compose.mjs
```

The smoke check builds an isolated Compose project, probes Bearing and Roadmap and their bundles, checks the local Calendar callback with a synthetic client (no Google sign-in), and writes a fictional capture in Bearing. It recreates the container, rejects the old code and reads the capture in Roadmap, then removes the test project and volume. Never use `down -v` on a personal installation. Keep debug tracing off; don't paste codes, private responses or test artifacts into Actions logs or issues.

After reviewing the staged snapshot and checks, commit it with `git commit -m 'Prepare Bearing and Roadmap for private distribution'`. Choose **one** push path.

For a new empty repository:

```sh
git branch -m main
git push -u origin main
```

For an existing repository:

```sh
git push -u origin review/bearing-release
gh pr create --fill
```

Protect the default branch, require review and both [CI](.github/workflows/ci.yml) jobs, restrict workflow changes, and enable secret scanning and push protection where available. Keep default workflow permissions read-only. CI runs on branch pushes and pull requests without publishing. Keep npm private.

## Optional: publish an approved Linux/amd64 image

1. Restrict `v*` tag creation to maintainers and prevent moving or deleting tags. Enable [release immutability](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/establish-provenance-and-integrity/prevent-release-changes) **before** making a release. Ensure [the workflow](.github/workflows/release.yml) is on the default branch and in the approved commit.
2. Create a protected [GitHub environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) named `ghcr`: allow only `v*` **tags**, require an independent reviewer, prevent self-review and disable bypass. Only there, set the environment variable `GHCR_PUBLISH_ENABLED` to `true`. If private-repository protection rules are unavailable on your plan, leave publication disabled; don't make the repo public to bypass this.
3. Check the lowercase `ghcr.io/owner/bearing` namespace. Confirm any existing package is private, linked to this repository and grants its Actions workflow write access. Restrict other writers. [New GHCR packages default to private](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#pushing-container-images); verify visibility and inherited access after publishing. No PAT or production credentials belong in CI.
4. Select an approved full commit SHA from the protected default branch with green checks. Pick a fresh stable `vMAJOR.MINOR.PATCH` version. Prepare a draft and review its notes, notices, corresponding source and assets **before** publishing it. Changes to release assets and the Git tag will be locked.

   ```sh
   tag=v1.0.0
   gh release create "$tag" --target APPROVED_FULL_COMMIT_SHA --draft --title "$tag" --generate-notes
   # Only after review:
   gh release edit "$tag" --draft=false
   gh workflow run release.yml --ref "$tag" -f confirm="$tag"
   ```

5. Check the tag, commit, CI and rights review again before approving the environment deployment. Neither a push nor a GitHub Release alone pushes an image. Manual dispatch validates the immutable non-prerelease and reruns CI on its commit. Only the publish job gets `packages: write`. It loads the smoke-tested image from that run's one-day artifact, checks for an existing tag and pushes only the exact version, never `latest`. If the artifact has expired, dispatch a new run after checking that no tag was pushed.
6. Record the `ghcr.io/owner/bearing@sha256:…` reference from the run summary with the source commit in the release notes. **Deploy by digest.** GitHub release immutability protects the Git tag, not registry tags. This workflow serializes same-tag runs and refuses replacement, but cannot prevent writes by other registry publishers. Verify the digest and private access, back up the complete stopped data volume, and test restore on a disposable copy before upgrading. Roll back using the previous digest and its compatible backup, not by retagging an image.

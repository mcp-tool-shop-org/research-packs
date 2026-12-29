# research-packs: how it works

Mapped at 2026-12-29 from commit cf1f97d by Atlas 1.28.0.

## What this is

7 parts, mostly JSON data (1168 files) and Markdown (431); code in HTML (174), JavaScript (15), Astro (3), CSS (2) and TypeScript (2). Work enters through 3 doors; the busiest is Verify, which reaches 4 parts. It deploys a site to GitHub Pages.

## What changed since 2026-12-29 (43e8404)

- Verify now also runs site/astro.config.mjs, site/src/ and tests/docs-integrity.test.mjs.
- Verify now also checks eslint.config.mjs, scripts/ and tests/.
- .github/workflows/verify.yml is now also read by tests/docs-integrity.test.mjs.
- README.es.md is now read by tests/docs-integrity.test.mjs.
- README.fr.md is now read by tests/docs-integrity.test.mjs.
- And 22 more new writers and readers of places.
- 6 files added and 36 changed content, across 7 parts.

## What comes in

1. **Verify.** On a pull request to main; on a push to main; or by hand. Runs scripts/verify-catalog.mjs, scripts/verify-pack.mjs, site/astro.config.mjs and 8 more; checks eslint.config.mjs, scripts/ and tests/.
2. **Deploy site to GitHub Pages.** On a push to main touching 2 paths; or by hand. Runs site/astro.config.mjs and site/src/.
3. **OpenSSF Scorecard.** On a `branch_protection_rule` event; on a schedule (`41 21 * * 5`), Friday at 21:41 UTC; or by hand. Runs no file this map can see.

## What happens through Verify

1. The workflow runs scripts/verify-catalog.mjs and scripts/verify-pack.mjs in scripts, site/astro.config.mjs and site/src/ in the site, and 6 files in tests; it checks eslint.config.mjs in the repository root, scripts/ in scripts and tests/ in tests.
   1. Inside scripts/verify-catalog.mjs, `verifyCatalog` does, in order: `parseCatalog` and `parseManifest`.
   2. Inside scripts/verify-pack.mjs, `verifyPack` does, in order: `parseManifest` and `generateReadme`.
2. It uploads coverage to Codecov.

## Who reads the results

Verify writes nothing this map can see.

## The other doors

**Deploy site to GitHub Pages** runs site/astro.config.mjs and site/src/, and deploys the site.

**OpenSSF Scorecard** runs no file this map can see and uploads a SARIF report to code scanning.

## What breaks what

- **the site** is imported by no other part and sits on the path of 2 doors.
- **scripts** is imported only from tests, by 1 part (tests), and sits on the path of 1 door.

## What tends to change together

No two source files changed together often enough to name.

Window: 180 days; a pair counts from 3 shared commits, since the window holds fewer than 30 qualifying commits.

## What no test touches

Every code part is imported by at least one test.

## Written but never read

No place this map can see is written, so none goes unread.

## Helpers that look duplicated

No two parts export a helper that looks alike.

## Generated, never hand-edited

Nothing in this repository writes to a tracked place this map can see.

## Hand-authored

People write .github/, docs/, the repository root and site/. Nothing in this repository writes to them. The data in packages/ is written by no code this map names.

## Where to start

.github/workflows/verify.yml → scripts/verify-catalog.mjs → scripts/manifest-schema.mjs

Read those in order to follow one pull request end to end.

## What this map cannot see

- 1 read uses a path built at run time and is not named here.
- 1 write and 24 reads go to a path their caller passes, not to this repository.
- 2 commands are built at run time and not followed, all of them in tests.
- Statistics confidence is low: fewer than 30 qualifying commits in the window, and fewer than 25 source files reach 10 revisions.

Regenerate with `npx --yes @dogfood-lab/atlas map`.

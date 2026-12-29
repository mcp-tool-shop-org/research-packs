---
title: Reference
description: Pack manifest schema, admission contract, and verify-pack command reference.
sidebar:
  order: 3
---

## Admission contract

No pack is admitted to `packages/` without all five of the following files:

| File | Purpose |
|------|---------|
| `pack/audits/freeze-receipt.json` | sha256 fingerprints, externally verifiable |
| `synthesis/final-report.md` | Citation-clean, claim-traceable synthesis |
| `synthesis/decision-brief.md` | Handoff-mode decision summary |
| `pack.manifest.json` | Canonical per-package metadata |
| `README.md` | Human-readable synthesis derived from final-report |

Half-frozen packs do not get a directory.

## pack.manifest.json schema

```json
{
  "name": "string",
  "topic": "string",
  "frozen_at": "ISO 8601 datetime",
  "research_os_version": "string",
  "sections": [
    {
      "id": "string (min 1 char)",
      "accepted_claims": "integer ≥ 0",
      "gate": "pass | warn | fail | blocked | pass_with_waiver",
      "synthesis_eligible": "boolean"
    }
  ],
  "totals": {
    "sections": "integer ≥ 1 (= sections.length)",
    "accepted_claims": "integer ≥ 0 (= sum of sections[].accepted_claims)",
    "dispositioned": "integer ≥ 0",
    "unresolved_contradictions": "integer ≥ 0",
    "preserved_contradiction_records": "integer ≥ 0 (optional; omitted when zero)"
  },
  "freeze_receipt_sha256": "64-char lowercase hex (/^[a-f0-9]{64}$/)",
  "operator_notes": "string (defaults to empty string)"
}
```

The schema (`PackManifestSchema` / `parseManifest`) is enforced at verify time via Zod in `scripts/manifest-schema.mjs`, including `sections` having at least one item (`min(1)`). A manifest that fails schema validation causes `verify-pack` to FAIL before any fingerprint checks run.

### Gate values

| Value | Meaning |
|-------|---------|
| `pass` | All gate checks passed |
| `warn` | Gate passed with non-blocking warnings (e.g. source freshness, publisher diversity) |
| `fail` | Gate failed — section should not be cited |
| `blocked` | Section could not be gated (upstream dependency missing) |
| `pass_with_waiver` | Gate passed with an explicit operator waiver on record |

All 8 sections of the v0.1 self-dogfood pack gate at `warn`.

## verify-pack command

```bash
node scripts/verify-pack.mjs <package-dir> [<package-dir> ...]
node scripts/verify-pack.mjs --help
```

### Steps

1. **Admission contract check** — refuses if any of the 5 required files are missing or unlisted package files are present outside `pack/`, `synthesis/`, `pack.manifest.json`, `README.md`, and `docs/how-to-read-this.md`
2. **Schema validation** — parses `pack.manifest.json` via Zod (including cross-checking `totals.sections` and `totals.accepted_claims` against `sections[]`); refuses on violation
3. **Receipt hash & verdict check** — computes sha256 of `freeze-receipt.json`, compares to `manifest.freeze_receipt_sha256`, and requires `verdict: "frozen"` with no failing `integrity_checks`
4. **Artifact & audit digest re-verification** — recomputes sha256 of every fingerprinted artifact and published synthesis copy; for non-legacy packs requires complete `pack/` coverage plus non-missing raw-byte `pack_audit_hash` and `handoff_hash`
5. **README integrity check** — verifies `README.md` matches the deterministic output of `scripts/summarize-pack.mjs`

### Output

```
PASS  <pack-name>
      sections=N accepted_claims=N artifacts_verified=N
      receipt_sha256=<64-char hex> (<bytes> bytes)
```

Or on failure:

```
FAIL  <pack-name>
      <reason>
```

Exit code 0 = all packs PASS. Exit code 1 = any FAIL.

### Historical baseline

New packs fingerprint the post-freeze `research.yaml` and all files under `pack/` except `audits/freeze-receipt.json`. The four historical packs pinned in `scripts/legacy-inventory.json` retain their published baselines against drift.

## verify-catalog command

```bash
node scripts/verify-catalog.mjs [repo-root]
node scripts/verify-catalog.mjs --help
```

Verifies `catalog.json` against `CatalogSchema` (`parseCatalog` in `scripts/manifest-schema.mjs`) and confirms every published `packages/<name>/pack.manifest.json` matches (no missing/extra/duplicate entries; topic, `frozen_at`, `link`, and `totals` match).

## summarize-pack command

```bash
node scripts/summarize-pack.mjs <package-dir>
node scripts/summarize-pack.mjs --help
```

Derives a deterministic README from `synthesis/final-report.md` + `pack.manifest.json`. Same inputs always produce the same output — load-bearing for `research-os pack publish` automation (Experiment 2).

## catalog.json

Machine-readable index of every admitted pack, validated by `CatalogSchema` (`packs` array with `min(1)` entries and `link` matching `/^packages\/[A-Za-z0-9][A-Za-z0-9._-]*\/?$/`):

```json
{
  "packs": [
    {
      "name": "string",
      "topic": "string",
      "frozen_at": "ISO 8601 datetime",
      "totals": {
        "sections": N,
        "accepted_claims": N,
        "dispositioned": N,
        "unresolved_contradictions": "N (optional)",
        "preserved_contradiction_records": "N (optional)"
      },
      "link": "packages/<name>/"
    }
  ]
}
```

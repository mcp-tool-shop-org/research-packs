---
title: Reading Packs
description: How to navigate the three lanes of a frozen research pack.
sidebar:
  order: 2
---

Each pack is built for three different readers. The same evidence is accessible at different depths depending on what you need.

## Lane 1 — Public synthesis

*For humans who want the answer.*

Start here:

```
packages/<pack-name>/README.md
packages/<pack-name>/synthesis/final-report.md
packages/<pack-name>/synthesis/decision-brief.md
```

`README.md` is a human-readable synthesis derived from `final-report.md`. It cites accepted claims by ID (e.g. `[claim:clm_c1e29cfcaa1e_ollama_intern_2]`) so every statement is traceable. If you only want the conclusions without touching the evidence, read Lane 1.

`decision-brief.md` is the handoff-mode summary — a compact document for decision-makers that states the question, the decision, and the key supporting claims.

## Lane 2 — Frozen evidence pack

*For people who want to audit the claims.*

The full evidence is in `pack/`:

```
pack/
  research.yaml                         # full pack metadata and run configuration
  sections/
    <section-id>/
      sources.jsonl                     # source URLs and references for this section
      claims.jsonl                      # extracted claims (candidate + accepted + rejected)
      claim-reviews.jsonl               # adversarial reviewer verdicts, reasons, overrides
      claim-triage.jsonl                # triage dispositions, append-only
      claim-synthesis-dispositions.jsonl # synthesis exclusion dispositions (when present)
      contradiction-resolutions.jsonl   # contradiction resolution ledger (when present)
      gates.yaml                        # section-level gate configuration
  evidence/
    source-cards/                       # one JSON per source (metadata, key_points, publisher)
    excerpts/                           # deterministic excerpt ledgers (ex_<hash>_NNN)
    fetch-log.jsonl                     # every fetch attempt with HTTP status
  audits/
    freeze-receipt.json                 # sha256 fingerprints of all artifacts
    pack-audit.json                     # pack-level readiness rollup
    <section-id>-gate.json              # per-section gate result
    <section-id>-review.json            # per-section review summary
  handoffs/
    cowork-handoff.json                 # cowork mode decision and forbidden actions
    cowork-master.md                    # operational instructions rendered from research truth
  synthesis/
    final-report.md                     # citation-clean synthesis (same as Lane 1)
    decision-brief.md                   # decision summary
    cross-section-map.json
    cross-section-map.md
    working-report.md
```

### Claim IDs

Every accepted claim has an ID in the format `clm_<source_id_hex>_<extractor>_<n>` and is cited in synthesis prose as `[claim:clm_<source_id_hex>_<extractor>_<n>]`. The `<source_id_hex>` is the first 12 hex characters of the sha256 of the source URL, and `<n>` is the sequence number within the section.

To trace a claim cited in `final-report.md`:
1. Note the claim ID (e.g. `clm_c1e29cfcaa1e_ollama_intern_2`)
2. Search `pack/sections/<section-id>/claims.jsonl` for that ID to see the full claim text and evidence span
3. Check `pack/sections/<section-id>/claim-reviews.jsonl` for the adversarial reviewer's verdict and reason
4. Trace the `source_id` in `pack/evidence/source-cards/` and `pack/evidence/excerpts/` to reach the original source

### Dispositioned claims

Some claims are dispositioned rather than accepted or rejected — for example, `out_of_bounds_regression_fixture` marks claims that are intentionally excluded from synthesis but preserved as regression fixtures. These must not be cited. The disposition type and reason are recorded in `pack/sections/<section-id>/claim-synthesis-dispositions.jsonl`.

## Lane 3 — Method proof

*For people evaluating research-os itself.*

The top-level `docs/` and `catalog.json` are the method-evaluation surface:

```
catalog.json                    # machine-readable pack index
docs/
  how-to-read-a-pack.md         # this pack's structure explained
  artifact-contract.md          # admission contract and manifest schema
  source-quality-notes.md       # findings on source quality across arcs
  operator-playbook.md          # operating doctrine from running packs to freeze
```

`source-quality-notes.md` accumulates findings from each research arc — patterns in source quality, discovery fallbacks, contradiction rates. `operator-playbook.md` distills the operating decisions that aren't obvious from the spec.

## Verifying integrity

Before trusting any claim, verify the pack:

```bash
node scripts/verify-pack.mjs packages/<pack-name>
```

A PASS means the pack's contents are byte-identical to what was frozen. A FAIL means an artifact was modified after freeze — treat the pack as untrusted.

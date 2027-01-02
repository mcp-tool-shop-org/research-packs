/**
 * setup-mock-pack.mjs — Creates a valid mock pack with correct sha256 fingerprints.
 *
 * Call buildMockPack(tmpDir) to create a complete, verify-pass-ready pack
 * in a given directory. Returns the freeze_receipt_sha256 for assertions.
 */

import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { generateReadme } from '../../scripts/summarize-pack.mjs';

function sha256(content) {
  const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
  return { hash: createHash('sha256').update(buf).digest('hex'), bytes: buf.length };
}

function write(filePath, content) {
  mkdirSync(filePath.replace(/[/\\][^/\\]+$/, ''), { recursive: true });
  const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
  writeFileSync(filePath, buf);
  return sha256(buf);
}

export function buildMockPack(dir) {
  const canonicalFiles = {};

  // Canonical artifacts (live inside pack/)
  const researchYaml = 'research_os_version: 0.1.0\ntopic: mock\nfrozen_at: 2026-01-01T00:00:00.000Z\nsections:\n  - id: 01-intro\n    status: frozen\n';
  canonicalFiles['research.yaml'] = write(join(dir, 'pack/research.yaml'), researchYaml);

  const claimsContent = '{"claim_id":"clm_mock_001","text":"mock claim"}\n';
  canonicalFiles['sections/01-intro/claims.jsonl'] = write(join(dir, 'pack/sections/01-intro/claims.jsonl'), claimsContent);

  const sourcesContent = '{"source_id":"src_mock_001","url":"https://example.com"}\n';
  canonicalFiles['sections/01-intro/sources.jsonl'] = write(join(dir, 'pack/sections/01-intro/sources.jsonl'), sourcesContent);

  const reviewsContent = '{"claim_id":"clm_mock_001","decision":"accepted_for_synthesis"}\n';
  canonicalFiles['sections/01-intro/claim-reviews.jsonl'] = write(join(dir, 'pack/sections/01-intro/claim-reviews.jsonl'), reviewsContent);

  const gatesYaml = 'min_sources: 4\n';
  canonicalFiles['sections/01-intro/gates.yaml'] = write(join(dir, 'pack/sections/01-intro/gates.yaml'), gatesYaml);

  // Pretty-printed JSON audit and handoff artifacts (raw bytes hashed)
  const packAuditJson = JSON.stringify(
    { pack_id: 'mock0001', verdict: 'ready_for_synthesis', synthesis_allowed: true },
    null,
    2,
  ) + '\n';
  canonicalFiles['audits/pack-audit.json'] = write(join(dir, 'pack/audits/pack-audit.json'), packAuditJson);

  const handoffJson = JSON.stringify(
    { pack_id: 'mock0001', mode: 'synthesis_ready', synthesis_allowed: true },
    null,
    2,
  ) + '\n';
  canonicalFiles['handoffs/cowork-handoff.json'] = write(join(dir, 'pack/handoffs/cowork-handoff.json'), handoffJson);

  const receiptMd = '# Freeze Receipt: mock\n\n**Verdict:** [FROZEN]\n';
  canonicalFiles['audits/freeze-receipt.md'] = write(join(dir, 'pack/audits/freeze-receipt.md'), receiptMd);

  // Synthesis files (fingerprinted in synthesis_hashes, live inside pack/synthesis/)
  const finalReport = '# Final Report\n\n## Summary\n\nThis is a mock final report for testing.\n\nKey finding: everything works.\n\n## Body\n\nMock body.\n';
  const decisionBrief = '# Decision Brief\n\nNo waivers active.\n';
  const crossSectionMap = '{"sections":[]}\n';
  const crossSectionMapMd = '# Cross-Section Map\n\nMock.\n';
  const workingReport = '# Working Report\n\nMock.\n';

  canonicalFiles['synthesis/final-report.md'] = write(join(dir, 'pack/synthesis/final-report.md'), finalReport);
  canonicalFiles['synthesis/decision-brief.md'] = write(join(dir, 'pack/synthesis/decision-brief.md'), decisionBrief);
  canonicalFiles['synthesis/cross-section-map.json'] = write(join(dir, 'pack/synthesis/cross-section-map.json'), crossSectionMap);
  canonicalFiles['synthesis/cross-section-map.md'] = write(join(dir, 'pack/synthesis/cross-section-map.md'), crossSectionMapMd);
  canonicalFiles['synthesis/working-report.md'] = write(join(dir, 'pack/synthesis/working-report.md'), workingReport);

  // Build the freeze receipt
  const receipt = {
    pack_id: 'mock0001',
    pack_topic: 'A mock research topic for testing purposes',
    frozen_at: '2026-01-01T00:00:00.000Z',
    verdict: 'frozen',
    sections: [
      { section_id: '01-intro', status: 'frozen', accepted_claims: 5 },
      { section_id: '02-methods', status: 'frozen', accepted_claims: 3 },
    ],
    pack_audit_hash: canonicalFiles['audits/pack-audit.json'].hash,
    handoff_hash: canonicalFiles['handoffs/cowork-handoff.json'].hash,
    canonical_artifact_hashes: [
      { path: 'research.yaml', sha256: canonicalFiles['research.yaml'].hash, bytes: canonicalFiles['research.yaml'].bytes },
      { path: 'audits/pack-audit.json', sha256: canonicalFiles['audits/pack-audit.json'].hash, bytes: canonicalFiles['audits/pack-audit.json'].bytes },
      { path: 'audits/freeze-receipt.md', sha256: canonicalFiles['audits/freeze-receipt.md'].hash, bytes: canonicalFiles['audits/freeze-receipt.md'].bytes },
      { path: 'handoffs/cowork-handoff.json', sha256: canonicalFiles['handoffs/cowork-handoff.json'].hash, bytes: canonicalFiles['handoffs/cowork-handoff.json'].bytes },
      { path: 'sections/01-intro/claims.jsonl', sha256: canonicalFiles['sections/01-intro/claims.jsonl'].hash, bytes: canonicalFiles['sections/01-intro/claims.jsonl'].bytes },
      { path: 'sections/01-intro/sources.jsonl', sha256: canonicalFiles['sections/01-intro/sources.jsonl'].hash, bytes: canonicalFiles['sections/01-intro/sources.jsonl'].bytes },
      { path: 'sections/01-intro/claim-reviews.jsonl', sha256: canonicalFiles['sections/01-intro/claim-reviews.jsonl'].hash, bytes: canonicalFiles['sections/01-intro/claim-reviews.jsonl'].bytes },
      { path: 'sections/01-intro/gates.yaml', sha256: canonicalFiles['sections/01-intro/gates.yaml'].hash, bytes: canonicalFiles['sections/01-intro/gates.yaml'].bytes },
    ],
    synthesis_hashes: [
      { path: 'synthesis/final-report.md', sha256: canonicalFiles['synthesis/final-report.md'].hash, bytes: canonicalFiles['synthesis/final-report.md'].bytes },
      { path: 'synthesis/decision-brief.md', sha256: canonicalFiles['synthesis/decision-brief.md'].hash, bytes: canonicalFiles['synthesis/decision-brief.md'].bytes },
      { path: 'synthesis/cross-section-map.json', sha256: canonicalFiles['synthesis/cross-section-map.json'].hash, bytes: canonicalFiles['synthesis/cross-section-map.json'].bytes },
      { path: 'synthesis/cross-section-map.md', sha256: canonicalFiles['synthesis/cross-section-map.md'].hash, bytes: canonicalFiles['synthesis/cross-section-map.md'].bytes },
      { path: 'synthesis/working-report.md', sha256: canonicalFiles['synthesis/working-report.md'].hash, bytes: canonicalFiles['synthesis/working-report.md'].bytes },
    ],
    integrity_checks: [
      { name: 'pack_audit_ready', passed: true, detail: 'pack-audit verdict=ready_for_synthesis' },
      { name: 'handoff_synthesis_ready', passed: true, detail: 'cowork-handoff mode=synthesis_ready' },
    ],
  };

  const receiptContent = JSON.stringify(receipt, null, 2) + '\n';
  const { hash: receiptHash, bytes: receiptBytes } = write(join(dir, 'pack/audits/freeze-receipt.json'), receiptContent);

  // Write synthesis files at package root (Lane 1 = same as pack/synthesis/)
  write(join(dir, 'synthesis/final-report.md'), finalReport);
  write(join(dir, 'synthesis/decision-brief.md'), decisionBrief);
  write(join(dir, 'synthesis/cross-section-map.json'), crossSectionMap);
  write(join(dir, 'synthesis/cross-section-map.md'), crossSectionMapMd);
  write(join(dir, 'synthesis/working-report.md'), workingReport);

  // Write pack.manifest.json with correct freeze_receipt_sha256
  const manifest = {
    name: 'mock-pack',
    topic: 'A mock research topic for testing purposes',
    frozen_at: '2026-01-01T00:00:00.000Z',
    research_os_version: '0.16.0',
    sections: [
      { id: '01-intro', accepted_claims: 5, gate: 'pass_with_waiver', synthesis_eligible: true },
      { id: '02-methods', accepted_claims: 3, gate: 'warn', synthesis_eligible: true },
    ],
    totals: { sections: 2, accepted_claims: 8, dispositioned: 1, unresolved_contradictions: 0 },
    freeze_receipt_sha256: receiptHash,
    operator_notes: 'This is a test fixture.',
  };
  write(join(dir, 'pack.manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  // Write README.md derived deterministically via summarize-pack.mjs
  write(join(dir, 'README.md'), generateReadme(manifest, finalReport));

  // Write allowed docs/how-to-read-this.md
  write(join(dir, 'docs/how-to-read-this.md'), '# How to read: mock-pack\n');

  return { receiptHash, receiptBytes };
}

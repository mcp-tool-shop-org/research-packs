import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { extractSummary, generateReadme, runSummarizeCli } from '../scripts/summarize-pack.mjs';
import { buildMockPack } from './helpers/setup-mock-pack.mjs';

const SUMMARIZE_SCRIPT = fileURLToPath(new URL('../scripts/summarize-pack.mjs', import.meta.url));

function runSummarizeSubprocess(args) {
  try {
    const out = execFileSync(process.execPath, [SUMMARIZE_SCRIPT, ...args], { encoding: 'utf8' });
    return { code: 0, stdout: out, stderr: '' };
  } catch (e) {
    return { code: e.status ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

const VALID_MANIFEST = {
  name: 'test-pack',
  topic: 'How should we structure a research pack?',
  frozen_at: '2026-05-08T07:41:33.924Z',
  research_os_version: '0.1.0',
  sections: [
    { id: '01-intro', accepted_claims: 19, gate: 'warn', synthesis_eligible: true },
    { id: '02-methods', accepted_claims: 42, gate: 'warn', synthesis_eligible: true },
  ],
  totals: { sections: 2, accepted_claims: 61, dispositioned: 3, unresolved_contradictions: 0 },
  freeze_receipt_sha256: 'a'.repeat(64),
  operator_notes: '',
};

const FINAL_REPORT = `# Final Report

**Pack:** How should we structure a research pack?

## Summary

This pack researched how to structure a research pack. The evidence base comprises 61 accepted claims. Key findings are grounded in established serialization standards.

## Body

### Introduction (Section 01)

Details here [claim:clm_mock_001].

### Methods (Section 02)

More details [claim:clm_mock_002].
`;

describe('generateReadme', () => {
  it('produces a non-empty string', () => {
    const readme = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(typeof readme).toBe('string');
    expect(readme.length).toBeGreaterThan(100);
  });

  it('includes the pack name as heading', () => {
    const readme = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(readme).toContain('# test-pack');
  });

  it('includes the topic', () => {
    const readme = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(readme).toContain('How should we structure a research pack?');
  });

  it('includes the frozen date (YYYY-MM-DD format)', () => {
    const readme = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(readme).toContain('2026-05-08');
  });

  it('includes accepted_claims total', () => {
    const readme = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(readme).toContain('61');
  });

  it('includes the executive summary text', () => {
    const readme = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(readme).toContain('61 accepted claims');
  });

  it('includes a section table with both sections', () => {
    const readme = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(readme).toContain('01-intro');
    expect(readme).toContain('02-methods');
    expect(readme).toContain('19');
    expect(readme).toContain('42');
  });

  it('is deterministic — same input always produces same output', () => {
    const readme1 = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    const readme2 = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(readme1).toBe(readme2);
  });

  it('does NOT include operator_notes section when operator_notes is empty', () => {
    const readme = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(readme).not.toContain('## Operator notes');
  });

  it('includes operator_notes section when present', () => {
    const manifest = { ...VALID_MANIFEST, operator_notes: 'Special handling required.' };
    const readme = generateReadme(manifest, FINAL_REPORT);
    expect(readme).toContain('## Operator notes');
    expect(readme).toContain('Special handling required.');
  });

  it('includes Lane 1/2/3 navigation', () => {
    const readme = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(readme).toContain('Lane 1');
    expect(readme).toContain('Lane 2');
    expect(readme).toContain('Lane 3');
  });

  it('throws on invalid manifest', () => {
    expect(() => generateReadme({ name: 'x' }, FINAL_REPORT)).toThrow();
  });

  it('shows "Preserved contradiction records: N" when preserved_contradiction_records is set', () => {
    const manifest = { ...VALID_MANIFEST, totals: { ...VALID_MANIFEST.totals, preserved_contradiction_records: 171 } };
    const readme = generateReadme(manifest, FINAL_REPORT);
    expect(readme).toContain('Preserved contradiction records: 171');
    expect(readme).not.toContain('171 unresolved contradictions');
  });

  it('falls back to "N unresolved contradictions" when preserved_contradiction_records is absent', () => {
    const readme = generateReadme(VALID_MANIFEST, FINAL_REPORT);
    expect(readme).toContain('0 unresolved contradictions');
  });

  it('handles missing Summary heading gracefully (returns empty summary block)', () => {
    const reportWithoutSummary = '# Final Report\n\n## Body\n\nJust body.\n';
    const readme = generateReadme(VALID_MANIFEST, reportWithoutSummary);
    expect(readme).toContain('# test-pack');
    // summary section should be present but empty
    expect(readme).toContain('## Executive summary');
  });

  it('throws TypeError when finalReport is not a string', () => {
    expect(() => extractSummary(/** @type {any} */ (null))).toThrow(TypeError);
    expect(() => generateReadme(VALID_MANIFEST, /** @type {any} */ (123))).toThrow(TypeError);
  });
});

describe('summarize-pack CLI', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'research-packs-summarize-'));
    buildMockPack(tmpDir);
  });

  afterEach(() => rmSync(tmpDir, { recursive: true, force: true }));

  const capture = () => {
    const logs = [];
    const errs = [];
    return {
      io: { log: (m) => logs.push(m), error: (m) => errs.push(m) },
      logs,
      errs,
    };
  };

  it('prints usage and returns 0 on --help and -h', () => {
    for (const flag of ['--help', '-h']) {
      const c = capture();
      expect(runSummarizeCli([flag], c.io)).toBe(0);
      expect(c.logs.join('\n')).toContain('Usage:');
    }
  });

  it('exits 1 when invoked with zero arguments', () => {
    const c = capture();
    expect(runSummarizeCli([], c.io)).toBe(1);
    expect(c.errs.join('\n')).toContain('Usage:');

    const sub = runSummarizeSubprocess([]);
    expect(sub.code).toBe(1);
    expect(sub.stderr).toContain('Usage:');
  });

  it('exits 1 when pack.manifest.json or synthesis/final-report.md is missing', () => {
    rmSync(join(tmpDir, 'pack.manifest.json'));
    const c1 = capture();
    expect(runSummarizeCli([tmpDir], c1.io)).toBe(1);
    expect(c1.errs.join('\n')).toContain('pack.manifest.json not found');

    const sub1 = runSummarizeSubprocess([tmpDir]);
    expect(sub1.code).toBe(1);
    expect(sub1.stderr).toContain('pack.manifest.json not found');

    buildMockPack(tmpDir);
    rmSync(join(tmpDir, 'synthesis/final-report.md'));
    const c2 = capture();
    expect(runSummarizeCli([tmpDir], c2.io)).toBe(1);
    expect(c2.errs.join('\n')).toContain('synthesis/final-report.md not found');
  });

  it('exits 1 on malformed JSON or schema-invalid manifest', () => {
    writeFileSync(join(tmpDir, 'pack.manifest.json'), '{not-json', 'utf8');
    const c1 = capture();
    expect(runSummarizeCli([tmpDir], c1.io)).toBe(1);
    expect(c1.errs.join('\n')).toContain('ERROR reading inputs');

    writeFileSync(join(tmpDir, 'pack.manifest.json'), JSON.stringify({ name: 'bad' }), 'utf8');
    const c2 = capture();
    expect(runSummarizeCli([tmpDir], c2.io)).toBe(1);
    expect(c2.errs.join('\n')).toContain('ERROR generating README');
  });

  it('writes deterministic README.md both in-process and via subprocess', () => {
    rmSync(join(tmpDir, 'README.md'));
    const c = capture();
    expect(runSummarizeCli([tmpDir], c.io)).toBe(0);
    expect(c.logs.join('\n')).toContain('Written:');
    const writtenInProcess = readFileSync(join(tmpDir, 'README.md'), 'utf8');
    expect(writtenInProcess).toContain('# mock-pack');

    rmSync(join(tmpDir, 'README.md'));
    const sub = runSummarizeSubprocess([tmpDir]);
    expect(sub.code).toBe(0);
    expect(sub.stdout).toContain('Written:');
    const writtenSubprocess = readFileSync(join(tmpDir, 'README.md'), 'utf8');
    expect(writtenSubprocess).toBe(writtenInProcess);
  });
});

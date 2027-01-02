import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyPack, expandPackageArgs, runVerifyCli } from '../scripts/verify-pack.mjs';
import { buildMockPack } from './helpers/setup-mock-pack.mjs';

const VERIFY_SCRIPT = fileURLToPath(new URL('../scripts/verify-pack.mjs', import.meta.url));
const SUMMARIZE_SCRIPT = fileURLToPath(new URL('../scripts/summarize-pack.mjs', import.meta.url));
const CATALOG_SCRIPT = fileURLToPath(new URL('../scripts/verify-catalog.mjs', import.meta.url));

function runCli(script, args) {
  try {
    const out = execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    return { code: 0, stdout: out, stderr: '' };
  } catch (e) {
    return { code: e.status ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

function runVerify(dir) {
  return runCli(VERIFY_SCRIPT, [dir]);
}

describe('verify-pack.mjs', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'research-packs-test-'));
    buildMockPack(tmpDir);
  });

  afterEach(() => rmSync(tmpDir, { recursive: true, force: true }));

  it('checks the historical audit bytes independently of the receipt', () => {
    const published = fileURLToPath(new URL('../packages/research-os-self-dogfood/', import.meta.url));
    const copy = join(tmpDir, 'published');
    cpSync(published, copy, { recursive: true });
    expect(verifyPack(copy).pass).toBe(true);
    expect(runVerify(copy).code).toBe(0);
    writeFileSync(join(copy, 'pack/audits/pack-audit.json'), '{}');
    expect(verifyPack(copy).reason).toContain('Supplementary pack inventory mismatch');
    expect(runVerify(copy).code).toBe(1);
  });

  it.each([
    'synthesis/final-report.md',
    'synthesis/decision-brief.md',
    'pack/research.yaml',
    'pack/unlisted.md',
    'synthesis/unlisted.md',
    'README.md',
    'unlisted-root.md',
    'docs/unlisted-note.md',
  ])('refuses altered or unlisted %s', path => {
    writeFileSync(join(tmpDir, path), 'changed');
    expect(verifyPack(tmpDir).pass).toBe(false);
    expect(runVerify(tmpDir).code).toBe(1);
  });

  it('requires every published synthesis copy, including working material', () => {
    rmSync(join(tmpDir, 'synthesis/working-report.md'));
    expect(verifyPack(tmpDir).reason).toContain('Missing published report');
  });

  it.each([
    'duplicate',
    'canonical_artifact_hashes',
    'synthesis_hashes',
    'pack_audit_hash',
    'handoff_hash',
    'missing_pack_audit_hash',
    'missing_handoff_hash',
    'compact_pack_audit_hash',
    'compact_handoff_hash',
    'verdict_refused',
    'verdict_missing',
    'failing_integrity_check',
    'missing_integrity_checks',
    'empty_integrity_checks',
    'topic_mismatch',
    'frozen_at_mismatch',
    'missing_sections',
    'invalid_section_entry',
    'duplicate_section_id',
    'section_count_mismatch',
    'section_id_mismatch',
    'section_claims_mismatch',
  ])('refuses incomplete or inconsistent %s', field => {
    const path = join(tmpDir, 'pack/audits/freeze-receipt.json');
    const receipt = JSON.parse(readFileSync(path, 'utf8'));
    if (field === 'duplicate') receipt.synthesis_hashes.push(receipt.synthesis_hashes[0]);
    else if (field === 'missing_pack_audit_hash') delete receipt.pack_audit_hash;
    else if (field === 'missing_handoff_hash') delete receipt.handoff_hash;
    else if (field === 'compact_pack_audit_hash') {
      const compact = JSON.stringify(JSON.parse(readFileSync(join(tmpDir, 'pack/audits/pack-audit.json'), 'utf8')));
      receipt.pack_audit_hash = createHash('sha256').update(compact).digest('hex');
    } else if (field === 'compact_handoff_hash') {
      const compact = JSON.stringify(JSON.parse(readFileSync(join(tmpDir, 'pack/handoffs/cowork-handoff.json'), 'utf8')));
      receipt.handoff_hash = createHash('sha256').update(compact).digest('hex');
    } else if (field === 'verdict_refused') receipt.verdict = 'refused';
    else if (field === 'verdict_missing') delete receipt.verdict;
    else if (field === 'failing_integrity_check') {
      receipt.integrity_checks = [{ name: 'pack_audit_ready', passed: false, detail: 'failed' }];
    } else if (field === 'missing_integrity_checks') {
      delete receipt.integrity_checks;
    } else if (field === 'empty_integrity_checks') {
      receipt.integrity_checks = [];
    } else if (field === 'topic_mismatch') {
      receipt.pack_topic = 'Tampered topic string';
    } else if (field === 'frozen_at_mismatch') {
      receipt.frozen_at = '2025-12-31T00:00:00.000Z';
    } else if (field === 'missing_sections') {
      delete receipt.sections;
    } else if (field === 'invalid_section_entry') {
      receipt.sections = [null];
    } else if (field === 'duplicate_section_id') {
      receipt.sections = [receipt.sections[0], { ...receipt.sections[0] }];
    } else if (field === 'section_count_mismatch') {
      receipt.sections = [receipt.sections[0]];
    } else if (field === 'section_id_mismatch') {
      receipt.sections[1].section_id = '99-forged';
    } else if (field === 'section_claims_mismatch') {
      receipt.sections[0].accepted_claims = 999;
    } else receipt[field] = field.endsWith('hashes') ? [] : '0'.repeat(64);
    const content = JSON.stringify(receipt);
    writeFileSync(path, content);
    const manifest = join(tmpDir, 'pack.manifest.json');
    writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')),
      freeze_receipt_sha256: createHash('sha256').update(content).digest('hex') }));
    expect(verifyPack(tmpDir).pass).toBe(false);
    expect(runVerify(tmpDir).code).toBe(1);
  });

  it('FAILs when README.md is missing the blank line before operator notes horizontal rule', () => {
    const readmePath = join(tmpDir, 'README.md');
    const readme = readFileSync(readmePath, 'utf8');
    const corrupted = readme.replace('reading notes.\n\n---', 'reading notes.\n---');
    expect(corrupted).not.toBe(readme);
    writeFileSync(readmePath, corrupted, 'utf8');
    const res = verifyPack(tmpDir);
    expect(res.pass).toBe(false);
    expect(res.reason).toContain('README.md');
  });

  it('PASSes on every published pack in packages/', () => {
    const pkgsRoot = fileURLToPath(new URL('../packages/', import.meta.url));
    const dirs = readdirSync(pkgsRoot, { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(dirs.length).toBeGreaterThanOrEqual(4);
    for (const d of dirs) {
      const res = verifyPack(join(pkgsRoot, d.name));
      expect(res.pass, `${d.name} failed: ${res.reason ?? ''}`).toBe(true);
    }
  });

  it('PASSes on a valid mock pack', () => {
    expect(verifyPack(tmpDir).pass).toBe(true);
    const result = runVerify(tmpDir);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('PASS');
    expect(result.stdout).toContain('mock-pack');
    expect(result.stdout).toContain('sections=2');
    expect(result.stdout).toContain('accepted_claims=8');
  });

  it('reports receipt_sha256 in PASS output', () => {
    // The pack was already built by beforeEach; just verify the hash appears
    const result = runVerify(tmpDir);
    // Should contain a 64-char hex receipt hash somewhere in the output
    expect(result.stdout).toMatch(/receipt_sha256=[a-f0-9]{64}/);
  });

  it('FAILs when README.md is missing', () => {
    rmSync(join(tmpDir, 'README.md'));
    const result = runVerify(tmpDir);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('FAIL');
    expect(result.stdout + result.stderr).toContain('README.md');
  });

  it('FAILs when pack.manifest.json is missing', () => {
    rmSync(join(tmpDir, 'pack.manifest.json'));
    const result = runVerify(tmpDir);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('FAIL');
  });

  it('FAILs when synthesis/final-report.md is missing', () => {
    rmSync(join(tmpDir, 'synthesis/final-report.md'));
    const result = runVerify(tmpDir);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('FAIL');
  });

  it('FAILs when synthesis/decision-brief.md is missing', () => {
    rmSync(join(tmpDir, 'synthesis/decision-brief.md'));
    const result = runVerify(tmpDir);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('FAIL');
  });

  it('FAILs when freeze-receipt.json is missing', () => {
    rmSync(join(tmpDir, 'pack/audits/freeze-receipt.json'));
    const result = runVerify(tmpDir);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('FAIL');
  });

  it('FAILs on schema violation in pack.manifest.json', () => {
    const bad = { name: 'x', topic: 'y' }; // missing required fields
    writeFileSync(join(tmpDir, 'pack.manifest.json'), JSON.stringify(bad));
    const result = runVerify(tmpDir);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('FAIL');
    expect(result.stdout + result.stderr).toContain('schema violation');
  });

  it('FAILs when freeze_receipt_sha256 in manifest does not match actual file', () => {
    const manifestPath = join(tmpDir, 'pack.manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.freeze_receipt_sha256 = 'b'.repeat(64);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    const result = runVerify(tmpDir);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('FAIL');
    expect(result.stdout + result.stderr).toContain('hash mismatch');
  });

  it('FAILs when a fingerprinted artifact has been modified', () => {
    // Mutate a canonical artifact after building the pack
    const claimsPath = join(tmpDir, 'pack/sections/01-intro/claims.jsonl');
    writeFileSync(claimsPath, '{"claim_id":"clm_tampered","text":"tampered"}\n');
    // The manifest still has the old receipt hash (unmodified), so the receipt
    // hash check passes, but the artifact hash check fails
    const result = runVerify(tmpDir);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('FAIL');
  });

  it('reports 5 distinct freeze-receipt failure messages for incomplete fingerprints', () => {
    const scenarios = [
      {
        label: 'empty canonical_artifact_hashes',
        mutate: (r) => { r.canonical_artifact_hashes = []; },
        expected: 'canonical_artifact_hashes is empty',
      },
      {
        label: 'empty synthesis_hashes',
        mutate: (r) => { r.synthesis_hashes = []; },
        expected: 'synthesis_hashes is empty',
      },
      {
        label: 'missing research.yaml',
        mutate: (r) => {
          r.canonical_artifact_hashes = r.canonical_artifact_hashes.filter((e) => e.path !== 'research.yaml');
        },
        expected: 'missing research.yaml',
      },
      {
        label: 'missing synthesis/final-report.md',
        mutate: (r) => {
          r.synthesis_hashes = r.synthesis_hashes.filter((e) => e.path !== 'synthesis/final-report.md');
        },
        expected: 'missing synthesis/final-report.md',
      },
      {
        label: 'missing synthesis/decision-brief.md',
        mutate: (r) => {
          r.synthesis_hashes = r.synthesis_hashes.filter((e) => e.path !== 'synthesis/decision-brief.md');
        },
        expected: 'missing synthesis/decision-brief.md',
      },
    ];

    for (const scenario of scenarios) {
      const dir = mkdtempSync(join(tmpdir(), 'research-packs-incomplete-'));
      try {
        buildMockPack(dir);
        const receiptPath = join(dir, 'pack/audits/freeze-receipt.json');
        const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
        scenario.mutate(receipt);
        const content = JSON.stringify(receipt);
        writeFileSync(receiptPath, content);
        const manifestPath = join(dir, 'pack.manifest.json');
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
        manifest.freeze_receipt_sha256 = createHash('sha256').update(content).digest('hex');
        writeFileSync(manifestPath, JSON.stringify(manifest));

        const res = verifyPack(dir);
        expect(res.pass, scenario.label).toBe(false);
        expect(res.reason, scenario.label).toContain(scenario.expected);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('formats root-level Zod schema errors without a leading colon', () => {
    writeFileSync(join(tmpDir, 'pack.manifest.json'), '[]');
    const res = verifyPack(tmpDir);
    expect(res.pass).toBe(false);
    expect(res.reason).toContain('pack.manifest.json schema violation:');
    expect(res.reason).not.toMatch(/\n\s+:\s/);
  });

  it.each([
    ['verify-pack.mjs', VERIFY_SCRIPT, '--help'],
    ['verify-pack.mjs', VERIFY_SCRIPT, '-h'],
    ['summarize-pack.mjs', SUMMARIZE_SCRIPT, '--help'],
    ['summarize-pack.mjs', SUMMARIZE_SCRIPT, '-h'],
    ['verify-catalog.mjs', CATALOG_SCRIPT, '--help'],
    ['verify-catalog.mjs', CATALOG_SCRIPT, '-h'],
  ])('%s exits 0 and prints usage on %s', (_name, script, flag) => {
    const res = runCli(script, [flag]);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Usage:');
  });

  describe('expandPackageArgs and CLI glob/argument handling', () => {
    let multiRoot;

    beforeEach(() => {
      multiRoot = mkdtempSync(join(tmpdir(), 'research-packs-glob-'));
      const alphaDir = join(multiRoot, 'alpha-durability');
      const betaDir = join(multiRoot, 'beta-durability');
      const gammaDir = join(multiRoot, 'gamma-notes');
      mkdirSync(alphaDir, { recursive: true });
      mkdirSync(betaDir, { recursive: true });
      mkdirSync(gammaDir, { recursive: true });
      buildMockPack(alphaDir);
      buildMockPack(betaDir);
      buildMockPack(gammaDir);
      writeFileSync(join(multiRoot, 'not-a-dir.txt'), 'ignore me', 'utf8');
    });

    afterEach(() => rmSync(multiRoot, { recursive: true, force: true }));

    it('passes literal paths through unchanged', () => {
      const res = expandPackageArgs([join(multiRoot, 'alpha-durability')]);
      expect(res.errors).toEqual([]);
      expect(res.targets).toEqual([join(multiRoot, 'alpha-durability')]);
    });

    it('expands wildcard, prefix, suffix, and infix filters in sorted order', () => {
      const all = expandPackageArgs([join(multiRoot, '*')]);
      expect(all.errors).toEqual([]);
      expect(all.targets).toEqual([
        join(multiRoot, 'alpha-durability'),
        join(multiRoot, 'beta-durability'),
        join(multiRoot, 'gamma-notes'),
      ]);

      const prefix = expandPackageArgs([join(multiRoot, 'alpha-*')]);
      expect(prefix.errors).toEqual([]);
      expect(prefix.targets).toEqual([join(multiRoot, 'alpha-durability')]);

      const suffix = expandPackageArgs([join(multiRoot, '*-durability')]);
      expect(suffix.errors).toEqual([]);
      expect(suffix.targets).toEqual([
        join(multiRoot, 'alpha-durability'),
        join(multiRoot, 'beta-durability'),
      ]);

      const infix = expandPackageArgs([join(multiRoot, 'b*durability')]);
      expect(infix.errors).toEqual([]);
      expect(infix.targets).toEqual([join(multiRoot, 'beta-durability')]);
    });

    it('reports errors on empty directory globs, unmatched filters, missing bases, and multi-segment globs', () => {
      const emptyDir = join(multiRoot, 'empty');
      mkdirSync(emptyDir, { recursive: true });

      const emptyRes = expandPackageArgs([join(emptyDir, '*')]);
      expect(emptyRes.targets).toEqual([]);
      expect(emptyRes.errors[0]).toContain('No package directories matched pattern');

      const noMatchRes = expandPackageArgs([join(multiRoot, 'nope-*')]);
      expect(noMatchRes.targets).toEqual([]);
      expect(noMatchRes.errors[0]).toContain('No package directories matched pattern');

      const missingBase = expandPackageArgs([join(multiRoot, 'does-not-exist', '*')]);
      expect(missingBase.targets).toEqual([]);
      expect(missingBase.errors[0]).toContain('No package directories matched pattern');

      const multiSeg = expandPackageArgs([join(multiRoot, '*', '*')]);
      expect(multiSeg.targets).toEqual([]);
      expect(multiSeg.errors[0]).toContain('Unsupported multi-segment wildcard pattern');
    });

    it('exercises runVerifyCli in-process for help, zero-arg, glob, multi-arg, and failure paths', () => {
      const capture = () => {
        const logs = [];
        const errs = [];
        return {
          io: { log: (m) => logs.push(m), error: (m) => errs.push(m) },
          logs,
          errs,
        };
      };

      const help = capture();
      expect(runVerifyCli(['--help'], help.io)).toBe(0);
      expect(help.logs.join('\n')).toContain('Usage:');

      const zero = capture();
      expect(runVerifyCli([], zero.io)).toBe(1);
      expect(zero.errs.join('\n')).toContain('Usage:');

      const emptyGlob = capture();
      expect(runVerifyCli([join(multiRoot, 'unmatched-*')], emptyGlob.io)).toBe(1);
      expect(emptyGlob.errs.join('\n')).toContain('FAIL');
      expect(emptyGlob.errs.join('\n')).toContain('No package directories matched pattern');

      const filteredGlob = capture();
      expect(runVerifyCli([join(multiRoot, '*-durability')], filteredGlob.io)).toBe(0);
      expect(filteredGlob.logs.filter((l) => l.startsWith('PASS')).length).toBe(2);

      const multiPass = capture();
      expect(
        runVerifyCli([join(multiRoot, 'alpha-durability'), join(multiRoot, 'gamma-notes')], multiPass.io),
      ).toBe(0);
      expect(multiPass.logs.filter((l) => l.startsWith('PASS')).length).toBe(2);

      // Corrupt beta-durability and verify multi-arg exits 1 while reporting both PASS and FAIL
      rmSync(join(multiRoot, 'beta-durability', 'README.md'));
      const multiMixed = capture();
      expect(
        runVerifyCli([join(multiRoot, 'alpha-durability'), join(multiRoot, 'beta-durability')], multiMixed.io),
      ).toBe(1);
      expect(multiMixed.logs.join('\n')).toContain('PASS');
      expect(multiMixed.errs.join('\n')).toContain('FAIL');
    });

    it('exits non-zero via subprocess on zero arguments, empty globs, and mixed multi-arg runs', () => {
      const zero = runCli(VERIFY_SCRIPT, []);
      expect(zero.code).toBe(1);
      expect(zero.stderr).toContain('Usage:');

      const emptyGlob = runCli(VERIFY_SCRIPT, [join(multiRoot, 'does-not-match-*')]);
      expect(emptyGlob.code).toBe(1);
      expect(emptyGlob.stderr).toContain('No package directories matched pattern');

      const prefixGlob = runCli(VERIFY_SCRIPT, [join(multiRoot, 'alpha-*')]);
      expect(prefixGlob.code).toBe(0);
      expect(prefixGlob.stdout).toContain('PASS');

      const multiOk = runCli(VERIFY_SCRIPT, [
        join(multiRoot, 'alpha-durability'),
        join(multiRoot, 'gamma-notes'),
      ]);
      expect(multiOk.code).toBe(0);
      expect(multiOk.stdout.match(/PASS {2}/g)?.length).toBe(2);

      rmSync(join(multiRoot, 'gamma-notes', 'README.md'));
      const multiFail = runCli(VERIFY_SCRIPT, [
        join(multiRoot, 'alpha-durability'),
        join(multiRoot, 'gamma-notes'),
      ]);
      expect(multiFail.code).toBe(1);
      expect(multiFail.stdout).toContain('PASS');
      expect(multiFail.stderr).toContain('FAIL');
    });
  });
});

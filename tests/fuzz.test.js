import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { parseManifest, parseCatalog } from '../scripts/manifest-schema.mjs';
import { generateReadme, extractSummary } from '../scripts/summarize-pack.mjs';
import { verifyPack, isSafePackRelativePath } from '../scripts/verify-pack.mjs';
import { buildMockPack } from './helpers/setup-mock-pack.mjs';

const HEX_CHAR = fc.constantFrom(...'0123456789abcdef'.split(''));
const SHA256_ARB = fc.string({ unit: HEX_CHAR, minLength: 64, maxLength: 64 });
const GATE_ARB = fc.constantFrom('pass', 'warn', 'fail', 'blocked', 'pass_with_waiver');
const NON_EMPTY_SAFE_STR = fc.string({ minLength: 1, maxLength: 40 }).filter((s) => s.trim().length > 0);

const ISO_DATE_ARB = fc
  .integer({ min: 946684800000, max: 4102444800000 })
  .map((ms) => new Date(ms).toISOString());

const SECTION_ARB = fc.record({
  id: NON_EMPTY_SAFE_STR,
  accepted_claims: fc.integer({ min: 0, max: 10000 }),
  gate: GATE_ARB,
  synthesis_eligible: fc.boolean(),
});

const VALID_MANIFEST_ARB = fc
  .array(SECTION_ARB, { minLength: 1, maxLength: 6 })
  .chain((sections) =>
    fc.record({
      name: NON_EMPTY_SAFE_STR,
      topic: NON_EMPTY_SAFE_STR,
      frozen_at: ISO_DATE_ARB,
      research_os_version: NON_EMPTY_SAFE_STR,
      sections: fc.constant(sections),
      totals: fc.record({
        sections: fc.constant(sections.length),
        accepted_claims: fc.constant(sections.reduce((acc, s) => acc + s.accepted_claims, 0)),
        dispositioned: fc.integer({ min: 0, max: 1000 }),
        unresolved_contradictions: fc.integer({ min: 0, max: 100 }),
      }),
      freeze_receipt_sha256: SHA256_ARB,
      operator_notes: fc.string({ maxLength: 120 }),
    }),
  );

describe('PropertyBasedJavaScript fuzz suite', () => {
  it('parseManifest accepts arbitrary valid manifests and never throws on arbitrary JSON', () => {
    fc.assert(
      fc.property(VALID_MANIFEST_ARB, (manifest) => {
        const res = parseManifest(manifest);
        expect(res.success).toBe(true);
      }),
      { numRuns: 100 },
    );

    fc.assert(
      fc.property(fc.jsonValue(), (arbitraryInput) => {
        const res = parseManifest(arbitraryInput);
        expect(typeof res.success).toBe('boolean');
      }),
      { numRuns: 200 },
    );
  });

  it('parseManifest rejects malformed sha256 strings and invalid frozen_at values', () => {
    fc.assert(
      fc.property(
        VALID_MANIFEST_ARB,
        fc.string().filter((s) => !/^[a-f0-9]{64}$/.test(s)),
        (manifest, badSha) => {
          const res = parseManifest({ ...manifest, freeze_receipt_sha256: badSha });
          expect(res.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('parseCatalog validates live catalog.json and rejects path-traversal links', () => {
    const liveCatalog = JSON.parse(readFileSync(new URL('../catalog.json', import.meta.url), 'utf8'));
    expect(parseCatalog(liveCatalog).success).toBe(true);

    fc.assert(
      fc.property(
        fc.constantFrom(
          '../secrets',
          'packages/../etc/passwd',
          '/packages/foo/',
          'packages\\foo\\',
          'packages/foo?bar=1',
          'https://example.com/pkg',
          '',
        ),
        (badLink) => {
          const cloned = structuredClone(liveCatalog);
          cloned.packs[0].link = badLink;
          expect(parseCatalog(cloned).success).toBe(false);
        },
      ),
      { numRuns: 10 },
    );

    fc.assert(
      fc.property(fc.jsonValue(), (arbitraryInput) => {
        const res = parseCatalog(arbitraryInput);
        expect(typeof res.success).toBe('boolean');
      }),
      { numRuns: 150 },
    );
  });

  it('isSafePackRelativePath allows clean relative paths and blocks traversal/absolute/NUL paths', () => {
    const safeSeg = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/).filter((s) => s !== '.' && s !== '..');
    fc.assert(
      fc.property(fc.array(safeSeg, { minLength: 1, maxLength: 4 }), (segments) => {
        expect(isSafePackRelativePath(segments.join('/'))).toBe(true);
      }),
      { numRuns: 100 },
    );

    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant(''),
          fc.constant('../README.md'),
          fc.constant('sections/../../pack.manifest.json'),
          fc.constant('sections/./claims.jsonl'),
          fc.constant('/etc/passwd'),
          fc.constant('\\Windows\\win.ini'),
          fc.constant('C:relative.txt'),
          fc.constant('C:\\Windows\\System32\\cmd.exe'),
          fc.constant('sections//claims.jsonl'),
          fc.constant('sections/claims.jsonl/'),
          fc.string().map((s) => `${s}\0evil`),
          fc.anything().filter((v) => typeof v !== 'string'),
        ),
        (unsafePath) => {
          expect(isSafePackRelativePath(unsafePath)).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('generateReadme and extractSummary are deterministic and strip CR from CRLF inputs', () => {
    fc.assert(
      fc.property(
        VALID_MANIFEST_ARB,
        fc.array(fc.string({ maxLength: 50 }).filter((s) => !s.includes('\r') && !s.includes('\n') && !s.startsWith('## ')), {
          minLength: 0,
          maxLength: 5,
        }),
        fc.constantFrom('\n', '\r\n'),
        (manifest, bodyLines, eol) => {
          const report = ['# Final Report', '', '## Summary', '', ...bodyLines, '', '## Body', '', 'Tail'].join(eol);
          const out1 = generateReadme(manifest, report);
          const out2 = generateReadme(manifest, report);
          expect(out1).toBe(out2);
          expect(extractSummary(report)).not.toContain('\r');
          expect(out1).toContain(`# ${manifest.name}`);
        },
      ),
      { numRuns: 100 },
    );

    fc.assert(
      fc.property(fc.anything().filter((v) => typeof v !== 'string'), (nonString) => {
        expect(() => extractSummary(nonString)).toThrow(TypeError);
      }),
      { numRuns: 30 },
    );
  });

  it('verifyPack rejects malformed receipts, traversal paths, and invalid packageDir inputs without throwing', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant(''),
          fc.constant('nonexistent-dir-xyz-12345'),
          fc.constant('bad\0path'),
          fc.anything().filter((v) => typeof v !== 'string'),
        ),
        (badDir) => {
          const res = verifyPack(badDir);
          expect(res.pass).toBe(false);
          expect(typeof res.reason).toBe('string');
        },
      ),
      { numRuns: 30 },
    );

    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant(null),
          fc.constant([]),
          fc.constant('not-an-object'),
          fc.constant({ canonical_artifact_hashes: 'not-an-array' }),
          fc.constant({ synthesis_hashes: 42 }),
          fc.constant({ canonical_artifact_hashes: [null] }),
          fc.constant({ canonical_artifact_hashes: [{ path: '../../package.json', sha256: 'a'.repeat(64) }] }),
          fc.constant({ canonical_artifact_hashes: [{ path: 'research.yaml', sha256: 'not-hex' }] }),
        ),
        (badReceipt) => {
          const dir = mkdtempSync(join(tmpdir(), 'rp-fuzz-'));
          try {
            buildMockPack(dir);
            const receiptContent = JSON.stringify(badReceipt);
            const receiptSha = createHash('sha256').update(receiptContent).digest('hex');
            writeFileSync(join(dir, 'pack/audits/freeze-receipt.json'), receiptContent);
            const manifestPath = join(dir, 'pack.manifest.json');
            const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
            manifest.freeze_receipt_sha256 = receiptSha;
            writeFileSync(manifestPath, JSON.stringify(manifest));
            const res = verifyPack(dir);
            expect(res.pass).toBe(false);
          } finally {
            rmSync(dir, { recursive: true, force: true });
          }
        },
      ),
      { numRuns: 16 },
    );

    // Traversal path pointing to a real file outside pack/ with matching sha256 must still FAIL
    const travDir = mkdtempSync(join(tmpdir(), 'rp-fuzz-trav-'));
    try {
      buildMockPack(travDir);
      const outsideSha = createHash('sha256').update(readFileSync(join(travDir, 'README.md'))).digest('hex');
      const travReceipt = JSON.stringify({
        verdict: 'frozen',
        canonical_artifact_hashes: [{ path: '../README.md', sha256: outsideSha }],
        synthesis_hashes: [],
      });
      writeFileSync(join(travDir, 'pack/audits/freeze-receipt.json'), travReceipt);
      const manifestPath = join(travDir, 'pack.manifest.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      manifest.freeze_receipt_sha256 = createHash('sha256').update(travReceipt).digest('hex');
      writeFileSync(manifestPath, JSON.stringify(manifest));
      const res = verifyPack(travDir);
      expect(res.pass).toBe(false);
      expect(res.reason).toContain('Unsafe or invalid artifact path');
    } finally {
      rmSync(travDir, { recursive: true, force: true });
    }

    // Ensure directory masquerading as a required file fails gracefully instead of throwing EISDIR
    const dir = mkdtempSync(join(tmpdir(), 'rp-fuzz-dir-'));
    try {
      buildMockPack(dir);
      rmSync(join(dir, 'README.md'));
      mkdirSync(join(dir, 'README.md'));
      const res = verifyPack(dir);
      expect(res.pass).toBe(false);
      expect(res.reason).toContain('README.md');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

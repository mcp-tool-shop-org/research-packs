#!/usr/bin/env node
/**
 * verify-pack.mjs — Re-verifies a frozen research pack against its freeze receipt.
 *
 * Usage: node scripts/verify-pack.mjs <package-dir> [<package-dir> ...]
 *
 * Steps:
 *   1. Refuse if any of the 5 admission-contract files are missing or unlisted package files exist.
 *   2. Parse pack.manifest.json via the Zod schema (including totals cross-checks; refuse on violation).
 *   3. Compute sha256 of pack/audits/freeze-receipt.json, compare to manifest's freeze_receipt_sha256,
 *      and require verdict === "frozen" with no failing integrity_checks.
 *   4. Re-compute sha256 of every fingerprinted artifact, verify published synthesis copies, check
 *      package/pack completeness (or pinned legacy baseline), and verify raw-byte audit digests.
 *   5. Verify README.md matches the deterministic output of summarize-pack.mjs.
 *   6. Print PASS with summary or FAIL with the offending file/reason.
 */

import { createHash } from 'node:crypto';
import { readFileSync, existsSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { parseManifest } from './manifest-schema.mjs';
import { generateReadme } from './summarize-pack.mjs';
import { isMainModule } from './is-main.mjs';

// The original four releases predate complete freeze inventories. Anchor
// their missing bytes to the published checkout, never to a caller's files.
const historical = JSON.parse(readFileSync(new URL('./legacy-inventory.json', import.meta.url), 'utf8'));

function inventory(dir, prefix = '') {
  const paths = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix + item.name;
    if (item.isDirectory()) paths.push(...inventory(join(dir, item.name), path + '/'));
    else if (item.isFile()) paths.push(path);
    else throw new Error('Expected a regular file or directory: ' + path);
  }
  return paths;
}

export const REQUIRED_FILES = [
  'pack/audits/freeze-receipt.json',
  'synthesis/final-report.md',
  'synthesis/decision-brief.md',
  'pack.manifest.json',
  'README.md',
];

export const ALLOWED_PACKAGE_FILES = new Set([
  'pack.manifest.json',
  'README.md',
  'docs/how-to-read-this.md',
]);

/**
 * Validates that an artifact path inside `pack/` is strictly relative and cannot traverse upward.
 * @param {unknown} relPath
 * @returns {boolean}
 */
export function isSafePackRelativePath(relPath) {
  if (typeof relPath !== 'string' || relPath.length === 0) return false;
  if (relPath.includes('\0') || relPath.includes('\\')) return false;
  if (relPath.startsWith('/') || /^[A-Za-z]:/.test(relPath) || isAbsolute(relPath)) return false;
  const segments = relPath.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) return false;
  return true;
}

function isRegularFile(filePath) {
  try {
    return existsSync(filePath) && statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isInsideRoot(rootReal, targetReal) {
  const rel = relative(rootReal, targetReal);
  return rel.length > 0 && !rel.startsWith('..') && !isAbsolute(rel);
}

function sha256File(filePath) {
  const content = readFileSync(filePath);
  return { hash: createHash('sha256').update(content).digest('hex'), bytes: content.length };
}

export function verifyPack(packageDir) {
  if (typeof packageDir !== 'string' || packageDir.length === 0 || packageDir.includes('\0')) {
    return { pass: false, reason: 'Invalid package directory path', name: String(packageDir) };
  }

  const dir = resolve(packageDir);
  const dirLabel = packageDir;

  try {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      return { pass: false, reason: `Package directory does not exist: ${dirLabel}`, name: dirLabel };
    }
  } catch (e) {
    return { pass: false, reason: `Cannot inspect package directory: ${e.message}`, name: dirLabel };
  }

  let files;
  try {
    files = inventory(dir);
  } catch (error) {
    return { pass: false, reason: error.message, name: dirLabel };
  }

  // Step 1: Check admission contract files
  for (const rel of REQUIRED_FILES) {
    const full = join(dir, rel);
    if (!isRegularFile(full)) {
      return { pass: false, reason: `MISSING required file: ${rel}`, name: dirLabel };
    }
  }

  // Step 2: Parse and validate pack.manifest.json
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(dir, 'pack.manifest.json'), 'utf8'));
  } catch (e) {
    return { pass: false, reason: `pack.manifest.json parse error: ${e.message}`, name: dirLabel };
  }
  const parsed = parseManifest(manifest);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => (i.path.length > 0 ? `  ${i.path.join('.')}: ${i.message}` : `  ${i.message}`))
      .join('\n');
    return { pass: false, reason: `pack.manifest.json schema violation:\n${issues}`, name: dirLabel };
  }

  const packName = parsed.data.name;

  // Step 3: Verify freeze_receipt_sha256 matches actual file
  const receiptPath = join(dir, 'pack/audits/freeze-receipt.json');
  const { hash: actualReceiptHash, bytes: receiptBytes } = sha256File(receiptPath);
  if (actualReceiptHash !== parsed.data.freeze_receipt_sha256) {
    return {
      pass: false,
      reason: `freeze-receipt.json hash mismatch.\n  manifest: ${parsed.data.freeze_receipt_sha256}\n  actual:   ${actualReceiptHash}`,
      name: packName,
    };
  }

  // Step 4: Parse freeze receipt and re-verify all fingerprinted artifacts
  let receipt;
  try {
    receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
  } catch (e) {
    return { pass: false, reason: `freeze-receipt.json parse error: ${e.message}`, name: packName };
  }

  if (receipt === null || typeof receipt !== 'object' || Array.isArray(receipt)) {
    return { pass: false, reason: 'freeze-receipt.json must be a JSON object', name: packName };
  }
  if (receipt.verdict !== 'frozen') {
    return {
      pass: false,
      reason: `freeze-receipt.json verdict must be "frozen" (got ${JSON.stringify(receipt.verdict)})`,
      name: packName,
    };
  }
  if (receipt.canonical_artifact_hashes !== undefined && !Array.isArray(receipt.canonical_artifact_hashes)) {
    return { pass: false, reason: 'freeze-receipt.json canonical_artifact_hashes must be an array', name: packName };
  }
  if (receipt.synthesis_hashes !== undefined && !Array.isArray(receipt.synthesis_hashes)) {
    return { pass: false, reason: 'freeze-receipt.json synthesis_hashes must be an array', name: packName };
  }

  const allFingerprints = [
    ...(receipt.canonical_artifact_hashes ?? []),
    ...(receipt.synthesis_hashes ?? []),
  ];

  const legacy = historical[actualReceiptHash];
  const covered = new Set(['audits/freeze-receipt.json']);
  const reports = new Set();
  const packRoot = resolve(dir, 'pack');
  let packRootReal;
  try {
    packRootReal = realpathSync(packRoot);
  } catch (e) {
    return { pass: false, reason: `Cannot resolve pack root: ${e.message}`, name: packName };
  }

  let verified = 0;
  for (const entry of allFingerprints) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      return { pass: false, reason: 'Invalid fingerprint entry in freeze-receipt.json', name: packName };
    }
    if (!isSafePackRelativePath(entry.path)) {
      return {
        pass: false,
        reason: `Unsafe or invalid artifact path in freeze-receipt.json: ${String(entry.path)}`,
        name: packName,
      };
    }
    if (typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
      return {
        pass: false,
        reason: `Invalid sha256 digest for pack/${entry.path}`,
        name: packName,
      };
    }

    const artifactPath = resolve(packRoot, entry.path);
    if (!isInsideRoot(packRoot, artifactPath)) {
      return {
        pass: false,
        reason: `Artifact path escapes pack root: ${entry.path}`,
        name: packName,
      };
    }
    if (!isRegularFile(artifactPath)) {
      return { pass: false, reason: `Fingerprinted artifact missing: pack/${entry.path}`, name: packName };
    }
    let artifactReal;
    try {
      artifactReal = realpathSync(artifactPath);
    } catch (e) {
      return { pass: false, reason: `Cannot resolve pack/${entry.path}: ${e.message}`, name: packName };
    }
    if (!isInsideRoot(packRootReal, artifactReal)) {
      return { pass: false, reason: `Symlink escapes pack root: pack/${entry.path}`, name: packName };
    }

    const { hash: actualHash } = sha256File(artifactPath);
    if (actualHash !== entry.sha256) {
      if (entry.path === 'research.yaml' && actualHash === legacy?.config) {
        covered.add(entry.path);
        verified++;
        continue;
      }
      return {
        pass: false,
        reason: `Hash mismatch for pack/${entry.path}.\n  receipt: ${entry.sha256}\n  actual:  ${actualHash}`,
        name: packName,
      };
    }
    if (covered.has(entry.path)) {
      return { pass: false, reason: 'Duplicate fingerprint: ' + entry.path, name: packName };
    }
    covered.add(entry.path);
    if (entry.path.startsWith('synthesis/')) {
      const published = join(dir, entry.path);
      if (!isRegularFile(published)) {
        return { pass: false, reason: 'Missing published report: ' + entry.path, name: packName };
      }
      const expected = legacy?.name === 'research-os-self-dogfood' && entry.path === 'synthesis/final-report.md'
        ? Buffer.from(readFileSync(artifactPath, 'utf8').replaceAll('\r\n', '\n'))
        : readFileSync(artifactPath);
      if (!readFileSync(published).equals(expected)) {
        return { pass: false, reason: 'Published report mismatch: ' + entry.path, name: packName };
      }
      reports.add(entry.path);
    }
    verified++;
  }
  const fail = reason => ({ pass: false, reason, name: packName });
  if (!Array.isArray(receipt.integrity_checks) || receipt.integrity_checks.length === 0) {
    return fail('freeze-receipt.json integrity_checks must be a non-empty array');
  }
  for (const check of receipt.integrity_checks) {
    if (check === null || typeof check !== 'object' || Array.isArray(check) || check.passed !== true) {
      const checkName = check && typeof check === 'object' && 'name' in check ? String(check.name) : 'unknown';
      return fail(`Failing integrity check in freeze-receipt.json: ${checkName}`);
    }
  }
  if (typeof receipt.pack_topic !== 'string' || receipt.pack_topic !== parsed.data.topic) {
    return fail('Manifest topic does not match freeze-receipt.json pack_topic');
  }
  if (typeof receipt.frozen_at !== 'string' || receipt.frozen_at !== parsed.data.frozen_at) {
    return fail('Manifest frozen_at does not match freeze-receipt.json frozen_at');
  }
  if (!Array.isArray(receipt.sections) || receipt.sections.length === 0) {
    return fail('freeze-receipt.json sections must be a non-empty array');
  }
  const receiptSections = new Map();
  for (const sec of receipt.sections) {
    if (sec === null || typeof sec !== 'object' || Array.isArray(sec) || typeof sec.section_id !== 'string' || sec.section_id.length === 0) {
      return fail('Invalid section entry in freeze-receipt.json');
    }
    if (receiptSections.has(sec.section_id)) {
      return fail(`Duplicate section_id in freeze-receipt.json: ${sec.section_id}`);
    }
    receiptSections.set(sec.section_id, sec);
  }
  if (receiptSections.size !== parsed.data.sections.length) {
    return fail(`Manifest section count (${parsed.data.sections.length}) does not match freeze-receipt.json (${receiptSections.size})`);
  }
  for (const mSec of parsed.data.sections) {
    const rSec = receiptSections.get(mSec.id);
    if (!rSec) {
      return fail(`Manifest section "${mSec.id}" missing from freeze-receipt.json`);
    }
    if (!legacy && rSec.accepted_claims !== mSec.accepted_claims) {
      return fail(`Manifest accepted_claims mismatch for section "${mSec.id}" (manifest=${mSec.accepted_claims}, receipt=${rSec.accepted_claims})`);
    }
  }
  if (!receipt.canonical_artifact_hashes?.length) {
    return fail('Incomplete freeze fingerprints: canonical_artifact_hashes is empty');
  }
  if (!receipt.synthesis_hashes?.length) {
    return fail('Incomplete freeze fingerprints: synthesis_hashes is empty');
  }
  if (!covered.has('research.yaml')) {
    return fail('Incomplete freeze fingerprints: missing research.yaml');
  }
  if (!reports.has('synthesis/final-report.md')) {
    return fail('Incomplete freeze fingerprints: missing synthesis/final-report.md');
  }
  if (!reports.has('synthesis/decision-brief.md')) {
    return fail('Incomplete freeze fingerprints: missing synthesis/decision-brief.md');
  }
  const orphan = files.find(path => path.startsWith('synthesis/') && !reports.has(path));
  if (orphan) return fail('Unlisted report: ' + orphan);
  const unlistedRoot = files.find(
    path => !path.startsWith('pack/') && !path.startsWith('synthesis/') && !ALLOWED_PACKAGE_FILES.has(path),
  );
  if (unlistedRoot) return fail('Unlisted package file: ' + unlistedRoot);
  const extra = files.filter(path => path.startsWith('pack/')).map(path => path.slice(5))
    .filter(path => !covered.has(path)).sort();
  if (legacy) {
    const pairs = extra.map(path => [path, sha256File(join(packRoot, path)).hash]);
    if (createHash('sha256').update(JSON.stringify(pairs)).digest('hex') !== legacy.supplement) {
      return fail('Supplementary pack inventory mismatch');
    }
  } else {
    if (extra.length) return fail('Unlisted artifact: ' + extra[0]);
    for (const [field, path] of [['pack_audit_hash', 'audits/pack-audit.json'], ['handoff_hash', 'handoffs/cowork-handoff.json']]) {
      if (typeof receipt[field] !== 'string' || !/^[a-f0-9]{64}$/.test(receipt[field]) ||
          !covered.has(path) || sha256File(join(packRoot, path)).hash !== receipt[field]) {
        return fail('Audit digest mismatch: ' + field);
      }
    }
  }

  const actualReadme = readFileSync(join(dir, 'README.md'), 'utf8').replaceAll('\r\n', '\n');
  const expectedReadme = generateReadme(
    parsed.data,
    readFileSync(join(dir, 'synthesis/final-report.md'), 'utf8'),
  );
  if (actualReadme !== expectedReadme) {
    return fail('README.md does not match deterministic output of summarize-pack.mjs');
  }

  return {
    pass: true,
    name: packName,
    summary: {
      sections: parsed.data.totals.sections,
      accepted_claims: parsed.data.totals.accepted_claims,
      artifacts_verified: verified,
      receipt_sha256: actualReceiptHash,
      receipt_bytes: receiptBytes,
    },
  };
}

const USAGE = [
  'Usage: node scripts/verify-pack.mjs <package-dir> [<package-dir> ...]',
  '',
  'Re-verifies one or more frozen research packs against pack.manifest.json,',
  'pack/audits/freeze-receipt.json, published synthesis copies, and deterministic README.md.',
  '',
  'Options:',
  '  -h, --help  Show this help message and exit 0',
].join('\n');

function globSegmentToRegex(pattern) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

/**
 * Expands CLI package arguments, supporting single-segment `*` wildcards (e.g.
 * `packages/*`, `packages/comfy*`, `packages/*-durability`) when the shell does
 * not expand them. Empty or invalid wildcard patterns are returned as errors so
 * the CLI never silently exits 0.
 * @param {string[]} args
 * @returns {{ targets: string[], errors: string[] }}
 */
export function expandPackageArgs(args) {
  const targets = [];
  const errors = [];
  for (const arg of args) {
    if (!arg.includes('*')) {
      targets.push(arg);
      continue;
    }
    const cleaned = arg.replace(/[/\\]+$/, '');
    const sepIdx = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
    const baseDir = sepIdx === -1 ? '.' : cleaned.slice(0, sepIdx) || '/';
    const pattern = sepIdx === -1 ? cleaned : cleaned.slice(sepIdx + 1);
    if (baseDir.includes('*')) {
      errors.push(`Unsupported multi-segment wildcard pattern: ${arg}`);
      continue;
    }
    let entries;
    try {
      entries = readdirSync(baseDir, { withFileTypes: true });
    } catch {
      errors.push(`No package directories matched pattern: ${arg}`);
      continue;
    }
    const matcher = globSegmentToRegex(pattern);
    const matched = entries
      .filter((e) => e.isDirectory() && matcher.test(e.name))
      .map((e) => (sepIdx === -1 ? e.name : join(baseDir, e.name)))
      .sort();
    if (matched.length === 0) {
      errors.push(`No package directories matched pattern: ${arg}`);
      continue;
    }
    targets.push(...matched);
  }
  return { targets, errors };
}

/**
 * Runs the verify-pack CLI logic and returns the process exit code (0 or 1).
 * @param {string[]} args
 * @param {{ log: (msg: string) => void, error: (msg: string) => void }} [io]
 * @returns {number}
 */
export function runVerifyCli(args, io = { log: console.log, error: console.error }) {
  if (args.includes('--help') || args.includes('-h')) {
    io.log(USAGE);
    return 0;
  }
  if (args.length === 0) {
    io.error('Usage: node scripts/verify-pack.mjs <package-dir> [...]');
    return 1;
  }

  const { targets, errors } = expandPackageArgs(args);
  let allPassed = errors.length === 0;
  for (const err of errors) {
    io.error(`FAIL  ${err}`);
  }

  for (const dir of targets) {
    const result = verifyPack(dir);
    if (result.pass) {
      const s = result.summary;
      io.log(`PASS  ${result.name}`);
      io.log(`      sections=${s.sections} accepted_claims=${s.accepted_claims} artifacts_verified=${s.artifacts_verified}`);
      io.log(`      receipt_sha256=${s.receipt_sha256} (${s.receipt_bytes} bytes)`);
    } else {
      io.error(`FAIL  ${result.name}`);
      io.error(`      ${result.reason}`);
      allPassed = false;
    }
  }

  return allPassed ? 0 : 1;
}

if (isMainModule(import.meta.url)) {
  process.exit(runVerifyCli(process.argv.slice(2)));
}

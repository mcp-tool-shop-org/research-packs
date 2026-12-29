#!/usr/bin/env node
/**
 * verify-catalog.mjs — Verifies catalog.json stays consistent with every
 * published package's pack.manifest.json under packages/.
 *
 * Usage: node scripts/verify-catalog.mjs [repo-root]
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCatalog, parseManifest } from './manifest-schema.mjs';
import { isMainModule } from './is-main.mjs';

const DEFAULT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

export function verifyCatalog(repoRoot = DEFAULT_ROOT) {
  const root = resolve(repoRoot);
  const catalogPath = join(root, 'catalog.json');
  const packagesDir = join(root, 'packages');

  if (!existsSync(catalogPath)) {
    return { pass: false, errors: [`Missing catalog.json at ${catalogPath}`], packCount: 0 };
  }
  if (!existsSync(packagesDir) || !statSync(packagesDir).isDirectory()) {
    return { pass: false, errors: [`Missing packages/ directory at ${packagesDir}`], packCount: 0 };
  }

  let rawCatalog;
  try {
    rawCatalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
  } catch (e) {
    return { pass: false, errors: [`catalog.json parse error: ${e.message}`], packCount: 0 };
  }

  const parsedCatalog = parseCatalog(rawCatalog);
  if (!parsedCatalog.success) {
    const issues = parsedCatalog.error.issues.map((i) =>
      i.path.length > 0 ? `catalog.json ${i.path.join('.')}: ${i.message}` : `catalog.json: ${i.message}`,
    );
    return { pass: false, errors: issues, packCount: 0 };
  }

  const errors = [];
  const entries = parsedCatalog.data.packs;
  const seenNames = new Set();
  const seenLinks = new Set();
  const catalogByName = new Map();

  for (const entry of entries) {
    if (seenNames.has(entry.name)) {
      errors.push(`Duplicate catalog entry name: ${entry.name}`);
    }
    seenNames.add(entry.name);

    const normalizedLink = entry.link.replace(/\/$/, '');
    if (seenLinks.has(normalizedLink)) {
      errors.push(`Duplicate catalog entry link: ${entry.link}`);
    }
    seenLinks.add(normalizedLink);

    const expectedLink = `packages/${entry.name}`;
    if (normalizedLink !== expectedLink) {
      errors.push(`Catalog entry "${entry.name}" link "${entry.link}" must match "${expectedLink}/"`);
    }
    catalogByName.set(entry.name, entry);
  }

  const diskPackDirs = readdirSync(packagesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const diskSet = new Set(diskPackDirs);

  for (const name of diskPackDirs) {
    if (!catalogByName.has(name)) {
      errors.push(`Published package "packages/${name}" is missing from catalog.json`);
    }
  }
  for (const entry of entries) {
    if (!diskSet.has(entry.name)) {
      errors.push(`Catalog entry "${entry.name}" does not exist under packages/`);
    }
  }

  for (const dirName of diskPackDirs) {
    const entry = catalogByName.get(dirName);
    const manifestPath = join(packagesDir, dirName, 'pack.manifest.json');
    if (!existsSync(manifestPath)) {
      errors.push(`packages/${dirName}/pack.manifest.json is missing`);
      continue;
    }

    let rawManifest;
    try {
      rawManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch (e) {
      errors.push(`packages/${dirName}/pack.manifest.json parse error: ${e.message}`);
      continue;
    }

    const parsedManifest = parseManifest(rawManifest);
    if (!parsedManifest.success) {
      const issues = parsedManifest.error.issues
        .map((i) => (i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message))
        .join('; ');
      errors.push(`packages/${dirName}/pack.manifest.json schema violation: ${issues}`);
      continue;
    }

    const manifest = parsedManifest.data;
    if (manifest.name !== dirName) {
      errors.push(`packages/${dirName}/pack.manifest.json name "${manifest.name}" does not match directory "${dirName}"`);
    }
    if (!entry) continue;

    if (entry.topic !== manifest.topic) {
      errors.push(`catalog.json "${dirName}" topic does not match pack.manifest.json`);
    }
    if (entry.frozen_at !== manifest.frozen_at) {
      errors.push(
        `catalog.json "${dirName}" frozen_at (${entry.frozen_at}) does not match pack.manifest.json (${manifest.frozen_at})`,
      );
    }
    if (entry.totals.sections !== manifest.totals.sections) {
      errors.push(
        `catalog.json "${dirName}" totals.sections (${entry.totals.sections}) != manifest (${manifest.totals.sections})`,
      );
    }
    if (entry.totals.accepted_claims !== manifest.totals.accepted_claims) {
      errors.push(
        `catalog.json "${dirName}" totals.accepted_claims (${entry.totals.accepted_claims}) != manifest (${manifest.totals.accepted_claims})`,
      );
    }
    if (entry.totals.dispositioned !== manifest.totals.dispositioned) {
      errors.push(
        `catalog.json "${dirName}" totals.dispositioned (${entry.totals.dispositioned}) != manifest (${manifest.totals.dispositioned})`,
      );
    }
    const catPreserved = entry.totals.preserved_contradiction_records ?? 0;
    const manPreserved = manifest.totals.preserved_contradiction_records ?? 0;
    if (catPreserved !== manPreserved) {
      errors.push(
        `catalog.json "${dirName}" totals.preserved_contradiction_records (${catPreserved}) != manifest (${manPreserved})`,
      );
    }
    const catUnresolved = entry.totals.unresolved_contradictions ?? 0;
    if (catUnresolved !== manifest.totals.unresolved_contradictions) {
      errors.push(
        `catalog.json "${dirName}" totals.unresolved_contradictions (${catUnresolved}) != manifest (${manifest.totals.unresolved_contradictions})`,
      );
    }
  }

  return {
    pass: errors.length === 0,
    errors,
    packCount: diskPackDirs.length,
  };
}

const USAGE = [
  'Usage: node scripts/verify-catalog.mjs [repo-root]',
  '',
  'Verifies catalog.json stays consistent with every packages/<name>/pack.manifest.json.',
  '',
  'Options:',
  '  -h, --help  Show this help message and exit 0',
].join('\n');

if (isMainModule(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(USAGE);
    process.exit(0);
  }
  const rootArg = args[0] ?? DEFAULT_ROOT;
  const result = verifyCatalog(rootArg);
  if (result.pass) {
    console.log(`PASS  catalog.json (${result.packCount} packs)`);
    process.exit(0);
  } else {
    console.error('FAIL  catalog.json');
    for (const err of result.errors) {
      console.error(`      ${err}`);
    }
    process.exit(1);
  }
}

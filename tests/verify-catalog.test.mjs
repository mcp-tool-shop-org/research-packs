import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyCatalog } from '../scripts/verify-catalog.mjs';
import { buildMockPack } from './helpers/setup-mock-pack.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const VERIFY_CATALOG_SCRIPT = fileURLToPath(new URL('../scripts/verify-catalog.mjs', import.meta.url));

function runCatalogCli(root) {
  try {
    const out = execFileSync(process.execPath, [VERIFY_CATALOG_SCRIPT, root], { encoding: 'utf8' });
    return { code: 0, stdout: out, stderr: '' };
  } catch (e) {
    return { code: e.status ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

function buildTempRepo(root) {
  const pkgDir = join(root, 'packages', 'mock-pack');
  mkdirSync(pkgDir, { recursive: true });
  buildMockPack(pkgDir);
  const manifest = JSON.parse(readFileSync(join(pkgDir, 'pack.manifest.json'), 'utf8'));
  const catalog = {
    packs: [
      {
        name: manifest.name,
        topic: manifest.topic,
        frozen_at: manifest.frozen_at,
        totals: {
          sections: manifest.totals.sections,
          accepted_claims: manifest.totals.accepted_claims,
          dispositioned: manifest.totals.dispositioned,
          preserved_contradiction_records: manifest.totals.preserved_contradiction_records ?? 0,
        },
        link: `packages/${manifest.name}/`,
      },
    ],
  };
  writeFileSync(join(root, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  return { pkgDir, manifest, catalog };
}

describe('verify-catalog.mjs', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'research-packs-catalog-'));
  });

  afterEach(() => rmSync(tmpDir, { recursive: true, force: true }));

  it('PASSes on the live repository catalog.json', () => {
    const res = verifyCatalog(REPO_ROOT);
    expect(res.pass, res.errors.join('\n')).toBe(true);
    expect(res.packCount).toBeGreaterThanOrEqual(4);

    const cli = runCatalogCli(REPO_ROOT);
    expect(cli.code).toBe(0);
    expect(cli.stdout).toContain('PASS  catalog.json');
  });

  it('PASSes on a valid temporary repo', () => {
    buildTempRepo(tmpDir);
    expect(verifyCatalog(tmpDir).pass).toBe(true);
    expect(runCatalogCli(tmpDir).code).toBe(0);
  });

  it('FAILs when a published package is missing from catalog.json', () => {
    buildTempRepo(tmpDir);
    const secondDir = join(tmpDir, 'packages', 'extra-pack');
    mkdirSync(secondDir, { recursive: true });
    buildMockPack(secondDir);
    const m = JSON.parse(readFileSync(join(secondDir, 'pack.manifest.json'), 'utf8'));
    m.name = 'extra-pack';
    writeFileSync(join(secondDir, 'pack.manifest.json'), JSON.stringify(m, null, 2) + '\n', 'utf8');

    const res = verifyCatalog(tmpDir);
    expect(res.pass).toBe(false);
    expect(res.errors.some((e) => e.includes('extra-pack') && e.includes('missing from catalog.json'))).toBe(true);
    expect(runCatalogCli(tmpDir).code).toBe(1);
  });

  it('FAILs when catalog.json lists a pack that does not exist under packages/', () => {
    const { catalog } = buildTempRepo(tmpDir);
    catalog.packs.push({
      ...catalog.packs[0],
      name: 'ghost-pack',
      link: 'packages/ghost-pack/',
    });
    writeFileSync(join(tmpDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8');

    const res = verifyCatalog(tmpDir);
    expect(res.pass).toBe(false);
    expect(res.errors.some((e) => e.includes('ghost-pack') && e.includes('does not exist'))).toBe(true);
  });

  it('FAILs on duplicate catalog entries', () => {
    const { catalog } = buildTempRepo(tmpDir);
    catalog.packs.push({ ...catalog.packs[0] });
    writeFileSync(join(tmpDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8');

    const res = verifyCatalog(tmpDir);
    expect(res.pass).toBe(false);
    expect(res.errors.some((e) => e.includes('Duplicate catalog entry'))).toBe(true);
  });

  it.each([
    ['topic', (entry) => { entry.topic = 'Drifted topic'; }],
    ['frozen_at', (entry) => { entry.frozen_at = '2027-01-01T00:00:00.000Z'; }],
    ['totals.sections', (entry) => { entry.totals.sections = 99; }],
    ['totals.accepted_claims', (entry) => { entry.totals.accepted_claims = 999; }],
    ['totals.dispositioned', (entry) => { entry.totals.dispositioned = 42; }],
    ['totals.preserved_contradiction_records', (entry) => { entry.totals.preserved_contradiction_records = 7; }],
    ['totals.unresolved_contradictions', (entry) => { entry.totals.unresolved_contradictions = 3; }],
    ['link', (entry) => { entry.link = 'packages/wrong-slug/'; }],
  ])('FAILs when catalog.json %s drifts from pack.manifest.json', (_label, mutate) => {
    const { catalog } = buildTempRepo(tmpDir);
    mutate(catalog.packs[0]);
    writeFileSync(join(tmpDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8');

    const res = verifyCatalog(tmpDir);
    expect(res.pass).toBe(false);
    expect(runCatalogCli(tmpDir).code).toBe(1);
  });

  it('CI workflow does not skip Markdown pushes and runs verify-catalog.mjs', () => {
    const workflow = readFileSync(join(REPO_ROOT, '.github/workflows/verify.yml'), 'utf8');
    expect(workflow).not.toContain('paths-ignore');
    expect(workflow).toContain('node scripts/verify-pack.mjs packages/*');
    expect(workflow).toContain('node scripts/verify-catalog.mjs');
  });
});

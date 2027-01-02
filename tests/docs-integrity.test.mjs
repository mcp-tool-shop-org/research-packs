import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateReadme } from '../scripts/summarize-pack.mjs';
import { verifyPack } from '../scripts/verify-pack.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const PACKAGES_DIR = join(REPO_ROOT, 'packages');
const HANDBOOK_DIR = join(REPO_ROOT, 'site/src/content/docs/handbook');

const PACK_DIRS = readdirSync(PACKAGES_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

const TRANSLATED_READMES = [
  'README.es.md',
  'README.fr.md',
  'README.hi.md',
  'README.it.md',
  'README.ja.md',
  'README.pt-BR.md',
  'README.zh.md',
];

function extractRelativeLinks(markdown) {
  const links = [];
  const re = /\[[^\]]*\]\(([^)]+)\)/g;
  for (let m = re.exec(markdown); m !== null; m = re.exec(markdown)) {
    const raw = m[1].trim().split('#')[0].split('?')[0];
    if (!raw || /^(?:https?:|mailto:|#)/i.test(raw)) continue;
    links.push(raw);
  }
  return links;
}

describe('documentation and README integrity guards', () => {
  it('keeps every committed packages/*/README.md byte-identical to summarize-pack.mjs', () => {
    for (const pack of PACK_DIRS) {
      const pkgDir = join(PACKAGES_DIR, pack);
      const manifest = JSON.parse(readFileSync(join(pkgDir, 'pack.manifest.json'), 'utf8'));
      const finalReport = readFileSync(join(pkgDir, 'synthesis/final-report.md'), 'utf8');
      const actualReadme = readFileSync(join(pkgDir, 'README.md'), 'utf8').replaceAll('\r\n', '\n');
      const expectedReadme = generateReadme(manifest, finalReport);
      expect(actualReadme, `${pack}/README.md drifted from summarize-pack.mjs`).toBe(expectedReadme);
    }
  });

  it('resolves every relative Markdown link in pack guides and Starlight handbook pages', () => {
    for (const pack of PACK_DIRS) {
      const guidePath = join(PACKAGES_DIR, pack, 'docs/how-to-read-this.md');
      const content = readFileSync(guidePath, 'utf8');
      for (const link of extractRelativeLinks(content)) {
        const target = resolve(dirname(guidePath), link);
        expect(existsSync(target), `${guidePath}: broken relative link "${link}" -> ${target}`).toBe(true);
      }
    }

    const handbookFiles = readdirSync(HANDBOOK_DIR).filter((f) => f.endsWith('.md'));
    for (const file of handbookFiles) {
      const pagePath = join(HANDBOOK_DIR, file);
      const content = readFileSync(pagePath, 'utf8');
      for (const link of extractRelativeLinks(content)) {
        if (/^\.\/[a-z0-9-]+\/?$/i.test(link)) {
          const slug = link.replace(/^\.\//, '').replace(/\/$/, '');
          const target = join(HANDBOOK_DIR, `${slug}.md`);
          expect(existsSync(target), `${pagePath}: broken handbook route "${link}"`).toBe(true);
        } else {
          const target = resolve(dirname(pagePath), link);
          expect(existsSync(target), `${pagePath}: broken relative link "${link}"`).toBe(true);
        }
      }
    }
  });

  it('documents valid, runnable verify-pack.mjs commands in all pack guides and handbook pages', () => {
    const cmdRe = /node\s+(\S*verify-pack\.mjs)\s+([^\s`'")]+)/g;

    for (const pack of PACK_DIRS) {
      const guidePath = join(PACKAGES_DIR, pack, 'docs/how-to-read-this.md');
      const content = readFileSync(guidePath, 'utf8');
      const matches = [...content.matchAll(cmdRe)];
      expect(matches.length, `${guidePath} should document a verify-pack.mjs command`).toBeGreaterThan(0);

      for (const [, scriptRel, targetArg] of matches) {
        expect(scriptRel, `${guidePath}: command should invoke scripts/verify-pack.mjs from repo root`).toBe(
          'scripts/verify-pack.mjs',
        );
        expect(targetArg, `${guidePath}: command should target packages/${pack}`).toBe(`packages/${pack}`);
        const res = verifyPack(join(REPO_ROOT, targetArg));
        expect(res.pass, `${guidePath}: verifyPack(${targetArg}) failed: ${res.reason ?? ''}`).toBe(true);
      }
    }

    const handbookFiles = readdirSync(HANDBOOK_DIR).filter((f) => f.endsWith('.md'));
    for (const file of handbookFiles) {
      const pagePath = join(HANDBOOK_DIR, file);
      const content = readFileSync(pagePath, 'utf8');
      for (const [, scriptRel, targetArg] of content.matchAll(cmdRe)) {
        expect(existsSync(resolve(REPO_ROOT, scriptRel)), `${pagePath}: invalid script "${scriptRel}"`).toBe(true);
        if (!targetArg.includes('<') && !targetArg.includes('*') && !targetArg.startsWith('-')) {
          const res = verifyPack(resolve(REPO_ROOT, targetArg));
          expect(res.pass, `${pagePath}: verifyPack(${targetArg}) failed: ${res.reason ?? ''}`).toBe(true);
        }
      }
    }
  });

  it('keeps README.md, translated READMEs, and docs/source-quality-notes.md in parity with catalog.json', () => {
    const catalog = JSON.parse(readFileSync(join(REPO_ROOT, 'catalog.json'), 'utf8'));
    const readmeFiles = ['README.md', ...TRANSLATED_READMES];

    for (const file of readmeFiles) {
      const content = readFileSync(join(REPO_ROOT, file), 'utf8');
      for (const pack of catalog.packs) {
        expect(content, `${file} missing pack ${pack.name}`).toContain(`[${pack.name}](${pack.link})`);
        expect(content, `${file} missing freeze date for ${pack.name}`).toContain(pack.frozen_at.slice(0, 10));
        expect(content, `${file} missing accepted_claims for ${pack.name}`).toContain(
          `| ${pack.totals.accepted_claims} |`,
        );
      }
    }

    const sourceQualityNotes = readFileSync(join(REPO_ROOT, 'docs/source-quality-notes.md'), 'utf8');
    for (const pack of catalog.packs) {
      expect(sourceQualityNotes, `docs/source-quality-notes.md missing ${pack.name}`).toContain(pack.name);
    }
  });

  it('keeps handbook admission order, pack paths, and verification claims accurate', () => {
    const arch = readFileSync(join(HANDBOOK_DIR, 'architecture.md'), 'utf8');
    const addingSection = arch.slice(arch.indexOf('## Adding a new pack'));
    const manifestIdx = addingSection.indexOf('pack.manifest.json');
    const summarizeIdx = addingSection.indexOf('summarize-pack.mjs');
    const verifyIdx = addingSection.indexOf('verify-pack.mjs');
    expect(manifestIdx).toBeGreaterThan(-1);
    expect(summarizeIdx).toBeGreaterThan(manifestIdx);
    expect(verifyIdx).toBeGreaterThan(summarizeIdx);
    expect(arch).not.toMatch(/^\s{4}gates\.yaml/m);

    const reading = readFileSync(join(HANDBOOK_DIR, 'reading-packs.md'), 'utf8');
    expect(reading).not.toContain('excerpts.jsonl');
    expect(reading).not.toContain('audits/\n    contradiction-resolutions.jsonl');
    expect(reading).toContain('claim-synthesis-dispositions.jsonl');
    expect(reading).toContain('[claim:clm_');

    const indexMd = readFileSync(join(HANDBOOK_DIR, 'index.md'), 'utf8');
    expect(indexMd).toContain('four things');

    const dogfoodGuide = readFileSync(
      join(PACKAGES_DIR, 'research-os-self-dogfood/docs/how-to-read-this.md'),
      'utf8',
    );
    expect(dogfoodGuide).not.toContain('soft-warn');
    expect(dogfoodGuide).toContain('scripts/legacy-inventory.json');
  });

  it('wires Starlight Search and MarkdownContent accessibility overrides and CI site-build checks', () => {
    const astroConfig = readFileSync(join(REPO_ROOT, 'site/astro.config.mjs'), 'utf8');
    expect(astroConfig).toContain("Search: './src/components/Search.astro'");
    expect(astroConfig).toContain("MarkdownContent: './src/components/MarkdownContent.astro'");

    const searchAstro = readFileSync(join(REPO_ROOT, 'site/src/components/Search.astro'), 'utf8');
    expect(searchAstro).toContain("querySelector('site-search button[data-open-modal]')");
    expect(searchAstro).toContain('shortcut.remove()');
    expect(searchAstro).toContain('.pagefind-ui__message');
    expect(searchAstro).toContain("'role', 'status'");
    expect(searchAstro).toContain("'aria-live', 'polite'");
    expect(searchAstro).toContain("'aria-atomic', 'true'");

    const mdContentAstro = readFileSync(join(REPO_ROOT, 'site/src/components/MarkdownContent.astro'), 'utf8');
    expect(mdContentAstro).toContain('@mcptoolshop/site-theme/accessible-tables');
    expect(mdContentAstro).toContain('wrapAccessibleTablesHtml');

    const customCss = readFileSync(join(REPO_ROOT, 'site/src/styles/starlight-custom.css'), 'utf8');
    expect(customCss).toContain('.st-table-wrap');
    expect(customCss).toContain('#71717a');
    expect(customCss).toContain('#888b96');
    expect(customCss).toContain('.title-wrapper');
    expect(customCss).toContain('overflow-wrap: anywhere');
    expect(customCss).toContain('--ec-focusBrd');
    expect(customCss).toContain('.pagefind-ui__search-input::placeholder');
    expect(customCss).toContain('opacity: 1');

    const siteLock = JSON.parse(readFileSync(join(REPO_ROOT, 'site/package-lock.json'), 'utf8'));
    expect(siteLock.packages['node_modules/js-yaml'].version).not.toBe('4.3.2');
    expect(siteLock.packages['node_modules/js-yaml'].version).toBe('4.3.3');

    const workflow = readFileSync(join(REPO_ROOT, '.github/workflows/verify.yml'), 'utf8');
    expect(workflow).toContain('permissions: {}');
    expect(workflow).toContain('persist-credentials: false');
    expect(workflow).toContain('timeout-minutes:');
    expect(workflow).toContain('npm run typecheck');
    expect(workflow).toContain('site-build:');
  });
});

# Security Policy

## Threat model

**research-packs is a static archive.** It contains no executable server code, no user authentication, no network services, and no telemetry.

**Data touched:** Frozen research artifacts — JSONL ledgers, Markdown documents, YAML configs, and JSON metadata. All content is read-only after freeze.

**Data NOT touched:** No credentials, no tokens, no user data, no external API keys. The `scripts/` directory contains Node.js scripts that read local files and compute sha256 hashes — they perform no network requests.

**Permissions required:** Read access to `packages/` subdirectories. No elevated privileges, no file writes outside the repo, no external network calls.

**Attack surface:** Essentially zero for end users who read the published archive. The primary risk surface is supply-chain: compromised dev dependencies (`vitest`, `zod`, `fast-check`, or `site/` Astro dependencies) could affect local development or site builds. Use `npm audit` to track.

## Supported Versions

| Surface | Status | Security Updates |
|---------|--------|------------------|
| `main` (`scripts/`, `catalog.json`, `site/`, CI) | Supported | Active |
| Frozen packs (`packages/*`) | Immutable archive | Read-only after freeze |

Note: If a frozen pack contains claims later found to be factually wrong, that is a research-quality finding, not a security vulnerability.

## Reporting a Vulnerability

If you discover a genuine security issue in the verification scripts, schemas, site build, or CI pipeline (e.g., path traversal in `verify-pack.mjs`, workflow token over-privilege, or a dependency with a known CVE), please report it privately:

- **GitHub Private Vulnerability Reporting:** [Open a private security advisory](https://github.com/mcp-tool-shop-org/research-packs/security/advisories/new)
- **Email:** 64996768+mcp-tool-shop@users.noreply.github.com

### Response SLAs

- **Acknowledgement:** Within **48 hours** of receipt.
- **Resolution / Coordinated Disclosure:** Within **90 days** for confirmed vulnerabilities, with status updates during remediation.

Please do not open public GitHub issues for security vulnerabilities until they have been patched and disclosed.

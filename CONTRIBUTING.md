# Contributing to `research-packs`

Thank you for helping keep `research-packs` accurate, verifiable, and secure.

## What belongs in this repository

- **Verification & schema tooling (`scripts/`, `tests/`):** Bug fixes, validation improvements, and deterministic summary/schema tests.
- **Documentation (`docs/`, `site/`):** Clarifications to the [artifact contract](docs/artifact-contract.md), reading guides, and handbook pages.
- **Frozen research packs (`packages/<name>/`):** Complete, frozen packs produced via [`research-os`](https://github.com/mcp-tool-shop-org/research-os) that satisfy all five admission-contract artifacts listed in [docs/artifact-contract.md](docs/artifact-contract.md). Half-frozen packs are not admitted.

## Local development

Requires Node.js >= 20 (CI runs Node 22).

```bash
npm ci
npm run lint
npm test
npm run verify
npm audit --audit-level=high
npx --yes @dogfood-lab/atlas@1.28.0 check
```

If you modify `site/`, also run inside `site/`:

```bash
cd site
npm ci
npm run build
npm audit --audit-level=high
```

## Pull request guidelines

1. Keep pull requests focused and small; open against `main`.
2. Add or update unit and property-based tests in `tests/` for any change to `scripts/` or schemas.
3. If repository files or structure change, regenerate the Atlas map with `npx --yes @dogfood-lab/atlas@1.28.0 map` so `atlas check` passes.
4. Never commit credentials, tokens, local absolute paths, or unredacted third-party client keys.
5. All CI checks (`Verify`, CodeQL) must pass before merge.

## Security issues

Do not open public issues for security vulnerabilities. Follow [SECURITY.md](SECURITY.md) to submit a private advisory.

## License

Contributions are licensed under the [MIT License](LICENSE).

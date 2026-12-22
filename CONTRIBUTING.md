# Contributing

Thank you for contributing to **Quota for magpie (`eva-custom`)**.

## Branch Strategy

- `main`: upstream baseline synced from [`gcnwm/magpie-quota-sd`](https://github.com/gcnwm/magpie-quota-sd).
- `eva-custom`: active fork branch carrying the EVA HUD theme, sparkline telemetry, and gated AGY Gemini-only collector.

## Development Setup

Requirements:
- Node.js 24+ (matches Stream Deck SDK v3 runtime & CI)
- `pnpm` 12+ (see `packageManager` in `package.json`)

```sh
pnpm install --frozen-lockfile
```

## Local Verification Commands

Run the same checks enforced in CI (`.github/workflows/build.yml`):

```sh
make check          # runs typecheck, test, build
# or individually:
pnpm run typecheck
pnpm test
pnpm run build
pnpm run sd:validate
pnpm run sd:pack
```

All tests are offline and deterministic — no live magpie gateway, Stream Deck hardware, or private configuration is required.

## Coding & Hygiene Guidelines

1. Keep `src/` strictly free of personal paths, private LAN IPs, credentials, or host-specific identifiers (`test/hygiene.test.ts` enforces this).
2. Respect Stream Deck SDK v3 rules: never read `manifest.json` or write inside the `.sdPlugin` directory at runtime.
3. Keep `test/hygiene.test.ts` green — do not commit unallowlisted binary files.
4. Add unit tests under `test/*.test.ts` (automatically discovered and bundled by `test/run.mjs`).
5. Keep `src/agy.ts` strictly read-only, dual-gated (live agent + unlocked screen), and Gemini-only (`3p-*` Claude/GPT buckets ignored).
6. For UI/README changes, verify that both `README.md` and `README.zh-CN.md` stay consistent.

## Submitting a Pull Request

1. Fork and create a feature branch off `eva-custom` (or `main` for upstream-compatible fixes).
2. Ensure `pnpm run typecheck && pnpm test && pnpm run build` passes cleanly.
3. Complete the checklist in `.github/PULL_REQUEST_TEMPLATE.md` and include raw verification output.

## Licensing

By contributing, you agree that your contributions will be licensed under the same [MIT License](LICENSE) as the project.

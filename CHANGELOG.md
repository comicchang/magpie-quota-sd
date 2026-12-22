# Changelog

All notable changes to this project are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `test/hygiene.test.ts` enforcing zero personal paths/private LAN IPs and an explicit tracked binary allowlist.
- Full OSS governance suite (`NOTICE`, `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `ROADMAP.md`, `Makefile`, `.gitattributes`, and `.github/` templates).
- Bilingual documentation (`README.md`, `README.zh-CN.md`) and vector architecture diagram (`docs/assets/architecture-overview.svg`).

### Changed
- Sanitized `scripts/deploy_remote.sh` to fail closed without `DEPLOY_HOST` / `$1`, remove hardcoded LAN IP, home path, and hardware identifier, derive remote paths dynamically, and invoke `pnpm test`.
- Updated `.github/workflows/build.yml` to run on both `main` and `eva-custom` and execute `pnpm test` in CI.
- Expanded `.gitignore` to a self-sufficient 7-section layout.
- Aligned `test/usage.test.ts` with `eva-custom` behavior (base64 SVG data URLs, stale `opacity=".55"`, 3-endpoint snapshot refresh, touch-tap window cycling, off-boundary 7d reset fixture).

## [0.1.2-eva-custom] - 2026-12-22

### Added
- EVA HUD theme rendering for Stream Deck keys (144x144 SVG) with 10-segment energy bar, chamfered/borderless-sides panel styling, and high-contrast alert states.
- 24h burn sparkline curves and ETA/countdown telemetry backed by `/v1/magpie/quotas/history?days=7` and `/v1/magpie/usage?period=today`.
- Low-frequency, dual-gated (live agent + macOS screen unlocked) Gemini-only collector via official `agy usage --json` CLI (`src/agy.ts`), with 5-minute minimum cooldown and 24h local cache.
- Standby card (`SOUND ONLY`) for reserved AGY slots when no reading is available.

### Changed
- Short press opens the magpie desktop GUI (or gateway URL fallback); long press (>= 600ms) forces a live vendor refresh.
- Reset countdowns strictly render as durations (`XhYYm`, `XdXh`, `Xm`) with zero wall-clock timestamps.

## [0.1.2] - Upstream Baseline

### Changed
- Broadcast gateway quota snapshots to all active slots (`#2`).
- Skip unchanged key/dial frames and unchanged gateway settings (`#1`).

## [0.1.1] - Upstream Baseline

### Changed
- Draw decimals smaller and build releases in CI.

## [0.1.0] - Upstream Baseline

### Added
- Initial **Quota for magpie** Stream Deck plugin (MIT, © Zois Li).

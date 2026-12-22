# Roadmap

This roadmap tracks the evolution of the `eva-custom` fork of **Quota for magpie**.

## Done

- [x] **Upstream baseline (`main`, v0.1.2)** — magpie gateway quota polling, window ranking, Stream Deck key/dial actions, frame deduplication, and multi-slot snapshot broadcasting.
- [x] **EVA HUD Theme** — 1995-inspired borderless-sides panel chrome, unified MAGI Amber chrome, DIN Condensed KPI typography, 10-segment energy bar, and critical alert coloring.
- [x] **Telemetry & Sparklines** — 24h burn/usage curves from `/v1/magpie/quotas/history?days=7` and hourly spend fallback from `/v1/magpie/usage?period=today`, with pure countdown formatting (`XhYYm`, `XdXh`, `Xm`).
- [x] **Gated AGY Collector** — read-only, Gemini-only (`3p-*` excluded) official `agy usage --json` collector with live-agent + macOS screen-unlock dual gate and 5-minute cooldown.
- [x] **Desktop GUI Shortcut & Standby Slot** — short key press launches magpie desktop app (or gateway URL); long press forces live vendor refresh; standby `SOUND ONLY` card for inactive AGY slots.
- [x] **Sanitization, CI & OSS Suite** — sanitized `scripts/deploy_remote.sh`, `test/hygiene.test.ts` guardrails, CI running `pnpm test` on `main` & `eva-custom`, bilingual README, architecture SVG, and governance templates.

## In Progress

- [ ] **Stream Deck + Dial Native EVA Layout** — dedicated 200x100 horizontal EVA HUD layout tuned for Stream Deck + encoders (currently renders the 144x144 key canvas).
- [ ] **Hero Visual Assets** — finalize `docs/assets/magpie-quota-sd-banner.png` showcase banner.

## Planned

- [ ] **Configurable Theme Preset** — allow switching between classic Codex-inspired layout and EVA HUD theme via Property Inspector global settings.
- [ ] **Extended Unit Coverage** — add dedicated unit tests for `buildTelemetry` burn-rate ETA calculation and SVG rendering edge cases (unlimited, balance, critical alert, overflow clipping).
- [ ] **Cross-Platform Screen-Lock Gate** — optional screen-unlock detection support for Linux/Windows alongside macOS CoreGraphics.

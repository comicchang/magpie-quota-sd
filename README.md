<p align="center">
  <img src="docs/assets/magpie-quota-sd-banner.png" alt="Quota for magpie (eva-custom) Hero Banner" width="100%" />
</p>

<h1 align="center">Quota for magpie (<code>eva-custom</code>)</h1>

<p align="center">
  EVA HUD Stream Deck / OpenDeck plugin for live AI subscription quotas, 24h burn sparklines, and gated AGY Gemini-only telemetry via <a href="https://usemagpie.ai">magpie</a>.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-f08724.svg" alt="License: MIT" /></a>
  <a href="https://github.com/comicchang/magpie-quota-sd/actions/workflows/build.yml"><img src="https://github.com/comicchang/magpie-quota-sd/actions/workflows/build.yml/badge.svg?branch=eva-custom" alt="CI Status" /></a>
  <img src="https://img.shields.io/badge/Stream%20Deck%20SDK-v3-38bdf8.svg" alt="Stream Deck SDK v3" />
  <img src="https://img.shields.io/badge/Node.js-24-5ee39b.svg" alt="Node.js 24" />
  <img src="https://img.shields.io/badge/Upstream-gcnwm%2Fmagpie--quota--sd-64748b.svg" alt="Upstream Fork" />
</p>

<p align="center">
  <b>English</b> | <a href="README.zh-CN.md">简体中文</a>
  &nbsp;·&nbsp;
  <a href="#architecture">Architecture</a>
  &nbsp;·&nbsp;
  <a href="#quickstart">Quickstart</a>
  &nbsp;·&nbsp;
  <a href="#usage">Usage</a>
  &nbsp;·&nbsp;
  <a href="#repository-layout">Layout</a>
  &nbsp;·&nbsp;
  <a href="#license-and-attribution">License</a>
</p>

## Overview

**Quota for magpie (`eva-custom`)** is a maintained fork of [`gcnwm/magpie-quota-sd`](https://github.com/gcnwm/magpie-quota-sd) (MIT, © Zois Li) that brings a high-contrast 1995-inspired **EVA HUD** interface, usage/spend **sparklines with ETA & pure reset countdowns**, and a strictly gated **Gemini-only AGY collector** to Stream Deck and OpenDeck hardware.

All readings are polled strictly from your configured local/private [magpie](https://usemagpie.ai) gateway (`GET /v1/magpie/quotas?kept=1` by default — zero unsolicited vendor calls). Optional `agy usage --json` collection runs only when **both** a live Antigravity agent is active and macOS explicitly reports the session unlocked.

<a id="architecture"></a>
## Architecture

<p align="center">
  <img src="docs/assets/architecture-overview.svg" alt="magpie-quota-sd eva-custom architecture overview" width="100%" />
</p>

## Highlights

| Capability | Details | Source |
| --- | --- | --- |
| **Single-fetch snapshot broadcast** | Coalesces staggered slot timers onto one gateway fetch and broadcasts snapshots to every active key/dial. | [src/actions/usage.ts](src/actions/usage.ts) |
| **EVA HUD SVG renderer** | 144×144 base64 SVG cards with unified MAGI Amber chrome, DIN Condensed KPIs, 10-segment energy bar, critical red alert (`≤10%`), and dimmed stale state (`opacity=".55"`). | [src/render.ts](src/render.ts) |
| **24h sparkline & pure countdowns** | Combines `/v1/magpie/quotas/history?days=7` and `/v1/magpie/usage?period=today` fallbacks with duration-only countdowns (`XhYYm`, `XdXh`, `Xm`). | [src/quota.ts](src/quota.ts) |
| **Dual-gated AGY collector** | Official read-only `agy usage --json` CLI gated on live Herdr/local agent + fail-closed macOS screen-unlock check, ≥5-minute cooldown, Gemini-only (`3p-*` excluded). | [src/agy.ts](src/agy.ts) |
| **Frame deduplication** | Suppresses unchanged `setImage` / `setFeedback` IPC pushes; retries automatically on push failure. | [src/actions/usage.ts](src/actions/usage.ts) |
| **Hygiene & CI guardrails** | Automated tests block personal paths, private LAN IPs, and unallowlisted binaries on every push and PR across `main` and `eva-custom`. | [test/hygiene.test.ts](test/hygiene.test.ts) |

<a id="repository-layout"></a>
## Repository Layout

| Path | Responsibility |
| --- | --- |
| `src/plugin.ts` | Stream Deck SDK v3 entry point and global settings wiring |
| `src/quota.ts` | Gateway HTTP client, caching, window ranking, and sparkline/ETA telemetry builder |
| `src/agy.ts` | Dual-gated, Gemini-only `agy usage --json` collector with 24h local cache |
| `src/render.ts` | EVA HUD SVG renderer (active KPI, sparkline, standby, loading, alert states) |
| `src/actions/usage.ts` | Multi-slot scheduler, snapshot broadcaster, GUI launch shortcut, and IPC deduplication |
| `dev.s2m.magpie-quota-sd.sdPlugin/` | Plugin manifest, icons, dial layout, and Property Inspector UI |
| `test/` | Bundled Node test runner (`run.mjs`), action tests (`usage.test.ts`), AGY tests (`agy.test.ts`), and hygiene guardrails (`hygiene.test.ts`) |
| `scripts/deploy_remote.sh` | Sanitized macOS OpenDeck deploy script (requires explicit `DEPLOY_HOST` / `$1`) |
| `docs/assets/` | Vector architecture diagram (`architecture-overview.svg`) and showcase banner |
| `.github/` | CI workflow (`build.yml`), PR/Issue templates, and `CODEOWNERS` |

<a id="quickstart"></a>
## Quickstart

### Prerequisites

- Node.js 24+ and `pnpm` 12+
- Stream Deck 7.1+ (macOS 13+ / Windows 10+) or OpenDeck
- A running [magpie](https://usemagpie.ai) gateway (default: `http://127.0.0.1:3425`)

### Build & Offline Verification

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
pnpm run build
```

Or run via `Makefile`:

```sh
make check          # typecheck + test + build
make validate       # streamdeck validate
make pack           # builds dist/dev.s2m.magpie-quota-sd.streamDeckPlugin
```

### Link into Stream Deck

```sh
pnpm run sd:link
```

### Remote OpenDeck Deploy (Optional, macOS)

`scripts/deploy_remote.sh` fails closed unless a target SSH host is explicitly supplied:

```sh
DEPLOY_HOST=<your-ssh-host> scripts/deploy_remote.sh
# or:
scripts/deploy_remote.sh <your-ssh-host> [remote-home]
```

Optional overrides: `REMOTE_HOME`, `REMOTE_PLUGIN_DIR`, `REMOTE_LOG_FILE`, `REMOTE_LAUNCH_AGENT`, `WAIT_SECONDS`.

<a id="usage"></a>
## Usage

Drag **Quota for magpie → Usage** onto a key or dial and configure its Property Inspector:

| Setting | Description |
| --- | --- |
| **Account** | Account, coding plan, or key to display (empty = first account with a reading). Prefix `antigravity|` enables the AGY standby/Gemini slot. |
| **Window** | Tightest first (auto), `5 hours`, `7 days / weekly`, `Balance`, or any account-specific window. |
| **Show** | Share left (`remaining`) or share used (`used`). |
| **Every (s)** | Polling interval in seconds (minimum `15`, default `60`). |
| **Gateway** | magpie gateway URL (default `http://127.0.0.1:3425`, shared across slots). |
| **Gateway key** | Bearer key for a remote magpie gateway (stored locally in Stream Deck settings). |

| Interaction | Key (`eva-custom`) | Dial |
| --- | --- | --- |
| Short press / tap | Open magpie desktop GUI (or gateway URL fallback) | Next window |
| Long press (≥600ms) / push | Force live refresh from the vendor | Force live refresh from the vendor |
| Rotate | — | Step through windows |

## Documentation & Governance

- [CHANGELOG.md](CHANGELOG.md) — release and fork history
- [ROADMAP.md](ROADMAP.md) — done, in-progress, and planned items
- [CONTRIBUTING.md](CONTRIBUTING.md) — branch strategy, local verification, and hygiene rules
- [SECURITY.md](SECURITY.md) — data handling, fail-closed gates, and vulnerability reporting
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — community standards
- [NOTICE](NOTICE) — upstream and vendored third-party attribution

## Privacy

This plugin talks only to your configured magpie gateway (and optionally the local official `agy usage --json` CLI when dual-gated). It collects no analytics or telemetry, and gateway keys remain in local Stream Deck / OpenDeck settings.

<a id="license-and-attribution"></a>
## License & Attribution

- Distributed under the [MIT License](LICENSE).
- Upstream project: [`gcnwm/magpie-quota-sd`](https://github.com/gcnwm/magpie-quota-sd) — Copyright (c) 2026 Zois Li (MIT).
- Fork customizations maintained on branch `eva-custom`.
- Vendored Property Inspector library `sdpi-components` v4.0.1 (MIT, © Corsair Memory Inc.) bundling Lit (BSD-3-Clause, © Google LLC); see [NOTICE](NOTICE) and generated `dev.s2m.magpie-quota-sd.sdPlugin/bin/THIRD_PARTY_NOTICES.txt`.

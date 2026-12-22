# Security Policy

## Scope & Data Handling

**Quota for magpie** is a local Stream Deck / OpenDeck plugin that:
- Communicates only with the magpie gateway URL you configure (default: `http://127.0.0.1:3425`).
- Stores optional gateway keys solely in Stream Deck / OpenDeck local global settings on your machine.
- On `eva-custom`, optionally invokes the official read-only `agy usage --json` CLI only when **both** gates pass: a live Antigravity agent is detected and macOS explicitly reports the session unlocked (fail-closed).
- Collects no telemetry, analytics, or third-party tracking data.

## Supported Versions

| Branch / Version | Supported |
| --- | --- |
| `eva-custom` (HEAD) | Yes |
| `main` (upstream `gcnwm/magpie-quota-sd`) | Upstream security fixes only |

## Reporting a Vulnerability

Please do **not** open a public issue containing credentials, tokens, gateway keys, private LAN addresses, or exploitable details.

Instead:
1. Use GitHub's **Private Vulnerability Reporting** (**Security → Advisories → Report a vulnerability**) on this repository if enabled.
2. Otherwise, open a minimal tracking issue stating only that you need a private security channel (without disclosing exploit details or sensitive data).

Please include:
- Affected component/file (e.g. `src/quota.ts`, `src/agy.ts`, `scripts/deploy_remote.sh`).
- Steps to reproduce using synthetic/offline inputs.
- Expected vs. actual security behavior and suggested remediation, if known.

## Security Hygiene

- Never commit gateway keys, `.env` files, personal home paths, or private LAN IP addresses.
- `test/hygiene.test.ts` runs automatically in `pnpm test` and CI to guard against accidental disclosure and unallowlisted binaries.
- Remote deployment (`scripts/deploy_remote.sh`) fails closed when no SSH host is explicitly supplied.

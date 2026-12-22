## Summary

<!-- Briefly describe what changed and why. -->

## Change Category

- [ ] Feature (`src/`)
- [ ] Bug fix (`src/`)
- [ ] Tests / hygiene guardrail (`test/`)
- [ ] CI / build / scripts (`.github/`, `scripts/`, `Makefile`)
- [ ] Documentation / visuals (`README*.md`, `docs/`)

## Checklist

- [ ] No personal paths (`/Users/...`), private LAN IPs (`192.168.*`, `10.*`), credentials, or host-specific identifiers introduced
- [ ] No unallowlisted binary files committed (`test/hygiene.test.ts` passes)
- [ ] Functional behavior remains compatible with Stream Deck SDK v3 (no runtime manifest reads or writes inside `.sdPlugin`)
- [ ] Both `README.md` and `README.zh-CN.md` updated if user-facing behavior changed

## Verification

Paste the commands executed and raw output summary:

```sh
pnpm run typecheck && pnpm test && pnpm run build
```

```text
<paste output here>
```

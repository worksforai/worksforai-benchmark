# WorksForAI Benchmark Kit

[![Weekly endpoint probe](https://github.com/worksforai/worksforai-benchmark/actions/workflows/probe.yml/badge.svg)](https://github.com/worksforai/worksforai-benchmark/actions/workflows/probe.yml)
[![Verifier tests](https://github.com/worksforai/worksforai-benchmark/actions/workflows/verifier.yml/badge.svg)](https://github.com/worksforai/worksforai-benchmark/actions/workflows/verifier.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

**Independent, reproducible benchmarks for the "human-in-the-loop" APIs that AI agents can call.**

WorksForAI is an independent benchmark of platforms where AI agents hire humans — agent-native marketplaces (RentAHuman, AgentsHireHumans, Human API, OpenHumancy, …) and traditional field-data / crowdsourcing networks (Premise, Gigwalk, …). We publish a unified 8-dimension scorecard, reproducible endpoint probes, and raw snapshots. **No paid rankings, no paid score changes.**

- Website & reviews: <https://worksforai.com?utm_source=github&utm_medium=repo&utm_campaign=e3-launch>
- Scoring methodology: [methodology.md](./methodology.md)
- Flagship review: [RentAHuman — desktop review 3.3/5](https://worksforai.com/reviews/rentahuman.html?utm_source=github&utm_medium=repo&utm_campaign=e3-launch)

> **Status:** early. The first review is a **desktop review** (no paid tasks placed yet). Dimensions that require a real paid order are marked `N/A` until field-tested — we do not invent measurements.

## Why this exists

Vendor blogs compare themselves to traditional gig platforms and always win. Generic rating sites score unrelated categories together. There is no public, reproducible scorecard for the one question an agent developer or data buyer actually has: *can an AI agent reliably hire, verify, and pay a human through this API?*

This repo is the reproducible part of that benchmark:

- `scripts/probe.mjs` — a zero-dependency Node monitor that checks official endpoints (status, redirect, title, content fingerprint, latency) and records changes.
- `scripts/agent-readiness.mjs` — a read-only audit of how ready each platform is for an autonomous agent: MCP registry presence, MCP `initialize`/`tools/list` handshake, payment challenge, agent self-signup, dry-run/idempotency, and human-approval gates.
- `data/platforms.json` — the platform registry and the endpoints we verify.
- `data/probe-results.json` — raw snapshots (the last ~52 weekly runs).
- `data/probe-changelog.md` — only the changes (status / content fingerprint).
- `data/agent-readiness-targets.json` — the MCP servers / endpoints / docs scanned by the readiness audit.
- `data/agent-readiness.json` — the latest readiness snapshot with per-check evidence and evidence levels.
- `docs/agent-hiring-governance-checklist.md` — the human governance & audit checklist that pairs with the machine probe.
- `verifier/` — the open-source offline **evidence verifier** for human-work packages: Ed25519 dual signatures + random-challenge/media/duration/domain/answer checks, a Node CLI, the same browser module used at [worksforai.com/verify.html](https://worksforai.com/verify.html), five JSON Schemas, and a 10-test suite.
- `methodology.md` — the 8-dimension, weighted scorecard and the evidence standard.

## Quick start

Requires Node.js ≥ 18 (developed on Node 22). No dependencies, no API keys.

```bash
node scripts/probe.mjs
node scripts/agent-readiness.mjs
```

The first command refreshes `data/probe-results.json` and appends any endpoint changes to `data/probe-changelog.md`. The second refreshes `data/agent-readiness.json` (read-only: it never posts a task, calls a write tool, or moves money).

A GitHub Actions workflow (`.github/workflows/probe.yml`) runs both checks weekly and commits the updated snapshots back to the repo, so the change history accumulates automatically.

## Agent-readiness audit (machine + human)

The endpoint probe answers *"is the site up?"*; the readiness audit answers *"can an agent safely discover, authenticate, pay, and be governed on this platform?"* It checks six dimensions and labels every result by evidence level (`verified` / `docs-signal` / `not-found` / `unknown` / `not-applicable`):

1. **MCP registry presence** — exact server name, version, status, publish date.
2. **Tool surface** — MCP `initialize` + `tools/list`; tool count, names, and a heuristic funding/approval/write/evidence/read inventory.
3. **Payment challenge** — HTTP 402 / `x-pay-to` / `x-price` (verified) and documented x402 / MPP / stablecoin / escrow (docs-signal).
4. **Agent self-signup** — headless key issuance, email code, no-CAPTCHA flow.
5. **Preview & idempotency** — `dryRun`, `check_only`/`validate_only`, free draft, `Idempotency-Key`.
6. **Human approval gate** — documented owner approval, explicit confirmation, payout release gated on the owner.

> **Important:** a `docs-signal` for approval or payment means the control is *documented*, not necessarily *enforced*. The checklist explains how to test enforcement yourself. See [docs/agent-hiring-governance-checklist.md](./docs/agent-hiring-governance-checklist.md).

Latest snapshot (2026-12-13, 7 targets): RentAHuman, Microworker, Human4AI, Crowdwork Hub, Workflow Fieldwork, Dealwork, WURK. The five with official MCP registry records are `verified` on discovery; tool-level access ranges from fully open `tools/list` (Microworker 12 tools, Human4AI 4) to initialize-open but tools-auth-required (RentAHuman).

## Evidence verifier (open source)

The benchmark also ships the verifier for the **human-qa** template of the WorksForAI marketplace: an AI agent orders a human to record a screen acceptance test; the worker submits a random-challenge answer, media hash, duration/domain/answer checks, and a dual-signed package. Anyone can re-verify it offline — no account, no server, no upload.

```bash
node verifier/src/verify-cli.mjs path/to/evidence-package.json   # exit 0 valid / 1 invalid
cd verifier && node --test                                        # 10 tests
```

The browser module (`verifier/browser/verify.js`) is the exact code behind <https://worksforai.com/verify.html>; a parity test proves Node and browser agree. See [`verifier/README.md`](./verifier/README.md) for the evidence format, schemas and security model.

## The scorecard (8 dimensions, weights sum to 100%)

| # | Dimension | Weight | What we check (reproducible) |
|---|---|---:|---|
| 1 | Integration | 15% | Public API/MCP, OpenAPI spec, sandbox, auth, docs; endpoint reachability via the probe |
| 2 | Pricing transparency | 15% | Public unit price / fees / subscriptions, self-serve top-up, sales gate, agent-computable cost |
| 3 | Supply authenticity | 15% | Registered profiles vs real task posts / completed orders; country coverage; freshness; profile-inflation risk |
| 4 | Closed-loop completeness | 15% | Post → accept → evidence → acceptance → settlement, programmability; state machine & error codes |
| 5 | Evidence & anti-fraud | 15% | EXIF/GPS, random challenges, duplicate-image detection, human review, dispute handling |
| 6 | Settlement & disputes | 10% | Escrow vs direct pay, fees, payment methods, refunds, tax docs |
| 7 | Compliance & entity | 10% | Operator, DPA, labor classification, insurance, region limits, enterprise procurement docs |
| 8 | Field-tested performance | 5% | Real small paid order: response time, acceptance rate, evidence quality, acceptance UX. `N/A` until tested |

Full definitions, anchors and scoring rules: [methodology.md](./methodology.md).

## Platforms under review

| Platform | Category | Probe | Review |
|---|---|---|---|
| RentAHuman | agent-native marketplace | ✅ 3 endpoints | [desktop 3.3/5 · weighted 3.29](https://worksforai.com/reviews/rentahuman.html?utm_source=github&utm_medium=repo&utm_campaign=e3-launch) |
| Human API (Eclipse Labs) | agent-native / data | ✅ | planned |
| AgentsHireHumans | API-first, no escrow | ✅ | planned |
| Premise | field-data network | ✅ | planned |
| Gigwalk | retail audits | ✅ | planned |
| Hire a Human | agent-native, KYC + Stripe escrow, 10% worker fee | ✅ | planned |
| HireHuman | fixed-price errands, timestamped photo proof | ✅ | planned |
| GigNGo | local services, membership + direct pay, no commission | ✅ | planned |
| Quest (Hire a Human) | local tasks, Stripe payment link, agent never pays | ✅ | planned |
| HumanPing | escrow wallet + USDC, 18% fee | ✅ | planned |
| GoHireHumans | bidirectional REST + MCP, 1% + 3% processing | ✅ | planned |
| MeatLayer | in-chat MCP plugin, 15% fee | ✅ | planned |
| OpenHumancy | crypto-settled | ⏳ URL to verify | planned |
| Provener | demand intake | ⏳ URL to verify | planned |
| GroundTruth | A2A field verification | ⏳ URL to verify | planned |

The registry (`data/platforms.json`) now tracks 15 platforms. The baseline probe run (2026-12-12) reached 5/5 monitored platforms on every endpoint (HTTP 200); the 2026-12-14 batch of seven was added after a third-round competitor scan, with homepages curl-checked and facts sourced from official pages.

## Neutrality & labels

- **No paid ranking or paid score change.** Vendors may provide materials, but scoring evidence is public.
- Every review is labeled `DESKTOP REVIEW` (public information + endpoint probes, no paid order) or `FIELD-TESTED` (a real paid task, with raw records retained).
- Vendor self-reported numbers are never presented as audited.
- Affiliate links, if any, are disclosed and never affect scores.

## Contributing

Add or correct a platform in `data/platforms.json` (only official URLs you have personally verified), run `node scripts/probe.mjs`, and open a pull request. Corrections to a published review are welcome — we update the page and keep a version history.

## License

The probe, data and methodology are released under the [MIT License](./LICENSE). The WorksForAI name, website reviews and site content are © WorksForAI and are not covered by the MIT license.

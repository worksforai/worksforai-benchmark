# WorksForAI Benchmark Kit

[![Weekly endpoint probe](https://github.com/worksforai/worksforai-benchmark/actions/workflows/probe.yml/badge.svg)](https://github.com/worksforai/worksforai-benchmark/actions/workflows/probe.yml)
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
- `data/platforms.json` — the platform registry and the endpoints we verify.
- `data/probe-results.json` — raw snapshots (the last ~52 weekly runs).
- `data/probe-changelog.md` — only the changes (status / content fingerprint).
- `methodology.md` — the 8-dimension, weighted scorecard and the evidence standard.

## Quick start

Requires Node.js ≥ 18 (developed on Node 22). No dependencies, no API keys.

```bash
node scripts/probe.mjs
```

This refreshes `data/probe-results.json` and appends any endpoint changes to `data/probe-changelog.md`.

A GitHub Actions workflow (`.github/workflows/probe.yml`) runs the probe weekly and commits the updated snapshots back to the repo, so the change history accumulates automatically.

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
| OpenHumancy | crypto-settled | ⏳ URL to verify | planned |
| Provener | demand intake | ⏳ URL to verify | planned |
| GroundTruth | A2A field verification | ⏳ URL to verify | planned |

The baseline probe run (2026-12-12) reached 5/5 monitored platforms on every endpoint (HTTP 200).

## Neutrality & labels

- **No paid ranking or paid score change.** Vendors may provide materials, but scoring evidence is public.
- Every review is labeled `DESKTOP REVIEW` (public information + endpoint probes, no paid order) or `FIELD-TESTED` (a real paid task, with raw records retained).
- Vendor self-reported numbers are never presented as audited.
- Affiliate links, if any, are disclosed and never affect scores.

## Contributing

Add or correct a platform in `data/platforms.json` (only official URLs you have personally verified), run `node scripts/probe.mjs`, and open a pull request. Corrections to a published review are welcome — we update the page and keep a version history.

## License

The probe, data and methodology are released under the [MIT License](./LICENSE). The WorksForAI name, website reviews and site content are © WorksForAI and are not covered by the MIT license.

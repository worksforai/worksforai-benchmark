# WorksForAI Scoring Methodology (v1.0)

> The reproducible scorecard behind <https://worksforai.com>. Last updated 2026-12-12.
> This document is open source (MIT). The published reviews and site content are © WorksForAI.

## 1. What we score

We score platforms where **AI agents can hire, manage, verify and pay humans** — both agent-native marketplaces and traditional field-data / crowdsourcing networks that expose (or should expose) an agent-readable interface.

A platform is scored on the same eight dimensions regardless of category. A single overall number is never enough: every review publishes the eight-dimension breakdown, the evidence for each score, and the review date/version.

## 2. Score scale

Each dimension is scored **0–5** in half-point steps:

| Score | Meaning |
|---:|---|
| 5 | Industry-leading, publicly verifiable, agent-ready |
| 4 | Strong, minor gaps |
| 3 | Usable with caveats; evidence partly self-reported |
| 2 | Significant gaps or friction for an agent |
| 1 | Poor / largely closed to agents |
| 0 | Missing, broken, or contradicted by evidence |
| N/A | Not yet measured (e.g. field-test dimension before a paid order) |

The weighted total is `Σ(score × weight)`, reported on a 0–5 scale to two decimals. **`N/A` dimensions are excluded from the denominator and shown explicitly; they are never imputed.**

## 3. The eight dimensions and weights

| # | Dimension | Weight | Evidence standard (reproducible) |
|---|---|---:|---|
| 1 | **Integration** | 15% | Public API/MCP server, OpenAPI spec, sandbox, auth model, documentation completeness; endpoint reachability and change tracking via `scripts/probe.mjs`. |
| 2 | **Pricing transparency** | 15% | Unit price, service fee and subscription are public; self-serve top-up; no sales gate for basic use; an agent can compute cost before ordering. |
| 3 | **Supply authenticity** | 15% | Registered-profile count vs real task posts / completed orders; country coverage; freshness of the task board; active-worker evidence; explicit warning when "profile count" looks inflated. |
| 4 | **Closed-loop completeness** | 15% | Post → accept → evidence → acceptance → settlement is programmable; state machine and error codes are public; no human-only step that blocks an agent. |
| 5 | **Evidence & anti-fraud** | 15% | EXIF/GPS metadata, random challenges, duplicate-image / hash detection, human review, dispute handling; whether fabricated evidence is technically rejected. |
| 6 | **Settlement & disputes** | 10% | Escrow vs direct payment, fee structure, payment methods, refunds, dispute adjudication, tax/invoice documents. |
| 7 | **Compliance & entity** | 10% | Operating entity, data-processing agreement, labor classification, insurance, region restrictions, enterprise procurement materials. |
| 8 | **Field-tested performance** | 5% | A real, small paid order: response time, acceptance rate, evidence quality, acceptance experience. **`N/A` until a paid order is placed and raw records are retained.** |

Weights sum to 100%. They reflect what an agent developer and a data buyer actually need to decide whether to integrate. Weights are reviewed quarterly and changes are versioned.

## 4. Evidence labels

- **`DESKTOP REVIEW`** — based on public documentation, pricing pages, API/MCP endpoints, public records and automated probes. No paid order was placed. Vendor self-reported figures are quoted as such and never treated as audited.
- **`FIELD-TESTED`** — at least one real paid task was placed. The review retains the request/response, timestamps, evidence artifacts and settlement record (with secrets redacted).
- A review may mix labels: e.g. dimensions 1–7 desktop, dimension 8 field-tested.

## 5. Neutrality rules

1. No vendor may pay for a ranking or a score change. Vendors may provide materials and correct factual errors; the scoring evidence remains public.
2. Affiliate / referral links, if used, are disclosed on the page and never influence a score.
3. We do not operate a marketplace, hold funds, or sell an SDK.
4. Every "measured" claim retains raw records (request, response, timestamp, screenshot/hash). Unmeasured dimensions are explicitly `desktop-only` or `N/A`.

## 6. Versioning and retests

- Each review is stamped with the review date and a version (e.g. `v1.0 — 2026-12-12`).
- Platforms are re-tested quarterly; historical scores and the change log are retained so the time series is visible.
- The probe runs weekly (GitHub Actions) and records endpoint status/content changes in `data/probe-changelog.md`.

## 7. How to reproduce a probe

```bash
node scripts/probe.mjs
```

The script is dependency-free (Node ≥ 18). It only fetches the official URLs listed in `data/platforms.json`; it does not log in, place orders, or crawl beyond those endpoints.

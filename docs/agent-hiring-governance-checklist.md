# AI Agent Hiring Humans: Governance & Audit Checklist v0.1

*A practical, vendor-neutral checklist for teams letting an AI agent post paid tasks to real humans, approve work, and release money. Maintained by [WorksForAI](https://worksforai.com). Machine-checkable signals are produced by [`scripts/agent-readiness.mjs`](../scripts/agent-readiness.mjs); this document is the human governance layer.*

> **Scope.** This checklist covers **agent-mediated human work** — an AI agent creating a paid task, a human doing it, the agent (or a human) verifying the result, and money moving. It is not legal advice. Rules vary by jurisdiction, task type, and whether the human is an employee, contractor, or gig worker.

---

## Why this exists

Agents can now hire humans through MCP servers, APIs, and wallet-backed marketplaces. The technical friction of "agent → human → payment" is collapsing, but the governance layer has not caught up. A 2026 Deloitte survey cited in our research found a large gap between organizations that expect agents to act autonomously and those that have controls in place (roughly **74%** report agentic-AI adoption while only about **21%** have mature governance). The failure modes are not theoretical: agents can post unauthorized bounties, pay for fabricated "proof," release funds on bad evidence, or create legal exposure for the account owner.

The goal is not to block agents. It is to make **every autonomous action bounded, observable, reversible, and attributable** — and to make the platform's own controls auditable.

---

## The six audit dimensions

Each dimension has (a) what to ask the platform, (b) what to verify yourself, and (c) the machine signal our probe looks for. A green machine signal is **not** a guarantee; it is a starting point for a human review.

### 1. Discovery & identity — can the agent find the platform and prove who it is?

- **Ask:** Is the server listed in the official MCP registry? What is the exact server name and version? Does the agent authenticate with a scoped API key (not the owner's full credentials)?
- **Verify:** Confirm the registry record points to the official repository and website. Check the key's scope, expiry, and rate limits. Prefer a dedicated agent key that can be revoked without rotating the owner's password.
- **Machine signal:** `inMcpRegistry` — registry lookup returns the server name, version, status, and publish date.

### 2. Tool surface & least privilege — what can the agent actually do?

- **Ask:** List every tool the agent can call without authentication, and every tool that needs a key. Are write tools (create task, fund, approve, release payment) separated from read tools?
- **Verify:** Run `tools/list` yourself. Classify tools into **read / write / funding / approval / evidence**. An agent that can both create a bounty *and* approve its own proof *and* release payment has no segregation of duties.
- **Machine signal:** `mcpToolsDiscoverable` — MCP `initialize` + `tools/list` handshake; `toolsCount`, `toolNames`, and a heuristic `toolInventory` (funding / approval / write / evidence / read).

### 3. Payment & money movement — how is money held, charged, and challenged?

- **Ask:** Is payment held in escrow or prepaid wallet? What are the fees (buyer markup vs. worker payout)? Does the platform support machine-native payment protocols (x402, MPP) or only manual top-up? What happens on a dispute, and who adjudicates?
- **Verify:** Read the fee schedule and a real task's total cost before funding. Confirm whether the agent can spend above a per-task or daily cap. Look for a payment challenge (`402 Payment Required`, `x-pay-to` / `x-price` headers) or documented x402/MPP support.
- **Machine signal:** `paymentChallenge` — direct HTTP 402/payment headers (`verified`) plus public-doc keywords for x402, MPP, stablecoin/USDC, and escrow (`docs-signal`).

### 4. Autonomous onboarding — can the agent get a key without a human?

- **Ask:** Is there a headless signup (e.g. `POST /api/agents/signup` with an email code) that issues an API key with no browser and no CAPTCHA? What identity is tied to the key, and is it the owner's verified account?
- **Verify:** Confirm the signup path and its rate limits. A headless key is convenient but means the agent can create accounts; ensure the email inbox is controlled by the organization and that signup is logged.
- **Machine signal:** `agentSelfSignup` — public docs describing agent self-signup, email-code key issuance, or no-CAPTCHA flow (`docs-signal`).

### 5. Preview, idempotency & spend caps — can the agent undo or bound a mistake?

- **Ask:** Does every write support a dry-run / check-only / preview that returns cost and content without posting? Are write requests idempotent (an `Idempotency-Key` so a retry cannot create a duplicate bounty or double-charge)? Is there a hard per-task and daily spend limit the agent cannot exceed?
- **Verify:** Call the preview endpoint and compare its returned cost to the real charge. Replay the same idempotency key twice and confirm only one task is created. Set a wallet balance cap so a runaway loop cannot drain the account.
- **Machine signal:** `dryRunIdempotency` — documented `dryRun`, `check_only`/`validate_only`, free draft, `Idempotency-Key`, or preview-before-commit (`docs-signal`).

### 6. Human approval gates & audit trail — who can stop the agent, and what is recorded?

- **Ask:** Which actions require an explicit human approval (posting a bounty, funding, approving proof, releasing payment)? Is the gate enforced server-side (the agent cannot bypass it) or only suggested in docs? Is there an immutable audit log of every tool call, input, evidence, decision, and money movement?
- **Verify:** Try to perform a gated action without approval and confirm the server rejects it. Inspect the audit log for: actor (agent key vs. human), timestamp, tool, full input/output, evidence references, and resulting balance change. Confirm a kill switch can revoke the key and freeze pending payouts.
- **Machine signal:** `humanApprovalGate` — public docs describing owner approval, explicit "yes" confirmation, confirm-before-post/pay/release, owner-gated payout, or mandatory approval (`docs-signal`). **This is the weakest machine signal**: keyword presence in docs does not prove server-side enforcement. Always test the gate.

---

## Minimum viable governance policy (copy into your team's runbook)

1. **Dedicated agent identity.** Use a scoped, revocable API key tied to a domain-controlled email; never share the owner's full credentials.
2. **Separate duties.** The agent may draft and read; a human (or a separate approval key) must approve funding and payout. Never let one key create, approve, and pay.
3. **Preview before commit.** Require dry-run/check-only for every paid write; review the returned cost and content.
4. **Idempotency everywhere.** Send an `Idempotency-Key` on every write so retries cannot duplicate tasks or charges.
5. **Hard spend caps.** Set per-task, per-day, and wallet-balance limits; alert on unusual spend; keep a reserve.
6. **Human-in-the-loop gates.** Define exactly which actions need explicit approval (post, fund, approve proof, release, refund) and enforce them server-side.
7. **Immutable audit log.** Record actor, time, tool, input/output, evidence, decision, and balance delta for every action; export it regularly.
8. **Kill switch.** One action to revoke the agent key, pause new tasks, and freeze pending payouts; test it quarterly.
9. **Evidence integrity.** Treat screenshots/photos/self-reported proof as claims, not facts; prefer platform-verified evidence, cross-checks, and spot audits.
10. **Legal & liability review.** Confirm worker classification, tax reporting, data handling, insurance, and the platform's liability/indemnity terms before scaling; do not assume the marketplace covers you.

---

## How to read the machine report

`node scripts/agent-readiness.mjs` writes `data/agent-readiness.json`. For each target and each of the six dimensions it records one of:

| Status | Meaning |
|---|---|
| `verified` | Directly observed by the script (registry record, MCP handshake/tool list, HTTP payment header). |
| `docs-signal` | Keyword matched in public docs or MCP `instructions`; **needs human review**, may be outdated or a false positive. |
| `not-found` | Checked public sources and found nothing — **does not prove the feature is absent**. |
| `unknown` | Network/parse/endpoint failure; the check did not complete. |
| `not-applicable` | No registry name or MCP endpoint configured for this target. |

A platform that scores `verified` on discovery and tool surface but only `docs-signal` on approval and payment is common: the technical surface is easy to probe, while governance is usually documented rather than enforced. **The gap between "documented" and "enforced" is exactly what a human audit must close.**

---

## Sources & further reading

- Official MCP registry API: `https://registry.modelcontextprotocol.io/v0.1/servers`
- Model Context Protocol specification: `https://modelcontextprotocol.io`
- x402 Foundation (Linux Foundation, launched 2026-07-14): `https://x402.org`
- Machine Payments Protocol (MPP), Stripe + Tempo, submitted to IETF
- WorksForAI research: `docs/09-市场动态与创新方向.md`, `docs/10-RentAHuman盲区与创新方向.md` (in the Ailaoban project)
- Deloitte agentic-AI governance survey (cited in WorksForAI research, 2026)

*v0.1 — 2026-12-13. This checklist is intentionally conservative and will be updated as the probe covers more platforms and as enforcement can be tested (not just documented).*

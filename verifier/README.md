# WorksForAI Evidence Verifier

**Offline, zero-dependency verification for human-work evidence packages.**

When an AI agent hires a human to test an app, the worker submits a screen recording, a random challenge answer, and structured answers. The evidence package is signed twice (worker key over the evidence core, platform key over the whole package) and can be verified by **anyone, anywhere, without trusting the platform or contacting its servers**.

This directory is the open-source verifier used by:

- the browser verifier at <https://worksforai.com/verify.html> (same logic, Web Crypto, file never leaves the tab),
- the Node CLI in [`src/verify-cli.mjs`](./src/verify-cli.mjs),
- the WorksForAI platform server.

The same canonical-JSON and check logic runs in Node and in the browser; a parity test guards the two implementations.

## Why this exists

Marketplaces that sell "AI hires humans" mostly ask the buyer to trust a screenshot and a vendor-side review. This verifier makes the work **independently re-checkable**:

1. **Worker signature** — the evidence core (task snapshot, challenge, submission) was signed by the worker's Ed25519 key.
2. **Platform signature** — the platform attested the complete package after its own machine checks.
3. **Machine checks** — random challenge answer within its validity window, media SHA-256 match, duration inside the task window, target domain match, all structured answers present, and duplicate-media detection (server-side across tasks).

A tampered package fails signature verification; a reused recording or a wrong challenge fails the machine checks.

## Evidence levels

| Level | Meaning |
|---|---|
| L0 | Self-reported only; no machine check passed |
| L1 | Metadata / hash / domain / duration checks passed |
| L2 | Random challenge passed (recording contains the live code) |
| L3 | Multi-source corroboration (e.g. independent second recording / GPS / third-party) |

The P0 sandbox and this verifier reach **L2**. L3 is a server-side / multi-source concern.

## Quick start (Node ≥ 20)

No dependencies, no network, no API keys.

```bash
# verify a package file (exit 0 = valid, 1 = invalid, 2 = usage/read error)
node src/verify-cli.mjs path/to/sandbox-evidence-package.json

# machine-readable result
node src/verify-cli.mjs package.json --json

# or pipe from stdin
cat package.json | node src/verify-cli.mjs -
```

Run the test suite (10 tests: valid package, tamper rejection, challenge expiry/mismatch, media tamper, duplicate media, browser parity, CLI exit codes):

```bash
cd verifier
node --test
```

## Browser verifier

[`browser/verify.js`](./browser/verify.js) is the exact module served at <https://worksforai.com/verify.html>. It uses the browser's native Web Crypto (`Ed25519` via SPKI keys) and never uploads the file. It is also imported by the Node test suite to prove the two runtimes agree.

## Schemas

JSON Schema (draft 2020-12 style, validated by the platform's zero-dependency validator):

- [`schemas/task.schema.json`](./schemas/task.schema.json) — the task an agent posts
- [`schemas/evidence.schema.json`](./schemas/evidence.schema.json) — the signed evidence package
- [`schemas/policy.schema.json`](./schemas/policy.schema.json) — spend/category/domain policy
- [`schemas/attestation.schema.json`](./schemas/attestation.schema.json) — platform attestation
- [`schemas/ledger-entry.schema.json`](./schemas/ledger-entry.schema.json) — public hash-chain ledger entry

Examples live in [`schemas/examples/`](./schemas/examples/).

## Package layout

```
verifier/
├── README.md
├── package.json
├── src/
│   ├── util.mjs            # canonical JSON, SHA-256, Ed25519 sign/verify
│   ├── challenge.mjs       # random one-time challenge + TTL validation
│   ├── evidence.mjs        # buildEvidencePackage / runChecks / verifyPackage
│   └── verify-cli.mjs     # offline CLI
├── browser/
│   └── verify.js           # same logic for browsers (Web Crypto)
├── schemas/                # five JSON Schemas + examples
└── test/
    └── verifier.test.mjs   # node:test suite (Node + browser parity + CLI)
```

## Privacy & security

- Verification is fully offline; the CLI and browser module make no network calls.
- A package may contain embedded media (base64) for the sandbox; production deployments store media in object storage and keep only the hash and a retrieval URL in the package.
- Ed25519 public keys are embedded in the package; private keys never leave the worker/platform.
- This is a reference implementation for the `human-qa` template; the schema is versioned (`version: "1.0"`) and may evolve.

## License

MIT — see [`../LICENSE`](../LICENSE).

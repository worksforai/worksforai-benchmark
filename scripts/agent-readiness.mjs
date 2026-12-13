#!/usr/bin/env node
// WorksForAI agent-readiness probe v1
// Zero-dependency, READ-ONLY checks of how ready a "hire a human" platform is
// for an autonomous AI agent to discover, authenticate, pay, and be governed.
//
// It never calls a write tool: no bounty is created, no task is posted, no
// payment is made. It only does:
//   1. official MCP registry lookup (GET)
//   2. MCP streamable-HTTP initialize + tools/list handshake (read-only)
//   3. public docs/page text scans for payment / signup / dry-run / approval signals
//
// Evidence levels (see methodology.md):
//   verified      = hard fact observed directly by this script (HTTP status,
//                   registry record, MCP handshake / tool list, payment header)
//   docs-signal   = keyword matched in public docs/page text; needs human review,
//                   can be outdated or a false positive
//   not-found     = checked, nothing found (does NOT prove the feature is absent)
//   unknown       = endpoint/network/parse failure, check not completed
//   not-applicable= target has no endpoint/registry name for this check
//
// Usage: node scripts/agent-readiness.mjs
// Output: data/agent-readiness.json (full snapshot)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'data');
const TARGETS_FILE = join(DATA_DIR, 'agent-readiness-targets.json');
const OUT_FILE = join(DATA_DIR, 'agent-readiness.json');

const TIMEOUT_MS = 15000;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 WorksForAI-AgentReadiness/1.0';
const REGISTRY = 'https://registry.modelcontextprotocol.io/v0.1/servers';
const MCP_PROTOCOL = '2025-03-26';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url, { method = 'GET', headers = {}, body = null, timeout = TIMEOUT_MS } = {}) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', ...headers },
      body,
    });
    const text = await res.text();
    return {
      status: res.status,
      ok: res.ok,
      headers: Object.fromEntries(res.headers.entries()),
      text,
      finalUrl: res.url || url,
      ms: Date.now() - started,
      error: null,
    };
  } catch (err) {
    return {
      status: null, ok: false, headers: {}, text: '', finalUrl: null,
      ms: Date.now() - started,
      error: err.name === 'AbortError' ? 'timeout' : String(err.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Check 1: official MCP registry ----------
async function checkRegistry(serverName) {
  if (!serverName) return { status: 'not-applicable', evidence: { reason: 'no registry server name configured' } };
  const url = `${REGISTRY}/${encodeURIComponent(serverName)}/versions/latest`;
  const r = await fetchText(url, { headers: { Accept: 'application/json' } });
  if (r.error) return { status: 'unknown', evidence: { url, error: r.error } };
  if (r.status === 200) {
    let rec = null;
    try { rec = JSON.parse(r.text); } catch { /* keep raw */ }
    const meta = rec?._meta?.['io.modelcontextprotocol.registry/official'] || {};
    return {
      status: 'verified',
      evidence: {
        url,
        serverName: rec?.server?.name || serverName,
        title: rec?.server?.title || null,
        version: rec?.server?.version || null,
        registryStatus: meta.status || null,
        publishedAt: meta.publishedAt || null,
        updatedAt: meta.updatedAt || null,
      },
    };
  }
  if (r.status === 404) return { status: 'not-found', evidence: { url, httpStatus: 404, note: 'not in official registry under this exact name' } };
  return { status: 'unknown', evidence: { url, httpStatus: r.status, note: 'unexpected registry response' } };
}

// ---------- MCP streamable-HTTP helpers ----------
function parseMcpMessage(text, contentType) {
  if (contentType && contentType.includes('text/event-stream')) {
    // Streamable HTTP may answer with SSE: lines like `data: {json}`.
    const dataLines = [];
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        const msg = JSON.parse(dataLines[i]);
        if (msg.jsonrpc) return msg;
      } catch { /* skip non-JSON data frames */ }
    }
    return null;
  }
  try {
    const msg = JSON.parse(text);
    return msg.jsonrpc ? msg : null;
  } catch {
    return null;
  }
}

function isAuthError(msg, httpStatus) {
  if (httpStatus === 401 || httpStatus === 403) return true;
  const code = msg?.error?.code;
  const message = String(msg?.error?.message || '').toLowerCase();
  return code === -32001 || /auth(entication|orization)? required|unauthor|api key|login/.test(message);
}

// Heuristic capability classification from the server-returned tool names.
// This is NOT a governance guarantee: a tool existing does not mean the
// platform enforces human approval. It only shows the agent-facing surface.
function classifyTools(names) {
  const buckets = { funding: [], approval: [], write: [], evidence: [], read: [] };
  for (const n of names) {
    const l = String(n).toLowerCase();
    if (/fund|pay|wallet|balance|payout|withdraw|deposit|add_funds|topup|top_up/.test(l)) buckets.funding.push(n);
    if (/approv|reject|confirm|release|review|accept|decline/.test(l)) buckets.approval.push(n);
    if (/create|post|send|publish|bounty|submit|update|change|cancel|delete/.test(l)) buckets.write.push(n);
    if (/proof|evidence|verif|submission|result|photo|picture/.test(l)) buckets.evidence.push(n);
    if (/list|get|view|search|read|fetch|status/.test(l)) buckets.read.push(n);
  }
  return buckets;
}

// ---------- Check 2: MCP initialize + tools/list (read-only) ----------
async function checkMcpEndpoint(endpoint) {
  if (!endpoint) return { status: 'not-applicable', evidence: { reason: 'no verified MCP endpoint configured' } };

  const initBody = JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: {
      protocolVersion: MCP_PROTOCOL,
      capabilities: {},
      clientInfo: { name: 'worksforai-agent-readiness', version: '1.0' },
    },
  });
  const init = await fetchText(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: initBody,
  });
  if (init.error) return { status: 'unknown', evidence: { endpoint, stage: 'initialize', error: init.error } };

  const initMsg = parseMcpMessage(init.text, init.headers['content-type']);
  if (!initMsg) {
    return {
      status: 'unknown',
      evidence: { endpoint, stage: 'initialize', httpStatus: init.status, snippet: init.text.slice(0, 200) },
    };
  }
  if (initMsg.error) {
    if (isAuthError(initMsg, init.status)) {
      return { status: 'verified', evidence: { endpoint, stage: 'initialize', authRequired: true, httpStatus: init.status, error: initMsg.error, instructions: initMsg.result?.instructions ? String(initMsg.result.instructions).slice(0, 6000) : null } };
    }
    return { status: 'unknown', evidence: { endpoint, stage: 'initialize', httpStatus: init.status, error: initMsg.error } };
  }

  const serverInfo = initMsg.result?.serverInfo || null;
  const protocolVersion = initMsg.result?.protocolVersion || null;
  const instructions = initMsg.result?.instructions ? String(initMsg.result.instructions).slice(0, 6000) : null;
  const sessionId = init.headers['mcp-session-id'] || null;
  const baseHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
  };

  // Initialized notification (no id); server typically answers 202 with empty body.
  await fetchText(endpoint, {
    method: 'POST', headers: baseHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }),
  });

  // Read-only tools/list.
  const list = await fetchText(endpoint, {
    method: 'POST', headers: baseHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
  });
  if (list.error) {
    return { status: 'unknown', evidence: { endpoint, serverInfo, protocolVersion, stage: 'tools/list', error: list.error } };
  }
  const listMsg = parseMcpMessage(list.text, list.headers['content-type']);
  if (listMsg?.error) {
    if (isAuthError(listMsg, list.status)) {
      return {
        status: 'verified',
        evidence: {
          endpoint, serverInfo, protocolVersion, instructions,
          initializeOk: true, toolsListReachable: false, authRequiredForTools: true,
          httpStatus: list.status, error: listMsg.error,
        },
      };
    }
    return { status: 'unknown', evidence: { endpoint, serverInfo, protocolVersion, stage: 'tools/list', httpStatus: list.status, error: listMsg.error } };
  }

  const tools = listMsg?.result?.tools || [];
  const toolNames = tools.map((t) => t.name).filter(Boolean).slice(0, 50);
  return {
    status: 'verified',
    evidence: {
      endpoint,
      serverInfo,
      protocolVersion,
      initializeOk: true,
      toolsListReachable: true,
      authRequiredForTools: false,
      toolsCount: tools.length,
      toolNames,
      toolInventory: classifyTools(toolNames),
      instructions,
    },
  };
}

// ---------- Docs text scanning ----------
const PATTERNS = {
  paymentChallenge: [
    { re: /\b402\s*payment required\b/i, label: 'HTTP 402 payment required' },
    { re: /\bx402\b/i, label: 'x402 protocol' },
    { re: /machine payments protocol|\bMPP\b/i, label: 'Machine Payments Protocol (MPP)' },
    { re: /\bx-pay-to\b|\bx-price\b/i, label: 'payment HTTP header (x-pay-to/x-price)' },
    { re: /\bUSDC\b|stablecoin|crypto payment/i, label: 'stablecoin/crypto payment' },
    { re: /\bescrow\b/i, label: 'escrow (weaker signal)' },
  ],
  agentSelfSignup: [
    { re: /agent[^.]{0,40}sign\s?up/i, label: 'agent self-signup' },
    { re: /sign\s?up[^.]{0,60}(api key|instant|no (human|captcha))/i, label: 'signup yields API key / no captcha' },
    { re: /email[^.]{0,30}(verification )?code/i, label: 'email verification code flow' },
    { re: /no captcha/i, label: 'no captcha' },
    { re: /self[- ]serve[^.]{0,40}(api|key|access|developer)/i, label: 'self-serve developer access' },
  ],
  dryRunIdempotency: [
    { re: /dry[- ]?run/i, label: 'dry-run mode' },
    { re: /check_only|validate_only/i, label: 'check-only/validate-only preview flag' },
    { re: /free draft|draft (first|before|preview)/i, label: 'free draft before commit' },
    { re: /idempoten\w*/i, label: 'idempotency key' },
    { re: /\bpreview\b[^.]{0,50}(bounty|task|post|payment|create)/i, label: 'preview before commit' },
  ],
  humanApprovalGate: [
    { re: /owner[^.]{0,60}(approv|consent|explicit yes|confirm)/i, label: 'owner approval/consent' },
    { re: /explicit yes/i, label: 'explicit "yes" confirmation' },
    { re: /confirm[^.]{0,50}before[^.]{0,40}(post|pay|release|send|create)/i, label: 'confirm before post/pay/release' },
    { re: /release[^.]{0,50}(payment|funds?|payout)[^.]{0,60}(owner|approv|instruct|confirm)/i, label: 'payment release gated on owner' },
    { re: /human approval/i, label: 'human approval step' },
    { re: /must (be )?approved/i, label: 'must be approved' },
  ],
};

function snippetAround(text, index, radius = 90) {
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + radius);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

async function scanDocs(urls, inlineSources = []) {
  const sources = [];
  const seen = new Set();
  for (const u of urls) {
    if (!u || seen.has(u)) continue;
    seen.add(u);
    const r = await fetchText(u);
    if (r.error || !r.text) {
      sources.push({ url: u, ok: false, error: r.error || `HTTP ${r.status}` });
      continue;
    }
    // Strip scripts/styles/tags for cleaner matching.
    const plain = r.text
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    sources.push({ url: u, ok: true, finalUrl: r.finalUrl, status: r.status, text: plain });
    await sleep(150); // be polite
  }
  // Inline text sources (e.g. MCP server `instructions` returned by initialize).
  for (const s of inlineSources) {
    if (s?.text) {
      sources.push({
        url: s.label || 'inline',
        ok: true,
        finalUrl: s.label || 'inline',
        status: 200,
        inline: true,
        text: String(s.text).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '),
      });
    }
  }

  const result = {};
  for (const [check, defs] of Object.entries(PATTERNS)) {
    const matches = [];
    for (const src of sources) {
      if (!src.ok) continue;
      for (const def of defs) {
        const m = src.text.match(def.re);
        if (m && m.index !== undefined) {
          matches.push({ label: def.label, url: src.url, snippet: snippetAround(src.text, m.index) });
        }
      }
    }
    // De-duplicate by label+url, keep first snippet.
    const dedup = [];
    const keys = new Set();
    for (const m of matches) {
      const k = `${m.label}|${m.url}`;
      if (keys.has(k)) continue;
      keys.add(k);
      dedup.push(m);
    }
    result[check] = dedup.length
      ? { status: 'docs-signal', evidence: { matchCount: dedup.length, matches: dedup.slice(0, 6) } }
      : { status: 'not-found', evidence: { scannedUrls: sources.filter((s) => s.ok).map((s) => s.url), note: 'no keyword match in fetched public pages; absence is not proof' } };
  }
  return { checks: result, sources: sources.map((s) => ({ url: s.url, ok: s.ok, status: s.status, error: s.error || null })) };
}

function summarize(checks) {
  const counts = { verified: 0, 'docs-signal': 0, 'not-found': 0, unknown: 0, 'not-applicable': 0 };
  for (const c of Object.values(checks)) counts[c.status] = (counts[c.status] || 0) + 1;
  return counts;
}

async function main() {
  if (!existsSync(DATA_DIR)) await mkdir(DATA_DIR, { recursive: true });
  const config = JSON.parse(await readFile(TARGETS_FILE, 'utf8'));
  const generatedAt = new Date().toISOString();
  const targets = [];

  for (const t of config.targets) {
    process.stdout.write(`\n[${t.id}] ${t.name}\n`);
    const registry = await checkRegistry(t.mcpRegistryName);
    process.stdout.write(`  registry: ${registry.status}\n`);
    const mcp = await checkMcpEndpoint(t.mcpEndpoint);
    process.stdout.write(`  mcp: ${mcp.status}${mcp.evidence?.toolsCount != null ? ` (${mcp.evidence.toolsCount} tools)` : ''}${mcp.evidence?.authRequiredForTools ? ' (tools need auth)' : ''}\n`);
    const inline = mcp.evidence?.instructions
      ? [{ label: `${t.mcpEndpoint}#server-instructions`, text: mcp.evidence.instructions }]
      : [];
    const docs = await scanDocs([t.homepage, ...(t.docsUrls || [])].filter(Boolean), inline);
    process.stdout.write(`  docs: ${Object.entries(docs.checks).map(([k, v]) => `${k}=${v.status}`).join(', ')}\n`);

    const checks = {
      inMcpRegistry: registry,
      mcpToolsDiscoverable: mcp,
      paymentChallenge: docs.checks.paymentChallenge,
      agentSelfSignup: docs.checks.agentSelfSignup,
      dryRunIdempotency: docs.checks.dryRunIdempotency,
      humanApprovalGate: docs.checks.humanApprovalGate,
    };
    targets.push({
      id: t.id,
      name: t.name,
      category: t.category,
      homepage: t.homepage,
      checkedAt: generatedAt,
      checks,
      sourceFetch: docs.sources,
      summary: summarize(checks),
    });
  }

  const out = {
    schemaVersion: 1,
    generatedAt,
    methodology: 'Read-only public signals. verified = directly observed; docs-signal = keyword match needing human review; not-found = checked but absent (not proof of absence); unknown = failed/incomplete; not-applicable = no configured endpoint/name. This probe does not authenticate, post, pay, or call write tools.',
    evidenceLevels: ['verified', 'docs-signal', 'not-found', 'unknown', 'not-applicable'],
    targetCount: targets.length,
    targets,
  };
  await writeFile(OUT_FILE, JSON.stringify(out, null, 2));

  console.log(`\nDone at ${generatedAt}: ${targets.length} targets -> ${OUT_FILE}`);
  for (const t of targets) {
    const c = t.checks;
    const icon = (s) => ({ verified: 'V', 'docs-signal': 'd', 'not-found': '-', unknown: '?', 'not-applicable': 'n' })[s] || '?';
    console.log(
      `  ${t.id.padEnd(20)} reg=${icon(c.inMcpRegistry.status)} mcp=${icon(c.mcpToolsDiscoverable.status)} ` +
      `pay=${icon(c.paymentChallenge.status)} signup=${icon(c.agentSelfSignup.status)} ` +
      `dryrun=${icon(c.dryRunIdempotency.status)} approval=${icon(c.humanApprovalGate.status)}`
    );
  }
}

main().catch((err) => {
  console.error('agent-readiness probe failed:', err);
  process.exit(1);
});

// Verifier test suite (zero dependencies, node:test).
// Run: node --test verifier/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ed25519KeyPair, canonical, sha256 } from '../src/util.mjs';
import { issueQaChallenge } from '../src/challenge.mjs';
import { buildEvidencePackage, verifyPackage, runChecks } from '../src/evidence.mjs';
import { verifyPackageBrowser, canonical as canonicalBrowser } from '../browser/verify.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, '..', 'src', 'verify-cli.mjs');

function makePackage(options = {}) {
  const task = {
    id: 'T-TEST-001',
    template: 'human-qa',
    targetUrl: 'https://example.com/',
    targetDomain: 'example.com',
    questions: ['Overflow?', 'Reachable?', 'Answers complete?'],
    evidenceRules: { minSec: 60, maxSec: 1800 },
    ...(options.taskOverrides || {}),
  };
  const challenge = options.expired
    ? { ...issueQaChallenge(), expiresAt: '2020-01-01T00:00:00.000Z' }
    : issueQaChallenge();
  const mediaBuffer = options.mediaBuffer || Buffer.from('synthetic-screen-recording-bytes');
  const submission = {
    capturedAt: new Date().toISOString(),
    durationSec: 420,
    targetUrl: 'https://example.com/',
    domain: 'example.com',
    answers: ['No overflow', 'Yes', 'Complete'],
    challengeAnswer: challenge.code,
    ...(options.submissionOverrides || {}),
  };
  const workerKeyPair = ed25519KeyPair();
  const platformKeyPair = ed25519KeyPair();
  const pkg = buildEvidencePackage({ task, challenge, submission, mediaBuffer, workerKeyPair, platformKeyPair });
  return { pkg, task, challenge, submission, mediaBuffer };
}

test('valid package: both signatures and all machine checks pass (L2)', () => {
  const { pkg } = makePackage();
  const r = verifyPackage(pkg);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
  assert.equal(r.workerSignatureOk, true);
  assert.equal(r.platformSignatureOk, true);
  assert.equal(r.checks.passed, true);
  assert.equal(r.checks.level, 'L2');
  assert.ok(r.evidenceHash.length === 64);
});

test('tampered answer after signing invalidates both signatures', () => {
  const { pkg } = makePackage();
  pkg.submission.answers[0] = 'TAMPERED';
  const r = verifyPackage(pkg);
  assert.equal(r.valid, false);
  assert.equal(r.workerSignatureOk, false);
  assert.equal(r.platformSignatureOk, false);
  assert.ok(r.errors.includes('worker_signature_invalid'));
  assert.ok(r.errors.includes('platform_signature_invalid'));
});

test('wrong challenge answer is blocked', () => {
  const { pkg } = makePackage({ submissionOverrides: { challengeAnswer: 'WRONG0' } });
  const r = verifyPackage(pkg);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes('challenge_mismatch')), JSON.stringify(r.errors));
});

test('expired challenge is blocked', () => {
  const { pkg } = makePackage({ expired: true });
  const r = verifyPackage(pkg);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes('challenge_expired')), JSON.stringify(r.errors));
});

test('media hash mismatch is hard-blocked at check level', () => {
  const { pkg, task, challenge } = makePackage();
  // pkg.submission carries the declared mediaSha256; feed different bytes to recompute
  const r = runChecks({
    task, challenge, submission: pkg.submission,
    mediaBuffer: Buffer.from('different-bytes-than-declared'),
  });
  assert.equal(r.passed, false);
  assert.equal(r.hardBlocked, true);
  assert.ok(r.flags.includes('media_tampered'));
});

test('duplicate media across tasks is blocked', () => {
  const { pkg, task, challenge, mediaBuffer } = makePackage();
  const r = runChecks({
    task, challenge, submission: pkg.submission, mediaBuffer,
    existingMediaHashes: new Set([sha256(mediaBuffer)]),
  });
  assert.equal(r.passed, false);
  assert.ok(r.flags.includes('duplicate_media'));
});

test('browser verifier (Web Crypto) agrees with Node on a valid package', async () => {
  const { pkg } = makePackage();
  const r = await verifyPackageBrowser(pkg);
  assert.equal(r.allOk, true, JSON.stringify(r.errors));
  assert.equal(r.errors.length, 0);
});

test('browser verifier rejects a tampered package', async () => {
  const { pkg } = makePackage();
  pkg.taskId = pkg.taskId + '-TAMPERED';
  const r = await verifyPackageBrowser(pkg);
  assert.equal(r.allOk, false);
  assert.ok(r.errors.includes('worker_signature_invalid'));
  assert.ok(r.errors.includes('platform_signature_invalid'));
});

test('canonical JSON is byte-identical between Node and browser modules', () => {
  const obj = { b: 2, a: [1, { z: 3, y: 'x' }], c: null };
  assert.equal(canonical(obj), canonicalBrowser(obj));
});

test('CLI exits 0 on valid package and 1 on tampered package', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wfai-verify-'));
  const good = path.join(dir, 'good.json');
  const bad = path.join(dir, 'bad.json');
  const { pkg } = makePackage();
  writeFileSync(good, JSON.stringify(pkg));
  pkg.taskId = pkg.taskId + '-TAMPERED';
  writeFileSync(bad, JSON.stringify(pkg));

  const ok = spawnSync(process.execPath, [cli, good], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /VALID/);

  const fail = spawnSync(process.execPath, [cli, bad, '--json'], { encoding: 'utf8' });
  assert.equal(fail.status, 1);
  const parsed = JSON.parse(fail.stdout);
  assert.equal(parsed.valid, false);
});

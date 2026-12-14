#!/usr/bin/env node
// WorksForAI evidence-package offline verifier (zero dependencies, Node >= 20).
//
// Usage:
//   node src/verify-cli.mjs <evidence-package.json> [--json]
//   cat package.json | node src/verify-cli.mjs - [--json]
//
// Exit codes: 0 = valid (signatures + all machine checks pass);
//             1 = invalid package (do not accept the work);
//             2 = usage / unreadable input error.
//
// This is the same verification logic used by the browser verifier at
// https://worksforai.com/verify.html (see ../browser/verify.js) and by the
// platform server. It never contacts the network.

import fs from 'node:fs';
import { verifyPackage } from './evidence.mjs';

function usage() {
  process.stderr.write(
    'Usage: node src/verify-cli.mjs <evidence-package.json|-> [--json]\n' +
    '  -  read the package from stdin\n' +
    '  --json  print the full result as JSON\n'
  );
}

async function readInput(path) {
  if (path === '-') {
    return await new Promise((resolve, reject) => {
      let data = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (c) => { data += c; });
      process.stdin.on('end', () => resolve(data));
      process.stdin.on('error', reject);
    });
  }
  return fs.promises.readFile(path, 'utf8');
}

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const pathArg = args.find((a) => !a.startsWith('--'));
if (!pathArg) {
  usage();
  process.exit(2);
}

let pkg;
try {
  pkg = JSON.parse(await readInput(pathArg));
} catch (e) {
  process.stderr.write(`ERROR: cannot read/parse package: ${e.message}\n`);
  process.exit(2);
}

const result = verifyPackage(pkg);

if (asJson) {
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} else {
  const line = (ok, label, detail) =>
    `  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`;
  process.stdout.write(`Evidence package: ${pkg.taskId || '?'} (${pkg.template || '?'})\n`);
  process.stdout.write(`Worker signature: ${result.workerSignatureOk ? 'valid' : 'INVALID'}\n`);
  process.stdout.write(`Platform signature: ${result.platformSignatureOk ? 'valid' : 'INVALID'}\n`);
  if (result.checks) {
    process.stdout.write(`Machine checks: ${result.checks.passed ? 'passed' : 'FAILED'} ` +
      `(evidence level ${result.checks.level || '?'})\n`);
    for (const f of result.checks.flags || []) process.stdout.write(line(false, f));
    if (result.checks.details?.mediaSha256) {
      process.stdout.write(`  media sha256: ${result.checks.details.mediaSha256.slice(0, 24)}…\n`);
    }
  }
  process.stdout.write(`Evidence hash: ${result.evidenceHash}\n`);
  if (result.valid) {
    process.stdout.write('\nVALID — signatures and all machine checks pass.\n');
  } else {
    process.stdout.write('\nINVALID — do not accept this work. Errors:\n');
    for (const e of result.errors) process.stdout.write(`  - ${e}\n`);
  }
}

process.exit(result.valid ? 0 : 1);

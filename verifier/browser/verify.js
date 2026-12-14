// WorksForAI 证据离线验证器（浏览器与 Node 共用同一份逻辑）。
// 浏览器：verify.html 以 <script type="module"> 引入并绑定 DOM。
// Node：platform/test/browser-verifier.test.mjs 直接 import 做回归。
// 与 platform/src/evidence.mjs 的 verifyPackage 保持同一套判定；
// canonical() 必须与 platform/src/util.mjs 完全一致（键排序、无空白）。

export function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const keys = Object.keys(v).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}

export function b64uToBytes(s) {
  const b64 = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

export function bytesToHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(bytes) {
  return bytesToHex(await crypto.subtle.digest('SHA-256', bytes));
}

async function edVerify(pubB64u, sigB64u, data) {
  const key = await crypto.subtle.importKey('spki', b64uToBytes(pubB64u), { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify('Ed25519', key, b64uToBytes(sigB64u), new TextEncoder().encode(data));
}

/**
 * 纯验证函数：不碰 DOM。返回 { allOk, checks:[{kind,label,detail}], errors, evidenceHash, meta }。
 */
export async function verifyPackageBrowser(pkg) {
  const checks = [];
  const errors = [];
  const add = (kind, label, detail) => checks.push({ kind, label, detail });
  const core = {
    version: pkg.version, taskId: pkg.taskId, template: pkg.template,
    taskSnapshot: pkg.taskSnapshot, challenge: pkg.challenge, submission: pkg.submission,
  };
  const sub = pkg.submission || {};

  // 1) worker 签名
  let workerOk = false;
  let edUnsupported = false;
  try {
    workerOk = await edVerify(pkg.workerPubKey, pkg.workerSig, canonical(core));
  } catch (e) {
    edUnsupported = true;
    add('warn', 'Worker signature could not be checked in this runtime', 'Ed25519 WebCrypto unavailable: ' + e.message);
  }
  if (workerOk) add('pass', 'Worker signature valid', 'Signed over the evidence core by the worker key.');
  else if (!edUnsupported) { add('fail', 'Worker signature INVALID', 'The evidence core was altered after signing, or the key does not match.'); errors.push('worker_signature_invalid'); }

  // 2) platform 签名
  let platformOk = false;
  try {
    const pkgWithoutPlatform = { ...core, workerPubKey: pkg.workerPubKey, workerSig: pkg.workerSig };
    platformOk = await edVerify(pkg.platformPubKey, pkg.platformSig, canonical(pkgWithoutPlatform));
  } catch (e) {
    edUnsupported = true;
  }
  if (platformOk) add('pass', 'Platform signature valid', 'The platform attested the complete package.');
  else if (!edUnsupported) { add('fail', 'Platform signature INVALID', 'Package was altered after platform attestation.'); errors.push('platform_signature_invalid'); }

  // 3) 媒体哈希
  let mediaOk = false;
  try {
    const bytes = b64uToBytes(sub.mediaBase64 || '');
    const hash = await sha256Hex(bytes);
    mediaOk = hash === sub.mediaSha256;
    if (mediaOk) add('pass', 'Media SHA-256 matches', hash.slice(0, 24) + '…');
    else { add('fail', 'Media hash mismatch', 'Recomputed ' + hash.slice(0, 24) + '… vs declared ' + String(sub.mediaSha256 || '').slice(0, 24) + '…'); errors.push('media_tampered'); }
  } catch (e) { add('fail', 'Media could not be decoded', e.message); errors.push('media_unreadable'); }

  // 4) 随机挑战
  const ch = pkg.challenge || {};
  const challengeValid = !!(ch.code && new Date(ch.expiresAt).getTime() >= Date.now());
  const answerMatch = String(sub.challengeAnswer || '').trim().toUpperCase() === String(ch.code || '').toUpperCase();
  if (challengeValid && answerMatch) add('pass', 'Random challenge passed', 'Code ' + ch.code + ' appeared in the submission within its validity window.');
  else {
    add('fail', 'Random challenge FAILED', !challengeValid ? 'Challenge expired or missing.' : 'Answer ' + sub.challengeAnswer + ' ≠ expected ' + ch.code);
    errors.push('challenge_failed');
  }

  // 5) 时长窗口
  const rules = (pkg.taskSnapshot && pkg.taskSnapshot.evidenceRules) || { minSec: 60, maxSec: 1800 };
  const dur = Number(sub.durationSec);
  const durationOk = Number.isInteger(dur) && dur >= rules.minSec && dur <= rules.maxSec;
  if (durationOk) add('pass', 'Duration within window', dur + 's (allowed ' + rules.minSec + '–' + rules.maxSec + 's)');
  else { add('fail', 'Duration out of window', dur + 's (allowed ' + rules.minSec + '–' + rules.maxSec + 's)'); errors.push('duration_out_of_range'); }

  // 6) 域名
  const expected = (pkg.taskSnapshot && pkg.taskSnapshot.targetDomain || '').toLowerCase();
  const domain = String(sub.domain || '').toLowerCase();
  const domainOk = domain === expected || domain.endsWith('.' + expected);
  if (domainOk) add('pass', 'Domain matches task target', domain);
  else { add('fail', 'Domain mismatch', 'Recorded on ' + domain + ' but task targets ' + expected); errors.push('domain_mismatch'); }

  // 7) 答案完整
  const qCount = (pkg.taskSnapshot && pkg.taskSnapshot.questionCount) || 0;
  const answers = Array.isArray(sub.answers) ? sub.answers : [];
  const answersOk = answers.length === qCount && answers.every((a) => String(a || '').trim());
  if (answersOk) add('pass', 'All structured answers complete', answers.length + ' answers');
  else { add('fail', 'Answers incomplete', answers.length + '/' + qCount + ' non-empty answers'); errors.push('answers_incomplete'); }

  // 8) 重复素材（单包无法判定，服务端职责）
  add('warn', 'Duplicate-media detection is server-side', 'A single package cannot reveal whether the same recording was reused across tasks; the platform ledger and audit chain cover that.');

  const allOk = workerOk && platformOk && mediaOk && challengeValid && answerMatch && durationOk && domainOk && answersOk;
  let evidenceHash = 'n/a';
  try {
    evidenceHash = await sha256Hex(new TextEncoder().encode(canonical({ ...core, workerPubKey: pkg.workerPubKey, workerSig: pkg.workerSig })));
  } catch { /* keep n/a */ }

  return {
    allOk, checks, errors, edUnsupported, evidenceHash,
    meta: { taskId: pkg.taskId, template: pkg.template, capturedAt: sub.capturedAt },
  };
}

// ---- DOM 绑定（仅在 verify.html 等含完整元素的页面执行；Node/测试 harness 跳过） ----
if (typeof document !== 'undefined' && document.getElementById('run') && document.getElementById('drop')) {
  const $ = (id) => document.getElementById(id);
  const drop = $('drop'), fileInput = $('file'), paste = $('paste');

  fileInput.addEventListener('change', () => {
    const f = fileInput.files[0];
    if (f) f.text().then((t) => { paste.value = t; });
  });
  ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('drag'); }));
  drop.addEventListener('drop', (e) => {
    const f = e.dataTransfer.files[0];
    if (f) f.text().then((t) => { paste.value = t; });
  });
  $('clear').addEventListener('click', () => { paste.value = ''; fileInput.value = ''; resetResult(); });

  function resetResult() {
    const b = $('banner'); b.className = 'result-banner'; b.textContent = '';
    $('checks').innerHTML = ''; $('meta').textContent = ''; $('cli-fallback').style.display = 'none';
  }

  $('run').addEventListener('click', async () => {
    resetResult();
    let pkg;
    try { pkg = JSON.parse(paste.value); }
    catch (e) {
      $('banner').className = 'result-banner bad';
      $('banner').textContent = 'Invalid JSON: ' + e.message;
      return;
    }
    const r = await verifyPackageBrowser(pkg);
    const banner = $('banner');
    if (r.allOk) {
      banner.className = 'result-banner ok';
      banner.textContent = '✓ VALID — signatures and all machine checks pass. Evidence level: L2 (challenge-passed).';
    } else {
      banner.className = 'result-banner bad';
      banner.textContent = '✗ INVALID — ' + (r.errors.length ? r.errors.join(', ') : 'one or more checks failed') + '. Do not accept this work.';
    }
    if (r.edUnsupported) $('cli-fallback').style.display = 'block';
    for (const c of r.checks) {
      const li = document.createElement('li');
      li.className = c.kind;
      const ico = c.kind === 'pass' ? '✓' : c.kind === 'fail' ? '✗' : '!';
      li.innerHTML = '<span class="ico">' + ico + '</span><span>' + c.label + (c.detail ? '<div class="detail">' + c.detail + '</div>' : '') + '</span>';
      $('checks').appendChild(li);
    }
    $('meta').innerHTML = 'Task: <code>' + (r.meta.taskId || '?') + '</code> · Template: <code>' + (r.meta.template || '?') + '</code> · Captured: <code>' + (r.meta.capturedAt || '?') + '</code><br>Evidence hash: <code>' + r.evidenceHash + '</code>';
  });
}

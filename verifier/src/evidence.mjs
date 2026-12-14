// Evidence core: random-challenge answer + media hash + duration/domain/answer
// machine checks + Ed25519 dual signatures (worker signs the core, platform
// signs the whole package).
//
// The package is self-contained (media embedded as base64 in the sandbox; in
// production media lives in object storage and the package keeps only its
// hash and a retrieval URL). Anyone can verify it offline with verifyPackage;
// no platform server is required. See ../README.md.
import {
  sha256, canonical, canonicalHash, signEd25519, verifyEd25519,
  pubKeySpkiB64u, pubKeyFromSpkiB64u, nowIso,
} from './util.mjs';
import { isChallengeValid } from './challenge.mjs';

/**
 * 构建证据包。
 * @param {object} p {task, challenge, submission:{capturedAt,durationSec,domain,targetUrl,answers,challengeAnswer}, mediaBuffer, workerKeyPair, platformKeyPair}
 */
export function buildEvidencePackage(p) {
  const { task, challenge, submission, mediaBuffer, workerKeyPair, platformKeyPair } = p;
  const mediaSha256 = sha256(mediaBuffer);
  const core = {
    version: '1.0',
    taskId: task.id,
    template: task.template,
    taskSnapshot: {
      targetDomain: task.targetDomain,
      questionCount: task.questions.length,
      evidenceRules: task.evidenceRules || { minSec: 60, maxSec: 1800 },
    },
    challenge,
    submission: {
      capturedAt: submission.capturedAt || nowIso(),
      durationSec: submission.durationSec,
      targetUrl: submission.targetUrl || task.targetUrl,
      domain: submission.domain || task.targetDomain,
      answers: submission.answers,
      challengeAnswer: submission.challengeAnswer,
      mediaSha256,
      frameHashes: submission.frameHashes || [],
      mediaBase64: mediaBuffer.toString('base64'),
    },
  };
  const workerSig = signEd25519(workerKeyPair.privateKey, canonical(core));
  const pkg = {
    ...core,
    workerPubKey: pubKeySpkiB64u(workerKeyPair.publicKey),
    workerSig,
  };
  const platformSig = signEd25519(platformKeyPair.privateKey, canonical(pkg));
  return { ...pkg, platformPubKey: pubKeySpkiB64u(platformKeyPair.publicKey), platformSig };
}

/**
 * 机检。hardBlocked=true 表示必须驳回（挑战不符/过期、媒体篡改、重复素材、域名不符、答案不全、时长异常）。
 */
export function runChecks({ task, challenge, submission, mediaBuffer, existingMediaHashes = new Set(), now = new Date() }) {
  const flags = [];
  const details = { checkedAt: now.toISOString() };
  const rules = task.evidenceRules || { minSec: 60, maxSec: 1800 };

  // 1) 媒体完整性：重算哈希
  const mediaSha256 = sha256(mediaBuffer);
  details.mediaSha256 = mediaSha256;
  if (submission.mediaSha256 && submission.mediaSha256 !== mediaSha256) {
    flags.push('media_tampered');
    return finish(false, true, 'L0', flags, details);
  }

  // 2) 重复素材（跨任务哈希去重）
  if (existingMediaHashes.has(mediaSha256)) {
    flags.push('duplicate_media');
    return finish(false, true, 'L0', flags, details);
  }

  // 3) 随机挑战：有效期 + 应答一致
  if (!isChallengeValid(challenge, now)) {
    flags.push('challenge_expired');
    return finish(false, true, 'L0', flags, details);
  }
  const ans = String(submission.challengeAnswer || '').trim().toUpperCase();
  if (!ans) {
    flags.push('challenge_missing');
    return finish(false, true, 'L0', flags, details);
  }
  if (ans !== challenge.code.toUpperCase()) {
    flags.push('challenge_mismatch');
    details.expectedCode = challenge.code;
    details.gotCode = ans;
    return finish(false, true, 'L0', flags, details);
  }

  // 4) 时长窗口
  const dur = Number(submission.durationSec);
  details.durationSec = dur;
  if (!Number.isInteger(dur) || dur < rules.minSec || dur > rules.maxSec) {
    flags.push('duration_out_of_range');
    return finish(false, true, 'L1', flags, details);
  }

  // 5) 域名一致（防录屏别的网站冒充）
  const domain = String(submission.domain || '').toLowerCase();
  details.domain = domain;
  const expected = task.targetDomain.toLowerCase();
  if (domain !== expected && !domain.endsWith('.' + expected)) {
    flags.push('domain_mismatch');
    return finish(false, true, 'L1', flags, details);
  }

  // 6) 结构化答案完整
  const answers = Array.isArray(submission.answers) ? submission.answers : [];
  if (answers.length !== task.questions.length || answers.some((a) => !String(a || '').trim())) {
    flags.push('answers_incomplete');
    return finish(false, true, 'L1', flags, details);
  }

  // 全部通过：挑战应答通过 → L2
  return finish(true, false, 'L2', flags, details);
}

function finish(passed, hardBlocked, level, flags, details) {
  return { passed, hardBlocked, level, flags, details };
}

/**
 * 离线验证证据包：双签 + 重算媒体 + 机检。不依赖任何服务器。
 * @returns {{valid:boolean, signatureOk:boolean, checks:object, errors:string[]}}
 */
export function verifyPackage(pkg, { now = new Date(), existingMediaHashes = new Set() } = {}) {
  const errors = [];

  // 1) 工人签名（签 core）
  const core = {
    version: pkg.version, taskId: pkg.taskId, template: pkg.template,
    taskSnapshot: pkg.taskSnapshot, challenge: pkg.challenge, submission: pkg.submission,
  };
  let workerOk = false;
  try {
    workerOk = verifyEd25519(pubKeyFromSpkiB64u(pkg.workerPubKey), canonical(core), pkg.workerSig);
  } catch { workerOk = false; }
  if (!workerOk) errors.push('worker_signature_invalid');

  // 2) 平台签名（签 除 platformSig 外的整包）
  const pkgWithoutPlatform = {
    ...core, workerPubKey: pkg.workerPubKey, workerSig: pkg.workerSig,
  };
  let platformOk = false;
  try {
    platformOk = verifyEd25519(pubKeyFromSpkiB64u(pkg.platformPubKey), canonical(pkgWithoutPlatform), pkg.platformSig);
  } catch { platformOk = false; }
  if (!platformOk) errors.push('platform_signature_invalid');

  // 3) 机检（从包内重建媒体与任务快照）
  let checks;
  try {
    const mediaBuffer = Buffer.from(pkg.submission.mediaBase64 || '', 'base64');
    const task = {
      id: pkg.taskId,
      template: pkg.template,
      targetDomain: pkg.taskSnapshot.targetDomain,
      questions: Array.from({ length: pkg.taskSnapshot.questionCount }, () => 'q'),
      evidenceRules: pkg.taskSnapshot.evidenceRules,
    };
    checks = runChecks({
      task, challenge: pkg.challenge, submission: pkg.submission,
      mediaBuffer, existingMediaHashes, now,
    });
    if (!checks.passed) errors.push(...checks.flags.map((f) => `check_failed:${f}`));
  } catch (e) {
    checks = { passed: false, hardBlocked: true, level: 'L0', flags: ['package_unreadable'], details: { error: e.message } };
    errors.push('package_unreadable:' + e.message);
  }

  return {
    valid: workerOk && platformOk && checks.passed,
    signatureOk: workerOk && platformOk,
    workerSignatureOk: workerOk,
    platformSignatureOk: platformOk,
    checks,
    errors,
    evidenceHash: canonicalHash(pkgWithoutPlatform),
  };
}

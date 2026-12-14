// QA-template random challenge: issued when the worker accepts/starts a task
// to prevent stock recordings and proxy work. See ../README.md.
import { randomCode, nowIso } from './util.mjs';

export function issueQaChallenge({ ttlSec = 1800 } = {}) {
  const code = randomCode(6);
  const issuedAt = new Date();
  return {
    kind: 'qa_code',
    code,
    instruction: `While recording, type the code ${code} into the page's search/input field (or read it aloud clearly) so it appears in the recording.`,
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + ttlSec * 1000).toISOString(),
    ttlSec,
  };
}

/** 挑战是否在有效期内（默认当前时间，测试可注入 now）。 */
export function isChallengeValid(challenge, now = new Date()) {
  if (!challenge || !challenge.code) return false;
  return new Date(challenge.expiresAt).getTime() >= now.getTime();
}

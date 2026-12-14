// 零依赖基础工具：哈希、规范化 JSON、Ed25519 签名、随机码、时间。
import crypto from 'node:crypto';

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
export const sha256Text = (s) => sha256(Buffer.from(String(s), 'utf8'));

/** 确定性序列化：对象键排序，保证哈希可复现。 */
export function canonical(obj) {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return '[' + obj.map(canonical).join(',') + ']';
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(obj[k])).join(',') + '}';
}
export const canonicalHash = (obj) => sha256Text(canonical(obj));

export const nowIso = () => new Date().toISOString();

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉易混 0/O/1/I
export function randomCode(len = 6) {
  const b = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[b[i] % CODE_ALPHABET.length];
  return s;
}

export function ed25519KeyPair() {
  return crypto.generateKeyPairSync('ed25519');
}
export function signEd25519(privateKey, data) {
  return crypto.sign(null, Buffer.from(data, 'utf8'), privateKey).toString('base64url');
}
export function verifyEd25519(publicKey, data, sigB64u) {
  try {
    return crypto.verify(null, Buffer.from(data, 'utf8'), publicKey, Buffer.from(sigB64u, 'base64url'));
  } catch {
    return false;
  }
}
export function pubKeySpkiB64u(publicKey) {
  return publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
}
export function pubKeyFromSpkiB64u(b64u) {
  return crypto.createPublicKey({ key: Buffer.from(b64u, 'base64url'), format: 'der', type: 'spki' });
}

export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

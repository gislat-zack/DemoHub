const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('../config');

const KEY_FILE = path.join(config.dataDir, '.token-key');
const KEY_FILE_VERSION = 'v1';

let cachedKey = null;

function loadKey() {
  if (cachedKey) return cachedKey;

  const secret = process.env.DEMOHUB_TOKEN_SECRET;
  if (secret) {
    cachedKey = crypto.scryptSync(secret, 'demohub-token-v1', 32);
    return cachedKey;
  }

  try {
    const raw = fs.readFileSync(KEY_FILE);
    if (raw.length >= 32) {
      cachedKey = raw.subarray(0, 32);
      return cachedKey;
    }
  } catch (_error) {
    // 首次运行，生成密钥
  }

  const key = crypto.randomBytes(32);
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(KEY_FILE, key, { mode: 0o600 });
  cachedKey = key;
  return key;
}

function encryptToken(value) {
  const key = loadKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${KEY_FILE_VERSION}:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

function decryptToken(payload) {
  if (!payload) return '';
  if (!payload.startsWith(`${KEY_FILE_VERSION}:`)) return '';

  const parts = payload.split(':');
  if (parts.length !== 4) return '';

  try {
    const key = loadKey();
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const data = Buffer.from(parts[3], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch (_error) {
    return '';
  }
}

module.exports = {
  encryptToken,
  decryptToken
};

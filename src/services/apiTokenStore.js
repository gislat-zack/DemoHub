const crypto = require('crypto');
const { getDb } = require('../db');
const { encryptToken, decryptToken } = require('./tokenCipher');

const SCOPES = ['sites:read', 'sites:write', 'sites:delete'];
const TOUCH_INTERVAL_MS = 60 * 1000;
const touchCache = new Map();

function nowIso() {
  return new Date().toISOString();
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function generateToken() {
  return `dh_${crypto.randomBytes(24).toString('base64url')}`;
}

function normalizeScopes(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(',');
  return [...new Set(list.map((item) => String(item).trim()).filter((item) => SCOPES.includes(item)))];
}

function parseScopes(text) {
  return String(text || '').split(',').map((item) => item.trim()).filter(Boolean);
}

function normalizeRow(row) {
  if (!row) return row;
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    tokenValue: decryptToken(row.tokenValue),
    scopes: parseScopes(row.scopes),
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt
  };
}

function listTokens() {
  return getDb().prepare(`
    SELECT
      id,
      name,
      token_prefix AS tokenPrefix,
      token_value AS tokenValue,
      scopes,
      created_at AS createdAt,
      last_used_at AS lastUsedAt,
      expires_at AS expiresAt,
      revoked_at AS revokedAt
    FROM api_tokens
    ORDER BY created_at DESC
  `).all().map(normalizeRow);
}

function createToken({ name, scopes, expiresDays }) {
  const normalizedName = String(name || '').trim();
  if (normalizedName.length < 1 || normalizedName.length > 50) {
    throw new Error('Token 名称长度需为 1-50 个字符');
  }

  const normalizedScopes = normalizeScopes(scopes);
  if (normalizedScopes.length === 0) {
    throw new Error('请至少选择一项权限');
  }

  const days = Number(expiresDays);
  const expiresAt = Number.isFinite(days) && days > 0
    ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
    : null;

  const token = generateToken();
  const record = {
    id: crypto.randomUUID(),
    name: normalizedName,
    tokenPrefix: `${token.slice(0, 10)}…`,
    tokenValue: encryptToken(token),
    tokenHash: hashToken(token),
    scopes: normalizedScopes.join(','),
    createdAt: nowIso(),
    expiresAt
  };

  getDb().prepare(`
    INSERT INTO api_tokens (id, name, token_prefix, token_value, token_hash, scopes, created_at, expires_at)
    VALUES (@id, @name, @tokenPrefix, @tokenValue, @tokenHash, @scopes, @createdAt, @expiresAt)
  `).run(record);

  return {
    token,
    record: normalizeRow({
      id: record.id,
      name: record.name,
      tokenPrefix: record.tokenPrefix,
      tokenValue: record.tokenValue,
      scopes: record.scopes,
      createdAt: record.createdAt,
      lastUsedAt: null,
      expiresAt: record.expiresAt,
      revokedAt: null
    })
  };
}
function getTokenByRaw(rawToken) {
  const hash = hashToken(rawToken);
  const row = getDb().prepare(`
    SELECT
      id,
      name,
      token_prefix AS tokenPrefix,
      scopes,
      created_at AS createdAt,
      last_used_at AS lastUsedAt,
      expires_at AS expiresAt,
      revoked_at AS revokedAt
    FROM api_tokens
    WHERE token_hash = ?
  `).get(hash);

  if (!row || row.revokedAt) return null;
  if (row.expiresAt && new Date(row.expiresAt).getTime() <= Date.now()) return null;
  return normalizeRow(row);
}

function touchToken(tokenId) {
  const last = touchCache.get(tokenId) || 0;
  const now = Date.now();
  if (now - last < TOUCH_INTERVAL_MS) return;
  touchCache.set(tokenId, now);
  getDb().prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(nowIso(), tokenId);
}

function revokeToken(tokenId) {
  const result = getDb().prepare('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
    .run(nowIso(), tokenId);
  if (!result.changes) {
    throw new Error('Token 不存在或已吊销');
  }
}

function deleteToken(tokenId) {
  const result = getDb().prepare('DELETE FROM api_tokens WHERE id = ?').run(tokenId);
  if (!result.changes) {
    throw new Error('Token 不存在');
  }
}

function logAudit({ tokenId, action, targetId = null, ip = '', status = 'ok', message = '' }) {
  try {
    getDb().prepare(`
      INSERT INTO api_audit_logs (id, token_id, action, target_id, ip, status, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), tokenId || null, action, targetId, ip, status, String(message || '').slice(0, 500), nowIso());
  } catch (_error) {
    // 审计失败不影响主流程
  }
}

module.exports = {
  SCOPES,
  normalizeScopes,
  listTokens,
  createToken,
  getTokenByRaw,
  touchToken,
  revokeToken,
  deleteToken,
  logAudit
};

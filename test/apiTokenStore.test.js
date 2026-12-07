const test = require('node:test');
const { before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'demohub-token-test-'));
process.env.STATIC_HTML_HOST_PROJECT_ROOT = tmpRoot;
process.env.STATIC_HTML_HOST_DATA_DIR = path.join(tmpRoot, 'data');

const { initDb, getDb } = require('../src/db');
const {
  normalizeScopes,
  createToken,
  listTokens,
  getTokenByRaw,
  revokeToken,
  deleteToken
} = require('../src/services/apiTokenStore');

before(async () => {
  await initDb();
});

after(async () => {
  await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
});

test('normalizeScopes 过滤未知权限并去重', () => {
  assert.deepEqual(normalizeScopes(['sites:read', 'sites:read', 'bogus']), ['sites:read']);
  assert.deepEqual(normalizeScopes('sites:write,sites:delete'), ['sites:write', 'sites:delete']);
});

test('创建 Token 后可用原始值认证，吊销后失效', () => {
  const { token, record } = createToken({
    name: 'agent-test',
    scopes: ['sites:read', 'sites:write']
  });

  assert.match(token, /^dh_/);
  assert.equal(record.tokenPrefix.startsWith('dh_'), true);

  const found = getTokenByRaw(token);
  assert.equal(found.id, record.id);
  assert.deepEqual(found.scopes, ['sites:read', 'sites:write']);

  const all = listTokens();
  assert.equal(all.some((item) => item.id === record.id), true);
  assert.equal(all.find((item) => item.id === record.id).tokenValue, token);

  const stored = getDb()
    .prepare('SELECT token_value AS tokenValue FROM api_tokens WHERE id = ?')
    .get(record.id).tokenValue;
  assert.notEqual(stored, token);
  assert.equal(stored.startsWith('v1:'), true);

  revokeToken(record.id);
  assert.equal(getTokenByRaw(token), null);
  assert.equal(listTokens().find((item) => item.id === record.id).revokedAt != null, true);
});

test('未选择的权限不会写入 Token', () => {
  const { token } = createToken({
    name: 'agent-readonly',
    scopes: ['sites:read', 'sites:delete']
  });
  assert.deepEqual(getTokenByRaw(token).scopes, ['sites:read', 'sites:delete']);
});

test('删除后密钥立即失效且从列表移除', () => {
  const { token, record } = createToken({
    name: 'agent-delete',
    scopes: ['sites:read']
  });

  deleteToken(record.id);
  assert.equal(getTokenByRaw(token), null);
  assert.equal(listTokens().some((item) => item.id === record.id), false);
});

test('空名称或空权限会被拒绝', () => {
  assert.throws(() => createToken({ name: '', scopes: ['sites:read'] }), /名称/);
  assert.throws(() => createToken({ name: 'x', scopes: [] }), /权限/);
});

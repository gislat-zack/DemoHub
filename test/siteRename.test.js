const test = require('node:test');
const { before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'demohub-rename-test-'));
process.env.STATIC_HTML_HOST_PROJECT_ROOT = tmpRoot;
process.env.STATIC_HTML_HOST_DATA_DIR = path.join(tmpRoot, 'data');

const { initDb } = require('../src/db');
const { createSite, getSite, renameSite, updateSiteRemark } = require('../src/services/siteStore');

before(async () => {
  await initDb();
});

after(async () => {
  await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
});

function createSampleSite(id) {
  createSite({
    id,
    originalName: '旧名称.html',
    kind: 'html',
    rootPath: path.join(tmpRoot, 'data', 'sites', id),
    entryFile: 'index.html',
    sizeBytes: 1,
    fileCount: 1
  });
}

test('重命名站点会更新显示名称', () => {
  const id = '11111111-1111-1111-1111-111111111111';
  createSampleSite(id);
  const name = renameSite(id, '  新的名称.html  ');
  assert.equal(name, '新的名称.html');
  assert.equal(getSite(id).originalName, '新的名称.html');
});

test('空名称会被拒绝', () => {
  const id = '22222222-2222-2222-2222-222222222222';
  createSampleSite(id);
  assert.throws(() => renameSite(id, '   '), /名称不能为空/);
  assert.throws(() => renameSite(id, ''), /名称不能为空/);
  assert.equal(getSite(id).originalName, '旧名称.html');
});

test('超长名称会被拒绝', () => {
  const id = '33333333-3333-3333-3333-333333333333';
  createSampleSite(id);
  assert.throws(() => renameSite(id, 'a'.repeat(121)), /120/);
});

test('备注可以保存并按行规范化', () => {
  const id = '44444444-4444-4444-4444-444444444444';
  createSampleSite(id);
  updateSiteRemark(id, '  客户演示页\r\n第二行  ');
  assert.equal(getSite(id).remark, '客户演示页\n第二行');
  updateSiteRemark(id, '');
  assert.equal(getSite(id).remark, '');
});

test('超长备注会被拒绝', () => {
  const id = '55555555-5555-5555-5555-555555555555';
  createSampleSite(id);
  assert.throws(() => updateSiteRemark(id, 'a'.repeat(501)), /500/);
});
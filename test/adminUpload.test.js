const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

// 必须在 require 业务模块前隔离项目根与数据目录，避免读写真实 data/
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'demohub-upload-test-'));
const dataDir = path.join(tmpRoot, 'data');
process.env.STATIC_HTML_HOST_PROJECT_ROOT = tmpRoot;
process.env.STATIC_HTML_HOST_DATA_DIR = dataDir;
fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });

const express = require('express');
const adminSitesRouter = require('../src/routes/admin/sites');

test('上传 CSRF 校验失败时返回错误重定向，而不是抛出未定义变量', async () => {
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.use(adminSitesRouter);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();

  try {
    const form = new FormData();
    form.set('_csrf', 'bad-token');
    form.set('returnView', 'sites');
    form.set('siteFile', new Blob(['<!doctype html><html></html>'], { type: 'text/html' }), 'index.html');

    const response = await fetch(`http://127.0.0.1:${port}/admin/upload`, {
      method: 'POST',
      body: form,
      redirect: 'manual',
      signal: AbortSignal.timeout(5000)
    });

    assert.equal(response.status, 302);
    const location = response.headers.get('location') || '';
    assert.match(location, /^\/admin\?/, '应重定向回管理页');
    assert.match(location, /error=/, '应携带错误提示');
    assert.match(location, /view=sites/, '应保留来源视图');
    assert.match(location, /upload=1/, '应重新打开上传弹窗');

    const leftovers = await fsp.readdir(path.join(dataDir, 'uploads'));
    assert.deepEqual(leftovers, [], '失败后应清理临时上传文件');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

after(async () => {
  await fsp.rm(tmpRoot, { recursive: true, force: true });
});

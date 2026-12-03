const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeBase, encodeRelativePath } = require('../src/services/siteUrl');

test('normalizeBase 只接受 http/https 且去掉末尾斜杠', () => {
  assert.equal(normalizeBase('https://demo.example.com/'), 'https://demo.example.com');
  assert.equal(normalizeBase('http://192.168.1.11:3001/path/'), 'http://192.168.1.11:3001/path');
  assert.equal(normalizeBase('ftp://demo.example.com'), '');
  assert.equal(normalizeBase('not-a-url'), '');
  assert.equal(normalizeBase(''), '');
});

test('encodeRelativePath 逐段编码并丢弃穿越片段', () => {
  assert.equal(encodeRelativePath('a b/中文.html'), 'a%20b/%E4%B8%AD%E6%96%87.html');
  assert.equal(encodeRelativePath('../etc/passwd'), 'etc/passwd');
  assert.equal(encodeRelativePath('a\\b\\index.html'), 'a/b/index.html');
});

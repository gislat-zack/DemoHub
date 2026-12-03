const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeEntryName, chooseEntryFile, isHtmlPath } = require('../src/services/zipExtractor');

const limits = {
  maxEntries: 10,
  maxExtractedBytes: 1024,
  maxSingleFileBytes: 512,
  maxPathLength: 240,
  maxDirectoryDepth: 20
};

test('normalizeEntryName 统一分隔符', () => {
  assert.equal(normalizeEntryName('a\\b\\c.html', limits), 'a/b/c.html');
});

test('normalizeEntryName 拒绝路径穿越', () => {
  assert.throws(() => normalizeEntryName('../evil.html', limits), /路径穿越/);
  assert.throws(() => normalizeEntryName('a/../../evil.html', limits), /路径穿越/);
});

test('normalizeEntryName 拒绝绝对路径与盘符', () => {
  assert.throws(() => normalizeEntryName('/etc/passwd', limits), /绝对路径/);
  assert.throws(() => normalizeEntryName('C:/windows/a.html', limits), /盘符/);
});

test('normalizeEntryName 拒绝危险扩展名', () => {
  assert.throws(() => normalizeEntryName('run.exe', limits), /不允许的文件类型/);
});

test('chooseEntryFile 优先根目录 index.html', () => {
  assert.equal(chooseEntryFile('', ['sub/a.html', 'index.html']), 'index.html');
  assert.equal(chooseEntryFile('', ['index.htm']), 'index.htm');
});

test('chooseEntryFile 支持指定主文件', () => {
  assert.equal(chooseEntryFile('sub/a.html', ['index.html', 'sub/a.html']), 'sub/a.html');
});

test('chooseEntryFile 多个候选时报错', () => {
  assert.throws(() => chooseEntryFile('', ['a.html', 'b.html']), /多个 HTML/);
});

test('isHtmlPath 判断 html/htm', () => {
  assert.equal(isHtmlPath('A.HTM'), true);
  assert.equal(isHtmlPath('a.html'), true);
  assert.equal(isHtmlPath('a.js'), false);
});

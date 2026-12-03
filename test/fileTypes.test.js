const test = require('node:test');
const assert = require('node:assert/strict');
const { kindFromFilename, typeLabel, isAssetKind, siteKindCheck } = require('../src/services/fileTypes');

test('kindFromFilename 按扩展名识别类型', () => {
  assert.equal(kindFromFilename('demo.HTML'), 'html');
  assert.equal(kindFromFilename('a.zip'), 'zip');
  assert.equal(kindFromFilename('a.mht'), 'mhtml');
  assert.equal(kindFromFilename('a.PNG'), 'png');
  assert.equal(kindFromFilename('a.unknown'), '');
});

test('isAssetKind 与 typeLabel', () => {
  assert.equal(isAssetKind('pdf'), true);
  assert.equal(isAssetKind('html'), false);
  assert.equal(typeLabel('folder'), '文件夹');
  assert.equal(typeLabel('zip'), 'ZIP');
});

test('siteKindCheck 覆盖数据库允许的类型', () => {
  const sql = siteKindCheck();
  assert.match(sql, /'html'/);
  assert.match(sql, /'folder'/);
});

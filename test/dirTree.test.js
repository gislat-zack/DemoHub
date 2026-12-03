const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { getDirectoryTree } = require('../src/services/dirTree');

test('并发扫描不共享计数状态', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'demohub-tree-'));
  try {
    for (let i = 0; i < 5; i += 1) {
      await fs.writeFile(path.join(root, `f${i}.txt`), 'x');
    }
    const [first, second] = await Promise.all([
      getDirectoryTree(root),
      getDirectoryTree(root)
    ]);
    assert.equal(first.length, 5);
    assert.equal(second.length, 5);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('目录排在文件前面', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'demohub-tree-'));
  try {
    await fs.mkdir(path.join(root, 'zeta'));
    await fs.writeFile(path.join(root, 'alpha.txt'), 'x');
    const tree = await getDirectoryTree(root);
    assert.equal(tree[0].type, 'dir');
    assert.equal(tree[0].name, 'zeta');
    assert.equal(tree[1].type, 'file');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

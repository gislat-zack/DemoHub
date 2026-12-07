const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { getSkillDir, SKILL_NAME } = require('../src/services/skillPackage');
const { writeZip } = require('../src/services/zipArchive');

test('Skill 目录存在且包含 SKILL.md', () => {
  const dir = getSkillDir();
  assert.ok(dir, '未找到 demohub-publish Skill 目录');
  assert.equal(path.basename(dir), SKILL_NAME);
  assert.ok(fs.existsSync(path.join(dir, 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(dir, 'scripts', 'demohub.js')));
});

test('Skill 可以打包为合法 ZIP', async () => {
  const dir = getSkillDir();
  const target = path.join(os.tmpdir(), `demohub-skill-test-${Date.now()}.zip`);

  await writeZip(fs.createWriteStream(target), [{ rootDir: dir, name: SKILL_NAME }]);

  const buffer = await fsp.readFile(target);
  assert.equal(buffer[0], 0x50);
  assert.equal(buffer[1], 0x4b);
  assert.equal(buffer[2], 0x03);
  assert.equal(buffer[3], 0x04);
  assert.ok(buffer.includes(Buffer.from(`${SKILL_NAME}/SKILL.md`)));
  assert.ok(buffer.includes(Buffer.from(`${SKILL_NAME}/scripts/demohub.js`)));

  await fsp.rm(target, { force: true });
});

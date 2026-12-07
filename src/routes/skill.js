const express = require('express');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { writeZip } = require('../services/zipArchive');
const { SKILL_NAME, getSkillDir } = require('../services/skillPackage');

const router = express.Router();

router.get(`/${SKILL_NAME}.zip`, async (req, res) => {
  const skillDir = getSkillDir();
  if (!skillDir) {
    res.status(404).send('Skill 不存在');
    return;
  }

  const tempPath = path.join(os.tmpdir(), `demohub-skill-${crypto.randomUUID()}.zip`);
  try {
    await writeZip(fs.createWriteStream(tempPath), [{ rootDir: skillDir, name: SKILL_NAME }]);
    res.setHeader('Cache-Control', 'no-store');
    res.download(tempPath, `${SKILL_NAME}.zip`, async (error) => {
      await fsp.rm(tempPath, { force: true }).catch(() => {});
      if (error && !res.headersSent) {
        res.status(500).send('下载失败');
      }
    });
  } catch (_error) {
    await fsp.rm(tempPath, { force: true }).catch(() => {});
    res.status(500).send('打包 Skill 失败');
  }
});

module.exports = router;

const fs = require('fs');
const path = require('path');
const config = require('../config');

const SKILL_NAME = 'demohub-publish';

function getSkillDir() {
  const candidates = [
    process.env.DEMOHUB_SKILL_DIR,
    path.join(config.projectRoot, '.trae', 'skills', SKILL_NAME)
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'SKILL.md'))) {
      return dir;
    }
  }
  return null;
}

module.exports = {
  SKILL_NAME,
  getSkillDir
};

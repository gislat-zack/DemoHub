const config = require('../config');
const { getDb } = require('../db');
const { getSiteIncludingDeleted } = require('./siteStore');
const { listAllVersionDirs } = require('./siteVersionStore');
const { assertInside, removeDir } = require('./fileUtils');
const settingsStore = require('./settingsStore');

const DEFAULT_RETENTION_DAYS = 30;

function getRetentionDays() {
  const raw = settingsStore.get('trash_retention_days', String(DEFAULT_RETENTION_DAYS));
  const days = Number(raw);
  if (!Number.isFinite(days) || days < 0) return DEFAULT_RETENTION_DAYS;
  return Math.min(3650, Math.floor(days));
}

async function permanentlyDeleteSites(ids) {
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  const sites = uniqueIds.map((id) => getSiteIncludingDeleted(id)).filter(Boolean);
  if (!sites.length) return 0;

  const dirs = new Set();
  for (const site of sites) {
    dirs.add(site.rootPath);
    for (const item of listAllVersionDirs(site.id)) dirs.add(item.rootPath);
  }
  for (const dir of dirs) {
    assertInside(config.sitesDir, dir);
  }
  for (const dir of dirs) {
    await removeDir(dir);
  }

  const db = getDb();
  const remove = db.prepare('DELETE FROM sites WHERE id = ?');
  const run = db.transaction(() => {
    for (const site of sites) remove.run(site.id);
  });
  run();
  return sites.length;
}

async function purgeExpiredTrash() {
  const days = getRetentionDays();
  if (!days) return 0;

  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const rows = getDb().prepare('SELECT id FROM sites WHERE deleted_at IS NOT NULL AND deleted_at <= ?').all(cutoff);
  if (!rows.length) return 0;
  return permanentlyDeleteSites(rows.map((row) => row.id));
}

module.exports = {
  getRetentionDays,
  permanentlyDeleteSites,
  purgeExpiredTrash
};

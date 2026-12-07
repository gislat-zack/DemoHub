const crypto = require('crypto');
const { getDb } = require('../db');
const { removeDir } = require('./fileUtils');

function createVersion({
  siteId,
  version,
  rootPath,
  entryFile = 'index.html',
  sizeBytes = 0,
  fileCount = 0,
  source = 'manual',
  tokenId = null
}) {
  const record = {
    id: crypto.randomUUID(),
    siteId,
    version,
    rootPath,
    entryFile: entryFile || 'index.html',
    sizeBytes,
    fileCount,
    source,
    tokenId,
    createdAt: new Date().toISOString()
  };

  getDb().prepare(`
    INSERT INTO site_versions (
      id, site_id, version, root_path, entry_file, size_bytes, file_count, source, token_id, created_at
    ) VALUES (
      @id, @siteId, @version, @rootPath, @entryFile, @sizeBytes, @fileCount, @source, @tokenId, @createdAt
    )
  `).run(record);

  return record;
}

function normalizeVersionRow(row) {
  if (!row) return row;
  return {
    id: row.id,
    siteId: row.siteId,
    version: row.version,
    rootPath: row.rootPath,
    entryFile: row.entryFile,
    sizeBytes: row.sizeBytes,
    fileCount: row.fileCount,
    source: row.source,
    tokenId: row.tokenId,
    createdAt: row.createdAt
  };
}

function listVersions(siteId) {
  return getDb().prepare(`
    SELECT
      id,
      site_id AS siteId,
      version,
      root_path AS rootPath,
      entry_file AS entryFile,
      size_bytes AS sizeBytes,
      file_count AS fileCount,
      source,
      token_id AS tokenId,
      created_at AS createdAt
    FROM site_versions
    WHERE site_id = ?
    ORDER BY version DESC
  `).all(siteId).map(normalizeVersionRow);
}

function getVersion(siteId, version) {
  const row = getDb().prepare(`
    SELECT
      id,
      site_id AS siteId,
      version,
      root_path AS rootPath,
      entry_file AS entryFile,
      size_bytes AS sizeBytes,
      file_count AS fileCount,
      source,
      token_id AS tokenId,
      created_at AS createdAt
    FROM site_versions
    WHERE site_id = ? AND version = ?
  `).get(siteId, version);
  return normalizeVersionRow(row);
}

function listAllVersionDirs(siteId) {
  return getDb().prepare('SELECT version, root_path AS rootPath FROM site_versions WHERE site_id = ?')
    .all(siteId);
}

// 只保留最近 keep 个版本，且当前版本始终保留
function pruneVersions(siteId, keep, currentVersion) {
  const versions = listVersions(siteId);
  const keepSet = new Set(versions.slice(0, Math.max(1, keep)).map((item) => item.version));
  if (currentVersion) keepSet.add(Number(currentVersion));

  const removable = versions.filter((item) => !keepSet.has(Number(item.version)));
  const removeStmt = getDb().prepare('DELETE FROM site_versions WHERE site_id = ? AND version = ?');

  for (const item of removable) {
    removeStmt.run(siteId, item.version);
    removeDir(item.rootPath).catch(() => {});
  }
  return removable.map((item) => item.version);
}

module.exports = {
  createVersion,
  listVersions,
  getVersion,
  listAllVersionDirs,
  pruneVersions
};

const { getDb } = require('../db');
const { normalizeUploadedFilename } = require('./filenameUtils');

function nowIso() {
  return new Date().toISOString();
}

function createSite(site) {
  const now = nowIso();
  getDb().prepare(`
    INSERT INTO sites (
      id, original_name, kind, root_path, entry_file,
      size_bytes, file_count, folder_id, access_days,
      external_id, source, current_version, created_at, updated_at
    ) VALUES (
      @id, @originalName, @kind, @rootPath, @entryFile,
      @sizeBytes, @fileCount, @folderId, @accessDays,
      @externalId, @source, @currentVersion, @createdAt, @updatedAt
    )
  `).run({
    id: site.id,
    originalName: site.originalName,
    kind: site.kind,
    rootPath: site.rootPath,
    entryFile: site.entryFile || 'index.html',
    sizeBytes: site.sizeBytes || 0,
    fileCount: site.fileCount || 1,
    folderId: site.folderId || null,
    accessDays: site.accessDays != null ? site.accessDays : 365,
    externalId: site.externalId || null,
    source: site.source || 'manual',
    currentVersion: site.currentVersion || 1,
    createdAt: now,
    updatedAt: now
  });
}

function normalizeSite(site) {
  if (!site) return site;
  return {
    ...site,
    originalName: normalizeUploadedFilename(site.originalName)
  };
}

function buildSiteQuery(options = {}) {
  const conditions = [];
  const params = [];

  if (options.folderId) {
    conditions.push('sites.folder_id = ?');
    params.push(options.folderId);
  } else if (options.ungrouped) {
    conditions.push('sites.folder_id IS NULL');
  }
  if (options.externalId) {
    conditions.push('sites.external_id = ?');
    params.push(options.externalId);
  }
  if (options.trashed) {
    conditions.push('sites.deleted_at IS NOT NULL');
  } else if (!options.includeDeleted) {
    conditions.push('sites.deleted_at IS NULL');
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  let pagination = '';
  if (options.limit) {
    pagination = 'LIMIT ?';
    params.push(Number(options.limit));
    if (options.offset) {
      pagination = 'LIMIT ? OFFSET ?';
      params.push(Number(options.offset));
    }
  }
  const orderBy = options.trashed ? 'sites.deleted_at DESC' : 'sites.created_at DESC';

  return {
    sql: `
      SELECT
        sites.id,
        sites.original_name AS originalName,
        sites.kind,
        sites.root_path AS rootPath,
        sites.entry_file AS entryFile,
        sites.size_bytes AS sizeBytes,
        sites.file_count AS fileCount,
        sites.folder_id AS folderId,
        folders.name AS folderName,
        sites.visit_count AS visitCount,
        sites.last_visited_at AS lastVisitedAt,
        sites.access_days AS accessDays,
        sites.external_id AS externalId,
        sites.source,
        sites.current_version AS currentVersion,
        sites.remark,
        sites.deleted_at AS deletedAt,
        sites.deleted_by AS deletedBy,
        sites.created_at AS createdAt,
        sites.updated_at AS updatedAt
      FROM sites
      LEFT JOIN folders ON folders.id = sites.folder_id
      ${where}
      ORDER BY ${orderBy}
      ${pagination}
    `,
    params
  };
}

function listSites(options = {}) {
  const query = buildSiteQuery(options);
  return getDb().prepare(query.sql).all(...query.params).map(normalizeSite);
}

function countSites() {
  return getDb().prepare('SELECT COUNT(*) AS count FROM sites WHERE deleted_at IS NULL').get().count;
}

function countUngroupedSites() {
  return getDb().prepare('SELECT COUNT(*) AS count FROM sites WHERE folder_id IS NULL AND deleted_at IS NULL').get().count;
}

function listTrashedSites() {
  return listSites({ trashed: true });
}

function countTrashedSites() {
  return getDb().prepare('SELECT COUNT(*) AS count FROM sites WHERE deleted_at IS NOT NULL').get().count;
}

function getSite(id, options = {}) {
  const site = getDb().prepare(`
    SELECT
      sites.id,
      sites.original_name AS originalName,
      sites.kind,
      sites.root_path AS rootPath,
      sites.entry_file AS entryFile,
      sites.size_bytes AS sizeBytes,
      sites.file_count AS fileCount,
      sites.folder_id AS folderId,
      folders.name AS folderName,
      sites.visit_count AS visitCount,
      sites.last_visited_at AS lastVisitedAt,
      sites.access_days AS accessDays,
      sites.external_id AS externalId,
      sites.source,
      sites.current_version AS currentVersion,
      sites.remark,
      sites.deleted_at AS deletedAt,
      sites.deleted_by AS deletedBy,
      sites.created_at AS createdAt,
      sites.updated_at AS updatedAt
    FROM sites
    LEFT JOIN folders ON folders.id = sites.folder_id
    WHERE sites.id = ?${options.includeDeleted ? '' : ' AND sites.deleted_at IS NULL'}
  `).get(id);

  return normalizeSite(site);
}

function getSiteIncludingDeleted(id) {
  return getSite(id, { includeDeleted: true });
}

function moveSiteToFolder(siteId, folderId) {
  getDb().prepare('UPDATE sites SET folder_id = ?, updated_at = ? WHERE id = ?')
    .run(folderId || null, nowIso(), siteId);
}

function renameSite(siteId, name) {
  const input = String(name == null ? '' : name).trim();
  if (!input) {
    throw new Error('名称不能为空');
  }
  const normalized = normalizeUploadedFilename(input).trim();
  if (!normalized) {
    throw new Error('名称不能为空');
  }
  if (normalized.length > 120) {
    throw new Error('名称长度不能超过 120 个字符');
  }
  getDb().prepare('UPDATE sites SET original_name = ?, updated_at = ? WHERE id = ?')
    .run(normalized, nowIso(), siteId);
  return normalized;
}

function updateSiteRemark(siteId, remark) {
  const normalized = String(remark == null ? '' : remark).replace(/\r\n?/g, '\n').trim();
  if (normalized.length > 500) {
    throw new Error('备注长度不能超过 500 个字符');
  }
  getDb().prepare('UPDATE sites SET remark = ?, updated_at = ? WHERE id = ?')
    .run(normalized, nowIso(), siteId);
  return normalized;
}

function updateSiteContent(siteId, fields) {
  const columns = {
    rootPath: 'root_path',
    entryFile: 'entry_file',
    sizeBytes: 'size_bytes',
    fileCount: 'file_count',
    currentVersion: 'current_version',
    externalId: 'external_id',
    source: 'source'
  };
  const sets = [];
  const values = [];

  for (const [key, column] of Object.entries(columns)) {
    if (fields[key] !== undefined) {
      sets.push(`${column} = ?`);
      values.push(fields[key]);
    }
  }
  if (!sets.length) return;

  sets.push('updated_at = ?');
  values.push(nowIso(), siteId);
  getDb().prepare(`UPDATE sites SET ${sets.join(', ')} WHERE id = ?`).run(...values);
}

function getSiteByExternalId(externalId) {
  if (!externalId) return null;
  const row = getDb().prepare('SELECT id FROM sites WHERE external_id = ?').get(externalId);
  return row ? getSite(row.id) : null;
}

function deleteSite(id) {
  return getDb().prepare('DELETE FROM sites WHERE id = ?').run(id);
}

function trashSites(ids, deletedBy = null) {
  const now = nowIso();
  const stmt = getDb().prepare(`
    UPDATE sites
    SET deleted_at = ?, deleted_by = ?, updated_at = ?
    WHERE id = ? AND deleted_at IS NULL
  `);
  const run = getDb().transaction(() => {
    for (const id of ids) stmt.run(now, deletedBy, now, id);
  });
  run();
}

function restoreSites(ids) {
  const now = nowIso();
  const stmt = getDb().prepare(`
    UPDATE sites
    SET deleted_at = NULL, deleted_by = NULL, updated_at = ?
    WHERE id = ? AND deleted_at IS NOT NULL
  `);
  const run = getDb().transaction(() => {
    for (const id of ids) stmt.run(now, id);
  });
  run();
  getDb().prepare(`
    UPDATE sites SET folder_id = NULL
    WHERE deleted_at IS NULL AND folder_id IS NOT NULL
      AND folder_id NOT IN (SELECT id FROM folders)
  `).run();
}

function incrementVisitCount(siteId) {
  const now = nowIso();
  getDb().prepare('UPDATE sites SET visit_count = visit_count + 1, last_visited_at = ? WHERE id = ?')
    .run(now, siteId);
}

function updateAccessDays(siteId, accessDays) {
  getDb().prepare('UPDATE sites SET access_days = ?, updated_at = ? WHERE id = ?')
    .run(accessDays, nowIso(), siteId);
}

function logVisit(siteId) {
  const crypto = require('crypto');
  const id = crypto.randomUUID();
  getDb().prepare('INSERT INTO visits (id, site_id, visited_at) VALUES (?, ?, ?)')
    .run(id, siteId, nowIso());
}

function getVisitStats() {
  const db = getDb();

  // 近30天每日上传数
  const dailyUploads = db.prepare(`
    SELECT date(created_at) AS day, COUNT(*) AS count
    FROM sites
    WHERE created_at >= date('now', '-30 days') AND deleted_at IS NULL
    GROUP BY date(created_at)
    ORDER BY day ASC
  `).all();

  // 填充缺失日期为0
  const uploadMap = {};
  dailyUploads.forEach(r => { uploadMap[r.day] = r.count; });
  const uploadTrend = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    uploadTrend.push({ day: key, count: uploadMap[key] || 0 });
  }

  // 站点访问排行 TOP10
  const visitRank = db.prepare(`
    SELECT original_name AS name, visit_count AS visitCount
    FROM sites
    WHERE visit_count > 0 AND deleted_at IS NULL
    ORDER BY visit_count DESC
    LIMIT 10
  `).all().map((row) => ({
    ...row,
    name: normalizeUploadedFilename(row.name)
  }));

  // 文件类型分布
  const typeDistribution = db.prepare(`
    SELECT kind, COUNT(*) AS count
    FROM sites
    WHERE deleted_at IS NULL
    GROUP BY kind
  `).all();

  // 存储占用 TOP10
  const storageTop = db.prepare(`
    SELECT original_name AS name, size_bytes AS sizeBytes
    FROM sites
    WHERE size_bytes > 0 AND deleted_at IS NULL
    ORDER BY size_bytes DESC
    LIMIT 10
  `).all().map((row) => ({
    ...row,
    name: normalizeUploadedFilename(row.name)
  }));

  return { uploadTrend, visitRank, typeDistribution, storageTop };
}

module.exports = {
  createSite,
  listSites,
  listTrashedSites,
  countSites,
  countUngroupedSites,
  countTrashedSites,
  getSite,
  getSiteIncludingDeleted,
  moveSiteToFolder,
  renameSite,
  updateSiteRemark,
  updateSiteContent,
  getSiteByExternalId,
  deleteSite,
  trashSites,
  restoreSites,
  incrementVisitCount,
  updateAccessDays,
  logVisit,
  getVisitStats
};

const config = require('../../config');
const { getFolder, folderExists } = require('../../services/folderStore');
const { getDirectoryStats, getDiskStats } = require('../../services/fileUtils');
const { getSiteBase } = require('../../services/siteUrl');

function normalizeShareBase(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw);
  } catch (_error) {
    throw new Error('分享地址必须是以 http:// 或 https:// 开头的网址');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('分享地址必须是以 http:// 或 https:// 开头的网址');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('分享地址不能包含账号、参数或锚点');
  }
  const pathname = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${pathname}`;
}

function getShareBaseUrl(req) {
  try {
    return getSiteBase(req);
  } catch (_error) {
    return `${req.protocol}://${req.hostname}:${config.sitesPort}`;
  }
}

function currentFolderQuery(req) {
  return req.body.returnFolder || req.query.folder || '';
}

function adminRedirect(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `/admin?${query}` : '/admin';
}

function currentView(req) {
  return req.query.view || req.body.returnView || '';
}

function redirectWithError(res, error, folder = '', view = '', upload = false) {
  const params = { error: error.message || String(error) };
  if (folder) params.folder = folder;
  if (view) params.view = view;
  if (upload) params.upload = '1';
  res.redirect(adminRedirect(params));
}

function validateFolderId(folderId) {
  if (!folderId) return null;
  if (!folderExists(folderId)) {
    throw new Error('文件夹不存在');
  }
  return folderId;
}

function resolveSiteListOptions(selectedFolder) {
  if (!selectedFolder) return {};
  if (selectedFolder === 'ungrouped') return { ungrouped: true };
  const folder = getFolder(selectedFolder);
  if (!folder) {
    throw new Error('文件夹不存在');
  }
  return { folderId: selectedFolder };
}

const STORAGE_STATS_TTL = 30 * 1000;
let storageStatsCache = { at: 0, dataSize: 0, diskStats: null };

async function getStorageStats() {
  if (Date.now() - storageStatsCache.at < STORAGE_STATS_TTL) return storageStatsCache;

  let dataSize = 0;
  let diskStats = null;
  try {
    dataSize = (await getDirectoryStats(config.dataDir)).sizeBytes;
  } catch (_error) {
    dataSize = 0;
  }
  try {
    diskStats = await getDiskStats(config.dataDir);
  } catch (_error) {
    diskStats = null;
  }
  storageStatsCache = { at: Date.now(), dataSize, diskStats };
  return storageStatsCache;
}

module.exports = {
  normalizeShareBase,
  getShareBaseUrl,
  currentFolderQuery,
  adminRedirect,
  currentView,
  redirectWithError,
  validateFolderId,
  resolveSiteListOptions,
  getStorageStats
};

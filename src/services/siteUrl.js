const config = require('../config');
const settingsStore = require('./settingsStore');

function normalizeBase(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (url.username || url.password || url.search || url.hash) return '';
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch (_error) {
    return '';
  }
}

// 站点独立端口的基础地址：优先专用配置，其次复用分享地址的主机名并替换端口
function getSiteBase(req) {
  const explicit = normalizeBase(settingsStore.get('public_sites_base_url', ''))
    || normalizeBase(process.env.SITES_PUBLIC_BASE_URL || '');
  if (explicit) return explicit;

  const shared = normalizeBase(settingsStore.get('public_base_url', ''));
  if (shared) {
    try {
      const url = new URL(shared);
      url.port = String(config.sitesPort);
      return url.origin;
    } catch (_error) {
      // 落到按当前请求推导
    }
  }

  const hostname = req.hostname || '127.0.0.1';
  return `${req.protocol}://${hostname}:${config.sitesPort}`;
}

function encodeRelativePath(relPath) {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment && segment !== '.' && segment !== '..')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function getSiteUrl(req, siteId, relPath = '') {
  const base = getSiteBase(req);
  const encoded = encodeRelativePath(relPath);
  return `${base}/sites/${encodeURIComponent(siteId)}/${encoded}`;
}

module.exports = {
  normalizeBase,
  getSiteBase,
  getSiteUrl,
  encodeRelativePath
};

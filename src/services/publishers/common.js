'use strict';

const fsp = require('fs/promises');
const path = require('path');
const config = require('../../config');
const settingsStore = require('../settingsStore');
const { assertInside } = require('../fileUtils');

function encodeEntryPath(entryFile) {
  return String(entryFile || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

async function walkSiteFiles(rootDir) {
  const results = [];
  async function walk(dir) {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      assertInside(rootDir, full);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const rel = path.relative(rootDir, full).split(path.sep).join('/');
        results.push({ path: `/${rel}`, filePath: full });
      }
    }
  }
  await walk(rootDir);
  results.sort((a, b) => a.path.localeCompare(b.path));
  return results;
}

// 各发布渠道都以站点根目录的 index.html 作为首页，入口文件不是 index.html 时补跳转页
async function buildEntries(version) {
  assertInside(config.sitesDir, version.rootPath);
  const entries = await walkSiteFiles(version.rootPath);

  const entryFile = String(version.entryFile || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const hasIndex = entries.some((entry) => entry.path === '/index.html');
  if (!hasIndex && entryFile && entryFile.toLowerCase() !== 'index.html') {
    const target = `./${encodeEntryPath(entryFile)}`;
    const html = [
      '<!doctype html>',
      '<html>',
      '<head>',
      '<meta charset="utf-8">',
      `<meta http-equiv="refresh" content="0; url=${target}">`,
      '<title>Redirecting</title>',
      '</head>',
      '<body>',
      `<script>location.replace(${JSON.stringify(target)});</script>`,
      '</body>',
      '</html>'
    ].join('');
    entries.push({ path: '/index.html', content: Buffer.from(html, 'utf8') });
  }

  return entries;
}

function relativePath(entryPath) {
  return String(entryPath || '').replace(/^\/+/, '');
}

async function readEntry(entry) {
  if (entry.content) return entry.content;
  return fsp.readFile(entry.filePath);
}

function sanitizeName(value, fallback) {
  const cleaned = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return (cleaned || fallback).slice(0, 40);
}

function getPrefix(settingKey, fallback = 'demohub') {
  return sanitizeName(settingsStore.get(settingKey, fallback), fallback);
}

function getSiteRemoteName(settingKey, siteId, fallback = 'demohub') {
  return `${getPrefix(settingKey, fallback)}-${String(siteId).slice(0, 8)}`;
}

function contentTypeFor(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  const types = {
    '.html': 'text/html',
    '.htm': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.xml': 'application/xml',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.wasm': 'application/wasm'
  };
  return types[ext] || 'application/octet-stream';
}

module.exports = {
  buildEntries,
  relativePath,
  readEntry,
  getPrefix,
  getSiteRemoteName,
  sanitizeName,
  contentTypeFor
};

'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const config = require('../config');
const settingsStore = require('./settingsStore');
const { getDb } = require('../db');
const { decryptToken } = require('./tokenCipher');
const { getVersion } = require('./siteVersionStore');
const { writeZip } = require('./zipArchive');
const { ensureDir, assertInside } = require('./fileUtils');

const API_BASE = 'https://api.netlify.com/api/v1';
const DEPLOY_TIMEOUT_MS = 180 * 1000;
const POLL_INTERVAL_MS = 3000;
const JOB_RETENTION = 30;

const jobs = new Map();

function nowIso() {
  return new Date().toISOString();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasToken() {
  return Boolean(settingsStore.get('netlify_token', ''));
}

function getToken() {
  const raw = settingsStore.get('netlify_token', '');
  return raw ? decryptToken(raw) : '';
}

function getSitePrefix() {
  const raw = String(settingsStore.get('netlify_site_prefix', 'demohub') || '').trim().toLowerCase();
  const cleaned = raw
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return (cleaned || 'demohub').slice(0, 40);
}

function getMapping(siteId) {
  const row = getDb().prepare(`
    SELECT
      site_id AS siteId,
      netlify_site_id AS netlifySiteId,
      netlify_name AS netlifyName,
      url,
      admin_url AS adminUrl,
      last_deploy_id AS lastDeployId,
      last_state AS lastState,
      last_deployed_at AS lastDeployedAt,
      updated_at AS updatedAt
    FROM netlify_sites
    WHERE site_id = ?
  `).get(siteId);
  return row || null;
}

function saveMapping(siteId, data) {
  getDb().prepare(`
    INSERT INTO netlify_sites (
      site_id, netlify_site_id, netlify_name, url, admin_url,
      last_deploy_id, last_state, last_deployed_at, updated_at
    ) VALUES (
      @siteId, @netlifySiteId, @netlifyName, @url, @adminUrl,
      @lastDeployId, @lastState, @lastDeployedAt, @updatedAt
    )
    ON CONFLICT(site_id) DO UPDATE SET
      netlify_site_id = excluded.netlify_site_id,
      netlify_name = excluded.netlify_name,
      url = excluded.url,
      admin_url = excluded.admin_url,
      last_deploy_id = excluded.last_deploy_id,
      last_state = excluded.last_state,
      last_deployed_at = excluded.last_deployed_at,
      updated_at = excluded.updated_at
  `).run({
    siteId,
    netlifySiteId: data.netlifySiteId,
    netlifyName: data.netlifyName || '',
    url: data.url || '',
    adminUrl: data.adminUrl || '',
    lastDeployId: data.lastDeployId || '',
    lastState: data.lastState || '',
    lastDeployedAt: data.lastDeployedAt || null,
    updatedAt: nowIso()
  });
}

function extractErrorMessage(data, status) {
  if (data) {
    if (typeof data.message === 'string' && data.message) return data.message;
    if (typeof data.error === 'string' && data.error) return data.error;
    if (typeof data.error_description === 'string' && data.error_description) return data.error_description;
  }
  return `Netlify 请求失败（HTTP ${status}）`;
}

async function apiRequest(pathname, options = {}) {
  const token = getToken();
  if (!token) throw new Error('未配置 Netlify Token，请先在系统设置中填写');

  const { method = 'GET', headers = {}, body, duplex } = options;
  const response = await fetch(`${API_BASE}${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...headers },
    body,
    duplex
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_error) {
      data = null;
    }
  }

  if (!response.ok) {
    const error = new Error(extractErrorMessage(data, response.status));
    error.status = response.status;
    throw error;
  }
  return data;
}

async function testConnection() {
  const data = await apiRequest('/sites?per_page=1');
  return { ok: true, count: Array.isArray(data) ? data.length : 0 };
}

async function createSite(name) {
  return apiRequest('/sites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  });
}

async function uploadZip(pathname, zipPath, sizeBytes) {
  const stream = fs.createReadStream(zipPath);
  try {
    return await apiRequest(pathname, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(sizeBytes)
      },
      body: Readable.toWeb(stream),
      duplex: 'half'
    });
  } finally {
    stream.destroy();
  }
}

async function createDeploy(netlifySiteId, zipPath, sizeBytes) {
  return uploadZip(`/sites/${encodeURIComponent(netlifySiteId)}/deploys`, zipPath, sizeBytes);
}

async function waitForDeploy(deployId, onTick) {
  const deadline = Date.now() + DEPLOY_TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    const deploy = await apiRequest(`/deploys/${encodeURIComponent(deployId)}`);
    last = deploy;
    if (onTick) onTick(deploy);
    if (deploy.state === 'ready') return deploy;
    if (deploy.state === 'error') {
      throw new Error(deploy.error_message || 'Netlify 部署失败');
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`Netlify 部署超时（当前状态：${last ? last.state : '未知'}）`);
}

function encodeEntryPath(entryFile) {
  return String(entryFile || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

async function createSiteZip(version) {
  assertInside(config.sitesDir, version.rootPath);
  const tmpDir = path.join(config.dataDir, 'tmp');
  await ensureDir(tmpDir);
  const zipPath = path.join(tmpDir, `netlify-${crypto.randomUUID()}.zip`);

  // Netlify 要求根目录有 index.html；入口不是 index.html 时补一个跳转页
  const entryFile = String(version.entryFile || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const extraFiles = [];
  if (entryFile && entryFile.toLowerCase() !== 'index.html'
    && !fs.existsSync(path.join(version.rootPath, 'index.html'))) {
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
    extraFiles.push({ name: 'index.html', content: html });
  }

  const stream = fs.createWriteStream(zipPath);
  try {
    await writeZip(stream, [{ name: '', rootDir: version.rootPath }], undefined, extraFiles);
    const stat = await fsp.stat(zipPath);
    return { zipPath, sizeBytes: stat.size };
  } catch (error) {
    stream.destroy();
    await fsp.rm(zipPath, { force: true }).catch(() => {});
    throw error;
  }
}

function pruneJobs() {
  if (jobs.size <= JOB_RETENTION) return;
  const sorted = [...jobs.values()].sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  while (jobs.size > JOB_RETENTION) {
    const oldest = sorted.shift();
    if (!oldest) break;
    jobs.delete(oldest.id);
  }
}

function startDeployJob({ siteId, version }) {
  for (const existing of jobs.values()) {
    if (existing.siteId === siteId && existing.status === 'running') return existing;
  }
  const job = {
    id: crypto.randomUUID(),
    siteId,
    version,
    status: 'running',
    message: '正在打包站点',
    url: '',
    error: '',
    startedAt: nowIso()
  };
  jobs.set(job.id, job);
  pruneJobs();
  runDeployJob(job).catch(() => {});
  return job;
}

async function runDeployJob(job) {
  let zipPath = '';
  try {
    const version = getVersion(job.siteId, job.version);
    if (!version) throw new Error('版本不存在或已被清理');

    job.message = '正在打包站点';
    const packed = await createSiteZip(version);
    zipPath = packed.zipPath;

    let mapping = getMapping(job.siteId);
    if (!mapping) {
      const name = `${getSitePrefix()}-${job.siteId.slice(0, 8)}`;
      const site = await createSite(name);
      mapping = {
        netlifySiteId: site.id,
        netlifyName: site.name || name,
        url: site.ssl_url || site.url || '',
        adminUrl: site.admin_url || ''
      };
    }

    job.message = '正在上传到 Netlify';
    const deploy = await createDeploy(mapping.netlifySiteId, zipPath, packed.sizeBytes);
    job.message = 'Netlify 处理中';
    const done = await waitForDeploy(deploy.id, (current) => {
      job.message = `Netlify 处理中（${current.state}）`;
    });

    const url = done.ssl_url || done.deploy_url || mapping.url || '';
    saveMapping(job.siteId, {
      netlifySiteId: mapping.netlifySiteId,
      netlifyName: mapping.netlifyName,
      url,
      adminUrl: mapping.adminUrl,
      lastDeployId: done.id,
      lastState: done.state,
      lastDeployedAt: nowIso()
    });

    job.status = 'ready';
    job.url = url;
    job.message = '已发布到 Netlify';
  } catch (error) {
    job.status = 'error';
    job.error = error.message || '发布失败';
    job.message = job.error;
  } finally {
    if (zipPath) await fsp.rm(zipPath, { force: true }).catch(() => {});
  }
}

function getJob(jobId, siteId) {
  const job = jobs.get(String(jobId || ''));
  if (!job) return null;
  if (siteId && job.siteId !== siteId) return null;
  return job;
}

module.exports = {
  hasToken,
  getToken,
  getMapping,
  testConnection,
  startDeployJob,
  getJob
};

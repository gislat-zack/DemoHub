'use strict';

const crypto = require('crypto');
const settingsStore = require('../settingsStore');
const { decryptToken } = require('../tokenCipher');
const { getVersion } = require('../siteVersionStore');
const targets = require('../publishTargets');
const common = require('./common');
const jobs = require('./jobs');

const ID = 'netlify';
const LABEL = 'Netlify';
const ICON = 'netlify';
const API_BASE = 'https://api.netlify.com/api/v1';
const DEPLOY_TIMEOUT_MS = 180 * 1000;
const POLL_INTERVAL_MS = 3000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isConfigured() {
  return Boolean(settingsStore.get('netlify_token', ''));
}

function getToken() {
  const raw = settingsStore.get('netlify_token', '');
  return raw ? decryptToken(raw) : '';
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

  const { method = 'GET', headers = {}, body } = options;
  const response = await fetch(`${API_BASE}${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...headers },
    body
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

// 账号开启 SSO 时新站点默认受保护，尝试关闭，保证公网可直接访问
async function ensurePublicSite(netlifySiteId) {
  try {
    const site = await apiRequest(`/sites/${encodeURIComponent(netlifySiteId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sso_login: false })
    });
    return Boolean(site && site.sso_login === false);
  } catch (_error) {
    return false;
  }
}

function deployFilePath(entryPath) {
  return String(entryPath)
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

async function createDeploy(netlifySiteId, entries, hashBySha, onProgress) {
  const files = {};
  for (const entry of entries) files[entry.path] = entry.sha1;

  const deploy = await apiRequest(`/sites/${encodeURIComponent(netlifySiteId)}/deploys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files })
  });

  const required = Array.isArray(deploy.required) ? deploy.required : [];
  for (let i = 0; i < required.length; i += 1) {
    const entry = hashBySha.get(required[i]);
    if (!entry) continue;
    await apiRequest(`/deploys/${encodeURIComponent(deploy.id)}/files/${deployFilePath(entry.path)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(entry.buffer.length)
      },
      body: entry.buffer
    });
    if (onProgress) onProgress(i + 1, required.length);
  }
  return deploy;
}

async function waitForDeploy(deployId) {
  const deadline = Date.now() + DEPLOY_TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    const deploy = await apiRequest(`/deploys/${encodeURIComponent(deployId)}`);
    last = deploy;
    if (deploy.state === 'ready') return deploy;
    if (deploy.state === 'error') {
      throw new Error(deploy.error_message || 'Netlify 部署失败');
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`Netlify 部署超时（当前状态：${last ? last.state : '未知'}）`);
}

async function runDeploy(job) {
  try {
    const version = getVersion(job.siteId, job.version);
    if (!version) throw new Error('版本不存在或已被清理');

    job.message = '正在计算文件摘要';
    const entries = await common.buildEntries(version);
    const hashBySha = new Map();
    for (const entry of entries) {
      entry.buffer = await common.readEntry(entry);
      entry.sha1 = crypto.createHash('sha1').update(entry.buffer).digest('hex');
      if (!hashBySha.has(entry.sha1)) hashBySha.set(entry.sha1, entry);
    }

    let target = targets.getTarget(job.siteId, ID);
    if (!target) {
      job.message = '正在创建 Netlify 站点';
      const name = common.getSiteRemoteName('netlify_site_prefix', job.siteId);
      const site = await createSite(name);
      target = targets.saveTarget(job.siteId, ID, {
        remoteId: site.id,
        remoteName: site.name || name,
        url: site.ssl_url || site.url || '',
        adminUrl: site.admin_url || ''
      });
    }

    job.message = '正在检查站点访问权限';
    const isPublic = await ensurePublicSite(target.remoteId);
    if (!isPublic) job.warning = '站点仍受 Netlify SSO 保护，公网访问可能需要登录';

    job.message = '正在上传到 Netlify';
    const deploy = await createDeploy(target.remoteId, entries, hashBySha, (done, total) => {
      job.message = `正在上传文件（${done}/${total}）`;
    });
    job.message = 'Netlify 处理中';
    const done = await waitForDeploy(deploy.id);

    const url = done.ssl_url || done.deploy_url || target.url || '';
    targets.saveTarget(job.siteId, ID, {
      url,
      lastDeployId: done.id,
      lastState: done.state,
      lastDeployedAt: new Date().toISOString()
    });

    job.status = 'ready';
    job.url = url;
    job.message = job.warning ? `已发布到 Netlify（${job.warning}）` : '已发布到 Netlify';
  } catch (error) {
    job.status = 'error';
    job.error = error.message || '发布失败';
    job.message = job.error;
  }
}

function startDeployJob({ siteId, version }) {
  const { job, created } = jobs.createJob({ siteId, provider: ID, providerLabel: LABEL, version });
  if (created) runDeploy(job).catch(() => {});
  return job;
}

module.exports = {
  id: ID,
  label: LABEL,
  icon: ICON,
  isConfigured,
  testConnection,
  startDeployJob
};

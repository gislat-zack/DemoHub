'use strict';

const crypto = require('crypto');
const settingsStore = require('../settingsStore');
const { decryptToken } = require('../tokenCipher');
const { getVersion } = require('../siteVersionStore');
const targets = require('../publishTargets');
const common = require('./common');
const jobs = require('./jobs');

const ID = 'vercel';
const LABEL = 'Vercel';
const ICON = 'vercel';
const API_BASE = 'https://api.vercel.com';
const DEPLOY_TIMEOUT_MS = 180 * 1000;
const POLL_INTERVAL_MS = 3000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isConfigured() {
  return Boolean(settingsStore.get('vercel_token', ''));
}

function getToken() {
  const raw = settingsStore.get('vercel_token', '');
  return raw ? decryptToken(raw) : '';
}

function extractErrorMessage(data, status) {
  if (data) {
    if (data.error && typeof data.error.message === 'string' && data.error.message) return data.error.message;
    if (typeof data.message === 'string' && data.message) return data.message;
  }
  return `Vercel 请求失败（HTTP ${status}）`;
}

async function apiRequest(pathname, options = {}) {
  const token = getToken();
  if (!token) throw new Error('未配置 Vercel Token，请先在系统设置中填写');

  const { method = 'GET', json, headers = {} } = options;
  const response = await fetch(`${API_BASE}${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers
    },
    body: json === undefined ? undefined : JSON.stringify(json)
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
  const user = await apiRequest('/v2/user');
  return { ok: true, username: user && user.username ? user.username : '' };
}

async function ensureProject(name) {
  try {
    return await apiRequest(`/v9/projects/${encodeURIComponent(name)}`);
  } catch (error) {
    if (error.status !== 404) throw error;
    return apiRequest('/v10/projects', {
      method: 'POST',
      json: { name }
    });
  }
}

// 关闭部署保护，避免公网访问需要登录
async function ensurePublicProject(projectId, name) {
  const key = projectId || name;
  if (!key) return false;
  try {
    await apiRequest(`/v9/projects/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      json: { ssoProtection: null, passwordProtection: null }
    });
    return true;
  } catch (_error) {
    return false;
  }
}

async function waitForDeploy(deploymentId, job) {
  const deadline = Date.now() + DEPLOY_TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    const deployment = await apiRequest(`/v13/deployments/${encodeURIComponent(deploymentId)}`);
    last = deployment;
    if (deployment.readyState === 'READY') return deployment;
    if (deployment.readyState === 'ERROR' || deployment.readyState === 'CANCELED') {
      throw new Error(deployment.errorMessage || `Vercel 部署失败（${deployment.readyState}）`);
    }
    job.message = `Vercel 处理中（${deployment.readyState || 'BUILDING'}）`;
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`Vercel 部署超时（当前状态：${last ? last.readyState : '未知'}）`);
}

async function uploadFile(buffer, sha) {
  const token = getToken();
  const response = await fetch(`${API_BASE}/v2/files`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(buffer.length),
      'x-vercel-digest': sha
    },
    body: buffer
  });

  // 409 表示同摘要文件已存在，可直接引用
  if (response.ok || response.status === 409) return;

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_error) {
      data = null;
    }
  }
  const error = new Error(extractErrorMessage(data, response.status));
  error.status = response.status;
  throw error;
}

async function runDeploy(job) {
  try {
    const version = getVersion(job.siteId, job.version);
    if (!version) throw new Error('版本不存在或已被清理');

    job.message = '正在读取站点文件';
    const entries = await common.buildEntries(version);
    const files = [];
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const buffer = await common.readEntry(entry);
      const sha = crypto.createHash('sha1').update(buffer).digest('hex');
      await uploadFile(buffer, sha);
      files.push({ file: common.relativePath(entry.path), sha, size: buffer.length });
      job.message = `正在上传文件（${i + 1}/${entries.length}）`;
    }

    const remoteName = common.getSiteRemoteName('vercel_project_prefix', job.siteId);
    job.message = '正在准备 Vercel 项目';
    const project = await ensureProject(remoteName);
    const projectName = project.name || remoteName;

    job.message = '正在检查项目访问权限';
    const isPublic = await ensurePublicProject(project.id, projectName);
    if (!isPublic) job.warning = '项目可能仍开启部署保护，公网访问可能需要登录';

    job.message = '正在创建 Vercel 部署';
    const deployment = await apiRequest('/v13/deployments', {
      method: 'POST',
      json: {
        name: projectName,
        project: project.id || projectName,
        target: 'production',
        projectSettings: { framework: null },
        files
      }
    });

    job.message = 'Vercel 处理中';
    const done = await waitForDeploy(deployment.id, job);

    const alias = Array.isArray(done.alias) && done.alias.length ? done.alias[0] : '';
    const url = alias ? `https://${alias}` : `https://${projectName}.vercel.app`;
    targets.saveTarget(job.siteId, ID, {
      remoteId: project.id || projectName,
      remoteName: projectName,
      url,
      adminUrl: 'https://vercel.com/dashboard',
      lastDeployId: done.id || deployment.id,
      lastState: done.readyState || 'READY',
      lastDeployedAt: new Date().toISOString()
    });

    job.status = 'ready';
    job.url = url;
    job.message = job.warning ? `已发布到 Vercel（${job.warning}）` : '已发布到 Vercel';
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

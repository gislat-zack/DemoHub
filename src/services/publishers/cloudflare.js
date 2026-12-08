'use strict';

const path = require('path');
const { createHash } = require('blake3-wasm');
const settingsStore = require('../settingsStore');
const { decryptToken } = require('../tokenCipher');
const { getVersion } = require('../siteVersionStore');
const targets = require('../publishTargets');
const common = require('./common');
const jobs = require('./jobs');

const ID = 'cloudflare';
const LABEL = 'Cloudflare Pages';
const ICON = 'cloudflare';
const API_BASE = 'https://api.cloudflare.com/client/v4';
const DEPLOY_TIMEOUT_MS = 180 * 1000;
const POLL_INTERVAL_MS = 3000;
const MAX_BUCKET_BYTES = 30 * 1024 * 1024;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getAccountId() {
  return String(settingsStore.get('cloudflare_account_id', '') || '').trim();
}

function isConfigured() {
  return Boolean(getAccountId() && settingsStore.get('cloudflare_api_token', ''));
}

function getToken() {
  const raw = settingsStore.get('cloudflare_api_token', '');
  return raw ? decryptToken(raw) : '';
}

function extractErrorMessage(data, status) {
  if (data && Array.isArray(data.errors) && data.errors.length) {
    const first = data.errors[0];
    if (first && first.message) return first.message;
  }
  if (data && typeof data.message === 'string' && data.message) return data.message;
  return `Cloudflare 请求失败（HTTP ${status}）`;
}

async function cfRequest(pathname, options = {}) {
  const { method = 'GET', json, form, jwt } = options;
  const token = jwt || getToken();
  if (!token) throw new Error('未配置 Cloudflare API Token，请先在系统设置中填写');

  const headers = { Authorization: `Bearer ${token}` };
  let body;
  if (form) {
    body = form;
  } else if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }

  const response = await fetch(`${API_BASE}${pathname}`, { method, headers, body });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_error) {
      data = null;
    }
  }

  if (!response.ok || (data && data.success === false)) {
    const error = new Error(extractErrorMessage(data, response.status));
    error.status = response.status;
    throw error;
  }
  return data ? data.result : null;
}

function accountPath(accountId) {
  return `/accounts/${encodeURIComponent(accountId)}`;
}

function projectPath(accountId, projectName) {
  return `${accountPath(accountId)}/pages/projects/${encodeURIComponent(projectName)}`;
}

async function testConnection() {
  const accountId = getAccountId();
  if (!accountId) throw new Error('请先填写 Cloudflare Account ID');
  const projects = await cfRequest(`${accountPath(accountId)}/pages/projects?per_page=1`);
  return { ok: true, count: Array.isArray(projects) ? projects.length : 0 };
}

async function ensureProject(accountId, name) {
  try {
    return await cfRequest(projectPath(accountId, name));
  } catch (error) {
    if (error.status !== 404) throw error;
    return cfRequest(`${accountPath(accountId)}/pages/projects`, {
      method: 'POST',
      json: { name, production_branch: 'main' }
    });
  }
}

function chunkAssets(assets) {
  const chunks = [];
  let current = [];
  let bytes = 0;
  for (const asset of assets) {
    const size = asset.value.length;
    if (current.length && bytes + size > MAX_BUCKET_BYTES) {
      chunks.push(current);
      current = [];
      bytes = 0;
    }
    current.push(asset);
    bytes += size;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

async function uploadAssets(accountId, projectName, assets, job) {
  if (!assets.length) return;
  const token = await cfRequest(`${projectPath(accountId, projectName)}/upload-token`);
  const jwt = token && token.jwt;
  if (!jwt) throw new Error('无法获取 Cloudflare 上传凭证');

  const chunks = chunkAssets(assets);
  for (let i = 0; i < chunks.length; i += 1) {
    job.message = `正在上传文件（${i + 1}/${chunks.length}）`;
    await cfRequest('/pages/assets/upload', { method: 'POST', jwt, json: chunks[i] });
  }

  await cfRequest('/pages/assets/upsert-hashes', {
    method: 'POST',
    jwt,
    json: { hashes: assets.map((asset) => asset.key) }
  });
}

async function waitForDeploy(accountId, projectName, deploymentId, job) {
  const deadline = Date.now() + DEPLOY_TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    const deployment = await cfRequest(
      `${projectPath(accountId, projectName)}/deployments/${encodeURIComponent(deploymentId)}`
    );
    last = deployment;
    const stage = deployment && deployment.latest_stage;
    const status = stage ? stage.status : '';
    if (status === 'success') return deployment;
    if (status === 'failure' || status === 'canceled') {
      throw new Error(`Cloudflare Pages 部署失败（${status}）`);
    }
    job.message = `Cloudflare 处理中（${status || 'queued'}）`;
    await sleep(POLL_INTERVAL_MS);
  }
  const status = last && last.latest_stage ? last.latest_stage.status : '未知';
  throw new Error(`Cloudflare 部署超时（当前状态：${status}）`);
}

async function runDeploy(job) {
  try {
    const version = getVersion(job.siteId, job.version);
    if (!version) throw new Error('版本不存在或已被清理');

    const accountId = getAccountId();
    if (!accountId) throw new Error('未配置 Cloudflare Account ID');

    job.message = '正在读取站点文件';
    const entries = await common.buildEntries(version);
    const manifest = {};
    const assets = [];
    const seen = new Set();
    for (const entry of entries) {
      const buffer = await common.readEntry(entry);
      const filePath = common.relativePath(entry.path);
      // Cloudflare 资产键：blake3(base64内容 + 扩展名) 取前 32 位十六进制
      const extension = path.extname(filePath).slice(1);
      const hash = createHash()
        .update(buffer.toString('base64') + extension)
        .digest('hex')
        .slice(0, 32);
      manifest[`/${filePath}`] = hash;
      if (!seen.has(hash)) {
        seen.add(hash);
        assets.push({
          key: hash,
          value: buffer.toString('base64'),
          metadata: { contentType: common.contentTypeFor(filePath) },
          base64: true
        });
      }
    }

    const projectName = common.getSiteRemoteName('cloudflare_project_prefix', job.siteId);
    job.message = '正在准备 Cloudflare Pages 项目';
    const project = await ensureProject(accountId, projectName);

    await uploadAssets(accountId, projectName, assets, job);

    job.message = '正在创建部署';
    const form = new FormData();
    form.append('manifest', JSON.stringify(manifest));
    form.append('branch', 'main');
    form.append('commit_message', `DemoHub 发布 v${job.version}`);
    const deployment = await cfRequest(`${projectPath(accountId, projectName)}/deployments`, {
      method: 'POST',
      form
    });

    job.message = 'Cloudflare 处理中';
    const done = await waitForDeploy(accountId, projectName, deployment.id, job);

    const subdomain = (project && project.subdomain) || `${projectName}.pages.dev`;
    const url = subdomain.startsWith('http') ? subdomain : `https://${subdomain}`;
    targets.saveTarget(job.siteId, ID, {
      remoteId: (project && project.id) || projectName,
      remoteName: projectName,
      url,
      adminUrl: `https://dash.cloudflare.com/${accountId}/pages/view/${projectName}`,
      lastDeployId: done.id || deployment.id,
      lastState: done.latest_stage ? done.latest_stage.status : 'success',
      lastDeployedAt: new Date().toISOString()
    });

    job.status = 'ready';
    job.url = url;
    job.message = '已发布到 Cloudflare Pages';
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

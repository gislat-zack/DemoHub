'use strict';

const settingsStore = require('../settingsStore');
const { decryptToken } = require('../tokenCipher');
const { getVersion } = require('../siteVersionStore');
const targets = require('../publishTargets');
const common = require('./common');
const jobs = require('./jobs');

const ID = 'github';
const LABEL = 'GitHub Pages';
const ICON = 'github';
const API_BASE = 'https://api.github.com';
const DEPLOY_TIMEOUT_MS = 240 * 1000;
const POLL_INTERVAL_MS = 4000;
const BRANCH = 'main';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isConfigured() {
  return Boolean(settingsStore.get('github_token', ''));
}

function getToken() {
  const raw = settingsStore.get('github_token', '');
  return raw ? decryptToken(raw) : '';
}

function extractErrorMessage(data, status) {
  if (data && typeof data.message === 'string' && data.message) return data.message;
  return `GitHub 请求失败（HTTP ${status}）`;
}

async function ghRequest(pathname, options = {}) {
  const token = getToken();
  if (!token) throw new Error('未配置 GitHub Token，请先在系统设置中填写');

  const { method = 'GET', json } = options;
  const response = await fetch(`${API_BASE}${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'DemoHub',
      ...(json === undefined ? {} : { 'Content-Type': 'application/json' })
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

async function getLogin() {
  const user = await ghRequest('/user');
  return user.login;
}

async function getOwner() {
  const configured = String(settingsStore.get('github_owner', '') || '').trim();
  return configured || getLogin();
}

async function testConnection() {
  const login = await getLogin();
  return { ok: true, login };
}

async function ensureRepo(owner, name, login) {
  try {
    return await ghRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
  } catch (error) {
    if (error.status !== 404) throw error;
  }

  const payload = {
    name,
    private: false,
    auto_init: false,
    has_issues: false,
    has_wiki: false,
    has_projects: false,
    description: 'DemoHub published site'
  };
  const pathname = owner.toLowerCase() === String(login).toLowerCase()
    ? '/user/repos'
    : `/orgs/${encodeURIComponent(owner)}/repos`;
  return ghRequest(pathname, { method: 'POST', json: payload });
}

async function commitFiles(owner, repo, entries, job) {
  let parentSha = null;
  try {
    const ref = await ghRequest(`/repos/${owner}/${repo}/git/ref/heads/${BRANCH}`);
    parentSha = ref.object.sha;
  } catch (error) {
    if (error.status !== 404) throw error;
  }

  const tree = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const buffer = await common.readEntry(entry);
    const blob = await ghRequest(`/repos/${owner}/${repo}/git/blobs`, {
      method: 'POST',
      json: { content: buffer.toString('base64'), encoding: 'base64' }
    });
    tree.push({
      path: common.relativePath(entry.path),
      mode: '100644',
      type: 'blob',
      sha: blob.sha
    });
    job.message = `正在上传文件（${i + 1}/${entries.length}）`;
  }

  const treeResult = await ghRequest(`/repos/${owner}/${repo}/git/trees`, {
    method: 'POST',
    json: { tree }
  });

  const commit = await ghRequest(`/repos/${owner}/${repo}/git/commits`, {
    method: 'POST',
    json: {
      message: 'DemoHub 发布',
      tree: treeResult.sha,
      parents: parentSha ? [parentSha] : []
    }
  });

  if (parentSha) {
    await ghRequest(`/repos/${owner}/${repo}/git/refs/heads/${BRANCH}`, {
      method: 'PATCH',
      json: { sha: commit.sha, force: true }
    });
  } else {
    await ghRequest(`/repos/${owner}/${repo}/git/refs`, {
      method: 'POST',
      json: { ref: `refs/heads/${BRANCH}`, sha: commit.sha }
    });
  }
}

async function ensurePages(owner, repo) {
  let pages = null;
  try {
    pages = await ghRequest(`/repos/${owner}/${repo}/pages`);
  } catch (error) {
    if (error.status !== 404) throw error;
  }

  const payload = { source: { branch: BRANCH, path: '/' } };
  if (!pages) {
    return ghRequest(`/repos/${owner}/${repo}/pages`, { method: 'POST', json: payload });
  }

  try {
    await ghRequest(`/repos/${owner}/${repo}/pages`, { method: 'PUT', json: payload });
  } catch (_error) {
    // Pages 已启用且源配置一致时可能返回错误，忽略，后续构建状态会反映真实情况
  }
  return pages;
}

async function waitForBuild(owner, repo, job) {
  const deadline = Date.now() + DEPLOY_TIMEOUT_MS;
  const startedAt = Date.now();
  let last = null;
  while (Date.now() < deadline) {
    try {
      const build = await ghRequest(`/repos/${owner}/${repo}/pages/builds/latest`);
      last = build;
      const buildTime = Date.parse(build.updated_at || build.created_at || '') || 0;
      // 避免把上一次部署的 built 状态误判为本次构建完成
      if (build.status === 'built' && buildTime >= startedAt - 5000) return build;
      if (build.status === 'errored') {
        throw new Error(build.error && build.error.message ? build.error.message : 'GitHub Pages 构建失败');
      }
      job.message = `GitHub Pages 构建中（${build.status || 'queued'}）`;
    } catch (error) {
      if (error.status === 404) {
        job.message = 'GitHub Pages 构建中（等待队列）';
      } else {
        throw error;
      }
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`GitHub Pages 构建超时（当前状态：${last ? last.status : '未知'}）`);
}

async function runDeploy(job) {
  try {
    const version = getVersion(job.siteId, job.version);
    if (!version) throw new Error('版本不存在或已被清理');

    job.message = '正在读取站点文件';
    const entries = await common.buildEntries(version);

    job.message = '正在准备 GitHub 仓库';
    const login = await getLogin();
    const owner = await getOwner();
    const repo = common.getSiteRemoteName('github_repo_prefix', job.siteId);
    await ensureRepo(owner, repo, login);

    job.message = '正在提交站点文件';
    await commitFiles(owner, repo, entries, job);

    job.message = '正在启用 GitHub Pages';
    const pages = await ensurePages(owner, repo);

    job.message = 'GitHub Pages 构建中';
    const build = await waitForBuild(owner, repo, job);

    const url = pages && pages.html_url
      ? pages.html_url.replace(/\/?$/, '/')
      : `https://${owner.toLowerCase()}.github.io/${repo}/`;
    targets.saveTarget(job.siteId, ID, {
      remoteId: `${owner}/${repo}`,
      remoteName: repo,
      url,
      adminUrl: `https://github.com/${owner}/${repo}`,
      lastDeployId: String(build.id || ''),
      lastState: build.status || 'built',
      lastDeployedAt: new Date().toISOString()
    });

    job.status = 'ready';
    job.url = url;
    job.message = '已发布到 GitHub Pages';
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

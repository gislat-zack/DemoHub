'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const config = require('../config');
const settingsStore = require('./settingsStore');
const { decryptToken } = require('./tokenCipher');
const { extractZip } = require('./zipExtractor');
const { ensureDir, removeDir } = require('./fileUtils');

const DEFAULT_REPO = 'gislat-zack/DemoHub';
const STATE_FILE = path.join(config.dataDir, 'update-state.json');
const VERSION_MARKER = path.join(config.projectRoot, '.demohub-version');
const CODE_TARGETS = [
  'src',
  'scripts',
  'test',
  'openapi.json',
  'package.json',
  'package-lock.json',
  'README.md',
  '.trae'
];
const EXTRACT_LIMITS = {
  maxEntries: 5000,
  maxExtractedBytes: 300 * 1024 * 1024,
  maxSingleFileBytes: 50 * 1024 * 1024,
  maxPathLength: 240,
  maxDirectoryDepth: 20
};
const DOWNLOAD_LIMIT = 200 * 1024 * 1024;
const RESTART_EXIT_CODE = 75;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

let applyJob = null;
let timer = null;

function nowIso() {
  return new Date().toISOString();
}

function defaultState() {
  return {
    currentCommit: '',
    currentKnown: false,
    latestCommit: '',
    checkedAt: null,
    available: false,
    lastResult: '',
    lastError: '',
    backupDir: ''
  };
}

function readState() {
  try {
    return { ...defaultState(), ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) };
  } catch (_error) {
    return defaultState();
  }
}

function writeState(patch) {
  const next = { ...readState(), ...patch };
  fs.mkdirSync(config.dataDir, { recursive: true });
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, STATE_FILE);
  return next;
}

function getSettings() {
  const repo = (settingsStore.get('update_repo', DEFAULT_REPO) || '').trim() || DEFAULT_REPO;
  const branch = (settingsStore.get('update_branch', 'main') || '').trim() || 'main';
  const rawToken = settingsStore.get('update_token', '');
  return {
    enabled: settingsStore.get('update_enabled', '0') === '1',
    repo,
    branch,
    token: rawToken ? decryptToken(rawToken) : ''
  };
}

function validateRepo(repo) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error('仓库格式应为 owner/repo');
  }
  return repo;
}

function getPublicSettings() {
  const settings = getSettings();
  return {
    enabled: settings.enabled,
    repo: settings.repo,
    branch: settings.branch,
    hasGit: Boolean(resolveGitDir()),
    markerFile: VERSION_MARKER,
    // 是否存在任何可用的本地版本来源（标记文件 / 更新记录 / git HEAD / 环境变量）
    localKnown: getLocalCommits().length > 0,
    state: readState()
  };
}

function githubHeaders() {
  const { token } = getSettings();
  const headers = {
    'User-Agent': 'DemoHub',
    Accept: 'application/vnd.github+json'
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: githubHeaders() });
  if (!response.ok) {
    let detail = '';
    try {
      const data = await response.json();
      detail = data && data.message ? data.message : '';
    } catch (_error) {
      detail = '';
    }
    throw new Error(`GitHub 请求失败（HTTP ${response.status}）${detail ? `：${detail}` : ''}`);
  }
  return response.json();
}

function readTextSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8').trim();
  } catch (_error) {
    return '';
  }
}

function resolveGitDir() {
  const dotGit = path.join(config.projectRoot, '.git');
  let stat;
  try {
    stat = fs.statSync(dotGit);
  } catch (_error) {
    return '';
  }
  if (stat.isDirectory()) return dotGit;
  // git worktree / 子模块：.git 是文件，内容形如 gitdir: /path/to/repo/.git/worktrees/xxx
  const content = readTextSafe(dotGit);
  const match = /^gitdir:\s*(.+)$/i.exec(content);
  if (!match) return '';
  return path.resolve(config.projectRoot, match[1].trim());
}

// 读取部署目录的 git HEAD，用于识别当前部署的真实版本
function readGitHead() {
  const gitDir = resolveGitDir();
  if (!gitDir) return '';

  const head = readTextSafe(path.join(gitDir, 'HEAD'));
  if (!head) return '';
  if (!head.startsWith('ref:')) return /^[0-9a-f]{40}$/i.test(head) ? head : '';

  const ref = head.slice(4).trim();
  const refFile = path.join(gitDir, ref);
  const refValue = readTextSafe(refFile);
  if (/^[0-9a-f]{40}$/i.test(refValue)) return refValue;

  const packed = readTextSafe(path.join(gitDir, 'packed-refs'));
  for (const line of packed.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length === 2 && parts[1] === ref && /^[0-9a-f]{40}$/i.test(parts[0])) {
      return parts[0];
    }
  }
  return '';
}

// 汇总本地已知的版本来源：站内更新标记 > 更新状态记录 > git HEAD > 环境变量
function getLocalCommits() {
  const candidates = [
    readTextSafe(VERSION_MARKER),
    readState().currentCommit,
    readGitHead(),
    String(process.env.DEMOHUB_COMMIT || '').trim()
  ];
  const result = [];
  for (const item of candidates) {
    const value = String(item || '').trim().toLowerCase();
    if (/^[0-9a-f]{40}$/.test(value) && !result.includes(value)) result.push(value);
  }
  return result;
}

async function getLatestCommit() {
  const { repo, branch } = getSettings();
  validateRepo(repo);
  const data = await fetchJson(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}`);
  if (!data || !data.sha) throw new Error('无法读取最新提交');
  return data.sha;
}

async function checkForUpdate() {
  const latest = await getLatestCommit();
  const latestKey = String(latest).toLowerCase();
  const locals = getLocalCommits();
  // 任一本地已知版本与最新提交一致，即认为已是最新
  const current = locals.includes(latestKey) ? latestKey : (locals[0] || '');

  return writeState({
    currentCommit: current,
    currentKnown: locals.length > 0,
    latestCommit: latest,
    checkedAt: nowIso(),
    available: locals.length > 0 && !locals.includes(latestKey),
    lastError: ''
  });
}

function writeVersionMarker(commit) {
  try {
    fs.mkdirSync(path.dirname(VERSION_MARKER), { recursive: true });
    fs.writeFileSync(VERSION_MARKER, `${commit}\n`);
    return true;
  } catch (_error) {
    return false;
  }
}

// 没有 .git 的部署：把当前版本落到版本标记文件，后续检查更新即可识别
async function markCurrentVersion(commit) {
  const input = String(commit || '').trim().toLowerCase();
  const current = readState();
  const knownLatest = /^[0-9a-f]{40}$/.test(String(current.latestCommit || '').trim().toLowerCase())
    ? String(current.latestCommit).trim().toLowerCase()
    : '';
  let target = '';

  if (input) {
    if (!/^[0-9a-f]{40}$/.test(input)) {
      throw new Error('提交哈希需为 40 位十六进制字符');
    }
    target = input;
  } else {
    target = knownLatest || String(await getLatestCommit()).toLowerCase();
  }

  if (!writeVersionMarker(target)) {
    throw new Error(`无法写入版本标记文件：${VERSION_MARKER}`);
  }

  const latest = knownLatest || target;
  return writeState({
    currentCommit: target,
    currentKnown: true,
    latestCommit: latest,
    checkedAt: nowIso(),
    available: latest !== target,
    lastResult: 'mark',
    lastError: ''
  });
}

async function downloadArchive(destPath) {
  const { repo, branch } = getSettings();
  validateRepo(repo);

  let response = await fetch(
    `https://api.github.com/repos/${repo}/zipball/${encodeURIComponent(branch)}`,
    { headers: githubHeaders(), redirect: 'manual' }
  );

  // 跟随重定向到 codeload，手动携带认证头，兼容私有仓库
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location');
    if (response.body) await response.body.cancel().catch(() => {});
    if (!location) throw new Error('下载更新包失败：重定向地址缺失');
    response = await fetch(location, { headers: githubHeaders(), redirect: 'follow' });
  }

  if (!response.ok) {
    throw new Error(`下载更新包失败（HTTP ${response.status}）`);
  }
  const length = Number(response.headers.get('content-length') || 0);
  if (length > DOWNLOAD_LIMIT) {
    throw new Error('更新包超过 200MB，已中止');
  }
  if (!response.body) throw new Error('更新包内容为空');

  await ensureDir(path.dirname(destPath));
  let written = 0;
  const counter = new Transform({
    transform(chunk, _encoding, callback) {
      written += chunk.length;
      if (written > DOWNLOAD_LIMIT) {
        callback(new Error('更新包超过 200MB，已中止'));
        return;
      }
      callback(null, chunk);
    }
  });

  await pipeline(Readable.fromWeb(response.body), counter, fs.createWriteStream(destPath));
  return written;
}

async function findSourceRoot(extractDir) {
  const entries = await fsp.readdir(extractDir, { withFileTypes: true });
  const dirs = entries.filter((entry) => entry.isDirectory());
  if (entries.some((entry) => entry.isFile() && entry.name === 'package.json')) {
    return extractDir;
  }
  if (dirs.length === 1) {
    return path.join(extractDir, dirs[0].name);
  }
  throw new Error('更新包结构异常：找不到代码根目录');
}

async function readFileSafe(filePath) {
  try {
    return await fsp.readFile(filePath, 'utf8');
  } catch (_error) {
    return '';
  }
}

async function backupTargets(backupDir) {
  await ensureDir(backupDir);
  for (const target of CODE_TARGETS) {
    const source = path.join(config.projectRoot, target);
    try {
      await fsp.access(source);
    } catch (_error) {
      continue;
    }
    await fsp.cp(source, path.join(backupDir, target), { recursive: true });
  }
}

async function replaceTargets(sourceRoot) {
  for (const target of CODE_TARGETS) {
    const dest = path.join(config.projectRoot, target);
    await fsp.rm(dest, { recursive: true, force: true });
    const source = path.join(sourceRoot, target);
    try {
      await fsp.access(source);
    } catch (_error) {
      continue;
    }
    await fsp.cp(source, dest, { recursive: true });
  }
}

async function restoreTargets(backupDir) {
  for (const target of CODE_TARGETS) {
    const dest = path.join(config.projectRoot, target);
    await fsp.rm(dest, { recursive: true, force: true });
    const source = path.join(backupDir, target);
    try {
      await fsp.access(source);
    } catch (_error) {
      continue;
    }
    await fsp.cp(source, dest, { recursive: true });
  }
}

function runNpmCi() {
  return new Promise((resolve, reject) => {
    const isWindows = process.platform === 'win32';
    const child = spawn(isWindows ? 'npm.cmd' : 'npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], {
      cwd: config.projectRoot,
      env: process.env,
      stdio: 'inherit',
      shell: isWindows
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`npm ci 失败（退出码 ${code}）`));
    });
  });
}

function startApplyJob() {
  if (applyJob && applyJob.status === 'running') return applyJob;
  const job = {
    id: crypto.randomUUID(),
    status: 'running',
    message: '准备更新',
    error: '',
    startedAt: nowIso()
  };
  applyJob = job;
  runApplyJob(job).catch(() => {});
  return job;
}

function getApplyJob(jobId) {
  if (!jobId || !applyJob || applyJob.id !== jobId) return null;
  return applyJob;
}

async function runApplyJob(job) {
  const tmpDir = path.join(config.dataDir, 'update-tmp', job.id);
  const backupDir = path.join(
    config.dataDir,
    'backups',
    nowIso().replace(/[:.]/g, '-')
  );
  let backedUp = false;

  try {
    const latest = await getLatestCommit();

    job.message = '下载更新包';
    await ensureDir(tmpDir);
    const zipPath = path.join(tmpDir, 'repo.zip');
    await downloadArchive(zipPath);

    job.message = '解压更新包';
    const extractDir = path.join(tmpDir, 'extract');
    await extractZip(zipPath, extractDir, EXTRACT_LIMITS, { requireHtml: false });
    const sourceRoot = await findSourceRoot(extractDir);

    job.message = '备份当前代码';
    await backupTargets(backupDir);
    backedUp = true;

    const oldLock = (await readFileSafe(path.join(config.projectRoot, 'package-lock.json'))).replace(/\r\n/g, '\n');
    const newLock = (await readFileSafe(path.join(sourceRoot, 'package-lock.json'))).replace(/\r\n/g, '\n');

    job.message = '替换代码';
    await replaceTargets(sourceRoot);

    if (oldLock !== newLock) {
      job.message = '安装依赖';
      await runNpmCi();
    }

    // 记录已应用的版本，供后续检查更新时识别当前版本
    writeVersionMarker(latest);

    writeState({
      currentCommit: latest,
      currentKnown: true,
      latestCommit: latest,
      checkedAt: nowIso(),
      available: false,
      lastResult: 'ok',
      lastError: '',
      backupDir
    });

    job.status = 'ready';
    job.message = '更新完成';
    if (process.env.DEMOHUB_SUPERVISED === '1') {
      job.message = '更新完成，正在重启服务';
      setTimeout(() => process.exit(RESTART_EXIT_CODE), 1200);
    } else {
      job.message = '更新完成，请手动重启服务';
    }
  } catch (error) {
    job.status = 'error';
    job.error = error.message || '更新失败';
    writeState({ lastResult: 'error', lastError: job.error, backupDir });
    if (backedUp) {
      try {
        await restoreTargets(backupDir);
        job.message = `${job.error}（代码已回滚）`;
      } catch (_restoreError) {
        job.message = `${job.error}（回滚失败，请检查 ${backupDir}）`;
      }
    } else {
      job.message = job.error;
    }
  } finally {
    await removeDir(tmpDir).catch(() => {});
  }
}

function startAutoCheck() {
  if (timer) return;
  const run = () => {
    if (!getSettings().enabled) return;
    checkForUpdate().catch((error) => {
      writeState({ lastError: error.message || '检查更新失败' });
    });
  };
  setTimeout(run, 30 * 1000).unref();
  timer = setInterval(run, CHECK_INTERVAL_MS);
  if (timer.unref) timer.unref();
}

module.exports = {
  DEFAULT_REPO,
  startAutoCheck,
  checkForUpdate,
  markCurrentVersion,
  startApplyJob,
  getApplyJob,
  getPublicSettings
};

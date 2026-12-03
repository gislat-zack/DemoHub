'use strict';

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

const projectRoot = path.resolve(__dirname, '..');
const MIN_NODE = { major: 22, minor: 13 };

function checkNodeVersion() {
  const [major, minor] = process.versions.node.replace(/^v/, '').split('.').map(Number);
  const ok = major > MIN_NODE.major || (major === MIN_NODE.major && minor >= MIN_NODE.minor);
  if (ok) return;
  console.error(`[DemoHub] 需要 Node.js >= ${MIN_NODE.major}.${MIN_NODE.minor}，当前为 ${process.versions.node}。`);
  console.error('[DemoHub] 请升级 Node.js，或使用运行包中自带的 Node.js 启动。');
  process.exit(1);
}

function hasDependencies() {
  try {
    require.resolve('express', { paths: [projectRoot] });
    return true;
  } catch (_err) {
    return false;
  }
}

function installDependencies() {
  if (process.env.DEMOHUB_SKIP_INSTALL === '1') return false;
  console.log('[DemoHub] 未检测到依赖，正在执行 npm ci --omit=dev ...');
  const result = spawnSync('npm ci --omit=dev', {
    cwd: projectRoot,
    stdio: 'inherit',
    shell: true
  });
  if (result.error) {
    console.error('[DemoHub] 依赖安装失败：', result.error.message);
    return false;
  }
  return result.status === 0;
}

function applyDefaults() {
  if (!process.env.HOST) process.env.HOST = '0.0.0.0';
  if (!process.env.PORT) process.env.PORT = '3000';
  if (!process.env.STATIC_HTML_HOST_PROJECT_ROOT) {
    process.env.STATIC_HTML_HOST_PROJECT_ROOT = projectRoot;
  }
  if (!process.env.STATIC_HTML_HOST_DATA_DIR) {
    process.env.STATIC_HTML_HOST_DATA_DIR = path.join(projectRoot, 'data');
  }
}

checkNodeVersion();
applyDefaults();

if (!hasDependencies() && !installDependencies()) {
  console.error('[DemoHub] 依赖缺失，请在项目目录执行：npm ci --omit=dev');
  process.exit(1);
}

const dataDir = process.env.STATIC_HTML_HOST_DATA_DIR;
try {
  fs.mkdirSync(dataDir, { recursive: true });
} catch (error) {
  console.error(`[DemoHub] 无法创建数据目录 ${dataDir}：`, error.message);
  process.exit(1);
}

console.log(`[DemoHub] 数据目录：${dataDir}`);
console.log(`[DemoHub] 监听地址：http://${process.env.HOST}:${process.env.PORT}/admin`);
console.log(`[DemoHub] 站点端口：${process.env.SITES_PORT || (Number(process.env.PORT) + 1)}（可用 SITES_PORT 覆盖）`);

require('../src/server');

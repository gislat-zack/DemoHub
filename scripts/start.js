'use strict';

const path = require('path');
const fs = require('fs');
const { spawn, spawnSync } = require('child_process');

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

// 守护子进程：更新服务以退出码 75 请求重启，父进程负责重新拉起新代码
const RESTART_EXIT_CODE = 75;
const serverEntry = path.join(projectRoot, 'src', 'server.js');
process.env.DEMOHUB_SUPERVISED = '1';

let child = null;
let shuttingDown = false;

function startChild() {
  child = spawn(process.execPath, [serverEntry], {
    cwd: projectRoot,
    env: process.env,
    stdio: 'inherit'
  });

  child.on('error', (error) => {
    console.error('[DemoHub] 启动子进程失败：', error.message);
    process.exit(1);
  });

  child.on('exit', (code, signal) => {
    child = null;
    if (shuttingDown) {
      process.exit(code === null ? 0 : code);
      return;
    }
    if (code === RESTART_EXIT_CODE) {
      console.log('[DemoHub] 收到更新重启信号，正在重新启动...');
      startChild();
      return;
    }
    process.exit(code === null ? (signal ? 1 : 0) : code);
  });
}

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (child) child.kill(signal);
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startChild();

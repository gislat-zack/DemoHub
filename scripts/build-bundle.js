'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const bundleName = 'DemoHub-win-x64';
const bundleDir = path.join(root, 'dist', bundleName);

function assertNodeVersion() {
  const [major, minor] = process.versions.node.replace(/^v/, '').split('.').map(Number);
  const ok = major > 22 || (major === 22 && minor >= 13);
  if (!ok) {
    throw new Error(`需要 Node.js >= 22.13 进行打包，当前为 ${process.versions.node}`);
  }
}

function resolveNodeBinary() {
  const explicit = process.env.DEMOHUB_BUNDLE_NODE;
  if (explicit) {
    const target = path.resolve(explicit);
    if (!fs.existsSync(target)) throw new Error(`找不到指定的 Node 可执行文件：${target}`);
    return target;
  }
  if (process.platform !== 'win32') {
    throw new Error('当前系统不是 Windows，请用 DEMOHUB_BUNDLE_NODE 指定 Windows 版 node.exe 再打包');
  }
  return process.execPath;
}

function copyIfExists(name) {
  const src = path.join(root, name);
  if (!fs.existsSync(src)) return;
  fs.cpSync(src, path.join(bundleDir, name), { recursive: true });
}

function writeStartBatch() {
  const lines = [
    '@echo off',
    'setlocal',
    'cd /d "%~dp0"',
    'if not defined HOST set "HOST=0.0.0.0"',
    'if not defined PORT set "PORT=3000"',
    'set "STATIC_HTML_HOST_PROJECT_ROOT=%CD%"',
    'if not defined STATIC_HTML_HOST_DATA_DIR set "STATIC_HTML_HOST_DATA_DIR=%CD%\\data"',
    'set "NODE_EXE=%CD%\\runtime\\node.exe"',
    'if not exist "%NODE_EXE%" set "NODE_EXE=node"',
    'echo [DemoHub] 正在启动，默认地址 http://%HOST%:%PORT%/admin',
    '"%NODE_EXE%" "%CD%\\src\\server.js"',
    'if errorlevel 1 pause'
  ];
  fs.writeFileSync(path.join(bundleDir, 'start.bat'), `${lines.join('\r\n')}\r\n`, 'utf8');
}

function installProductionDependencies() {
  console.log('[1/4] 安装生产依赖（不含原生编译）...');
  execFileSync('npm ci --omit=dev --no-audit --no-fund', {
    cwd: bundleDir,
    stdio: 'inherit',
    shell: true
  });
}

function copyRuntime(nodeBinary) {
  console.log('[3/4] 复制 Node.js 运行时...');
  const runtimeDir = path.join(bundleDir, 'runtime');
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.copyFileSync(nodeBinary, path.join(runtimeDir, 'node.exe'));
}

function createZip() {
  const zipPath = path.join(root, 'dist', `${bundleName}.zip`);
  fs.rmSync(zipPath, { force: true });
  console.log('[4/4] 生成压缩包...');
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `Compress-Archive -Path "${bundleDir}" -DestinationPath "${zipPath}" -Force`
  ], { stdio: 'inherit' });
  return zipPath;
}

function dirSizeMB(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else total += fs.statSync(full).size;
    }
  }
  return Math.round((total / 1024 / 1024) * 10) / 10;
}

function main() {
  assertNodeVersion();
  const nodeBinary = resolveNodeBinary();

  console.log(`[0/4] 准备输出目录：${bundleDir}`);
  fs.rmSync(bundleDir, { recursive: true, force: true });
  fs.mkdirSync(bundleDir, { recursive: true });

  fs.copyFileSync(path.join(root, 'package.json'), path.join(bundleDir, 'package.json'));
  fs.copyFileSync(path.join(root, 'package-lock.json'), path.join(bundleDir, 'package-lock.json'));
  copyIfExists('src');
  copyIfExists('README.md');
  copyIfExists('openapi.json');
  copyIfExists(path.join('.trae', 'skills', 'demohub-publish'));
  fs.mkdirSync(path.join(bundleDir, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(root, 'scripts', 'start.js'), path.join(bundleDir, 'scripts', 'start.js'));

  installProductionDependencies();

  console.log('[2/4] 生成 start.bat...');
  writeStartBatch();

  copyRuntime(nodeBinary);

  const zipPath = process.argv.includes('--zip') ? createZip() : null;

  console.log('');
  console.log(`打包完成：${bundleDir}`);
  console.log(`版本：${pkg.version}　体积：${dirSizeMB(bundleDir)} MB`);
  if (zipPath) console.log(`压缩包：${zipPath}`);
  console.log('使用方式：把整个文件夹复制到 Windows 服务器，双击 start.bat 即可。');
}

try {
  main();
} catch (error) {
  console.error('打包失败：', error.message);
  process.exit(1);
}

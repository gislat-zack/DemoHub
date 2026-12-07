#!/usr/bin/env node
'use strict';

const fsp = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');

const HELP = `DemoHub Publish CLI

Usage:
  node demohub.js whoami
  node demohub.js list [--external-id ID] [--limit N] [--offset N]
  node demohub.js get <siteId>
  node demohub.js versions <siteId>
  node demohub.js publish <file-or-directory> [--external-id ID] [--entry FILE] [--access-days N] [--folder-name NAME]
  node demohub.js update <siteId> <file-or-directory> [--entry FILE]
  node demohub.js rollback <siteId> <version>
  node demohub.js delete <siteId>

Environment:
  DEMOHUB_BASE_URL   Default http://127.0.0.1:3000 (with or without /api/v1)
  DEMOHUB_API_TOKEN  Bearer token created in DemoHub Settings -> API Access

Output:
  Success  {"ok": true, "data": ...}
  Failure  {"ok": false, "status": 4xx, "error": {"code": "...", "message": "..."}}
`;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.mhtml': 'multipart/related',
  '.zip': 'application/zip'
};

function parseArgs(argv) {
  const flags = {};
  const positional = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      index += 1;
    } else {
      flags[key] = true;
    }
  }

  return { flags, positional };
}

function resolveBase(flags) {
  let base = String(flags.base || process.env.DEMOHUB_BASE_URL || 'http://127.0.0.1:3000');
  base = base.replace(/\/+$/, '');
  if (!/\/api\/v1$/.test(base)) {
    base += '/api/v1';
  }
  return base;
}

function resolveToken(flags) {
  const token = flags.token || process.env.DEMOHUB_API_TOKEN;
  if (!token) {
    throw new Error('缺少 Token：请设置 DEMOHUB_API_TOKEN 或传入 --token');
  }
  return String(token);
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

function buildZip(entries) {
  const chunks = [];
  const central = [];
  const stamp = dosDateTime();
  let offset = 0;

  for (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name, 'utf8');
    const crc = crc32(entry.data);
    const compressed = zlib.deflateRawSync(entry.data, { level: 9 });
    const useDeflate = compressed.length < entry.data.length;
    const payload = useDeflate ? compressed : entry.data;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);

    chunks.push(local, nameBuffer, payload);

    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0x0800, 8);
    directory.writeUInt16LE(method, 10);
    directory.writeUInt16LE(stamp.time, 12);
    directory.writeUInt16LE(stamp.date, 14);
    directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(payload.length, 20);
    directory.writeUInt32LE(entry.data.length, 24);
    directory.writeUInt16LE(nameBuffer.length, 28);
    directory.writeUInt16LE(0, 30);
    directory.writeUInt16LE(0, 32);
    directory.writeUInt16LE(0, 34);
    directory.writeUInt16LE(0, 36);
    directory.writeUInt32LE(0, 38);
    directory.writeUInt32LE(offset, 42);

    central.push(directory, nameBuffer);
    offset += local.length + nameBuffer.length + payload.length;
  }

  const centralBuffer = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...chunks, centralBuffer, end]);
}

const SKIP_NAMES = new Set(['.git', 'node_modules', '__pycache__', '.DS_Store']);
const MAX_FILES = 1000;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const MAX_FILE_BYTES = 50 * 1024 * 1024;

async function collectDirectory(directory, baseDirectory = directory, state = { files: [], totalBytes: 0 }) {
  const items = await fsp.readdir(directory, { withFileTypes: true });

  for (const item of items) {
    if (SKIP_NAMES.has(item.name)) continue;

    const fullPath = path.join(directory, item.name);
    if (item.isDirectory()) {
      await collectDirectory(fullPath, baseDirectory, state);
      continue;
    }
    if (!item.isFile()) continue;

    const stat = await fsp.stat(fullPath);
    if (stat.size > MAX_FILE_BYTES) {
      throw new Error(`文件超过 50MB 限制：${path.relative(baseDirectory, fullPath)}`);
    }

    state.totalBytes += stat.size;
    if (state.totalBytes > MAX_TOTAL_BYTES) {
      throw new Error('目录总大小超过 200MB 限制');
    }
    if (state.files.length >= MAX_FILES) {
      throw new Error('文件数量超过 1000 个限制');
    }

    state.files.push({
      name: path.relative(baseDirectory, fullPath).split(path.sep).join('/'),
      data: await fsp.readFile(fullPath)
    });
  }

  return state;
}

async function buildForm(sourcePath, flags) {
  const absolutePath = path.resolve(sourcePath);
  const stat = await fsp.stat(absolutePath);
  const form = new FormData();

  if (stat.isDirectory()) {
    const collected = await collectDirectory(absolutePath);
    if (!collected.files.length) {
      throw new Error('目录为空，无法发布');
    }
    const zip = buildZip(collected.files);
    form.append('siteFile', new Blob([zip], { type: 'application/zip' }), `${path.basename(absolutePath) || 'site'}.zip`);
  } else {
    if (stat.size > MAX_FILE_BYTES) {
      throw new Error('文件超过 50MB 限制');
    }
    const data = await fsp.readFile(absolutePath);
    const filename = path.basename(absolutePath);
    const type = MIME_TYPES[path.extname(filename).toLowerCase()] || 'application/octet-stream';
    form.append('siteFile', new Blob([data], { type }), filename);
  }

  if (flags.entry) form.append('entryFile', String(flags.entry));
  if (flags['external-id']) form.append('externalId', String(flags['external-id']));
  if (flags['access-days'] !== undefined) form.append('accessDays', String(flags['access-days']));
  if (flags['folder-name']) form.append('folderName', String(flags['folder-name']));

  return form;
}

async function request(method, apiPath, { token, form, query, base } = {}) {
  const baseUrl = base || resolveBase({});
  const url = new URL(`${baseUrl}${apiPath}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }

  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_error) {
      data = { raw: text };
    }
  }

  if (!response.ok) {
    const error = new Error(
      data && data.error && data.error.message ? data.error.message : `请求失败（HTTP ${response.status}）`
    );
    error.status = response.status;
    error.body = data;
    throw error;
  }

  return data;
}

function sitePath(siteId, suffix = '') {
  return `/sites/${encodeURIComponent(siteId)}${suffix}`;
}

async function main() {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  const command = positional[0];

  if (!command || command === 'help' || flags.help) {
    process.stdout.write(HELP);
    return;
  }

  const base = resolveBase(flags);
  const token = resolveToken(flags);
  const call = (method, apiPath, options = {}) => request(method, apiPath, { token, base, ...options });

  let result;
  switch (command) {
    case 'whoami':
      result = await call('GET', '/whoami');
      break;

    case 'list':
      result = await call('GET', '/sites', {
        query: {
          externalId: flags['external-id'],
          limit: flags.limit,
          offset: flags.offset
        }
      });
      break;

    case 'get': {
      const siteId = positional[1];
      if (!siteId) throw new Error('用法：get <siteId>');
      result = await call('GET', sitePath(siteId));
      break;
    }

    case 'versions': {
      const siteId = positional[1];
      if (!siteId) throw new Error('用法：versions <siteId>');
      result = await call('GET', sitePath(siteId, '/versions'));
      break;
    }

    case 'publish': {
      const sourcePath = positional[1];
      if (!sourcePath) throw new Error('用法：publish <file-or-directory>');
      const form = await buildForm(sourcePath, flags);
      result = await call('POST', '/sites', { form });
      break;
    }

    case 'update': {
      const siteId = positional[1];
      const sourcePath = positional[2];
      if (!siteId || !sourcePath) throw new Error('用法：update <siteId> <file-or-directory>');
      const form = await buildForm(sourcePath, flags);
      result = await call('PUT', sitePath(siteId), { form });
      break;
    }

    case 'rollback': {
      const siteId = positional[1];
      const version = Number(positional[2]);
      if (!siteId || !Number.isInteger(version) || version < 1) {
        throw new Error('用法：rollback <siteId> <version>');
      }
      result = await call('POST', sitePath(siteId, `/rollback/${version}`));
      break;
    }

    case 'delete': {
      const siteId = positional[1];
      if (!siteId) throw new Error('用法：delete <siteId>');
      result = await call('DELETE', sitePath(siteId));
      break;
    }

    default:
      throw new Error(`未知命令：${command}。运行 node demohub.js --help 查看用法`);
  }

  printJson({ ok: true, data: result });
}

main().catch((error) => {
  const body = error.body && error.body.error ? error.body.error : null;
  printJson({
    ok: false,
    status: error.status || null,
    error: body || { code: 'CLIENT_ERROR', message: error.message }
  });
  process.exitCode = 1;
});

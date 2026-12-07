const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const config = require('../config');
const { upload, handleUploadedFile, handleFolderUpload } = require('../services/uploadService');
const {
  listSites,
  getSite,
  getSiteByExternalId,
  deleteSite
} = require('../services/siteStore');
const { listVersions, listAllVersionDirs } = require('../services/siteVersionStore');
const { updateSiteFromUpload, rollbackSite, httpError } = require('../services/publishService');
const { removeDir, assertInside } = require('../services/fileUtils');
const { getSiteUrl, getSiteBase } = require('../services/siteUrl');
const { requireApiToken, requireScope, apiError } = require('../middleware/apiAuth');
const { logAudit } = require('../services/apiTokenStore');

const router = express.Router();
const siteIdPattern = /^[a-f0-9-]{36}$/;
const uploadFields = upload.fields([
  { name: 'siteFile', maxCount: 1 },
  { name: 'siteFiles', maxCount: config.zipLimits.maxEntries }
]);

function siteResponse(site, req) {
  return {
    id: site.id,
    url: getSiteUrl(req, site.id),
    externalId: site.externalId || null,
    version: site.currentVersion,
    entryFile: site.entryFile,
    kind: site.kind,
    sizeBytes: site.sizeBytes,
    fileCount: site.fileCount,
    source: site.source,
    accessDays: site.accessDays,
    createdAt: site.createdAt,
    updatedAt: site.updatedAt
  };
}

function versionResponse(req, siteId, item) {
  return {
    version: item.version,
    url: `${getSiteBase(req)}/sites/${encodeURIComponent(siteId)}/__versions__/${item.version}/`,
    entryFile: item.entryFile,
    sizeBytes: item.sizeBytes,
    fileCount: item.fileCount,
    source: item.source,
    createdAt: item.createdAt
  };
}

function parseAccessDays(value) {
  const days = Number(value);
  if (!Number.isFinite(days) || days < 0 || days > 36500) return 365;
  return days;
}

function collectFiles(req) {
  const folderFiles = req.files && Array.isArray(req.files.siteFiles) ? req.files.siteFiles : [];
  const singleFile = req.files && Array.isArray(req.files.siteFile) ? req.files.siteFile[0] : null;
  return { folderFiles, singleFile };
}

async function cleanupUploads(req) {
  const files = [];
  if (req.files) {
    Object.values(req.files).forEach((list) => {
      if (Array.isArray(list)) files.push(...list);
    });
  }
  await Promise.all(files.filter(Boolean).map((file) => fs.rm(file.path, { force: true }).catch(() => {})));
}

function attachFolderPaths(req, folderFiles) {
  if (!folderFiles.length) return;
  if (!req.body.sitePaths) {
    throw httpError('文件夹上传需要提供 sitePaths', 400, 'MISSING_SITE_PATHS');
  }

  let paths;
  try {
    paths = JSON.parse(req.body.sitePaths);
  } catch (_error) {
    throw httpError('sitePaths 不是合法 JSON', 400, 'INVALID_SITE_PATHS');
  }
  if (!Array.isArray(paths) || paths.length !== folderFiles.length) {
    throw httpError('sitePaths 数量与文件不一致', 400, 'INVALID_SITE_PATHS');
  }
  folderFiles.forEach((file, index) => {
    file.relativePath = paths[index];
  });
}

function normalizeUploadError(error) {
  if (error && error.code === 'LIMIT_FILE_SIZE') {
    return httpError('上传文件超过大小限制', 413, 'FILE_TOO_LARGE');
  }
  if (error && (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE')) {
    return httpError('文件数量超过限制', 400, 'TOO_MANY_FILES');
  }
  return error;
}

router.get('/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

router.get('/openapi.json', (req, res) => {
  res.sendFile(path.join(config.projectRoot, 'openapi.json'), (error) => {
    if (error && !res.headersSent) {
      apiError(res, 404, 'NOT_FOUND', 'openapi.json 不存在');
    }
  });
});

router.get('/whoami', requireApiToken, (req, res) => {
  res.json({
    token: {
      id: req.apiToken.id,
      name: req.apiToken.name,
      scopes: req.apiToken.scopes,
      expiresAt: req.apiToken.expiresAt
    }
  });
});

router.get('/sites', requireApiToken, requireScope('sites:read'), (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const externalId = req.query.externalId ? String(req.query.externalId) : '';

  const sites = listSites({ limit, offset, externalId });
  res.json({
    items: sites.map((site) => siteResponse(site, req)),
    limit,
    offset
  });
});

router.get('/sites/:id/versions', requireApiToken, requireScope('sites:read'), (req, res) => {
  const site = getSite(req.params.id);
  if (!site) {
    apiError(res, 404, 'NOT_FOUND', '站点不存在');
    return;
  }
  res.json({
    siteId: site.id,
    currentVersion: site.currentVersion,
    items: listVersions(site.id).map((item) => versionResponse(req, site.id, item))
  });
});

router.get('/sites/:id', requireApiToken, requireScope('sites:read'), (req, res) => {
  if (!siteIdPattern.test(req.params.id)) {
    apiError(res, 404, 'NOT_FOUND', '站点不存在');
    return;
  }
  const site = getSite(req.params.id);
  if (!site) {
    apiError(res, 404, 'NOT_FOUND', '站点不存在');
    return;
  }

  res.json({
    ...siteResponse(site, req),
    versions: listVersions(site.id).map((item) => versionResponse(req, site.id, item))
  });
});

router.post('/sites', requireApiToken, requireScope('sites:write'), (req, res) => {
  uploadFields(req, res, async (uploadError) => {
    if (uploadError) {
      const normalized = normalizeUploadError(uploadError);
      apiError(res, normalized.status || 400, normalized.code || 'UPLOAD_FAILED', normalized.message || '上传失败');
      return;
    }

    try {
      const externalId = String(req.body.externalId || '').trim().slice(0, 128) || null;
      if (externalId && getSiteByExternalId(externalId)) {
        await cleanupUploads(req);
        apiError(res, 409, 'EXTERNAL_ID_EXISTS', 'externalId 已存在，请使用 PUT /api/v1/sites/{id} 更新');
        return;
      }

      const { folderFiles, singleFile } = collectFiles(req);
      if (!folderFiles.length && !singleFile) {
        apiError(res, 400, 'NO_FILE', '请上传文件');
        return;
      }
      attachFolderPaths(req, folderFiles);

      const options = {
        accessDays: parseAccessDays(req.body.accessDays),
        entryFile: typeof req.body.entryFile === 'string' ? req.body.entryFile : '',
        source: 'api',
        tokenId: req.apiToken.id,
        externalId
      };

      const result = folderFiles.length
        ? await handleFolderUpload(folderFiles, { ...options, folderName: req.body.folderName })
        : await handleUploadedFile(singleFile, options);

      logAudit({
        tokenId: req.apiToken.id,
        action: 'publish',
        targetId: result.id,
        ip: req.ip,
        status: 'ok'
      });

      const site = getSite(result.id);
      res.status(201).json(siteResponse(site, req));
    } catch (error) {
      await cleanupUploads(req);
      logAudit({
        tokenId: req.apiToken.id,
        action: 'publish',
        ip: req.ip,
        status: 'error',
        message: error.message
      });
      apiError(res, error.status || 400, error.code || 'PUBLISH_FAILED', error.message || '发布失败');
    }
  });
});

router.put('/sites/:id', requireApiToken, requireScope('sites:write'), (req, res) => {
  const site = getSite(req.params.id);
  if (!site) {
    apiError(res, 404, 'NOT_FOUND', '站点不存在');
    return;
  }

  uploadFields(req, res, async (uploadError) => {
    if (uploadError) {
      const normalized = normalizeUploadError(uploadError);
      apiError(res, normalized.status || 400, normalized.code || 'UPLOAD_FAILED', normalized.message || '上传失败');
      return;
    }

    try {
      const { folderFiles, singleFile } = collectFiles(req);
      if (!folderFiles.length && !singleFile) {
        apiError(res, 400, 'NO_FILE', '请上传文件');
        return;
      }
      attachFolderPaths(req, folderFiles);

      const result = await updateSiteFromUpload(site.id, {
        file: singleFile,
        files: folderFiles,
        entryFile: typeof req.body.entryFile === 'string' ? req.body.entryFile : '',
        tokenId: req.apiToken.id
      });

      logAudit({
        tokenId: req.apiToken.id,
        action: 'update',
        targetId: site.id,
        ip: req.ip,
        status: 'ok',
        message: `v${result.version}`
      });

      res.json(siteResponse(result.site, req));
    } catch (error) {
      await cleanupUploads(req);
      logAudit({
        tokenId: req.apiToken.id,
        action: 'update',
        targetId: site.id,
        ip: req.ip,
        status: 'error',
        message: error.message
      });
      apiError(res, error.status || 400, error.code || 'UPDATE_FAILED', error.message || '更新失败');
    }
  });
});

router.delete('/sites/:id', requireApiToken, requireScope('sites:delete'), async (req, res) => {
  const site = getSite(req.params.id);
  if (!site) {
    apiError(res, 404, 'NOT_FOUND', '站点不存在');
    return;
  }

  try {
    const dirs = new Set(listAllVersionDirs(site.id).map((item) => item.rootPath));
    dirs.add(site.rootPath);
    for (const dir of dirs) {
      assertInside(config.sitesDir, dir);
    }
    for (const dir of dirs) {
      await removeDir(dir);
    }
    deleteSite(site.id);

    logAudit({
      tokenId: req.apiToken.id,
      action: 'delete',
      targetId: site.id,
      ip: req.ip,
      status: 'ok'
    });
    res.json({ ok: true, id: site.id });
  } catch (error) {
    logAudit({
      tokenId: req.apiToken.id,
      action: 'delete',
      targetId: site.id,
      ip: req.ip,
      status: 'error',
      message: error.message
    });
    apiError(res, 400, 'DELETE_FAILED', error.message || '删除失败');
  }
});

router.post('/sites/:id/rollback/:version', requireApiToken, requireScope('sites:write'), (req, res) => {
  try {
    const result = rollbackSite(req.params.id, Number(req.params.version));
    logAudit({
      tokenId: req.apiToken.id,
      action: 'rollback',
      targetId: req.params.id,
      ip: req.ip,
      status: 'ok',
      message: `v${result.version}`
    });
    res.json(siteResponse(result.site, req));
  } catch (error) {
    apiError(res, error.status || 400, error.code || 'ROLLBACK_FAILED', error.message || '回滚失败');
  }
});

router.use((error, req, res, _next) => {
  if (res.headersSent) return;
  const status = Number(error.status) || 400;
  apiError(res, status, error.code || 'API_ERROR', error.message || '请求失败');
});

module.exports = router;

const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');
const config = require('../../config');
const {
  getSite,
  moveSiteToFolder,
  renameSite,
  updateSiteRemark,
  trashSites,
  updateAccessDays,
  getVisitStats
} = require('../../services/siteStore');
const {
  createFolder,
  updateFolder,
  deleteFolder
} = require('../../services/folderStore');
const { upload, handleUploadedFile, handleFolderUpload } = require('../../services/uploadService');
const { assertInside } = require('../../services/fileUtils');
const { createDownloadJob, getDownloadJob, publicJob } = require('../../services/downloadJobs');
const { listVersions } = require('../../services/siteVersionStore');
const { rollbackSite } = require('../../services/publishService');
const publishers = require('../../services/publishers');
const publishTargets = require('../../services/publishTargets');
const { requireAuth, requireAdmin, requireCsrf } = require('../../middleware/auth');
const { siteVersionsPage } = require('../../views/siteVersionsPage');
const {
  currentFolderQuery,
  adminRedirect,
  currentView,
  redirectWithError,
  validateFolderId,
  getShareBaseUrl
} = require('./lib');

const router = express.Router();

router.post('/admin/upload', (req, res) => {
  upload.fields([
    { name: 'siteFile', maxCount: 1 },
    { name: 'siteFiles', maxCount: config.zipLimits.maxEntries }
  ])(req, res, async (error) => {
    const folder = currentFolderQuery(req);
    const returnView = req.body && req.body.returnView ? req.body.returnView : '';
    if (error) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? '上传文件超过大小限制'
        : error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE'
          ? '文件数量超过限制'
          : error.message;
      redirectWithError(res, new Error(message), folder, returnView, true);
      return;
    }

    const uploaded = [];
    if (req.files) {
      Object.values(req.files).forEach((list) => {
        if (Array.isArray(list)) uploaded.push(...list);
      });
    }

    try {
      if (!req.body?._csrf || req.body._csrf !== req.csrfToken) {
        throw new Error('表单已过期，请刷新后重试');
      }
      const folderId = validateFolderId(req.body.folderId);
      const view = req.body.returnView || '';
      const accessDays = Number(req.body.accessDays) || 365;
      const entryFile = typeof req.body.entryFile === 'string' ? req.body.entryFile : '';
      const folderFiles = req.files && Array.isArray(req.files.siteFiles) ? req.files.siteFiles : [];
      if (folderFiles.length && req.body.sitePaths) {
        let paths = [];
        try {
          paths = JSON.parse(req.body.sitePaths);
        } catch (_error) {
          throw new Error('文件夹路径无效');
        }
        if (!Array.isArray(paths) || paths.length !== folderFiles.length) {
          throw new Error('文件夹路径不完整');
        }
        folderFiles.forEach((file, index) => {
          file.relativePath = paths[index];
        });
      }
      const singleFile = req.files && Array.isArray(req.files.siteFile) ? req.files.siteFile[0] : null;
      const site = folderFiles.length
        ? await handleFolderUpload(folderFiles, {
          folderId,
          accessDays,
          entryFile,
          folderName: req.body.folderName
        })
        : await handleUploadedFile(singleFile, { folderId, accessDays, entryFile });
      res.redirect(adminRedirect({ view: view || 'sites', uploaded: site.id, folder: folderId || folder }));
    } catch (uploadError) {
      await Promise.all(uploaded.map((file) => fs.rm(file.path, { force: true })));
      redirectWithError(res, uploadError, folder, returnView, true);
    }
  });
});

router.post('/admin/folders', requireCsrf, (req, res) => {
  try {
    const folder = createFolder({ name: req.body.name });
    const view = currentView(req);
    res.redirect(adminRedirect({ view, folder: folder.id, folderCreated: '1' }));
  } catch (error) {
    redirectWithError(res, error);
  }
});

router.post('/admin/folders/:id/delete', requireCsrf, (req, res) => {
  try {
    deleteFolder(req.params.id);
    res.redirect(adminRedirect({ view: 'sites', folderDeleted: '1' }));
  } catch (error) {
    redirectWithError(res, error);
  }
});

router.post('/admin/folders/:id/rename', requireCsrf, (req, res) => {
  try {
    const returnFolder = req.body.returnFolder || '';
    updateFolder(req.params.id, { name: req.body.name });
    res.redirect(adminRedirect({ view: 'sites', folder: returnFolder, renamed: '1' }));
  } catch (error) {
    redirectWithError(res, error, req.body.returnFolder || '', 'sites');
  }
});

function selectedDownloadFolders(req) {
  const rawIds = [].concat(req.body.ids || []).map((id) => String(id));
  const ids = [...new Set(rawIds)].filter((id) => /^[a-f0-9-]{36}$/.test(id));
  if (!ids.length) throw new Error('请先选择要下载的文件');
  if (ids.length > 100) throw new Error('一次最多下载 100 个站点');

  const usedNames = new Set();
  const folders = [];
  for (const id of ids) {
    const site = getSite(id);
    if (!site) continue;
    assertInside(config.sitesDir, site.rootPath);
    const baseName = String(site.originalName || 'site')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .trim()
      .slice(0, 80) || 'site';
    let folderName = `${baseName}-${site.id.slice(0, 8)}`;
    while (usedNames.has(folderName.toLowerCase())) folderName = `${folderName}-2`;
    usedNames.add(folderName.toLowerCase());
    folders.push({ name: folderName, rootDir: site.rootPath });
  }
  if (!folders.length) throw new Error('所选站点不存在或已删除');
  return folders;
}

router.post('/admin/sites/download', requireCsrf, (req, res) => {
  try {
    const folders = selectedDownloadFolders(req);
    const job = createDownloadJob({ userId: req.currentUser.id, folders });
    res.json({ jobId: job.id });
  } catch (error) {
    res.status(400).json({ error: error.message || '无法开始下载' });
  }
});

router.get('/admin/sites/download/:jobId', (req, res) => {
  const job = getDownloadJob(req.params.jobId, req.currentUser.id);
  if (!job) return res.status(404).json({ error: '下载任务不存在或已过期' });
  res.json(publicJob(job));
});

router.get('/admin/sites/download/:jobId/file', (req, res) => {
  const job = getDownloadJob(req.params.jobId, req.currentUser.id);
  if (!job || job.status !== 'ready' || !job.filePath) {
    return res.status(404).send('文件未就绪');
  }
  const filename = `sites-${new Date().toISOString().slice(0, 10)}.zip`;
  res.charset = '';
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Length', String(job.bytes));
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent('站点批量下载.zip')}`);
  fsSync.createReadStream(job.filePath).pipe(res);
});

router.post('/admin/sites/:id/move', requireCsrf, (req, res) => {
  const folder = currentFolderQuery(req);
  const view = currentView(req);
  try {
    const site = getSite(req.params.id);
    if (!site) throw new Error('站点不存在或已删除');
    const folderId = validateFolderId(req.body.folderId);
    moveSiteToFolder(site.id, folderId);
    res.redirect(adminRedirect({ view, folder: folder || folderId || 'ungrouped', moved: '1' }));
  } catch (error) {
    redirectWithError(res, error, folder, view);
  }
});

router.post('/admin/sites/:id/edit', requireCsrf, (req, res) => {
  const folder = currentFolderQuery(req);
  const view = currentView(req);
  try {
    const site = getSite(req.params.id);
    if (!site) throw new Error('站点不存在或已删除');
    renameSite(site.id, req.body.name);
    updateSiteRemark(site.id, req.body.remark);
    res.redirect(adminRedirect({ view, folder, siteRenamed: '1' }));
  } catch (error) {
    redirectWithError(res, error, folder, view);
  }
});

router.post('/admin/sites/:id/delete', requireCsrf, (req, res) => {
  const folder = currentFolderQuery(req);
  const view = currentView(req);
  const site = getSite(req.params.id);
  if (!site) {
    redirectWithError(res, new Error('站点不存在或已删除'), folder, view);
    return;
  }

  try {
    trashSites([site.id], req.currentUser.id);
    res.redirect(adminRedirect({ view, folder, deleted: '1' }));
  } catch (error) {
    redirectWithError(res, error, folder, view);
  }
});

function collectSiteIds(value) {
  const raw = Array.isArray(value) ? value : (value ? [value] : []);
  return [...new Set(raw.map((id) => String(id).trim()).filter(Boolean))].slice(0, 500);
}

router.post('/admin/sites/bulk-move', requireCsrf, (req, res) => {
  const folder = currentFolderQuery(req);
  const view = currentView(req);
  try {
    const folderId = validateFolderId(req.body.folderId);
    const ids = collectSiteIds(req.body.ids);
    if (!ids.length) throw new Error('请先选择站点');
    for (const id of ids) {
      if (getSite(id)) moveSiteToFolder(id, folderId);
    }
    res.redirect(adminRedirect({ view, folder: folder || folderId || 'ungrouped', moved: '1' }));
  } catch (error) {
    redirectWithError(res, error, folder, view);
  }
});

router.post('/admin/sites/bulk-delete', requireCsrf, (req, res) => {
  const folder = currentFolderQuery(req);
  const view = currentView(req);
  try {
    const ids = collectSiteIds(req.body.ids);
    if (!ids.length) throw new Error('请先选择站点');
    const sites = ids.map((id) => getSite(id)).filter(Boolean);
    if (!sites.length) throw new Error('所选站点不存在或已删除');
    trashSites(sites.map((site) => site.id), req.currentUser.id);
    res.redirect(adminRedirect({ view, folder, deleted: '1' }));
  } catch (error) {
    redirectWithError(res, error, folder, view);
  }
});

router.post('/admin/sites/:id/access-days', requireCsrf, (req, res) => {
  const folder = currentFolderQuery(req);
  const view = currentView(req);
  try {
    const site = getSite(req.params.id);
    if (!site) throw new Error('站点不存在或已删除');
    const days = Number(req.body.accessDays);
    if (isNaN(days) || days < 0 || days > 36500) throw new Error('天数无效');
    updateAccessDays(site.id, days);
    res.redirect(adminRedirect({ view, folder, updated: '1' }));
  } catch (error) {
    redirectWithError(res, error, folder, view);
  }
});

router.get('/admin/sites/:id/versions', requireAdmin, (req, res) => {
  const site = getSite(req.params.id);
  if (!site) {
    res.redirect(adminRedirect({ error: '站点不存在或已删除' }));
    return;
  }

  res.send(siteVersionsPage({
    site,
    versions: listVersions(site.id),
    query: req.query,
    currentUser: req.currentUser,
    csrfToken: req.csrfToken,
    settings: req.appSettings,
    dataSize: req.dataSize,
    diskStats: req.diskStats,
    baseUrl: getShareBaseUrl(req),
    publishers: publishers.listConfigured(),
    targets: publishTargets.getTargetsForSite(site.id)
  }));
});

router.post('/admin/sites/:id/rollback/:version', requireAdmin, requireCsrf, (req, res) => {
  try {
    rollbackSite(req.params.id, Number(req.params.version));
    res.redirect(`/admin/sites/${encodeURIComponent(req.params.id)}/versions?updated=1`);
  } catch (error) {
    res.redirect(`/admin/sites/${encodeURIComponent(req.params.id)}/versions?error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/sites/:id/publish', requireAdmin, requireCsrf, (req, res) => {
  const siteId = req.params.id;
  const providerId = String(req.body.provider || '');
  const version = Number(req.body.version);
  const returnTo = String(req.body.returnTo || '');
  const versionsUrl = (params) => {
    const search = new URLSearchParams(params);
    return `/admin/sites/${encodeURIComponent(siteId)}/versions?${search.toString()}`;
  };
  const listUrl = (params) => {
    const search = new URLSearchParams({ view: 'sites', ...params });
    if (req.body.returnFolder) search.set('folder', req.body.returnFolder);
    return `/admin?${search.toString()}`;
  };
  const fail = (message) => {
    res.redirect(returnTo === 'list' ? listUrl({ error: message }) : versionsUrl({ error: message }));
  };

  try {
    if (!Number.isInteger(version) || version <= 0) throw new Error('版本号无效');
    const job = publishers.startDeployJob(providerId, { siteId, version });
    res.redirect(returnTo === 'list'
      ? listUrl({ publishJob: job.id, publishSite: siteId })
      : versionsUrl({ publishJob: job.id }));
  } catch (error) {
    fail(error.message || '发布失败');
  }
});

router.get('/admin/sites/:id/publish/jobs/:jobId', requireAdmin, (req, res) => {
  const job = publishers.getJob(req.params.jobId, req.params.id);
  if (!job) {
    res.status(404).json({ error: '任务不存在或已过期' });
    return;
  }
  res.json(publishers.publicJob(job));
});

router.get('/admin/chart-data', requireAuth, (req, res) => {
  try {
    const chartData = getVisitStats();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.json(chartData);
  } catch (error) {
    res.status(500).json({ error: error.message || '获取图表数据失败' });
  }
});

function listChildDirs(resolved) {
  const entries = fsSync.readdirSync(resolved, { withFileTypes: true });
  return entries
    .filter((entry) => {
      if (!entry.isDirectory()) return false;
      try {
        fsSync.accessSync(path.join(resolved, entry.name), fsSync.constants.R_OK);
        return true;
      } catch (_error) {
        return false;
      }
    })
    .map((entry) => ({ name: entry.name, path: path.join(resolved, entry.name) }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 300);
}

function listWindowsDrives() {
  const drives = [];
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const drivePath = `${letter}:\\`;
    if (fsSync.existsSync(drivePath)) drives.push({ name: `${letter}:`, path: drivePath });
  }
  return drives;
}

router.get('/admin/browse-dir', requireAuth, requireAdmin, async (req, res) => {
  try {
    const targetPath = (req.query.path || '').trim();
    if (!targetPath) {
      if (process.platform === 'win32') {
        return res.json({ platform: 'win32', current: '', parent: '', dirs: listWindowsDrives(), atRoots: true });
      }
      return res.json({ platform: process.platform, current: '/', parent: '', dirs: listChildDirs('/'), atRoots: false });
    }

    const resolved = path.resolve(targetPath);
    if (!fsSync.existsSync(resolved) || !fsSync.statSync(resolved).isDirectory()) {
      return res.json({ error: '路径不存在或不是目录', platform: process.platform, current: resolved, parent: '', dirs: [] });
    }

    const parent = path.dirname(resolved);
    const hasParent = parent !== resolved;
    res.json({
      platform: process.platform,
      current: resolved,
      parent: hasParent ? parent : '',
      dirs: listChildDirs(resolved),
      atRoots: false
    });
  } catch (error) {
    res.json({ error: error.message || '读取目录失败', platform: process.platform, current: '', parent: '', dirs: [] });
  }
});

module.exports = router;

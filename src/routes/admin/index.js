const express = require('express');
const path = require('path');
const fsSync = require('fs');
const config = require('../../config');
const {
  listSites,
  countSites,
  countUngroupedSites,
  getVisitStats
} = require('../../services/siteStore');
const { listFoldersWithCounts } = require('../../services/folderStore');
const settingsStore = require('../../services/settingsStore');
const publishers = require('../../services/publishers');
const publishTargets = require('../../services/publishTargets');
const { requireAuth, requireCsrf } = require('../../middleware/auth');
const { adminPage } = require('../../views/adminPage');
const { dashboardPage } = require('../../views/dashboardPage');
const { fileManagerPage } = require('../../views/fileManagerPage');
const {
  getShareBaseUrl,
  adminRedirect,
  resolveSiteListOptions,
  getStorageStats
} = require('./lib');

const router = express.Router();

router.get('/', (req, res) => {
  res.redirect('/admin');
});

const realPublicDir = path.join(config.projectRoot, 'src', 'public');
const snapshotPublicDir = path.join(__dirname, '..', '..', 'public');
const adminStaticDir = fsSync.existsSync(realPublicDir) ? realPublicDir : snapshotPublicDir;
router.use('/admin-static', express.static(adminStaticDir, {
  fallthrough: false
}));

router.get('/logo/:filename', (req, res) => {
  const filename = req.params.filename || '';
  if (!filename || filename.includes('/') || filename.includes('\\')) {
    return res.status(404).send('Logo 不存在');
  }

  const fullPath = path.join(config.logoDir, filename);
  if (!fullPath.startsWith(config.logoDir)) {
    return res.status(404).send('Logo 不存在');
  }

  res.sendFile(fullPath, (error) => {
    if (error) {
      res.status(404).send('Logo 不存在');
    }
  });
});

router.get('/nav-icon/:filename', (req, res) => {
  const filename = req.params.filename || '';
  if (!/^[a-zA-Z0-9.-]+$/.test(filename)) {
    return res.status(404).send('图标不存在');
  }
  const fullPath = path.join(config.navIconDir, filename);
  res.sendFile(fullPath, (error) => {
    if (error) res.status(404).send('图标不存在');
  });
});

router.use('/admin', requireAuth);
router.use('/admin', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  if (!req.path.startsWith('/admin-static/')) {
    res.charset = 'utf-8';
  }
  next();
});

router.use('/admin', async (req, _res, next) => {
  try {
    req.appSettings = settingsStore.getAll();
  } catch (_error) {
    req.appSettings = {};
  }
  const stats = await getStorageStats();
  req.dataSize = stats.dataSize;
  req.diskStats = stats.diskStats;
  next();
});

router.post('/admin/theme', requireCsrf, (req, res) => {
  try {
    const current = settingsStore.get('theme', 'light');
    settingsStore.set('theme', current === 'dark' ? 'light' : 'dark');
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message || '切换主题失败' });
  }
});

router.get('/admin', (req, res) => {
  try {
    const view = req.query.view || '';
    const folders = listFoldersWithCounts();
    const totalCount = countSites();
    const ungroupedCount = countUngroupedSites();

    if (view === 'files') {
      const selectedFolderId = req.query.folder || '';
      let sites;
      if (!selectedFolderId) {
        sites = listSites();
      } else if (selectedFolderId === '__ungrouped__') {
        sites = listSites({ ungrouped: true });
      } else {
        sites = listSites({ folderId: selectedFolderId });
      }

      res.send(fileManagerPage({
        folders,
        selectedFolderId,
        sites,
        totalCount,
        ungroupedCount,
        currentUser: req.currentUser,
        csrfToken: req.csrfToken,
        query: req.query,
        settings: req.appSettings,
        dataSize: req.dataSize,
        diskStats: req.diskStats,
        baseUrl: getShareBaseUrl(req)
      }));
      return;
    }

    if (view === 'sites') {
      const selectedFolder = req.query.folder || '';
      const sites = listSites(resolveSiteListOptions(selectedFolder));

      res.send(adminPage({
        sites,
        folders,
        selectedFolder,
        totalCount,
        ungroupedCount,
        query: req.query,
        baseUrl: getShareBaseUrl(req),
        currentUser: req.currentUser,
        csrfToken: req.csrfToken,
        activeNav: 'sites',
        settings: req.appSettings,
        dataSize: req.dataSize,
        diskStats: req.diskStats,
        publishMap: publishTargets.listTargets(),
        publishers: publishers.listConfigured()
      }));
      return;
    }

    // Dashboard view (default)
    const allSites = listSites();
    const recentSites = allSites.slice(0, 10);
    let chartData = { uploadTrend: [], visitRank: [], typeDistribution: [], storageTop: [] };
    try { chartData = getVisitStats(); } catch (_e) {}

    res.send(dashboardPage({
      sites: allSites,
      folders,
      totalCount,
      ungroupedCount,
      recentSites,
      chartData,
      currentUser: req.currentUser,
      csrfToken: req.csrfToken,
      baseUrl: getShareBaseUrl(req),
      settings: req.appSettings,
      dataSize: req.dataSize,
      diskStats: req.diskStats
    }));
  } catch (error) {
    res.redirect(adminRedirect({ error: error.message }));
  }
});

router.get('/admin/upload', (req, res) => {
  const folder = typeof req.query.folder === 'string' ? req.query.folder : '';
  const view = req.query.view === 'files' ? 'files' : 'sites';
  const params = { view, upload: '1' };
  if (folder) params.folder = folder;
  res.redirect(adminRedirect(params));
});

router.use(require('./sites'));
router.use(require('./settings'));
router.use(require('./users'));
router.use(require('./nav'));
router.use(require('./portals'));

module.exports = router;

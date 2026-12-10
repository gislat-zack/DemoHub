const express = require('express');
const {
  listTrashedSites,
  getSiteIncludingDeleted,
  restoreSites
} = require('../../services/siteStore');
const { getRetentionDays, permanentlyDeleteSites } = require('../../services/trashService');
const { requireCsrf } = require('../../middleware/auth');
const { trashPage } = require('../../views/trashPage');
const { adminRedirect } = require('./lib');

const router = express.Router();

function collectIds(value) {
  const raw = Array.isArray(value) ? value : (value ? [value] : []);
  return [...new Set(raw.map((id) => String(id).trim()).filter(Boolean))].slice(0, 500);
}

function trashRedirect(params = {}) {
  const search = new URLSearchParams(params);
  const query = search.toString();
  return query ? `/admin/trash?${query}` : '/admin/trash';
}

router.get('/admin/trash', (req, res) => {
  try {
    res.send(trashPage({
      sites: listTrashedSites(),
      retentionDays: getRetentionDays(),
      query: req.query,
      currentUser: req.currentUser,
      csrfToken: req.csrfToken,
      settings: req.appSettings,
      dataSize: req.dataSize,
      diskStats: req.diskStats
    }));
  } catch (error) {
    res.redirect(adminRedirect({ error: error.message }));
  }
});

router.post('/admin/trash/bulk-restore', requireCsrf, (req, res) => {
  try {
    const ids = collectIds(req.body.ids);
    if (!ids.length) throw new Error('请先选择文件');
    restoreSites(ids);
    res.redirect(trashRedirect({ restored: '1' }));
  } catch (error) {
    res.redirect(trashRedirect({ error: error.message }));
  }
});

router.post('/admin/trash/bulk-purge', requireCsrf, async (req, res) => {
  try {
    const ids = collectIds(req.body.ids);
    if (!ids.length) throw new Error('请先选择文件');
    await permanentlyDeleteSites(ids);
    res.redirect(trashRedirect({ purged: '1' }));
  } catch (error) {
    res.redirect(trashRedirect({ error: error.message }));
  }
});

router.post('/admin/trash/empty', requireCsrf, async (req, res) => {
  try {
    const ids = listTrashedSites().map((site) => site.id);
    if (!ids.length) throw new Error('回收站已经是空的');
    await permanentlyDeleteSites(ids);
    res.redirect(trashRedirect({ emptied: '1' }));
  } catch (error) {
    res.redirect(trashRedirect({ error: error.message }));
  }
});

router.post('/admin/trash/:id/restore', requireCsrf, (req, res) => {
  try {
    const site = getSiteIncludingDeleted(req.params.id);
    if (!site || !site.deletedAt) throw new Error('文件不存在或已恢复');
    restoreSites([site.id]);
    res.redirect(trashRedirect({ restored: '1' }));
  } catch (error) {
    res.redirect(trashRedirect({ error: error.message }));
  }
});

router.post('/admin/trash/:id/purge', requireCsrf, async (req, res) => {
  try {
    const site = getSiteIncludingDeleted(req.params.id);
    if (!site || !site.deletedAt) throw new Error('文件不存在或已彻底删除');
    await permanentlyDeleteSites([site.id]);
    res.redirect(trashRedirect({ purged: '1' }));
  } catch (error) {
    res.redirect(trashRedirect({ error: error.message }));
  }
});

module.exports = router;

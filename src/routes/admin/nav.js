const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../../config');
const { requireAdmin, requireCsrf } = require('../../middleware/auth');
const { navPage } = require('../../views/navPage');
const {
  createGroup: createNavGroup,
  updateGroup: updateNavGroup,
  deleteGroup: deleteNavGroup,
  reorderGroups: reorderNavGroups,
  createLink: createNavLink,
  listAllLinksWithGroups: listAllNavLinks,
  updateLink: updateNavLink,
  deleteLink: deleteNavLink,
  reorderLinks: reorderNavLinks,
  fillMissingIcons
} = require('../../services/navStore');

const router = express.Router();

const navIconUpload = multer({
  storage: multer.diskStorage({
    destination: config.navIconDir,
    filename(_req, file, cb) {
      const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
      cb(null, `${crypto.randomUUID()}${ext}`);
    }
  }),
  limits: {
    fileSize: 2 * 1024 * 1024,
    files: 1
  },
  fileFilter(_req, file, cb) {
    const allowed = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp'];
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!allowed.includes(ext)) {
      cb(new Error('图标仅支持 png、jpg、gif、svg、webp'));
      return;
    }
    cb(null, true);
  }
});

router.get('/admin/nav', async (req, res) => {
  try {
    await fillMissingIcons();
    const links = listAllNavLinks();
    res.send(navPage({
      links,
      query: req.query,
      currentUser: req.currentUser,
      csrfToken: req.csrfToken,
      settings: req.appSettings,
      dataSize: req.dataSize,
      diskStats: req.diskStats
    }));
  } catch (error) {
    res.redirect(`/admin/nav?error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/nav/groups', requireAdmin, requireCsrf, (req, res) => {
  try {
    createNavGroup({ name: req.body.name });
    res.redirect('/admin/settings?navSaved=1&tab=nav');
  } catch (error) {
    res.redirect(`/admin/settings?tab=nav&error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/nav/groups/:id/rename', requireAdmin, requireCsrf, (req, res) => {
  try {
    updateNavGroup(req.params.id, { name: req.body.name });
    res.redirect('/admin/settings?navSaved=1&tab=nav');
  } catch (error) {
    res.redirect(`/admin/settings?tab=nav&error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/nav/groups/:id/delete', requireAdmin, requireCsrf, (req, res) => {
  try {
    deleteNavGroup(req.params.id);
    res.redirect('/admin/settings?navDeleted=1&tab=nav');
  } catch (error) {
    res.redirect(`/admin/settings?tab=nav&error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/nav/groups/reorder', requireCsrf, (req, res) => {
  try {
    const order = String(req.body.order || '').split(',').filter(Boolean);
    reorderNavGroups(order);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message || '排序失败' });
  }
});

function removeNavIcon(icon) {
  if (!icon || !icon.startsWith('/nav-icon/')) return;
  const filename = path.basename(icon);
  return fs.unlink(path.join(config.navIconDir, filename)).catch(() => {});
}

function chooseNavIcon(req) {
  const text = String(req.body.iconText || '').trim();
  if (req.file) return `/nav-icon/${req.file.filename}`;
  if (text) return text;
  if (req.body.resetIcon === '1' || req.body.keepIcon !== '1') return '';
  return undefined;
}

function saveNavLink(req, res, isUpdate) {
  navIconUpload.single('iconFile')(req, res, async (error) => {
    if (error) {
      return res.redirect(`/admin/nav?error=${encodeURIComponent(error.message)}`);
    }
    if (!req.body?._csrf || req.body._csrf !== req.csrfToken) {
      await removeNavIcon(req.file ? `/nav-icon/${req.file.filename}` : '');
      return res.redirect('/admin/nav?error=' + encodeURIComponent('表单已过期，请刷新后重试'));
    }

    try {
      const icon = chooseNavIcon(req);
      if (isUpdate) {
        const result = await updateNavLink(req.params.id, {
          name: req.body.name,
          url: req.body.url,
          icon
        });
        if (result.previousIcon !== result.icon) await removeNavIcon(result.previousIcon);
      } else {
        await createNavLink({
          name: req.body.name,
          url: req.body.url,
          icon
        });
      }
      res.redirect('/admin/nav?saved=1');
    } catch (saveError) {
      await removeNavIcon(req.file ? `/nav-icon/${req.file.filename}` : '');
      res.redirect(`/admin/nav?error=${encodeURIComponent(saveError.message)}`);
    }
  });
}

router.post('/admin/nav/links', (req, res) => {
  saveNavLink(req, res, false);
});

router.post('/admin/nav/links/:id/update', (req, res) => {
  saveNavLink(req, res, true);
});

router.post('/admin/nav/links/:id/delete', requireCsrf, async (req, res) => {
  try {
    const link = deleteNavLink(req.params.id);
    await removeNavIcon(link && link.icon);
    res.redirect('/admin/nav?deleted=1');
  } catch (error) {
    res.redirect(`/admin/nav?error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/nav/links/reorder', requireCsrf, (req, res) => {
  try {
    const order = String(req.body.order || '').split(',').filter(Boolean);
    reorderNavLinks(order);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message || '排序失败' });
  }
});

module.exports = router;

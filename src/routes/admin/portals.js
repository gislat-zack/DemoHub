const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../../config');
const { listSites, getSite } = require('../../services/siteStore');
const { requireAdmin, requireCsrf } = require('../../middleware/auth');
const { portalAdminPage } = require('../../views/portalAdminPage');
const portalStore = require('../../services/portalStore');
const settingsStore = require('../../services/settingsStore');

const router = express.Router();

const portalLogoUpload = multer({
  storage: multer.diskStorage({
    destination: config.logoDir,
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
      cb(new Error('Logo 仅支持 png、jpg、gif、svg、webp'));
      return;
    }
    cb(null, true);
  }
});

router.get('/admin/portals', requireAdmin, (req, res) => {
  res.send(portalAdminPage({
    portals: portalStore.listPortals(),
    sites: listSites(),
    selectedPortal: null,
    query: req.query,
    currentUser: req.currentUser,
    csrfToken: req.csrfToken,
    settings: req.appSettings,
    dataSize: req.dataSize,
    diskStats: req.diskStats
  }));
});

router.get('/admin/portals/:id', requireAdmin, (req, res) => {
  const portal = portalStore.getPortal(req.params.id);
  if (!portal) return res.redirect('/admin/portals');
  res.send(portalAdminPage({
    portals: portalStore.listPortals(),
    sites: listSites(),
    selectedPortal: portal,
    pages: portalStore.listPages(portal.id),
    query: req.query,
    currentUser: req.currentUser,
    csrfToken: req.csrfToken,
    settings: req.appSettings,
    dataSize: req.dataSize,
    diskStats: req.diskStats
  }));
});

router.post('/admin/portals', requireAdmin, requireCsrf, (req, res) => {
  try {
    const slug = portalStore.validateSlug((req.body.slug || '').trim());
    const name = (req.body.name || '').trim();
    if (!name) throw new Error('请填写门户名称');
    const created = portalStore.createPortal({
      slug,
      name: name.slice(0, 50),
      description: (req.body.description || '').trim().slice(0, 200),
      theme: normalizePortalAccent(req.body.theme),
      layout: req.body.layout === 'sidebar' ? 'sidebar' : 'topbar',
      loginRequired: req.body.loginRequired === 'on',
      loginMessage: (req.body.loginMessage || '').trim().slice(0, 200)
    });
    res.redirect(`/admin/portals/${created.id}?created=1`);
  } catch (error) {
    res.redirect(`/admin/portals?create=1&error=${encodeURIComponent(error.message)}`);
  }
});

function unlinkOwnedLogo(logoUrl) {
  if (!logoUrl || !String(logoUrl).startsWith('/logo/')) return Promise.resolve();
  const settings = settingsStore.getAll();
  if (logoUrl === settings.logo_url || logoUrl === settings.logo_small_url) return Promise.resolve();
  return fs.unlink(path.join(config.logoDir, path.basename(logoUrl))).catch(() => {});
}

router.post('/admin/portals/:id', requireAdmin, (req, res) => {
  portalLogoUpload.single('logo')(req, res, async (error) => {
    const fail = async (message) => {
      if (req.file) await fs.unlink(req.file.path).catch(() => {});
      return res.redirect(`/admin/portals/${req.params.id}?settings=1&error=${encodeURIComponent(message)}`);
    };

    if (error) {
      const message = error.code === 'LIMIT_FILE_SIZE' ? 'Logo 不能超过 2MB' : (error.message || 'Logo 上传失败');
      return fail(message);
    }
    if (!req.body?._csrf || req.body._csrf !== req.csrfToken) {
      return fail('表单已过期，请刷新后重试');
    }

    try {
      const portal = portalStore.getPortal(req.params.id);
      if (!portal) throw new Error('门户不存在');
      if (req.body.slug && req.body.slug !== portal.slug) {
        portalStore.validateSlug(req.body.slug);
      }
      let logoUrl = portal.logoUrl || '';
      if (req.body.removeLogo === 'on' || req.file) {
        await unlinkOwnedLogo(logoUrl);
        logoUrl = '';
      }
      if (req.file) logoUrl = `/logo/${req.file.filename}`;
      const loginRequired = req.body.loginRequired === 'on';
      portalStore.updatePortal(req.params.id, {
        slug: (req.body.slug || '').trim(),
        name: (req.body.name || '').trim().slice(0, 50),
        description: (req.body.description || '').trim().slice(0, 200),
        logo_url: logoUrl,
        theme: normalizePortalAccent(req.body.theme),
        layout: req.body.layout === 'sidebar' ? 'sidebar' : 'topbar',
        login_required: loginRequired ? 1 : 0,
        login_message: loginRequired ? (req.body.loginMessage || '').trim().slice(0, 200) : '',
        status: req.body.status === 'disabled' ? 'disabled' : 'active'
      });
      res.redirect(`/admin/portals/${req.params.id}?updated=1`);
    } catch (saveError) {
      return fail(saveError.message);
    }
  });
});

router.post('/admin/portals/:id/delete', requireAdmin, requireCsrf, async (req, res) => {
  try {
    const portal = portalStore.getPortal(req.params.id);
    if (portal) await unlinkOwnedLogo(portal.logoUrl);
    portalStore.deletePortal(req.params.id);
    res.redirect('/admin/portals?deleted=1');
  } catch (error) {
    res.redirect(`/admin/portals?error=${encodeURIComponent(error.message)}`);
  }
});

function normalizePortalAccent(value) {
  const accents = ['jingtai', 'lotus', 'vivid', 'newyear', 'soe', 'ink', 'fashion', 'china', 'youth'];
  const legacy = {
    blue: 'jingtai', light: 'jingtai', white: 'jingtai',
    red: 'vivid', orange: 'vivid',
    green: 'lotus',
    cyan: 'fashion', purple: 'fashion',
    dark: 'ink'
  };
  const mapped = legacy[value] || value;
  return accents.includes(mapped) ? mapped : 'jingtai';
}

function readPortalLink(body) {
  const linkType = body.linkType === 'url' ? 'url' : 'site';
  if (linkType === 'url') {
    return {
      linkType,
      siteId: null,
      externalUrl: portalStore.validateExternalUrl(body.externalUrl),
      openMode: body.openMode === 'blank' ? 'blank' : 'embed'
    };
  }
  const siteId = (body.siteId || '').trim();
  if (!siteId || !getSite(siteId)) throw new Error('请选择关联的站点');
  return { linkType, siteId, externalUrl: '', openMode: 'embed' };
}

router.post('/admin/portals/:id/pages', requireAdmin, requireCsrf, (req, res) => {
  try {
    const portal = portalStore.getPortal(req.params.id);
    if (!portal) throw new Error('门户不存在');
    const title = (req.body.title || '').trim();
    if (!title) throw new Error('请填写页面名称');
    const link = readPortalLink(req.body);
    const routePath = portalStore.resolveRoutePath(portal.id, req.body.routePath, { title });
    const isDefault = req.body.isDefault === 'on';
    const asRoot = req.body.asRoot === '1';
    const parentId = asRoot ? null : ((req.body.parentId || '').trim() || null);
    if (parentId) {
      const parent = portalStore.getPage(parentId);
      if (!parent || parent.portalId !== portal.id) throw new Error('上级导航不存在');
    }
    portalStore.createPage({
      portalId: portal.id,
      parentId,
      siteId: link.siteId,
      routePath,
      title: title.slice(0, 60),
      icon: (req.body.icon || '').trim().slice(0, 30),
      isDefault,
      sortOrder: Number(req.body.sortOrder || 0),
      visible: req.body.visible === 'on',
      linkType: link.linkType,
      externalUrl: link.externalUrl,
      openMode: link.openMode
    });
    res.redirect(`/admin/portals/${req.params.id}?pageAdded=1`);
  } catch (error) {
    const back = new URLSearchParams({ add: '1', error: error.message });
    if (req.body.asRoot === '1') back.set('asRoot', '1');
    else if ((req.body.parentId || '').trim()) back.set('parent', (req.body.parentId || '').trim());
    res.redirect(`/admin/portals/${req.params.id}?${back}`);
  }
});

router.post('/admin/portals/:id/pages/:pageId', requireAdmin, requireCsrf, (req, res) => {
  try {
    const page = portalStore.getPage(req.params.pageId);
    if (!page) throw new Error('页面不存在');
    const link = readPortalLink(req.body);
    const parentId = (req.body.parentId || '').trim() || null;
    if (parentId) {
      const pages = portalStore.listPages(req.params.id);
      const byId = new Map(pages.map((item) => [item.id, item]));
      if (!byId.has(parentId)) throw new Error('上级导航不存在');
      let cursor = parentId;
      const seen = new Set();
      while (cursor) {
        if (cursor === page.id || seen.has(cursor)) throw new Error('上级导航不能选自己或子导航');
        seen.add(cursor);
        cursor = byId.get(cursor) ? byId.get(cursor).parentId : null;
      }
    }
    const updates = {
      parent_id: parentId,
      site_id: link.siteId,
      route_path: portalStore.resolveRoutePath(req.params.id, req.body.routePath, {
        title: req.body.title,
        excludePageId: page.id
      }),
      title: (req.body.title || '').trim().slice(0, 60),
      icon: (req.body.icon || '').trim().slice(0, 30),
      is_default: req.body.isDefault === 'on' ? 1 : 0,
      sort_order: Number(req.body.sortOrder || 0),
      visible: req.body.visible === 'on' ? 1 : 0,
      link_type: link.linkType,
      external_url: link.externalUrl,
      open_mode: link.openMode
    };
    portalStore.updatePage(req.params.pageId, updates);
    res.redirect(`/admin/portals/${req.params.id}?pageUpdated=1`);
  } catch (error) {
    res.redirect(`/admin/portals/${req.params.id}?page=${req.params.pageId}&error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/portals/:id/pages/:pageId/delete', requireAdmin, requireCsrf, (req, res) => {
  try {
    portalStore.deletePage(req.params.pageId);
    res.redirect(`/admin/portals/${req.params.id}?pageDeleted=1`);
  } catch (error) {
    res.redirect(`/admin/portals/${req.params.id}?error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/portals/:id/pages/reorder', requireAdmin, requireCsrf, (req, res) => {
  try {
    const order = String(req.body.order || '').split(',').filter(Boolean);
    portalStore.reorderPages(req.params.id, order);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;

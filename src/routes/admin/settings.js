const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../../config');
const settingsStore = require('../../services/settingsStore');
const { requireAdmin, requireCsrf } = require('../../middleware/auth');
const { settingsPage } = require('../../views/settingsPage');
const { listGroups: listNavGroups } = require('../../services/navStore');
const { listTokens, createToken, revokeToken, deleteToken } = require('../../services/apiTokenStore');
const { encryptToken } = require('../../services/tokenCipher');
const netlifyService = require('../../services/netlify');
const updater = require('../../services/updater');
const { normalizeShareBase, adminRedirect } = require('./lib');

function buildSkillDownloadUrl(req) {
  return `${req.protocol}://${req.get('host')}/skill/demohub-publish.zip`;
}

const router = express.Router();

const logoUpload = multer({
  storage: multer.diskStorage({
    destination: config.logoDir,
    filename(_req, file, cb) {
      const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
      cb(null, `${crypto.randomUUID()}${ext}`);
    }
  }),
  limits: {
    fileSize: 2 * 1024 * 1024,
    files: 3
  },
  fileFilter(_req, file, cb) {
    const allowed = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp'];
    const ext = path.extname(file.originalname || '').toLowerCase();
    cb(null, allowed.includes(ext));
  }
});

router.get('/admin/settings', requireAdmin, (req, res) => {
  try {
    const settings = settingsStore.getAll();
    const netlifyHasToken = Boolean(settings.netlify_token);
    const updateHasToken = Boolean(settings.update_token);
    // 敏感 Token 只判断是否存在，不传入视图
    delete settings.netlify_token;
    delete settings.update_token;

    res.send(settingsPage({
      settings,
      query: req.query,
      currentUser: req.currentUser,
      csrfToken: req.csrfToken,
      dataSize: req.dataSize,
      diskStats: req.diskStats,
      currentDataDir: config.dataDir,
      navGroups: listNavGroups(),
      apiTokens: listTokens(),
      skillDownloadUrl: buildSkillDownloadUrl(req),
      netlify: { hasToken: netlifyHasToken },
      update: { ...updater.getPublicSettings(), hasToken: updateHasToken }
    }));
  } catch (error) {
    res.redirect(adminRedirect({ error: error.message }));
  }
});

router.post('/admin/settings/api-tokens', requireAdmin, requireCsrf, (req, res) => {
  try {
    createToken({
      name: req.body.name,
      scopes: req.body.scopes,
      expiresDays: req.body.expiresDays
    });

    res.setHeader('Cache-Control', 'no-store');
    res.redirect('/admin/settings?tab=api&created=1');
  } catch (error) {
    res.redirect(`/admin/settings?tab=api&error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/settings/api-tokens/:id/revoke', requireAdmin, requireCsrf, (req, res) => {
  try {
    revokeToken(req.params.id);
    res.redirect('/admin/settings?tab=api&revoked=1');
  } catch (error) {
    res.redirect(`/admin/settings?tab=api&error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/settings/api-tokens/:id/delete', requireAdmin, requireCsrf, (req, res) => {
  try {
    deleteToken(req.params.id);
    res.redirect('/admin/settings?tab=api&deleted=1');
  } catch (error) {
    res.redirect(`/admin/settings?tab=api&error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/settings', requireAdmin, (req, res) => {
  logoUpload.fields([
    { name: 'logo', maxCount: 1 },
    { name: 'logoSmall', maxCount: 1 },
    { name: 'loginBg', maxCount: 1 }
  ])(req, res, async (error) => {
    const uploaded = []
      .concat((req.files && req.files.logo) || [])
      .concat((req.files && req.files.logoSmall) || [])
      .concat((req.files && req.files.loginBg) || []);

    if (error) {
      await Promise.all(uploaded.map((file) => fs.unlink(file.path).catch(() => {})));
      return res.redirect('/admin/settings?error=' + encodeURIComponent(error.message));
    }

    // CSRF check must happen AFTER multer parses the multipart body
    if (!req.body?._csrf || req.body._csrf !== req.csrfToken) {
      await Promise.all(uploaded.map((file) => fs.unlink(file.path).catch(() => {})));
      return res.redirect('/admin/settings?error=' + encodeURIComponent('表单已过期，请刷新后重试'));
    }

    try {
      const section = ['basic', 'logo', 'login', 'theme', 'register', 'share', 'netlify', 'update'].includes(req.body.section) ? req.body.section : 'basic';
      const back = (extra = {}) => {
        const params = new URLSearchParams({ tab: section, ...extra });
        return `/admin/settings?${params.toString()}`;
      };
      const updates = {};

      if (section === 'basic') {
        const siteName = (req.body.siteName || '').trim();
        if (!siteName) {
          await Promise.all(uploaded.map((file) => fs.unlink(file.path).catch(() => {})));
          return res.redirect(back({ error: '请填写系统名称' }));
        }
        updates.site_name = siteName.slice(0, 50);
        updates.site_subtitle = (req.body.siteSubtitle || '').trim().slice(0, 40);
      } else if (section === 'logo') {
        updates.logo_display = req.body.logoDisplay === 'large' ? 'large' : 'small';
        async function applyLogo(field, settingKey) {
          const file = req.files && req.files[field] && req.files[field][0];
          if (!file) return;
          const oldLogo = settingsStore.get(settingKey, '');
          if (oldLogo && oldLogo.startsWith('/logo/')) {
            await fs.unlink(path.join(config.logoDir, path.basename(oldLogo))).catch(() => {});
          }
          updates[settingKey] = `/logo/${file.filename}`;
        }
        await applyLogo('logo', 'logo_url');
        await applyLogo('logoSmall', 'logo_small_url');
      } else if (section === 'login') {
        const file = req.files && req.files.loginBg && req.files.loginBg[0];
        const current = settingsStore.get('login_bg_url', '');
        if (req.body.removeLoginBg === '1' && !file) {
          if (current.startsWith('/logo/')) {
            await fs.unlink(path.join(config.logoDir, path.basename(current))).catch(() => {});
          }
          updates.login_bg_url = '';
        }
        if (file) {
          if (current.startsWith('/logo/')) {
            await fs.unlink(path.join(config.logoDir, path.basename(current))).catch(() => {});
          }
          updates.login_bg_url = `/logo/${file.filename}`;
        }
      } else if (section === 'register') {
        updates.allow_register = req.body.allowRegister === '1' ? '1' : '0';
      } else if (section === 'share') {
        updates.public_base_url = normalizeShareBase(req.body.publicBaseUrl);
        updates.public_sites_base_url = normalizeShareBase(req.body.publicSitesBaseUrl);
      } else if (section === 'netlify') {
        updates.netlify_site_prefix = (req.body.netlifySitePrefix || 'demohub').trim().slice(0, 40) || 'demohub';
        if (req.body.netlifyTokenClear === '1') {
          updates.netlify_token = '';
        }
        const netlifyToken = (req.body.netlifyToken || '').trim();
        if (netlifyToken) updates.netlify_token = encryptToken(netlifyToken);
      } else if (section === 'update') {
        const repo = (req.body.updateRepo || '').trim();
        if (repo && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
          throw new Error('仓库格式应为 owner/repo');
        }
        updates.update_enabled = req.body.updateEnabled === '1' ? '1' : '0';
        updates.update_repo = repo || updater.DEFAULT_REPO;
        updates.update_branch = (req.body.updateBranch || 'main').trim().slice(0, 100) || 'main';
        if (req.body.updateTokenClear === '1') {
          updates.update_token = '';
        }
        const updateToken = (req.body.updateToken || '').trim();
        if (updateToken) updates.update_token = encryptToken(updateToken);
      } else {
        updates.theme = req.body.theme === 'dark' ? 'dark' : 'light';
      }

      settingsStore.setMany(updates);
      return res.redirect(back({ updated: '1' }));
    } catch (saveError) {
      await Promise.all(uploaded.map((file) => fs.unlink(file.path).catch(() => {})));
      return res.redirect('/admin/settings?error=' + encodeURIComponent(saveError.message));
    }
  });
});

router.post('/admin/settings/netlify/test', requireAdmin, requireCsrf, async (req, res) => {
  try {
    await netlifyService.testConnection();
    res.redirect('/admin/settings?tab=netlify&tested=1');
  } catch (error) {
    res.redirect(`/admin/settings?tab=netlify&error=${encodeURIComponent(error.message || '连接失败')}`);
  }
});

router.post('/admin/settings/update/check', requireAdmin, requireCsrf, async (req, res) => {
  try {
    const state = await updater.checkForUpdate();
    res.redirect(`/admin/settings?tab=update&${state.available ? 'updateAvailable=1' : 'checked=1'}`);
  } catch (error) {
    res.redirect(`/admin/settings?tab=update&error=${encodeURIComponent(error.message || '检查更新失败')}`);
  }
});

router.post('/admin/settings/update/apply', requireAdmin, requireCsrf, (req, res) => {
  try {
    const job = updater.startApplyJob();
    res.redirect(`/admin/settings?tab=update&updateJob=${encodeURIComponent(job.id)}`);
  } catch (error) {
    res.redirect(`/admin/settings?tab=update&error=${encodeURIComponent(error.message || '更新失败')}`);
  }
});

router.get('/admin/settings/update/status', requireAdmin, (req, res) => {
  const job = updater.getApplyJob(String(req.query.jobId || ''));
  if (!job) {
    res.status(404).json({ error: '任务不存在或已过期' });
    return;
  }
  res.json({ id: job.id, status: job.status, message: job.message, error: job.error });
});

router.post('/admin/settings/data-dir', requireAdmin, requireCsrf, (req, res) => {
  try {
    const newPath = (req.body.dataDir || '').trim();
    const { writeConfig, getProjectRoot } = require('../../services/configFile');

    if (newPath) {
      const resolved = path.resolve(newPath);
      const parentDir = path.dirname(resolved);
      if (!fsSync.existsSync(parentDir)) {
        throw new Error('父目录不存在: ' + parentDir);
      }
      writeConfig(getProjectRoot(), { data_dir: resolved });
    } else {
      const cfg = { ...require('../../services/configFile').readConfig(getProjectRoot()) };
      delete cfg.data_dir;
      writeConfig(getProjectRoot(), cfg);
    }

    return res.redirect('/admin/settings?configSaved=1&tab=storage');
  } catch (error) {
    return res.redirect('/admin/settings?tab=storage&error=' + encodeURIComponent(error.message));
  }
});

module.exports = router;

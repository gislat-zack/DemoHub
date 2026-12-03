const express = require('express');
const {
  listUsers,
  approveUser,
  rejectUser,
  disableUser,
  createUserByAdmin
} = require('../../services/authService');
const { requireAdmin, requireCsrf } = require('../../middleware/auth');
const { usersPage } = require('../../views/usersPage');

const router = express.Router();

router.post('/admin/users', requireAdmin, requireCsrf, async (req, res) => {
  try {
    if (req.body.password !== req.body.confirmPassword) {
      throw new Error('两次输入的密码不一致');
    }
    await createUserByAdmin({
      username: req.body.username,
      password: req.body.password,
      role: req.body.role,
      adminId: req.currentUser.id
    });
    res.redirect('/admin/users?created=1');
  } catch (error) {
    res.redirect(`/admin/users?error=${encodeURIComponent(error.message)}`);
  }
});

router.get('/admin/users', requireAdmin, (req, res) => {
  res.send(usersPage({
    users: listUsers(),
    query: req.query,
    currentUser: req.currentUser,
    csrfToken: req.csrfToken,
    settings: req.appSettings,
    dataSize: req.dataSize,
    diskStats: req.diskStats
  }));
});

router.post('/admin/users/:id/approve', requireAdmin, requireCsrf, (req, res) => {
  try {
    approveUser(req.params.id, req.currentUser.id);
    res.redirect('/admin/users?updated=1');
  } catch (error) {
    res.redirect(`/admin/users?error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/users/:id/reject', requireAdmin, requireCsrf, (req, res) => {
  try {
    rejectUser(req.params.id, req.currentUser.id);
    res.redirect('/admin/users?updated=1');
  } catch (error) {
    res.redirect(`/admin/users?error=${encodeURIComponent(error.message)}`);
  }
});

router.post('/admin/users/:id/disable', requireAdmin, requireCsrf, (req, res) => {
  try {
    disableUser(req.params.id, req.currentUser.id);
    res.redirect('/admin/users?updated=1');
  } catch (error) {
    res.redirect(`/admin/users?error=${encodeURIComponent(error.message)}`);
  }
});

module.exports = router;

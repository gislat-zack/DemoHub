const express = require('express');
const path = require('path');
const config = require('./config');
const { initDb } = require('./db');
const { attachCurrentUser } = require('./middleware/auth');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const apiRoutes = require('./routes/api');
const skillRoutes = require('./routes/skill');
const portalRoutes = require('./routes/portal');
const { startMaintenance } = require('./services/maintenance');
const { getSiteBase } = require('./services/siteUrl');
const { startSiteServer } = require('./siteServer');
const { startAutoCheck } = require('./services/updater');

process.on('unhandledRejection', (reason) => {
  console.error('未处理的 Promise 拒绝：', reason);
});

process.on('uncaughtException', (error) => {
  console.error('未捕获异常：', error);
  process.exit(1);
});

async function main() {
  await initDb();
  startMaintenance();
  startAutoCheck();
  const siteServer = await startSiteServer();

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.urlencoded({ extended: false }));
  app.use(attachCurrentUser);
  app.use('/portal-static', express.static(path.join(__dirname, 'public'), { fallthrough: false }));
  app.use('/brand', express.static(path.join(__dirname, 'public', 'brand'), { maxAge: '7d' }));

  app.use(authRoutes);
  app.use('/api/v1', apiRoutes);
  app.use('/skill', skillRoutes);
  app.use('/portal', portalRoutes);
  app.use(adminRoutes);
  // 站点改由独立端口提供，这里只保留旧链接的跳转，避免历史书签失效
  app.use('/sites', (req, res) => {
    res.redirect(302, `${getSiteBase(req)}${req.originalUrl}`);
  });

  app.use((req, res) => {
    res.status(404).send('页面不存在');
  });

  app.use((error, req, res, _next) => {
    const status = Number(error.status || error.statusCode) || 500;
    if (status >= 500) {
      console.error(error);
    }
    if (res.headersSent) return;
    res.status(status).type('text/plain; charset=utf-8')
      .send(status === 404 ? '页面不存在' : (status < 500 ? '请求无法完成' : '服务器错误'));
  });

  const server = app.listen(config.port, config.host, () => {
    console.log(`Static HTML Host running at http://${config.host}:${config.port}/admin`);
    console.log(`站点访问地址：http://${config.sitesHost}:${config.sitesPort}/sites/{siteId}/`);
  });

  const shutdown = () => {
    siteServer.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('启动失败：', error);
  process.exit(1);
});

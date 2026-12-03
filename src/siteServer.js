const express = require('express');
const config = require('./config');
const siteRoutes = require('./routes/sites');

function createSiteApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use('/sites', siteRoutes);

  app.use((req, res) => {
    res.status(404).type('text/plain; charset=utf-8').send('页面不存在');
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

  return app;
}

function startSiteServer() {
  if (config.sitesPort === config.port) {
    throw new Error('SITES_PORT 不能与 PORT 相同，站点需要运行在独立端口');
  }

  return new Promise((resolve, reject) => {
    const server = createSiteApp().listen(config.sitesPort, config.sitesHost, () => resolve(server));
    server.on('error', reject);
  });
}

module.exports = {
  createSiteApp,
  startSiteServer
};

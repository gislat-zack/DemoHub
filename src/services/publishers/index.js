'use strict';

const jobs = require('./jobs');

const providers = [
  require('./netlify'),
  require('./vercel'),
  require('./cloudflare'),
  require('./github')
];

const byId = new Map(providers.map((provider) => [provider.id, provider]));

function getProvider(id) {
  return byId.get(String(id || '')) || null;
}

function listProviders() {
  return providers.map((provider) => ({
    id: provider.id,
    label: provider.label,
    icon: provider.icon,
    configured: provider.isConfigured()
  }));
}

function listConfigured() {
  return listProviders().filter((provider) => provider.configured);
}

function isConfigured(id) {
  const provider = getProvider(id);
  return Boolean(provider && provider.isConfigured());
}

function startDeployJob(providerId, options) {
  const provider = getProvider(providerId);
  if (!provider) throw new Error('不支持的发布渠道');
  if (!provider.isConfigured()) throw new Error(`请先在系统设置中配置 ${provider.label}`);
  return provider.startDeployJob(options);
}

async function testConnection(providerId) {
  const provider = getProvider(providerId);
  if (!provider) throw new Error('不支持的发布渠道');
  return provider.testConnection();
}

module.exports = {
  getProvider,
  listProviders,
  listConfigured,
  isConfigured,
  startDeployJob,
  testConnection,
  getJob: jobs.getJob,
  publicJob: jobs.publicJob
};

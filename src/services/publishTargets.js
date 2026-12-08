'use strict';

const { getDb } = require('../db');

function nowIso() {
  return new Date().toISOString();
}

function normalizeRow(row) {
  if (!row) return null;
  return {
    siteId: row.siteId,
    provider: row.provider,
    remoteId: row.remoteId,
    remoteName: row.remoteName,
    url: row.url,
    adminUrl: row.adminUrl,
    lastDeployId: row.lastDeployId,
    lastState: row.lastState,
    lastDeployedAt: row.lastDeployedAt,
    updatedAt: row.updatedAt
  };
}

function selectTarget(siteId, provider) {
  return normalizeRow(getDb().prepare(`
    SELECT
      site_id AS siteId,
      provider,
      remote_id AS remoteId,
      remote_name AS remoteName,
      url,
      admin_url AS adminUrl,
      last_deploy_id AS lastDeployId,
      last_state AS lastState,
      last_deployed_at AS lastDeployedAt,
      updated_at AS updatedAt
    FROM publish_targets
    WHERE site_id = ? AND provider = ?
  `).get(siteId, provider));
}

function getTarget(siteId, provider) {
  return selectTarget(siteId, provider);
}

function getTargetsForSite(siteId) {
  const rows = getDb().prepare(`
    SELECT
      site_id AS siteId,
      provider,
      remote_id AS remoteId,
      remote_name AS remoteName,
      url,
      admin_url AS adminUrl,
      last_deploy_id AS lastDeployId,
      last_state AS lastState,
      last_deployed_at AS lastDeployedAt,
      updated_at AS updatedAt
    FROM publish_targets
    WHERE site_id = ?
  `).all(siteId);
  const result = {};
  for (const row of rows) result[row.provider] = normalizeRow(row);
  return result;
}

function listTargets() {
  const rows = getDb().prepare(`
    SELECT
      site_id AS siteId,
      provider,
      remote_id AS remoteId,
      remote_name AS remoteName,
      url,
      admin_url AS adminUrl,
      last_deploy_id AS lastDeployId,
      last_state AS lastState,
      last_deployed_at AS lastDeployedAt,
      updated_at AS updatedAt
    FROM publish_targets
  `).all();

  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.siteId)) map.set(row.siteId, {});
    map.get(row.siteId)[row.provider] = normalizeRow(row);
  }
  return map;
}

function saveTarget(siteId, provider, data = {}) {
  const current = selectTarget(siteId, provider) || {};
  const value = {
    siteId,
    provider,
    remoteId: data.remoteId == null ? (current.remoteId || '') : String(data.remoteId),
    remoteName: data.remoteName == null ? (current.remoteName || '') : String(data.remoteName),
    url: data.url == null ? (current.url || '') : String(data.url),
    adminUrl: data.adminUrl == null ? (current.adminUrl || '') : String(data.adminUrl),
    lastDeployId: data.lastDeployId == null ? (current.lastDeployId || '') : String(data.lastDeployId),
    lastState: data.lastState == null ? (current.lastState || '') : String(data.lastState),
    lastDeployedAt: data.lastDeployedAt == null ? (current.lastDeployedAt || null) : data.lastDeployedAt,
    updatedAt: nowIso()
  };

  getDb().prepare(`
    INSERT INTO publish_targets (
      site_id, provider, remote_id, remote_name, url, admin_url,
      last_deploy_id, last_state, last_deployed_at, updated_at
    ) VALUES (
      @siteId, @provider, @remoteId, @remoteName, @url, @adminUrl,
      @lastDeployId, @lastState, @lastDeployedAt, @updatedAt
    )
    ON CONFLICT(site_id, provider) DO UPDATE SET
      remote_id = excluded.remote_id,
      remote_name = excluded.remote_name,
      url = excluded.url,
      admin_url = excluded.admin_url,
      last_deploy_id = excluded.last_deploy_id,
      last_state = excluded.last_state,
      last_deployed_at = excluded.last_deployed_at,
      updated_at = excluded.updated_at
  `).run(value);

  return value;
}

module.exports = {
  getTarget,
  getTargetsForSite,
  listTargets,
  saveTarget
};

const { getDb } = require('../db');
const { getSite, updateSiteContent } = require('./siteStore');
const { stageFileUpload, stageFolderUpload } = require('./uploadService');
const { createVersion, getVersion, pruneVersions } = require('./siteVersionStore');
const { getDirectoryStats, removeDir } = require('./fileUtils');

const VERSION_RETENTION = Number(process.env.DEMOHUB_VERSION_RETENTION || 20);

function httpError(message, status = 400, code = 'BAD_REQUEST') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

async function updateSiteFromUpload(siteId, { file, files, entryFile, tokenId }) {
  const site = getSite(siteId);
  if (!site) throw httpError('站点不存在', 404, 'NOT_FOUND');

  const list = Array.isArray(files) ? files.filter(Boolean) : [];
  if (!list.length && !file) throw httpError('请上传文件', 400, 'NO_FILE');

  const staged = list.length
    ? await stageFolderUpload(list, { entryFile })
    : await stageFileUpload(file, { entryFile });

  let stats;
  try {
    stats = await getDirectoryStats(staged.siteDir);
  } catch (error) {
    await removeDir(staged.siteDir);
    throw error;
  }

  const nextVersion = Number(site.currentVersion || 1) + 1;
  try {
    const run = getDb().transaction(() => {
      createVersion({
        siteId,
        version: nextVersion,
        rootPath: staged.siteDir,
        entryFile: staged.entryFile,
        sizeBytes: stats.sizeBytes,
        fileCount: stats.fileCount,
        source: 'api',
        tokenId
      });
      updateSiteContent(siteId, {
        rootPath: staged.siteDir,
        entryFile: staged.entryFile,
        sizeBytes: stats.sizeBytes,
        fileCount: stats.fileCount,
        currentVersion: nextVersion,
        source: 'api'
      });
    });
    run();
  } catch (error) {
    await removeDir(staged.siteDir);
    throw error;
  }

  await pruneVersions(siteId, VERSION_RETENTION, nextVersion);
  return { site: getSite(siteId), version: nextVersion };
}

function rollbackSite(siteId, version) {
  const site = getSite(siteId);
  if (!site) throw httpError('站点不存在', 404, 'NOT_FOUND');

  const target = getVersion(siteId, version);
  if (!target) throw httpError('版本不存在', 404, 'VERSION_NOT_FOUND');

  updateSiteContent(siteId, {
    rootPath: target.rootPath,
    entryFile: target.entryFile,
    sizeBytes: target.sizeBytes,
    fileCount: target.fileCount,
    currentVersion: target.version
  });

  return { site: getSite(siteId), version: target.version };
}

module.exports = {
  VERSION_RETENTION,
  httpError,
  updateSiteFromUpload,
  rollbackSite
};

const { getDb } = require('../db');

const INTERVAL_MS = 6 * 60 * 60 * 1000;
const VISIT_RETENTION_DAYS = 180;
let timer = null;

function cleanupOnce() {
  const db = getDb();
  const now = new Date().toISOString();
  const visitCutoff = new Date(Date.now() - VISIT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  try {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  } catch (error) {
    console.error('清理过期会话失败：', error.message);
  }
  try {
    db.prepare('DELETE FROM visits WHERE visited_at <= ?').run(visitCutoff);
  } catch (error) {
    console.error('清理历史访问记录失败：', error.message);
  }
}

function startMaintenance() {
  cleanupOnce();
  if (timer) return;
  timer = setInterval(cleanupOnce, INTERVAL_MS);
  timer.unref();
}

module.exports = {
  startMaintenance,
  cleanupOnce
};

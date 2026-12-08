'use strict';

const crypto = require('crypto');

const JOB_RETENTION = 50;
const jobs = new Map();

function nowIso() {
  return new Date().toISOString();
}

function pruneJobs() {
  if (jobs.size <= JOB_RETENTION) return;
  const sorted = [...jobs.values()].sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  while (jobs.size > JOB_RETENTION) {
    const oldest = sorted.shift();
    if (!oldest) break;
    jobs.delete(oldest.id);
  }
}

function createJob({ siteId, provider, providerLabel, version }) {
  for (const existing of jobs.values()) {
    if (existing.siteId === siteId && existing.provider === provider && existing.status === 'running') {
      return { job: existing, created: false };
    }
  }

  const job = {
    id: crypto.randomUUID(),
    siteId,
    provider,
    providerLabel,
    version,
    status: 'running',
    message: '准备发布',
    url: '',
    error: '',
    warning: '',
    startedAt: nowIso()
  };
  jobs.set(job.id, job);
  pruneJobs();
  return { job, created: true };
}

function getJob(jobId, siteId) {
  const job = jobs.get(String(jobId || ''));
  if (!job) return null;
  if (siteId && job.siteId !== siteId) return null;
  return job;
}

function publicJob(job) {
  if (!job) return null;
  return {
    id: job.id,
    provider: job.provider,
    providerLabel: job.providerLabel,
    status: job.status,
    message: job.message,
    url: job.url,
    error: job.error
  };
}

module.exports = {
  createJob,
  getJob,
  publicJob
};

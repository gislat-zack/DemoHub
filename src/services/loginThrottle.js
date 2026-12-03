const WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const BLOCK_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 5000;

const buckets = new Map();

function bucketKey(req, username) {
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  return `${ip}|${String(username || '').trim().toLowerCase()}`;
}

function prune(now) {
  if (buckets.size <= MAX_ENTRIES) return;
  for (const [key, bucket] of buckets) {
    if (bucket.blockedUntil <= now && now - bucket.firstAt > WINDOW_MS) {
      buckets.delete(key);
    }
  }
}

function checkLoginThrottle(req, username) {
  const now = Date.now();
  const bucket = buckets.get(bucketKey(req, username));
  if (!bucket) return { allowed: true };
  if (bucket.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((bucket.blockedUntil - now) / 1000)
    };
  }
  return { allowed: true };
}

function recordLoginFailure(req, username) {
  const now = Date.now();
  const key = bucketKey(req, username);
  let bucket = buckets.get(key);
  if (!bucket || now - bucket.firstAt > WINDOW_MS) {
    bucket = { firstAt: now, count: 0, blockedUntil: 0 };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count >= MAX_ATTEMPTS) {
    bucket.blockedUntil = now + BLOCK_MS;
    bucket.count = 0;
    bucket.firstAt = now;
  }
  prune(now);
}

function resetLoginThrottle(req, username) {
  buckets.delete(bucketKey(req, username));
}

module.exports = {
  checkLoginThrottle,
  recordLoginFailure,
  resetLoginThrottle
};

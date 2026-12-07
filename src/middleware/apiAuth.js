const { getTokenByRaw, touchToken } = require('../services/apiTokenStore');

const RATE_LIMIT_PER_MINUTE = 120;
const RATE_BUCKETS_MAX = 5000;
const rateBuckets = new Map();

function apiError(res, status, code, message) {
  res.status(status).json({ error: { code, message } });
}

function checkRate(tokenId) {
  const now = Date.now();
  let bucket = rateBuckets.get(tokenId);
  if (!bucket || now - bucket.start >= 60 * 1000) {
    bucket = { start: now, count: 0 };
    rateBuckets.set(tokenId, bucket);
  }
  bucket.count += 1;

  if (rateBuckets.size > RATE_BUCKETS_MAX) {
    for (const [key, value] of rateBuckets) {
      if (now - value.start >= 60 * 1000) rateBuckets.delete(key);
    }
  }

  return bucket.count <= RATE_LIMIT_PER_MINUTE;
}

function requireApiToken(req, res, next) {
  const header = String(req.headers.authorization || '');
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    apiError(res, 401, 'UNAUTHORIZED', '缺少 Bearer Token');
    return;
  }

  let token;
  try {
    token = getTokenByRaw(match[1].trim());
  } catch (_error) {
    apiError(res, 500, 'TOKEN_LOOKUP_FAILED', 'Token 校验失败');
    return;
  }

  if (!token) {
    apiError(res, 401, 'UNAUTHORIZED', 'Token 无效、已过期或已吊销');
    return;
  }
  if (!checkRate(token.id)) {
    apiError(res, 429, 'RATE_LIMITED', '请求过于频繁，请稍后再试');
    return;
  }

  touchToken(token.id);
  req.apiToken = token;
  next();
}

function requireScope(scope) {
  return (req, res, next) => {
    if (req.apiToken && req.apiToken.scopes.includes(scope)) {
      next();
      return;
    }
    apiError(res, 403, 'FORBIDDEN', `缺少权限：${scope}`);
  };
}

module.exports = {
  apiError,
  requireApiToken,
  requireScope
};

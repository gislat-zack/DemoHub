const net = require('net');
const dns = require('dns/promises');

function isPrivateIp(address) {
  const ip = String(address || '').toLowerCase();
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    if (ip === '::1' || ip === '::') return true;
    if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
    const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return false;
  }
  return true;
}

async function isPublicHost(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (net.isIP(host)) return !isPrivateIp(host);
  if (/^localhost$/i.test(host) || /\.local$/i.test(host)) return false;
  try {
    const addresses = await dns.lookup(host, { all: true, verbatim: true });
    return addresses.length > 0 && addresses.every((item) => !isPrivateIp(item.address));
  } catch (_error) {
    return false;
  }
}

function scoreIconTag(tag) {
  const rel = (tag.match(/\brel\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
  if (!/icon/i.test(rel)) return -1;
  let score = 1;
  if (/apple-touch-icon/i.test(rel)) score = 4;
  else if (/\bicon\b/i.test(rel)) score = 3;
  const sizes = (tag.match(/\bsizes\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
  const size = Math.max(...sizes.split(/\s+/).map((part) => parseInt(part, 10) || 0), 0);
  if (size >= 32 && size <= 256) score += size / 256;
  if (/\.svg(\?|$)/i.test(tag)) score += 0.5;
  return score;
}

function pickIconHref(html) {
  const tags = String(html || '').match(/<link\b[^>]*>/gi) || [];
  let best = '';
  let bestScore = -1;
  for (const tag of tags) {
    const score = scoreIconTag(tag);
    if (score < 0) continue;
    const href = (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
    if (!href || href.startsWith('data:')) continue;
    if (score > bestScore) {
      bestScore = score;
      best = href;
    }
  }
  return best;
}

async function resolveFavicon(pageUrl) {
  let page;
  try {
    page = new URL(pageUrl);
  } catch {
    return '';
  }
  if (page.protocol !== 'http:' && page.protocol !== 'https:') return '';
  // 禁止访问内网 / 回环地址，避免被用来探测内网服务
  if (!(await isPublicHost(page.hostname))) return '';

  const fallback = `${page.origin}/favicon.ico`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(page.href, {
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'DemoHub/1.0'
      }
    });
    const type = response.headers.get('content-type') || '';
    if (!response.ok || !/html/i.test(type)) return fallback;
    const html = (await response.text()).slice(0, 250000);
    const href = pickIconHref(html);
    if (!href) return fallback;
    const resolved = new URL(href, response.url || page.href);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return fallback;
    return resolved.href;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  resolveFavicon
};

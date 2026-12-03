const test = require('node:test');
const assert = require('node:assert/strict');
const { checkLoginThrottle, recordLoginFailure, resetLoginThrottle } = require('../src/services/loginThrottle');

test('同一 IP + 用户名连续失败 10 次后会被拦截', () => {
  const req = { ip: '10.9.9.9' };
  const username = 'throttle-user-a';

  for (let i = 0; i < 9; i += 1) {
    recordLoginFailure(req, username);
  }
  assert.equal(checkLoginThrottle(req, username).allowed, true);

  recordLoginFailure(req, username);
  const blocked = checkLoginThrottle(req, username);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);

  resetLoginThrottle(req, username);
  assert.equal(checkLoginThrottle(req, username).allowed, true);
});

test('不同用户名互不影响', () => {
  const req = { ip: '10.9.9.10' };
  recordLoginFailure(req, 'user-b');
  assert.equal(checkLoginThrottle(req, 'user-c').allowed, true);
  resetLoginThrottle(req, 'user-b');
});

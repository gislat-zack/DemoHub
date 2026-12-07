const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const specPath = path.join(__dirname, '..', 'openapi.json');

test('openapi.json 可解析且包含核心接口', () => {
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf-8'));
  assert.equal(spec.openapi, '3.0.3');
  for (const route of ['/sites', '/sites/{id}', '/sites/{id}/versions', '/sites/{id}/rollback/{version}', '/whoami']) {
    assert.ok(spec.paths[route], `缺少接口 ${route}`);
  }
  assert.ok(spec.components.securitySchemes.bearerAuth);
  assert.ok(spec.components.schemas.UploadForm);
});

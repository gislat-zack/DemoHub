# DemoHub API Reference

Base URL: `http://<host>:3000/api/v1`

Authentication: `Authorization: Bearer <token>`

Tokens are created in DemoHub under System Settings -> API Access (系统设置 → API 访问). Scopes are `sites:read`, `sites:write`, and `sites:delete`. Tokens are shown once, stored as SHA-256, and can be revoked at any time. Rate limit is 120 requests per minute per token.

## Endpoints

| Method | Path | Scope | Purpose |
|---|---|---|---|
| GET | `/health` | none | Health check |
| GET | `/openapi.json` | none | OpenAPI 3.0 schema |
| GET | `/whoami` | valid token | Token name, scopes, expiry |
| GET | `/sites` | `sites:read` | List sites (`externalId`, `limit`, `offset`) |
| POST | `/sites` | `sites:write` | Publish a new site |
| GET | `/sites/{id}` | `sites:read` | Site detail and versions |
| PUT | `/sites/{id}` | `sites:write` | Publish a new version of an existing site |
| DELETE | `/sites/{id}` | `sites:delete` | Delete the site and all versions |
| GET | `/sites/{id}/versions` | `sites:read` | Version list |
| POST | `/sites/{id}/rollback/{version}` | `sites:write` | Switch the current version |

## Publish request

`POST /sites` and `PUT /sites/{id}` use `multipart/form-data`.

| Field | Type | Notes |
|---|---|---|
| `siteFile` | file | Single HTML, ZIP, MHTML, image, SVG, PDF, CSS, or JS |
| `siteFiles` | file[] | Multiple files for a folder upload |
| `sitePaths` | string | JSON array of relative paths, aligned with `siteFiles` |
| `entryFile` | string | Optional main HTML. Defaults to `index.html` at the root |
| `externalId` | string | Optional stable project ID. Duplicate creation returns 409 |
| `accessDays` | integer | Access expiry in days. Default 365, 0 means permanent |
| `folderName` | string | Display name for folder uploads |

Limits: 50 MB per file, 200 MB total, 1000 files, and ZIP traversal and entry limits enforced by the server.

## Site response

```json
{
  "id": "b00473fe-...",
  "url": "http://192.168.1.11:3001/sites/b00473fe-.../",
  "externalId": "proj-123",
  "version": 2,
  "entryFile": "index.html",
  "kind": "zip",
  "sizeBytes": 102400,
  "fileCount": 12,
  "source": "api",
  "accessDays": 365,
  "createdAt": "2026-12-03T10:00:00.000Z",
  "updatedAt": "2026-12-03T10:05:00.000Z"
}
```

`url` uses the site port (default 3001), not the admin port. `version` is the current version.

## Versions

`GET /sites/{id}/versions`:

```json
{
  "siteId": "b00473fe-...",
  "currentVersion": 2,
  "items": [
    {
      "version": 2,
      "url": "http://192.168.1.11:3001/sites/b00473fe-.../__versions__/2/",
      "entryFile": "index.html",
      "sizeBytes": 102400,
      "fileCount": 12,
      "source": "api",
      "createdAt": "2026-12-03T10:05:00.000Z"
    }
  ]
}
```

- Each `PUT` creates a new version directory and switches the live site after the database commit succeeds.
- The latest 20 versions are retained by default and the current version is always retained. Adjust with `DEMOHUB_VERSION_RETENTION` on the server.
- Version preview URLs use the reserved `/__versions__/{version}/` prefix on the site port.

## Errors

```json
{ "error": { "code": "EXTERNAL_ID_EXISTS", "message": "externalId 已存在，请使用 PUT /api/v1/sites/{id} 更新" } }
```

| Status | Meaning |
|---|---|
| 401 | Missing, invalid, expired, or revoked token |
| 403 | Token lacks the required scope |
| 404 | Site or version not found |
| 409 | `externalId` already exists |
| 413 | File exceeds the size limit |
| 429 | Rate limit exceeded |
| 400 | Invalid file, entry, or `sitePaths` |

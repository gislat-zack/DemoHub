---
name: demohub-publish
description: Publish and manage DemoHub static sites through its REST API. Use when an agent must upload, update, roll back, list, or delete DemoHub sites. Do not use for server settings or user administration.
---

# DemoHub Publish

Publish static projects to DemoHub through `/api/v1`. Uploading publishes immediately and returns a public URL. Every update creates a new version.

## Setup

Set these environment variables (never write the token into files):

```bash
export DEMOHUB_BASE_URL="http://127.0.0.1:3000"
export DEMOHUB_API_TOKEN="dh_..."
```

`DEMOHUB_BASE_URL` may include `/api/v1` or omit it; the CLI normalizes both. The token is created in DemoHub under System Settings -> API Access (系统设置 → API 访问), with scopes `sites:read`, `sites:write`, and optionally `sites:delete`.

## Commands

Run the bundled CLI with Node 18+:

```bash
node scripts/demohub.js whoami
node scripts/demohub.js list --external-id proj-1 --limit 20
node scripts/demohub.js get <siteId>
node scripts/demohub.js versions <siteId>
node scripts/demohub.js publish <file-or-directory> --external-id proj-1
node scripts/demohub.js update <siteId> <file-or-directory>
node scripts/demohub.js rollback <siteId> <version>
node scripts/demohub.js delete <siteId>
```

Flags: `--entry <path>` sets the main HTML file, `--access-days <n>` sets the expiry (0 means permanent), `--folder-name <name>` labels folder uploads, `--base <url>` and `--token <token>` override the environment.

The CLI outputs JSON. Success is `{ "ok": true, "data": ... }`; failure is `{ "ok": false, "status": 4xx, "error": { "code": "...", "message": "..." } }` and exit code 1.

## Workflow

1. Call `whoami` to confirm the token and scopes.
2. For a new project, run `publish <path>` with a stable `--external-id`.
3. Keep `data.id` and `data.url` from the response. `data.url` points at the site port, not the admin port.
4. To republish, call `update <siteId> <path>`; the response contains the new `version`.
5. To inspect or revert, call `versions` and `rollback`. Historical preview URLs are on the site port under `/sites/<id>/__versions__/<version>/`.

If `publish` returns 409, the `externalId` already exists. Use `list --external-id` or `update <siteId>` instead of creating a duplicate.

## Rules

- Directory input is zipped automatically. `.git`, `node_modules`, and `__pycache__` are skipped.
- Limits: 50 MB per file, 200 MB total, at most 1000 files, and the server enforces the same limits.
- Supported single files: `.html`, `.htm`, `.zip`, `.mhtml`, images, SVG, PDF, CSS, and JS. Directory input should contain an `index.html` unless `--entry` is provided.
- `update` always creates a new version. DemoHub keeps the latest 20 versions per site and always keeps the current one.
- `delete` requires the `sites:delete` scope. Confirm with the user before deleting, because all versions are removed.
- Rate limit is 120 requests per minute per token. Do not retry 401, 403, 409, or 413 without changing the request.

## Platform Integration

- OpenAPI platforms (Dify, Coze, and similar): import `http://<host>:3000/api/v1/openapi.json` as a custom tool and set the Bearer token in the platform.
- Skill-capable agents: copy this directory (`SKILL.md`, `scripts/`, `references/`) into the platform's skill folder and expose the two environment variables.

See `references/api.md` for the full endpoint contract and response fields.

const { layout, escapeHtml, formatBytes, renderToast } = require('./layout');
const { typeLabel } = require('../services/fileTypes');

function formatDate(value) {
  if (!value) return '-';
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

function siteVersionsPage({ site, versions = [], query = {}, currentUser, csrfToken, settings, dataSize, diskStats, baseUrl }) {
  const rows = versions.map((item) => {
    const isCurrent = Number(item.version) === Number(site.currentVersion);
    const previewUrl = `${baseUrl}/sites/${site.id}/__versions__/${item.version}/`;
    return `<tr>
      <td>
        <span class="tag ${isCurrent ? 'tag-primary' : ''}">v${escapeHtml(item.version)}</span>
        ${isCurrent ? '<span class="muted"> 当前</span>' : ''}
      </td>
      <td>${escapeHtml(item.source === 'api' ? 'API' : '手动')}</td>
      <td class="num">${escapeHtml(item.fileCount)}</td>
      <td class="num">${escapeHtml(formatBytes(item.sizeBytes))}</td>
      <td class="muted">${escapeHtml(formatDate(item.createdAt))}</td>
      <td>
        <div class="actions">
          <a class="act" href="${escapeHtml(previewUrl)}" target="_blank" rel="noopener noreferrer">预览</a>
          ${isCurrent ? '' : `
          <form method="post" action="/admin/sites/${escapeHtml(site.id)}/rollback/${escapeHtml(item.version)}" data-confirm="确认回滚到 v${escapeHtml(item.version)} 吗？">
            <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
            <button class="act" type="submit">回滚</button>
          </form>`}
        </div>
      </td>
    </tr>`;
  }).join('');

  return layout({
    title: '版本管理',
    currentUser,
    csrfToken,
    activeNav: 'sites',
    settings,
    dataSize,
    diskStats,
    content: `
      <div class="page-head">
        <div>
          <div class="page-title">版本管理</div>
          <div class="page-desc">${escapeHtml(site.originalName)} · 当前 v${escapeHtml(site.currentVersion)} · ${escapeHtml(typeLabel(site.kind))}</div>
        </div>
        <div class="head-actions">
          <a class="btn" href="/admin?view=sites">返回网站管理</a>
        </div>
      </div>

      ${query.updated ? renderToast('已切换当前版本。') : ''}
      ${query.error ? renderToast(query.error, 'error') : ''}

      <div class="settings-card">
        ${versions.length ? `<table>
          <thead>
            <tr>
              <th>版本</th>
              <th>来源</th>
              <th class="num">文件数</th>
              <th class="num">大小</th>
              <th>创建时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>` : '<div class="empty-cell">暂无版本记录</div>'}
      </div>
    `
  });
}

module.exports = { siteVersionsPage };

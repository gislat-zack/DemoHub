const { layout, escapeHtml, formatBytes, renderToast } = require('./layout');
const { typeLabel } = require('../services/fileTypes');

function formatDate(value) {
  if (!value) return '-';
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

function siteVersionsPage({ site, versions = [], query = {}, currentUser, csrfToken, settings, dataSize, diskStats, baseUrl, netlify = null, netlifyEnabled = false }) {
  const rows = versions.map((item) => {
    const isCurrent = Number(item.version) === Number(site.currentVersion);
    const previewUrl = `${baseUrl}/sites/${site.id}/__versions__/${item.version}/`;
    const netlifyAction = netlifyEnabled
      ? `<form method="post" action="/admin/sites/${escapeHtml(site.id)}/netlify/${escapeHtml(item.version)}" data-confirm="确认将 v${escapeHtml(item.version)} 发布到 Netlify 吗？">
          <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
          <button class="act" type="submit">发布到 Netlify</button>
        </form>`
      : '';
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
          ${netlifyAction}
        </div>
      </td>
    </tr>`;
  }).join('');

  const netlifyUrl = netlify && netlify.url ? netlify.url : '';
  const netlifyInfo = netlify && netlify.netlifyName
    ? `已关联 Netlify 站点 ${escapeHtml(netlify.netlifyName)}${netlify.lastState ? ` · 状态 ${escapeHtml(netlify.lastState)}` : ''}`
    : '尚未发布到 Netlify';
  const netlifyButton = netlifyUrl
    ? `<a class="btn" href="${escapeHtml(netlifyUrl)}" target="_blank" rel="noopener noreferrer">访问 Netlify</a>`
    : (netlifyEnabled ? '' : '<a class="btn" href="/admin/settings?tab=netlify">配置 Netlify</a>');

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
        <div class="netlify-head">
          <div>
            <div class="settings-title" style="margin-bottom:4px">Netlify 发布</div>
            <div class="storage-hint" style="margin-top:0">${netlifyInfo}</div>
          </div>
          ${netlifyButton}
        </div>
        <div id="netlifyStatus" class="netlify-status" hidden></div>
      </div>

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

      <script>
      (function () {
        var jobId = ${JSON.stringify(query.netlifyJob || '')};
        var siteId = ${JSON.stringify(site.id)};
        var statusEl = document.getElementById('netlifyStatus');
        if (!jobId || !statusEl) return;
        statusEl.hidden = false;
        statusEl.textContent = '正在发布到 Netlify…';
        var timer = setInterval(function () {
          fetch('/admin/sites/' + encodeURIComponent(siteId) + '/netlify/jobs/' + encodeURIComponent(jobId))
            .then(function (response) { return response.json(); })
            .then(function (data) {
              if (data.error) {
                clearInterval(timer);
                statusEl.classList.add('is-error');
                statusEl.textContent = data.error;
                return;
              }
              statusEl.textContent = data.message || '处理中…';
              if (data.status === 'ready') {
                clearInterval(timer);
                statusEl.classList.remove('is-error');
                statusEl.textContent = '已发布到 Netlify：';
                if (data.url) {
                  var link = document.createElement('a');
                  link.href = data.url;
                  link.target = '_blank';
                  link.rel = 'noopener noreferrer';
                  link.textContent = data.url;
                  statusEl.appendChild(link);
                }
              } else if (data.status === 'error') {
                clearInterval(timer);
                statusEl.classList.add('is-error');
              }
            })
            .catch(function () {});
        }, 2500);
      })();
      </script>
    `
  });
}

module.exports = { siteVersionsPage };

const { layout, escapeHtml, formatBytes, renderToast, iconSvg } = require('./layout');
const { typeLabel } = require('../services/fileTypes');

function formatDate(value) {
  if (!value) return '-';
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

function defaultProviderId(publishers, targets) {
  let best = null;
  for (const provider of publishers) {
    const target = targets && targets[provider.id];
    if (!target || !target.lastDeployedAt) continue;
    const at = String(target.lastDeployedAt);
    if (!best || at > best.at) best = { id: provider.id, at };
  }
  return best ? best.id : (publishers[0] ? publishers[0].id : '');
}

function providerOptions(publishers, selectedId) {
  return publishers.map((provider) => (
    `<option value="${escapeHtml(provider.id)}" ${provider.id === selectedId ? 'selected' : ''}>${escapeHtml(provider.label)}</option>`
  )).join('');
}

function siteVersionsPage({ site, versions = [], query = {}, currentUser, csrfToken, settings, dataSize, diskStats, baseUrl, publishers = [], targets = {} }) {
  const defaultProvider = defaultProviderId(publishers, targets);
  const rows = versions.map((item) => {
    const isCurrent = Number(item.version) === Number(site.currentVersion);
    const previewUrl = `${baseUrl}/sites/${site.id}/__versions__/${item.version}/`;
    const publishAction = publishers.length
      ? `<form class="publish-form" method="post" action="/admin/sites/${escapeHtml(site.id)}/publish" data-confirm="确认将 v${escapeHtml(item.version)} 发布到所选渠道吗？">
          <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
          <input type="hidden" name="version" value="${escapeHtml(item.version)}">
          <select name="provider" title="选择发布渠道">${providerOptions(publishers, defaultProvider)}</select>
          <button class="act" type="submit">发布</button>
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
          ${publishAction}
        </div>
      </td>
    </tr>`;
  }).join('');

  const targetList = publishers.map((provider) => {
    const target = targets[provider.id];
    if (target && target.url) {
      return `<a class="publish-target" href="${escapeHtml(target.url)}" data-copy-url="${escapeHtml(target.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(`${provider.label} · ${target.url}`)}">
        <span class="publish-target-icon is-${escapeHtml(provider.id)}">${iconSvg(provider.icon, 18)}</span>
        <span class="publish-target-text">
          <span class="publish-target-name">${escapeHtml(provider.label)}</span>
          <span class="publish-target-url">${escapeHtml(target.url)}</span>
        </span>
      </a>`;
    }
    return `<span class="publish-target is-empty" title="尚未发布到 ${escapeHtml(provider.label)}">
      <span class="publish-target-icon is-${escapeHtml(provider.id)}">${iconSvg(provider.icon, 18)}</span>
      <span class="publish-target-text">
        <span class="publish-target-name">${escapeHtml(provider.label)}</span>
        <span class="publish-target-url">尚未发布</span>
      </span>
    </span>`;
  }).join('');

  const publishCard = publishers.length
    ? `<div class="publish-targets">${targetList}</div>`
    : '<div class="storage-hint" style="margin-top:0">尚未配置发布渠道，请先在系统设置中填写 Token。</div>';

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
          <a class="btn" href="/admin?view=sites">返回站点管理</a>
        </div>
      </div>

      ${query.updated ? renderToast('已切换当前版本。') : ''}
      ${query.error ? renderToast(query.error, 'error') : ''}

      <div class="settings-card">
        <div class="netlify-head">
          <div>
            <div class="settings-title" style="margin-bottom:4px">外部发布</div>
            <div class="storage-hint" style="margin-top:0">选择渠道后可将任意版本发布到公网。</div>
          </div>
          <a class="btn" href="/admin/settings?tab=publish">${publishers.length ? '发布设置' : '配置发布渠道'}</a>
        </div>
        ${publishCard}
        <div id="publishStatus" class="netlify-status" hidden></div>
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
        var jobId = ${JSON.stringify(query.publishJob || '')};
        var siteId = ${JSON.stringify(site.id)};
        var statusEl = document.getElementById('publishStatus');
        if (!jobId || !statusEl) return;
        statusEl.hidden = false;
        statusEl.textContent = '正在发布…';
        var timer = setInterval(function () {
          fetch('/admin/sites/' + encodeURIComponent(siteId) + '/publish/jobs/' + encodeURIComponent(jobId))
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
                statusEl.textContent = '已发布到 ' + (data.providerLabel || '外部渠道') + '：';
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

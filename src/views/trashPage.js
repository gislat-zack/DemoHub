const { layout, escapeHtml, formatBytes, iconSvg, fileKindIcon, renderToast } = require('./layout');
const { iconClass } = require('../services/fileTypes');

function formatDate(value) {
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

function remainingText(deletedAt, retentionDays) {
  if (!retentionDays) return '永久保留';
  const elapsed = Math.floor((Date.now() - new Date(deletedAt).getTime()) / (24 * 60 * 60 * 1000));
  const left = Math.max(0, retentionDays - elapsed);
  return left === 0 ? '即将清理' : `${left} 天后清理`;
}

function renderTrashToast(query) {
  if (query.error) return renderToast(query.error, 'error');
  if (query.restored) return renderToast('已恢复到站点管理。');
  if (query.purged) return renderToast('已彻底删除。');
  if (query.emptied) return renderToast('回收站已清空。');
  return '';
}

function renderTrashRows({ sites, retentionDays, csrfToken }) {
  if (!sites.length) {
    return '<tr><td colspan="7" class="empty-cell">回收站是空的。</td></tr>';
  }

  return sites.map((site) => `
    <tr>
      <td><input class="fm-check" type="checkbox" name="ids" value="${escapeHtml(site.id)}" form="trashForm"></td>
      <td>
        <div class="file-cell">
          <div class="file-icon ${escapeHtml(iconClass(site.kind))}">${fileKindIcon(site.kind)}</div>
          <div class="file-info">
            <span class="file-title">${escapeHtml(site.originalName)}</span>
            <span class="file-sub">ID ${escapeHtml(site.id.slice(0, 8))}</span>
          </div>
        </div>
      </td>
      <td><span class="tag">${escapeHtml(site.folderName || '未分组')}</span></td>
      <td class="num">${escapeHtml(formatBytes(site.sizeBytes))}</td>
      <td class="muted">${escapeHtml(formatDate(site.deletedAt))}</td>
      <td class="muted">${escapeHtml(remainingText(site.deletedAt, retentionDays))}</td>
      <td>
        <div class="actions">
          <form method="post" action="/admin/trash/${escapeHtml(site.id)}/restore">
            <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
            <button type="submit" class="act">恢复</button>
          </form>
          <form method="post" action="/admin/trash/${escapeHtml(site.id)}/purge" data-confirm="彻底删除后无法恢复，确认删除「${escapeHtml(site.originalName)}」吗？">
            <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
            <button type="submit" class="act act-danger">彻底删除</button>
          </form>
        </div>
      </td>
    </tr>
  `).join('');
}

function trashPage({ sites, retentionDays, query, currentUser, csrfToken, settings, dataSize, diskStats }) {
  const totalSize = sites.reduce((sum, site) => sum + Number(site.sizeBytes || 0), 0);
  const retentionLabel = retentionDays ? `保留 ${retentionDays} 天，到期自动清理` : '不自动清理';

  return layout({
    title: '回收站',
    currentUser,
    csrfToken,
    activeNav: 'trash',
    settings,
    dataSize,
    diskStats,
    content: `
      <div class="sites-page">
        ${renderTrashToast(query)}
        <div class="panel">
          <div class="panel-bar">
            <div class="panel-title">回收站 <span class="panel-meta">${escapeHtml(sites.length)} 个文件 · ${escapeHtml(formatBytes(totalSize))}</span></div>
            <div class="panel-actions">
              <form id="trashForm" method="post" action="/admin/trash/bulk-restore">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
              </form>
              <button class="btn" type="submit" form="trashForm">恢复所选</button>
              <button class="btn btn-danger" type="submit" form="trashForm" formaction="/admin/trash/bulk-purge" onclick="return confirm('彻底删除所选文件后无法恢复，确认继续？')">彻底删除所选</button>
              <form method="post" action="/admin/trash/empty" data-confirm="确认清空回收站？所有文件将被彻底删除且无法恢复。">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <button class="btn btn-danger" type="submit" ${sites.length ? '' : 'disabled'}>清空回收站</button>
              </form>
              <a class="btn" href="/admin?view=sites">${iconSvg('sites', 15)}返回站点管理</a>
            </div>
          </div>
          <div class="panel-note">删除的文件会先放入回收站。${escapeHtml(retentionLabel)}，可在系统设置的存储位置中调整。</div>
          <div class="table-scroll">
            <table id="trashTable">
              <colgroup>
                <col style="width:6%"><col style="width:30%"><col style="width:10%"><col style="width:9%"><col style="width:18%"><col style="width:12%"><col style="width:15%">
              </colgroup>
              <thead>
                <tr>
                  <th><input class="fm-check" id="trashCheckAll" type="checkbox" title="全选"></th>
                  <th>名称</th>
                  <th>原分组</th>
                  <th style="text-align:right">大小</th>
                  <th>删除时间</th>
                  <th>自动清理</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>${renderTrashRows({ sites, retentionDays, csrfToken })}</tbody>
            </table>
          </div>
        </div>
      </div>
      <script>
      (function () {
        var all = document.getElementById('trashCheckAll');
        if (!all) return;
        var items = function () { return Array.prototype.slice.call(document.querySelectorAll('input[name="ids"][form="trashForm"]')); };
        all.addEventListener('change', function () {
          items().forEach(function (item) { item.checked = all.checked; });
        });
      })();
      </script>
    `
  });
}

module.exports = { trashPage };

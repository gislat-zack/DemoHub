const { layout, escapeHtml, formatBytes, statCard, iconSvg, fileKindIcon, renderToast } = require('./layout');
const { iconClass, previewMode } = require('../services/fileTypes');
const { renderUploadModal } = require('./uploadPage');

function formatDate(value) {
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

function renderAlert(query, baseUrl) {
  if (query.error) return renderToast(query.error, 'error');
  if (query.uploaded) {
    const url = `${baseUrl}/sites/${encodeURIComponent(query.uploaded)}/`;
    return renderToast(`上传成功：<a href="${escapeHtml(url)}" target="_blank">${escapeHtml(url)}</a>`, 'success', { html: true });
  }
  if (query.deleted) return renderToast('站点已移入回收站。');
  if (query.siteRenamed) return renderToast('站点信息已更新。');
  if (query.folderCreated) return renderToast('文件夹已创建。');
  if (query.folderDeleted) return renderToast('文件夹已删除，站点已移动到未分组。');
  if (query.moved) return renderToast('站点已移动。');
  if (query.renamed) return renderToast('文件夹已重命名。');
  if (query.updated) return renderToast('访问期限已更新。');
  return '';
}

function renderFolderOptions(folders, selectedValue = '') {
  return `<option value="" ${selectedValue === '' ? 'selected' : ''}>未分组</option>` + folders.map((folder) => `
    <option value="${escapeHtml(folder.id)}" ${selectedValue === folder.id ? 'selected' : ''}>${escapeHtml(folder.name)}</option>
  `).join('');
}

function renderFolderTree({ folders, selectedFolder, totalCount, ungroupedCount, csrfToken }) {
  const allActive = !selectedFolder;
  const ungroupedActive = selectedFolder === 'ungrouped';

  const allItem = `<a class="fm-folder-item ${allActive ? 'active' : ''}" href="/admin?view=sites">
    <span class="fm-folder-icon">${iconSvg('sites', 15)}</span>
    <span class="fm-folder-name">全部站点</span>
    <span class="fm-folder-count">${escapeHtml(totalCount)}</span>
  </a>`;

  const ungroupedItem = `<a class="fm-folder-item ${ungroupedActive ? 'active' : ''}" href="/admin?view=sites&folder=ungrouped">
    <span class="fm-folder-icon">${iconSvg('file', 15)}</span>
    <span class="fm-folder-name">未分组</span>
    <span class="fm-folder-count">${escapeHtml(ungroupedCount)}</span>
  </a>`;

  const folderItems = folders.map((folder) => {
    const active = selectedFolder === folder.id;
    return `<div class="fm-folder-item-wrap ${active ? 'is-active' : ''}">
      <a class="fm-folder-item ${active ? 'active' : ''}" href="/admin?view=sites&folder=${escapeHtml(folder.id)}">
        <span class="fm-folder-icon">${iconSvg('folder', 15)}</span>
        <span class="fm-folder-name">${escapeHtml(folder.name)}</span>
        <span class="fm-folder-count">${escapeHtml(folder.siteCount)}</span>
      </a>
      <div class="fm-folder-actions">
        <a class="fm-action-btn" href="javascript:void(0)" data-action-modal="rename-folder" data-modal-title="重命名文件夹" data-action-url="/admin/folders/${escapeHtml(folder.id)}/rename" data-csrf="${escapeHtml(csrfToken)}" data-folder="${escapeHtml(folder.id)}" data-current-name="${escapeHtml(folder.name)}" title="重命名">${iconSvg('pencil', 14)}</a>
        <form method="post" action="/admin/folders/${escapeHtml(folder.id)}/delete" data-confirm="确认删除文件夹「${escapeHtml(folder.name)}」吗？其中的站点将移入未分组。">
          <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
          <input type="hidden" name="returnView" value="sites">
          <button class="fm-action-btn danger" type="submit" title="删除">×</button>
        </form>
      </div>
    </div>`;
  }).join('');

  return `<div class="fm-tree">
    <div class="fm-tree-header">
      <span>文件夹</span>
      <a class="fm-tree-add" href="javascript:void(0)" data-action-modal="new-folder" data-modal-title="新建文件夹" data-action-url="/admin/folders" data-csrf="${escapeHtml(csrfToken)}" data-view="sites" title="新建文件夹">${iconSvg('folderPlus', 18)}</a>
    </div>
    ${allItem}
    ${folderItems}
    ${ungroupedItem}
  </div>`;
}

function renderSiteRows({ sites, baseUrl, csrfToken, selectedFolder, view, publishMap, publishers }) {
  if (sites.length === 0) {
    return '<tr><td colspan="8" class="empty-cell">当前文件夹还没有上传站点。</td></tr>';
  }

  const publishable = (publishers || []).filter((provider) => provider.configured);

  return sites.map((site) => {
    const url = `${baseUrl}/sites/${site.id}/`;
    const previewUrl = `${baseUrl}/sites/${site.id}/`;
    const preview = previewMode(site.kind);
    const previewBtn = preview
      ? `<button type="button" class="icon-btn" data-preview-url="${escapeHtml(previewUrl)}" data-preview-type="${escapeHtml(preview)}" data-preview-name="${escapeHtml(site.originalName)}" title="预览">${iconSvg('eye', 15)}</button>`
      : `<a class="icon-btn" href="${escapeHtml(url)}" target="_blank" rel="noreferrer" title="预览">${iconSvg('eye', 15)}</a>`;

    const targets = publishMap ? publishMap.get(site.id) : null;
    const internalLink = `<a class="link-icon" href="${escapeHtml(url)}" data-copy-url="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(url)}">${iconSvg('internalLink', 18)}</a>`;
    const providerIcons = (publishers || []).map((provider) => {
      const target = targets && targets[provider.id];
      if (target && target.url) {
        return `<a class="link-icon is-${escapeHtml(provider.id)}" href="${escapeHtml(target.url)}" data-copy-url="${escapeHtml(target.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(`${provider.label} · ${target.url}`)}">${iconSvg(provider.icon, 18)}</a>`;
      }
      return `<span class="link-icon is-${escapeHtml(provider.id)} is-disabled" title="${escapeHtml(provider.configured ? `尚未发布到 ${provider.label}` : `尚未配置 ${provider.label}`)}">${iconSvg(provider.icon, 18)}</span>`;
    }).join('');
    const publishBtn = publishable.length
      ? `<button type="button" class="icon-btn publish-btn" data-site-id="${escapeHtml(site.id)}" data-site-name="${escapeHtml(site.originalName)}" data-version="${escapeHtml(String(site.currentVersion || 1))}" data-folder="${escapeHtml(selectedFolder || '')}" title="发布">${iconSvg('send', 15)}</button>`
      : '';
    return `<tr class="site-row" data-name="${escapeHtml(site.originalName)}" data-url="${escapeHtml(url)}" data-remark="${escapeHtml(site.remark || '')}">
      <td class="fm-check-cell"><input class="fm-check fm-check-site" type="checkbox" name="ids" value="${escapeHtml(site.id)}" form="fm-batch-download"></td>
      <td>
        <div class="file-cell">
          <div class="file-icon ${escapeHtml(iconClass(site.kind))}">${fileKindIcon(site.kind)}</div>
          <div class="file-info">
            <span class="file-title"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="file-title-link">${escapeHtml(site.originalName)}</a></span>
            <span class="file-sub">ID ${escapeHtml(site.id.slice(0, 8))} · ${escapeHtml(formatDate(site.updatedAt || site.createdAt))}</span>
            ${site.remark ? `<span class="file-remark" title="${escapeHtml(site.remark)}">${escapeHtml(site.remark)}</span>` : ''}
          </div>
        </div>
      </td>
      <td>${folderTag(site)}</td>
      <td class="num">${escapeHtml(formatBytes(site.sizeBytes))}</td>
      <td class="num">${escapeHtml(site.visitCount || 0)}</td>
      <td class="muted">
        <a class="act access-days-btn" href="javascript:void(0)" data-site-id="${escapeHtml(site.id)}" data-site-name="${escapeHtml(site.originalName)}" data-access-days="${escapeHtml(String(site.accessDays || 0))}" data-csrf="${escapeHtml(csrfToken)}" data-folder="${escapeHtml(selectedFolder || '')}" data-view="${escapeHtml(view || '')}">${site.accessDays > 0 ? escapeHtml(site.accessDays) + ' 天' : '永久'}</a>
      </td>
      <td>
        <div class="link-icons">${internalLink}${providerIcons}</div>
      </td>
      <td>
        <div class="actions">
          ${previewBtn}
          ${publishBtn}
          <button type="button" class="icon-btn" data-action-modal="edit-site" data-modal-title="编辑站点" data-action-url="/admin/sites/${escapeHtml(site.id)}/edit" data-csrf="${escapeHtml(csrfToken)}" data-folder="${escapeHtml(selectedFolder || '')}" data-view="${escapeHtml(view || '')}" data-current-name="${escapeHtml(site.originalName)}" data-current-remark="${escapeHtml(site.remark || '')}" title="编辑名称与备注">${iconSvg('pencil', 15)}</button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function renderStats({ totalCount, folders, sites }) {
  const totalFiles = sites.reduce((sum, site) => sum + Number(site.fileCount || 0), 0);
  const totalSize = sites.reduce((sum, site) => sum + Number(site.sizeBytes || 0), 0);
  return `<div class="stats">
    ${statCard({ icon: 'sites', tone: 'blue', value: totalCount, label: '托管站点' })}
    ${statCard({ icon: 'folder', tone: 'green', value: folders.length, label: '文件夹' })}
    ${statCard({ icon: 'file', tone: 'orange', value: totalFiles, label: '文件数量' })}
    ${statCard({ icon: 'storage', tone: 'red', value: formatBytes(totalSize), label: '当前列表大小' })}
  </div>`;
}

function renderBreadcrumb({ selectedFolder, folders, count, csrfToken }) {
  const meta = `<span class="panel-meta">${escapeHtml(count)} 个站点</span>`;
  if (!selectedFolder) {
    return `<div class="panel-title">全部站点 ${meta}</div>`;
  }
  const folder = selectedFolder === 'ungrouped' ? null : folders.find((item) => item.id === selectedFolder);
  const name = selectedFolder === 'ungrouped' ? '未分组' : (folder ? folder.name : '全部站点');
  const renameBtn = folder
    ? `<a class="crumb-action" href="javascript:void(0)" data-action-modal="rename-folder" data-modal-title="重命名文件夹" data-action-url="/admin/folders/${escapeHtml(folder.id)}/rename" data-csrf="${escapeHtml(csrfToken || '')}" data-folder="${escapeHtml(folder.id)}" data-current-name="${escapeHtml(folder.name)}" title="重命名文件夹" aria-label="重命名文件夹">${iconSvg('pencil', 14)}</a>`
    : '';
  return `<div class="panel-title">
    <a class="panel-crumb-link" href="/admin?view=sites">全部站点</a>
    <span class="panel-crumb-sep">/</span>
    <span>${escapeHtml(name)}</span>
    ${renameBtn}
    ${meta}
  </div>`;
}

function folderTag(site) {
  if (!site.folderId) return '<span class="tag">未分组</span>';
  return `<a class="tag tag-primary tag-link" href="/admin?view=sites&folder=${escapeHtml(site.folderId)}" title="打开文件夹 ${escapeHtml(site.folderName || '')}">${escapeHtml(site.folderName || '未分组')}</a>`;
}

function adminPage({ sites, folders, selectedFolder, totalCount, ungroupedCount, query, baseUrl, currentUser, csrfToken, settings, dataSize, diskStats, publishMap, publishers = [] }) {
  const view = 'sites';
  const publishable = (publishers || []).filter((provider) => provider.configured);

  return layout({
    title: '站点管理',
    currentUser,
    csrfToken,
    activeNav: 'sites',
    settings,
    dataSize,
    diskStats,
    mainClass: 'main-content--flush',
    content: `
      <script>try{if(localStorage.getItem('demohub.sites.foldersCollapsed')==='1')document.body.classList.add('folders-collapsed');}catch(e){}</script>
      <div class="page-drop-overlay" id="pageDropOverlay" hidden>
        <div class="page-drop-card">
          <div class="page-drop-icon">${iconSvg('upload', 24)}</div>
          <div class="page-drop-title">松开即可上传到当前文件夹</div>
          <div class="page-drop-desc">支持单个文件、多个文件或整个文件夹，最大 50MB</div>
        </div>
      </div>
      <div class="fm-layout">
        <aside class="fm-sidebar">
          ${renderFolderTree({ folders, selectedFolder, totalCount, ungroupedCount, csrfToken })}
          <button class="fm-handle fm-handle-collapse" id="fmCollapseBtn" type="button" title="收起文件夹" aria-label="收起文件夹">${iconSvg('chevronLeft', 16)}</button>
        </aside>
        <div class="fm-main">
          <button class="fm-handle fm-handle-expand" id="fmExpandBtn" type="button" title="展开文件夹" aria-label="展开文件夹">${iconSvg('chevronRight', 16)}</button>
          <div class="sites-page">
            ${renderAlert(query, baseUrl)}
            ${query.publishJob && query.publishSite ? '<div class="netlify-status" id="publishStatus">正在发布…</div>' : ''}
            ${renderStats({ totalCount, folders, sites })}

            <div class="panel">
              <div class="panel-bar">
                <div class="panel-title">${renderBreadcrumb({ selectedFolder, folders, count: sites.length, csrfToken })}</div>
                <div class="panel-actions">
                  <form class="nav-search-wrap panel-search" role="search" id="siteSearchForm" action="#" onsubmit="return false;">
                    <label class="sr-only" for="siteSearch">搜索站点</label>
                    <span class="nav-search-icon">${iconSvg('site', 15)}</span>
                    <input type="search" class="nav-search" id="siteSearch" placeholder="搜索名称或备注" autocomplete="off" autocorrect="off" spellcheck="false">
                    <kbd class="nav-search-kbd">↵</kbd>
                  </form>
                  <div class="nav-toolbar-meta" id="siteResultMeta"></div>
                  ${sites.length ? `<span class="fm-selected-count" id="fm-selected-count"></span>
                  <button class="btn" id="fm-move-btn" type="button" disabled>移动</button>
                  <button class="btn btn-danger" id="fm-delete-btn" type="button" disabled>删除</button>
                  <form id="fm-batch-download" method="post" action="/admin/sites/download">
                    <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                    <button class="btn" id="fm-download-btn" type="button" disabled>${iconSvg('download', 15)}批量下载</button>
                  </form>` : ''}
                  <button type="button" class="btn btn-primary" data-open-upload>${iconSvg('upload', 15)}上传文件</button>
                </div>
              </div>
              <div class="table-scroll">
                <table id="siteTable">
                  <colgroup>
                    <col style="width:6%"><col style="width:23%"><col style="width:9%"><col style="width:8%"><col style="width:8%"><col style="width:9%"><col style="width:26%"><col style="width:11%">
                  </colgroup>
                  <thead>
                    <tr>
                      <th><input class="fm-check" id="fm-check-all" type="checkbox" title="全选"></th>
                      <th>名称</th>
                      <th>分组</th>
                      <th style="text-align:right">大小</th>
                      <th style="text-align:right">访问</th>
                      <th>有效期</th>
                      <th>访问链接</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>${renderSiteRows({ sites, baseUrl, csrfToken, selectedFolder, view, publishMap, publishers })}</tbody>
                </table>
              </div>
              <div class="panel-foot">
                <span>第 1 / 1 页 · 共 ${escapeHtml(sites.length)} 条记录</span>
                <div class="pager">
                  <button class="page-btn" type="button">‹</button>
                  <button class="page-btn current" type="button">1</button>
                  <button class="page-btn" type="button">›</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="fm-progress" id="fm-progress" hidden>
        <div class="fm-progress-card">
          <div class="fm-progress-title" id="fm-progress-title">正在准备下载</div>
          <div class="fm-progress-track"><div class="fm-progress-fill" id="fm-progress-fill"></div></div>
          <div class="fm-progress-meta" id="fm-progress-meta">正在统计文件</div>
        </div>
      </div>

      <div class="tree-modal" id="accessDaysModal" style="display:none;">
        <div class="tree-modal-overlay" id="accessDaysOverlay"></div>
        <div class="tree-modal-card">
          <div class="tree-modal-header">
            <span class="tree-modal-title" id="accessDaysTitle">设置有效期</span>
            <button class="tree-modal-close" id="accessDaysClose" type="button" aria-label="关闭"></button>
          </div>
          <div class="tree-modal-body">
            <form method="post" action="" id="accessDaysForm">
              <input type="hidden" name="_csrf" id="adCsrf" value="">
              <input type="hidden" name="returnFolder" id="adFolder" value="">
              <input type="hidden" name="returnView" id="adView" value="">
              <div class="ad-form-group">
                <label class="ad-label">站点名称</label>
                <div class="ad-site-name" id="adSiteName"></div>
              </div>
              <div class="ad-form-group">
                <label class="ad-label">访问有效期</label>
                <div class="ad-input-row">
                  <input type="number" name="accessDays" id="adDaysInput" min="0" max="36500" class="ad-input" placeholder="请输入天数">
                  <span class="ad-unit">天</span>
                </div>
                <div class="ad-hint">设置为 0 表示永久有效，最大 36500 天（约 100 年）</div>
              </div>
              <div class="ad-presets">
                <button type="button" class="ad-preset-btn" data-days="30">30 天</button>
                <button type="button" class="ad-preset-btn" data-days="90">90 天</button>
                <button type="button" class="ad-preset-btn" data-days="180">180 天</button>
                <button type="button" class="ad-preset-btn" data-days="365">1 年</button>
                <button type="button" class="ad-preset-btn" data-days="0">永久</button>
              </div>
              <div class="ad-actions">
                <button type="button" class="ad-btn-cancel" id="accessDaysCancel">取消</button>
                <button type="submit" class="ad-btn-primary">保存</button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <div class="tree-modal" id="bulkMoveModal" style="display:none;">
        <div class="tree-modal-overlay" id="bulkMoveOverlay"></div>
        <div class="tree-modal-card">
          <div class="tree-modal-header">
            <span class="tree-modal-title">移动站点</span>
            <button class="tree-modal-close" id="bulkMoveClose" type="button" aria-label="关闭"></button>
          </div>
          <div class="tree-modal-body">
            <form method="post" action="/admin/sites/bulk-move" id="bulkMoveForm">
              <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
              <input type="hidden" name="returnFolder" value="${escapeHtml(selectedFolder || '')}">
              <input type="hidden" name="returnView" value="sites">
              <div id="bulkMoveIds"></div>
              <div class="ad-form-group">
                <label class="ad-label">已选站点</label>
                <div class="ad-site-name" id="bulkMoveNames"></div>
              </div>
              <div class="ad-form-group">
                <label class="ad-label" for="bulkMoveFolder">目标文件夹</label>
                <select class="ad-input" name="folderId" id="bulkMoveFolder">${renderFolderOptions(folders, '')}</select>
                <div class="ad-hint">选择“未分组”表示移出文件夹。</div>
              </div>
              <div class="ad-actions">
                <button type="button" class="ad-btn-cancel" id="bulkMoveCancel">取消</button>
                <button type="submit" class="ad-btn-primary">确认移动</button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <div class="tree-modal" id="bulkDeleteModal" style="display:none;">
        <div class="tree-modal-overlay" id="bulkDeleteOverlay"></div>
        <div class="tree-modal-card">
          <div class="tree-modal-header">
            <span class="tree-modal-title">删除站点</span>
            <button class="tree-modal-close" id="bulkDeleteClose" type="button" aria-label="关闭"></button>
          </div>
          <div class="tree-modal-body">
            <form method="post" action="/admin/sites/bulk-delete" id="bulkDeleteForm">
              <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
              <input type="hidden" name="returnFolder" value="${escapeHtml(selectedFolder || '')}">
              <input type="hidden" name="returnView" value="sites">
              <div id="bulkDeleteIds"></div>
              <div class="ad-form-group">
                <label class="ad-label">已选站点</label>
                <div class="ad-site-name" id="bulkDeleteNames"></div>
              </div>
              <div class="ad-hint">删除后站点将移入回收站，可在回收站中恢复或彻底删除。</div>
              <div class="ad-actions">
                <button type="button" class="ad-btn-cancel" id="bulkDeleteCancel">取消</button>
                <button type="submit" class="ad-btn ad-btn-danger">确认删除</button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <div class="tree-modal" id="publishModal" style="display:none;">
        <div class="tree-modal-overlay" id="publishOverlay"></div>
        <div class="tree-modal-card">
          <div class="tree-modal-header">
            <span class="tree-modal-title">发布站点</span>
            <button class="tree-modal-close" id="publishClose" type="button" aria-label="关闭"></button>
          </div>
          <div class="tree-modal-body">
            <form method="post" action="" id="publishForm">
              <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
              <input type="hidden" name="version" id="publishVersion" value="1">
              <input type="hidden" name="returnFolder" id="publishFolder" value="">
              <input type="hidden" name="returnTo" value="list">
              <div class="ad-form-group">
                <label class="ad-label">站点</label>
                <div class="ad-site-name" id="publishSiteName"></div>
              </div>
              <div class="ad-form-group">
                <label class="ad-label">发布渠道</label>
                <div class="publish-choices">
                  ${publishable.map((provider, index) => `<label class="publish-choice">
                    <input type="radio" name="provider" value="${escapeHtml(provider.id)}" ${index === 0 ? 'checked' : ''}>
                    <span class="publish-choice-icon is-${escapeHtml(provider.id)}">${iconSvg(provider.icon, 18)}</span>
                    <span>${escapeHtml(provider.label)}</span>
                  </label>`).join('')}
                </div>
              </div>
              <div class="ad-hint">发布的是站点当前版本，发布完成后可在列表的渠道图标中查看地址。</div>
              <div class="ad-actions">
                <button type="button" class="ad-btn-cancel" id="publishCancel">取消</button>
                <button type="submit" class="ad-btn-primary">确认发布</button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <script>
      (function () {
        var collapseBtn = document.getElementById('fmCollapseBtn');
        var expandBtn = document.getElementById('fmExpandBtn');
        function setCollapsed(collapsed) {
          document.body.classList.toggle('folders-collapsed', collapsed);
          try {
            localStorage.setItem('demohub.sites.foldersCollapsed', collapsed ? '1' : '0');
          } catch (e) {}
        }
        if (collapseBtn) collapseBtn.addEventListener('click', function () { setCollapsed(true); });
        if (expandBtn) expandBtn.addEventListener('click', function () { setCollapsed(false); });
      })();
      (function () {
        var overlay = document.getElementById('pageDropOverlay');
        var uploadModal = document.getElementById('uploadModal');
        if (!overlay || !uploadModal) return;
        var depth = 0;
        function hasFiles(event) {
          var types = event.dataTransfer && event.dataTransfer.types;
          return types ? Array.prototype.indexOf.call(types, 'Files') >= 0 : false;
        }
        function modalOpen() { return uploadModal.style.display === 'flex'; }
        function hideOverlay() { depth = 0; overlay.hidden = true; }
        document.addEventListener('dragenter', function (event) {
          if (!hasFiles(event) || modalOpen()) return;
          event.preventDefault();
          depth += 1;
          overlay.hidden = false;
        });
        document.addEventListener('dragover', function (event) {
          if (!hasFiles(event) || modalOpen()) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        });
        document.addEventListener('dragleave', function (event) {
          if (overlay.hidden) return;
          if (!event.relatedTarget) { hideOverlay(); return; }
          depth = Math.max(0, depth - 1);
          if (depth === 0) hideOverlay();
        });
        document.addEventListener('drop', function (event) {
          if (!hasFiles(event) || modalOpen()) return;
          event.preventDefault();
          hideOverlay();
          if (window.uploadDroppedItems) window.uploadDroppedItems(event.dataTransfer);
        });
      })();
      (function () {
        /* ── Access-days modal ── */
        var adModal = document.getElementById('accessDaysModal');
        var adOverlay = document.getElementById('accessDaysOverlay');
        var adClose = document.getElementById('accessDaysClose');
        var adCancel = document.getElementById('accessDaysCancel');
        var adForm = document.getElementById('accessDaysForm');
        var adTitle = document.getElementById('accessDaysTitle');
        var adSiteName = document.getElementById('adSiteName');
        var adDaysInput = document.getElementById('adDaysInput');
        var adCsrf = document.getElementById('adCsrf');
        var adFolder = document.getElementById('adFolder');
        var adView = document.getElementById('adView');

        function openAdModal() { adModal.style.display = 'flex'; adDaysInput.focus(); }
        function closeAdModal() { adModal.style.display = 'none'; }
        adOverlay.addEventListener('click', closeAdModal);
        adClose.addEventListener('click', closeAdModal);
        adCancel.addEventListener('click', closeAdModal);

        document.addEventListener('click', function (e) {
          var btn = e.target.closest('.access-days-btn');
          if (!btn) return;
          var siteId = btn.getAttribute('data-site-id');
          var siteName = btn.getAttribute('data-site-name');
          var days = btn.getAttribute('data-access-days');
          var csrf = btn.getAttribute('data-csrf');
          var folder = btn.getAttribute('data-folder');
          var view = btn.getAttribute('data-view');
          adTitle.textContent = '设置有效期 — ' + siteName;
          adSiteName.textContent = siteName;
          adDaysInput.value = days || '0';
          adCsrf.value = csrf;
          adFolder.value = folder;
          adView.value = view;
          adForm.action = '/admin/sites/' + siteId + '/access-days';
          openAdModal();
        });

        document.addEventListener('click', function (e) {
          var preset = e.target.closest('.ad-preset-btn');
          if (!preset) return;
          adDaysInput.value = preset.getAttribute('data-days');
          document.querySelectorAll('.ad-preset-btn').forEach(function(b) { b.classList.remove('active'); });
          preset.classList.add('active');
        });

        adDaysInput.addEventListener('input', function() {
          document.querySelectorAll('.ad-preset-btn').forEach(function(b) { b.classList.remove('active'); });
        });
      })();
      (function () {
        var all = document.getElementById('fm-check-all');
        var boxes = Array.prototype.slice.call(document.querySelectorAll('.fm-check-site'));
        var button = document.getElementById('fm-download-btn');
        var count = document.getElementById('fm-selected-count');
        var moveBtn = document.getElementById('fm-move-btn');
        var deleteBtn = document.getElementById('fm-delete-btn');
        function selectedIds() {
          return boxes.filter(function (box) { return box.checked; }).map(function (box) { return box.value; });
        }
        function sync() {
          var selected = boxes.filter(function (box) { return box.checked; }).length;
          if (button) button.disabled = selected === 0;
          if (moveBtn) moveBtn.disabled = selected === 0;
          if (deleteBtn) deleteBtn.disabled = selected === 0;
          if (count) count.textContent = selected ? '已选 ' + selected + ' 个' : '';
          if (all) {
            all.checked = boxes.length > 0 && selected === boxes.length;
            all.indeterminate = selected > 0 && selected < boxes.length;
          }
        }
        if (all) all.addEventListener('change', function () {
          boxes.forEach(function (box) { box.checked = all.checked; });
          sync();
        });
        boxes.forEach(function (box) { box.addEventListener('change', sync); });
        sync();

        var moveModal = document.getElementById('bulkMoveModal');
        var moveIds = document.getElementById('bulkMoveIds');
        var moveNames = document.getElementById('bulkMoveNames');
        function fillIds(target, ids) {
          target.innerHTML = ids.map(function (id) {
            return '<input type="hidden" name="ids" value="' + String(id).replace(/"/g, '&quot;') + '">';
          }).join('');
        }
        function closeModal(modal) {
          if (modal) modal.style.display = 'none';
        }
        if (moveBtn && moveModal) {
          moveBtn.addEventListener('click', function () {
            var ids = selectedIds();
            if (!ids.length) return;
            fillIds(moveIds, ids);
            moveNames.textContent = '共 ' + ids.length + ' 个站点';
            moveModal.style.display = 'flex';
          });
          document.getElementById('bulkMoveOverlay').addEventListener('click', function () { closeModal(moveModal); });
          document.getElementById('bulkMoveClose').addEventListener('click', function () { closeModal(moveModal); });
          document.getElementById('bulkMoveCancel').addEventListener('click', function () { closeModal(moveModal); });
        }

        var deleteModal = document.getElementById('bulkDeleteModal');
        var deleteIds = document.getElementById('bulkDeleteIds');
        var deleteNames = document.getElementById('bulkDeleteNames');
        if (deleteBtn && deleteModal) {
          deleteBtn.addEventListener('click', function () {
            var ids = selectedIds();
            if (!ids.length) return;
            fillIds(deleteIds, ids);
            deleteNames.textContent = '共 ' + ids.length + ' 个站点';
            deleteModal.style.display = 'flex';
          });
          document.getElementById('bulkDeleteOverlay').addEventListener('click', function () { closeModal(deleteModal); });
          document.getElementById('bulkDeleteClose').addEventListener('click', function () { closeModal(deleteModal); });
          document.getElementById('bulkDeleteCancel').addEventListener('click', function () { closeModal(deleteModal); });
        }

        var publishModal = document.getElementById('publishModal');
        var publishForm = document.getElementById('publishForm');
        if (publishModal && publishForm) {
          document.addEventListener('click', function (e) {
            var trigger = e.target.closest('.publish-btn');
            if (!trigger) return;
            publishForm.action = '/admin/sites/' + trigger.getAttribute('data-site-id') + '/publish';
            document.getElementById('publishVersion').value = trigger.getAttribute('data-version') || '1';
            document.getElementById('publishFolder').value = trigger.getAttribute('data-folder') || '';
            document.getElementById('publishSiteName').textContent = trigger.getAttribute('data-site-name') || '';
            publishModal.style.display = 'flex';
          });
          document.getElementById('publishOverlay').addEventListener('click', function () { closeModal(publishModal); });
          document.getElementById('publishClose').addEventListener('click', function () { closeModal(publishModal); });
          document.getElementById('publishCancel').addEventListener('click', function () { closeModal(publishModal); });
        }

        var form = document.getElementById('fm-batch-download');
        var panel = document.getElementById('fm-progress');
        var title = document.getElementById('fm-progress-title');
        var fill = document.getElementById('fm-progress-fill');
        var meta = document.getElementById('fm-progress-meta');
        function showProgress(text, detail, percent) {
          panel.hidden = false;
          title.textContent = text;
          meta.textContent = detail || '';
          if (percent == null) {
            fill.style.width = '35%';
            fill.classList.add('is-busy');
          } else {
            fill.classList.remove('is-busy');
            fill.style.width = Math.max(0, Math.min(100, percent)) + '%';
          }
        }
        function hideProgress() {
          panel.hidden = true;
          fill.classList.remove('is-busy');
        }
        if (button && form) button.addEventListener('click', function () {
          var selected = boxes.filter(function (box) { return box.checked; });
          if (!selected.length) return;
          button.disabled = true;
          showProgress('正在准备下载', '正在统计文件', null);
          var body = new URLSearchParams(new FormData(form));
          selected.forEach(function (box) { body.append('ids', box.value); });
          fetch(form.action, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body
          }).then(function (response) {
            return response.json().then(function (data) {
              if (!response.ok) throw new Error(data.error || '无法开始下载');
              return data.jobId;
            });
          }).then(function (jobId) {
            var timer = setInterval(function () {
              fetch('/admin/sites/download/' + jobId).then(function (response) {
                return response.json().then(function (data) {
                  if (!response.ok) throw new Error(data.error || '无法获取下载进度');
                  return data;
                });
              }).then(function (data) {
                if (data.status === 'error') throw new Error(data.error || '打包失败');
                if (data.status === 'ready') {
                  clearInterval(timer);
                  showProgress('打包完成', '正在开始下载', 100);
                  var link = document.createElement('a');
                  link.href = '/admin/sites/download/' + jobId + '/file';
                  link.download = '';
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                  setTimeout(function () {
                    hideProgress();
                    sync();
                  }, 1200);
                  return;
                }
                var total = Number(data.total) || 0;
                var done = Number(data.done) || 0;
                var percent = total ? Math.round(done / total * 100) : null;
                var detail = data.current || (total ? done + ' / ' + total : '正在统计文件');
                if (total) detail = done + ' / ' + total + (data.current ? ' · ' + data.current : '');
                showProgress(data.status === 'preparing' ? '正在准备下载' : '正在打包', detail, percent);
              }).catch(function (error) {
                clearInterval(timer);
                showProgress('下载失败', error.message || '打包失败', 0);
                setTimeout(function () { hideProgress(); sync(); }, 2200);
              });
            }, 400);
          }).catch(function (error) {
            showProgress('下载失败', error.message || '无法开始下载', 0);
            setTimeout(function () { hideProgress(); sync(); }, 2200);
          });
        });
      })();
      (function () {
        var input = document.getElementById('siteSearch');
        var meta = document.getElementById('siteResultMeta');
        if (!input) return;
        var rows = Array.prototype.slice.call(document.querySelectorAll('tr.site-row'));
        function apply(keyword) {
          var kw = keyword.trim().toLowerCase();
          var visible = 0;
          var first = null;
          rows.forEach(function (row) {
            var name = (row.getAttribute('data-name') || '').toLowerCase();
            var url = (row.getAttribute('data-url') || '').toLowerCase();
            var remark = (row.getAttribute('data-remark') || '').toLowerCase();
            var ok = !kw || name.indexOf(kw) !== -1 || url.indexOf(kw) !== -1 || remark.indexOf(kw) !== -1;
            row.style.display = ok ? '' : 'none';
            if (ok) { visible++; if (!first) first = row; }
          });
          if (meta) meta.textContent = kw ? ('匹配 ' + visible + ' 项' + (first ? '，回车直达「' + (first.getAttribute('data-name') || '') + '」' : '')) : '';
          return first;
        }
        input.addEventListener('input', function () { apply(input.value); });
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            var first = apply(input.value);
            if (first) window.open(first.getAttribute('data-url'), '_blank', 'noopener');
          } else if (e.key === 'Escape') {
            input.value = '';
            apply('');
          }
        });
      })();
      (function () {
        var table = document.getElementById('siteTable');
        if (!table) return;
        var cols = table.querySelectorAll('colgroup col');
        var ths = table.querySelectorAll('thead th');
        if (cols.length !== ths.length) return;
        var KEY = 'demohub.sites.colPercents';
        var LEGACY_KEY = 'demohub.sites.colWidths';
        var minWidths = [36, 120, 60, 70, 60, 80, 90, 80];

        function readList(key) {
          try {
            var list = JSON.parse(localStorage.getItem(key) || '[]');
            if (Array.isArray(list) && list.length === cols.length && list.every(function (width) { return Number(width) > 0; })) {
              return list.map(Number);
            }
          } catch (e) {}
          return null;
        }
        function applyPercents(percents) {
          table.style.tableLayout = 'fixed';
          table.style.width = '100%';
          table.style.minWidth = '0';
          percents.forEach(function (percent, index) { cols[index].style.width = percent + '%'; });
        }
        function savePercents(percents) {
          try { localStorage.setItem(KEY, JSON.stringify(percents)); } catch (e) {}
        }
        function toPercents(widths) {
          var sum = widths.reduce(function (total, width) { return total + width; }, 0);
          if (!sum) return null;
          return widths.map(function (width) { return Math.round((width / sum) * 10000) / 100; });
        }

        var saved = readList(KEY);
        if (saved) {
          applyPercents(saved);
        } else {
          var legacy = readList(LEGACY_KEY);
          if (legacy) {
            var migrated = toPercents(legacy);
            if (migrated) {
              applyPercents(migrated);
              savePercents(migrated);
            }
          }
        }

        Array.prototype.forEach.call(ths, function (th, index) {
          if (index === 0) return;
          var handle = document.createElement('span');
          handle.className = 'col-resizer';
          handle.title = '拖动调整列宽';
          th.appendChild(handle);
          handle.addEventListener('pointerdown', function (event) {
            if (event.button !== 0) return;
            event.preventDefault();
            var widths = Array.prototype.map.call(ths, function (cell, i) {
              return Math.max(minWidths[i] || 60, Math.round(cell.offsetWidth));
            });
            var total = widths.reduce(function (sum, width) { return sum + width; }, 0);
            var originals = widths.slice();
            table.style.tableLayout = 'fixed';
            table.style.width = total + 'px';
            widths.forEach(function (width, i) { cols[i].style.width = width + 'px'; });

            var startX = event.clientX;
            var startWidth = widths[index];
            document.body.classList.add('col-resizing');
            handle.setPointerCapture(event.pointerId);

            function onMove(moveEvent) {
              var min = minWidths[index] || 60;
              var next = Math.max(min, Math.round(startWidth + moveEvent.clientX - startX));
              var delta = next - startWidth;
              var othersTotal = total - startWidth;
              if (othersTotal > 0) {
                var factor = Math.max(0.1, (othersTotal - delta) / othersTotal);
                for (var i = 0; i < widths.length; i++) {
                  if (i === index) continue;
                  widths[i] = Math.max(minWidths[i] || 60, originals[i] * factor);
                }
              }
              widths[index] = next;
              widths.forEach(function (width, i) { cols[i].style.width = width + 'px'; });
            }
            function onUp() {
              document.body.classList.remove('col-resizing');
              handle.removeEventListener('pointermove', onMove);
              handle.removeEventListener('pointerup', onUp);
              handle.removeEventListener('pointercancel', onUp);
              var percents = toPercents(widths);
              if (percents) {
                applyPercents(percents);
                savePercents(percents);
              }
            }
            handle.addEventListener('pointermove', onMove);
            handle.addEventListener('pointerup', onUp);
            handle.addEventListener('pointercancel', onUp);
          });
        });
      })();
      (function () {
        var jobId = ${JSON.stringify(query.publishJob || '')};
        var siteId = ${JSON.stringify(query.publishSite || '')};
        var statusEl = document.getElementById('publishStatus');
        if (!jobId || !siteId || !statusEl) return;
        var doneLabel = '已发布';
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
                doneLabel = '已发布到 ' + (data.providerLabel || '外部渠道') + '：';
                statusEl.textContent = doneLabel;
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
      ${renderUploadModal({
        folders,
        selectedFolder,
        returnFolder: selectedFolder || '',
        csrfToken,
        returnView: 'sites',
        open: query.upload === '1'
      })}
    `
  });
}

module.exports = { adminPage };

const { layout, escapeHtml, renderToast, iconSvg } = require('./layout');
const config = require('../config');

function settingsPage({ settings, query, currentUser, csrfToken, dataSize, diskStats, currentDataDir, navGroups = [], apiTokens = [], skillDownloadUrl = '', publish = {}, update = {} }) {
  const siteName = settings.site_name || 'DemoHub';
  const siteSubtitle = settings.site_subtitle == null ? '系统演示环境' : String(settings.site_subtitle);
  const logoUrl = settings.logo_url || '';
  const logoSmallUrl = settings.logo_small_url || '';
  const logoDisplay = settings.logo_display === 'small' ? 'small' : 'large';
  const loginBgUrl = settings.login_bg_url || '';
  const theme = settings.theme === 'dark' ? 'dark' : 'light';
  const tabs = [
    { id: 'basic', label: '基本信息', icon: 'settings' },
    { id: 'logo', label: 'Logo', icon: 'globe' },
    { id: 'login', label: '登录页', icon: 'logout' },
    { id: 'theme', label: '主题', icon: 'star' },
    { id: 'register', label: '用户注册', icon: 'users' },
    { id: 'share', label: '分享地址', icon: 'link' },
    { id: 'api', label: 'API 访问', icon: 'key' },
    { id: 'publish', label: '发布渠道', icon: 'send' },
    { id: 'update', label: '系统更新', icon: 'refresh' },
    { id: 'storage', label: '存储位置', icon: 'storage' },
    { id: 'nav', label: '导航分组', icon: 'nav' }
  ];
  const activeTab = tabs.some((item) => item.id === query.tab) ? query.tab : 'basic';
  const publishHasToken = {
    netlify: Boolean(publish.netlify && publish.netlify.hasToken),
    vercel: Boolean(publish.vercel && publish.vercel.hasToken),
    cloudflare: Boolean(publish.cloudflare && publish.cloudflare.hasToken),
    github: Boolean(publish.github && publish.github.hasToken)
  };
  const publishLabels = {
    netlify: 'Netlify',
    vercel: 'Vercel',
    cloudflare: 'Cloudflare Pages',
    github: 'GitHub Pages'
  };
  const updateHasToken = Boolean(update.hasToken);
  const updateState = update.state || {};

  const tokenRows = apiTokens.length
    ? apiTokens.map((item) => {
      const revoked = Boolean(item.revokedAt);
      const lastUsed = item.lastUsedAt
        ? new Date(item.lastUsedAt).toLocaleString('zh-CN', { hour12: false })
        : '从未使用';
      const tokenCell = item.tokenValue
        ? `<div class="token-cell"><code id="token-${escapeHtml(item.id)}">${escapeHtml(item.tokenValue)}</code><button type="button" class="act" data-copy-target="token-${escapeHtml(item.id)}">复制</button></div>`
        : '<span class="muted">旧密钥无法恢复，请重新生成</span>';
      return `<tr>
        <td>${escapeHtml(item.name)}</td>
        <td>${tokenCell}</td>
        <td>${escapeHtml(item.scopes.join(', ') || '-')}</td>
        <td class="muted">${escapeHtml(lastUsed)}</td>
        <td>${revoked ? '已吊销' : '有效'}</td>
        <td>
          <div class="actions">
            ${revoked ? '' : `<form method="post" action="/admin/settings/api-tokens/${escapeHtml(item.id)}/revoke" data-confirm="确认吊销该密钥吗？">
              <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
              <button class="act" type="submit">吊销</button>
            </form>`}
            <form method="post" action="/admin/settings/api-tokens/${escapeHtml(item.id)}/delete" data-confirm="删除后不可恢复，使用该密钥的调用将立即失效，确认删除吗？">
              <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
              <button class="act act-danger" type="submit">删除</button>
            </form>
          </div>
        </td>
      </tr>`;
    }).join('')
    : '<tr><td colspan="6" class="empty-cell">尚未创建密钥</td></tr>';

  const skillBash = `SKILLS_DIR="/path/to/agent/skills"; mkdir -p "$SKILLS_DIR" && curl -fsSL "${skillDownloadUrl}" -o /tmp/demohub-publish.zip && unzip -o /tmp/demohub-publish.zip -d "$SKILLS_DIR"`;
  const skillPowerShell = `$SkillsDir="C:\\path\\to\\agent\\skills"; New-Item -ItemType Directory -Force $SkillsDir | Out-Null; Invoke-WebRequest "${skillDownloadUrl}" -OutFile "$env:TEMP\\demohub-publish.zip"; Expand-Archive -Force "$env:TEMP\\demohub-publish.zip" $SkillsDir`;

  return layout({
    title: '系统设置',
    currentUser,
    csrfToken,
    activeNav: 'settings',
    settings,
    dataSize,
    diskStats,
    mainClass: 'main-content--settings',
    content: `
      ${query.updated ? renderToast('设置已保存。') : ''}
      ${query.configSaved ? renderToast('存储路径已保存，重启服务后生效。') : ''}
      ${query.navSaved ? renderToast('导航分组已保存。') : ''}
      ${query.navDeleted ? renderToast('导航分组已删除。') : ''}
      ${query.revoked ? renderToast('密钥已吊销。') : ''}
      ${query.deleted ? renderToast('密钥已删除。') : ''}
      ${query.created ? renderToast('密钥已创建。') : ''}
      ${query.tested ? renderToast(`${publishLabels[query.tested] || '发布渠道'} 连接正常。`) : ''}
      ${query.checked ? renderToast('已检查更新，当前已是最新版本。') : ''}
      ${query.updateAvailable ? renderToast('发现新版本，可在「系统更新」中应用。') : ''}
      ${query.marked ? renderToast('已记录当前版本。') : ''}
      ${query.error ? renderToast(query.error, 'error') : ''}

      <div class="settings-shell">
        <aside class="settings-menu">
          <div class="settings-menu-label">选择菜单</div>
          ${tabs.map((item) => `<button type="button" class="settings-menu-item${item.id === activeTab ? ' active' : ''}" data-settings-tab="${item.id}">
            <span class="settings-menu-icon">${iconSvg(item.icon, 16)}</span>
            <span>${escapeHtml(item.label)}</span>
            <span class="settings-menu-arrow">${iconSvg('chevronRight', 14)}</span>
          </button>`).join('')}
        </aside>
        <div class="settings-main">
          <div class="settings-main-head">
            <div class="page-title">系统设置</div>
            <div class="page-desc">在左侧选择配置项，在右侧修改并保存</div>
          </div>
          <section class="settings-panel${activeTab === 'basic' ? ' active' : ''}" data-settings-panel="basic">
            <div class="settings-card">
              <div class="settings-title">基本信息</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="basic">
                <label class="settings-label">
                  <span>系统名称</span>
                  <input name="siteName" value="${escapeHtml(siteName)}" maxlength="50" required>
                </label>
                <label class="settings-label">
                  <span>副标题</span>
                  <input name="siteSubtitle" value="${escapeHtml(siteSubtitle)}" maxlength="40" placeholder="系统演示环境">
                </label>
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
            </div>
          </section>

          <section class="settings-panel${activeTab === 'logo' ? ' active' : ''}" data-settings-panel="logo">
            <div class="settings-card">
              <div class="settings-title">Logo</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="logo">
                <div class="logo-config">
                  <div class="logo-slot">
                    <span class="settings-label-text">大 Logo</span>
                    <p class="logo-slot-hint">横向图片。选「大 Logo」时按左侧导航栏宽度显示。未上传时使用内置默认 Logo。</p>
                    <div class="logo-preview logo-preview-wide">
                      <img src="${escapeHtml(logoUrl || config.defaultLogoUrl)}" alt="大 Logo">
                    </div>
                    <input type="file" name="logo" accept=".png,.jpg,.jpeg,.gif,.svg,.webp">
                  </div>
                  <div class="logo-slot">
                    <span class="settings-label-text">小 Logo</span>
                    <p class="logo-slot-hint">方形图片。选「小 Logo」时作为导航角标，并用作浏览器图标。未上传时使用内置默认 Logo。</p>
                    <div class="logo-preview logo-preview-small">
                      <img src="${escapeHtml(logoSmallUrl || config.defaultLogoSmallUrl)}" alt="小 Logo">
                    </div>
                    <input type="file" name="logoSmall" accept=".png,.jpg,.jpeg,.gif,.svg,.webp">
                  </div>
                </div>
                <div class="settings-switch-row">
                  <div>
                    <div class="settings-switch-title">导航栏显示大 Logo</div>
                    <div class="storage-hint">关闭后，侧边栏使用小 Logo。</div>
                  </div>
                  <label class="switch">
                    <input type="checkbox" name="logoDisplay" value="large" ${logoDisplay === 'large' ? 'checked' : ''}>
                    <span class="switch-ui" aria-hidden="true"></span>
                  </label>
                </div>
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
            </div>
          </section>

          <section class="settings-panel${activeTab === 'login' ? ' active' : ''}" data-settings-panel="login">
            <div class="settings-card">
              <div class="settings-title">登录页</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="login">
                <div class="logo-slot">
                  <span class="settings-label-text">背景图片</span>
                  <p class="logo-slot-hint">横向大图，保存后铺满登录页。支持 PNG、JPG、GIF、WEBP、SVG，不超过 2MB。</p>
                  <label class="logo-preview login-bg-preview">
                    ${loginBgUrl ? `<img src="${escapeHtml(loginBgUrl)}" alt="登录页背景">` : '<span>未设置</span>'}
                    <input type="file" name="loginBg" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml">
                  </label>
                  ${loginBgUrl ? '<label class="check-line"><input type="checkbox" name="removeLoginBg" value="1">移除背景图</label>' : ''}
                </div>
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
            </div>
          </section>

          <section class="settings-panel${activeTab === 'theme' ? ' active' : ''}" data-settings-panel="theme">
            <div class="settings-card">
              <div class="settings-title">主题</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="theme">
                <div class="settings-switch-row">
                  <div>
                    <div class="settings-switch-title">深色模式</div>
                    <div class="storage-hint">关闭为浅色主题，开启为深色主题。</div>
                  </div>
                  <label class="switch">
                    <input type="checkbox" name="theme" value="dark" ${theme === 'dark' ? 'checked' : ''}>
                    <span class="switch-ui" aria-hidden="true"></span>
                  </label>
                </div>
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
            </div>
          </section>

          <section class="settings-panel${activeTab === 'register' ? ' active' : ''}" data-settings-panel="register">
            <div class="settings-card">
              <div class="settings-title">用户注册</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="register">
                <div class="settings-switch-row">
                  <div>
                    <div class="settings-switch-title">允许用户注册</div>
                    <div class="storage-hint">关闭后，登录页不再提供注册入口，已有用户不受影响。系统尚无用户时，仍可创建第一个管理员。</div>
                  </div>
                  <label class="switch">
                    <input type="checkbox" name="allowRegister" value="1" ${settings.allow_register === '0' ? '' : 'checked'}>
                    <span class="switch-ui" aria-hidden="true"></span>
                  </label>
                </div>
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
            </div>
          </section>

          <section class="settings-panel${activeTab === 'share' ? ' active' : ''}" data-settings-panel="share">
            <div class="settings-card">
              <div class="settings-title">分享地址</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="share">
                <label class="settings-label">
                  <span>对外分享地址</span>
                  <input name="publicBaseUrl" value="${escapeHtml(settings.public_base_url || '')}" maxlength="200" placeholder="留空则跟随当前访问地址，例如 http://192.168.1.11:3000">
                  <div class="storage-hint">留空时，站点管理和仪表盘里的访问地址跟随你打开后台所用的地址。填写后，这些链接固定使用该地址，方便在本机管理、把局域网或域名链接分享出去。以后换成域名，只改这一项即可。</div>
                </label>
                <label class="settings-label">
                  <span>站点访问地址</span>
                  <input name="publicSitesBaseUrl" value="${escapeHtml(settings.public_sites_base_url || '')}" maxlength="200" placeholder="留空则自动使用主机名 + 站点端口，例如 http://192.168.1.11:3001">
                  <div class="storage-hint">站点内容运行在独立端口（默认 3001），与后台隔离，避免上传的网页脚本读取管理接口。留空时按“对外分享地址”的主机名自动替换为站点端口；分享地址也为空时，跟随当前访问地址的主机名。</div>
                </label>
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
            </div>
          </section>

          <section class="settings-panel${activeTab === 'api' ? ' active' : ''}" data-settings-panel="api">
            <div class="settings-card">
              <div class="settings-title-row">
                <div class="settings-title">API 访问</div>
                <button type="button" class="btn btn-primary" id="createKeyBtn">新增密钥</button>
              </div>
              <div class="storage-hint">Agent 平台通过 Bearer 密钥调用 <code>/api/v1</code> 发布站点。密钥加密存储并永久显示，请妥善保管。</div>
              <table>
                <thead>
                  <tr>
                    <th>名称</th>
                    <th>密钥</th>
                    <th>权限</th>
                    <th>最近使用</th>
                    <th>状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>${tokenRows}</tbody>
              </table>

              <div class="settings-divider"></div>
              <div class="settings-title">配套 Skill</div>
              <div class="storage-hint">下载 Skill 包放入 Agent 平台的 skills 目录，Agent 即可通过自然语言发布、更新和回滚站点。安装包不包含任何密钥。</div>
              <div class="settings-actions">
                <a class="btn" href="/skill/demohub-publish.zip" download>下载 Skill（ZIP）</a>
                <button type="button" class="btn" data-copy-target="skillInstallBash">复制通用安装命令</button>
              </div>
              <div class="storage-hint">命令中的目录需替换为你的 Agent 平台技能目录。例如 Trae 用 <code>~/.trae/skills</code>，其他平台按其文档指定。</div>
              <pre class="settings-command" id="skillInstallBash">${escapeHtml(skillBash)}</pre>
              <details class="settings-command-details">
                <summary>Windows PowerShell 安装命令</summary>
                <pre class="settings-command" id="skillInstallPwsh">${escapeHtml(skillPowerShell)}</pre>
                <button type="button" class="btn" data-copy-target="skillInstallPwsh">复制 PowerShell 命令</button>
              </details>
            </div>
          </section>

          <section class="settings-panel${activeTab === 'publish' ? ' active' : ''}" data-settings-panel="publish">
            <div class="settings-card">
              <div class="settings-title">发布渠道 · Netlify</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="netlify">
                <label class="settings-label">
                  <span>Personal Access Token</span>
                  <input name="netlifyToken" type="password" autocomplete="new-password" placeholder="${publishHasToken.netlify ? '已配置，留空则不修改' : '粘贴 Netlify Personal Access Token'}">
                  <div class="storage-hint">在 Netlify 用户设置 → Applications → Personal access tokens 生成。Token 加密存储，不会明文显示。</div>
                </label>
                <label class="settings-label">
                  <span>站点名称前缀</span>
                  <input name="netlifySitePrefix" value="${escapeHtml(settings.netlify_site_prefix || 'demohub')}" maxlength="40" placeholder="demohub">
                  <div class="storage-hint">新站点按「前缀-站点ID前8位」命名，例如 demohub-1a2b3c4d。</div>
                </label>
                ${publishHasToken.netlify ? '<label class="check-line"><input type="checkbox" name="netlifyTokenClear" value="1">清除已保存的 Token</label>' : ''}
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
              <div class="settings-divider"></div>
              <form method="post" action="/admin/settings/publish/netlify/test">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <div class="settings-actions">
                  <button type="submit" class="btn">测试连接</button>
                </div>
              </form>
            </div>

            <div class="settings-card">
              <div class="settings-title">发布渠道 · Vercel</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="vercel">
                <label class="settings-label">
                  <span>Access Token</span>
                  <input name="vercelToken" type="password" autocomplete="new-password" placeholder="${publishHasToken.vercel ? '已配置，留空则不修改' : '粘贴 Vercel Access Token'}">
                  <div class="storage-hint">在 Vercel 账号设置 → Tokens 生成。发布时自动创建 demohub-站点ID前8位 项目。Token 加密存储。</div>
                </label>
                ${publishHasToken.vercel ? '<label class="check-line"><input type="checkbox" name="vercelTokenClear" value="1">清除已保存的 Token</label>' : ''}
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
              <div class="settings-divider"></div>
              <form method="post" action="/admin/settings/publish/vercel/test">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <div class="settings-actions">
                  <button type="submit" class="btn">测试连接</button>
                </div>
              </form>
            </div>

            <div class="settings-card">
              <div class="settings-title">发布渠道 · Cloudflare Pages</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="cloudflare">
                <label class="settings-label">
                  <span>Account ID</span>
                  <input name="cloudflareAccountId" value="${escapeHtml(settings.cloudflare_account_id || '')}" maxlength="64" placeholder="Cloudflare 账户 ID">
                  <div class="storage-hint">在 Cloudflare 控制台右侧栏或账户设置中获取。</div>
                </label>
                <label class="settings-label">
                  <span>API Token</span>
                  <input name="cloudflareApiToken" type="password" autocomplete="new-password" placeholder="${publishHasToken.cloudflare ? '已配置，留空则不修改' : '粘贴 Cloudflare API Token'}">
                  <div class="storage-hint">创建 Token 时需包含 Account → Cloudflare Pages → Edit 权限。Token 加密存储。</div>
                </label>
                <label class="settings-label">
                  <span>项目名称前缀</span>
                  <input name="cloudflareProjectPrefix" value="${escapeHtml(settings.cloudflare_project_prefix || 'demohub')}" maxlength="40" placeholder="demohub">
                  <div class="storage-hint">项目按「前缀-站点ID前8位」命名，访问地址为 https://项目名.pages.dev。</div>
                </label>
                ${publishHasToken.cloudflare ? '<label class="check-line"><input type="checkbox" name="cloudflareTokenClear" value="1">清除已保存的 Token</label>' : ''}
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
              <div class="settings-divider"></div>
              <form method="post" action="/admin/settings/publish/cloudflare/test">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <div class="settings-actions">
                  <button type="submit" class="btn">测试连接</button>
                </div>
              </form>
            </div>

            <div class="settings-card">
              <div class="settings-title">发布渠道 · GitHub Pages</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="github">
                <label class="settings-label">
                  <span>Personal Access Token</span>
                  <input name="githubToken" type="password" autocomplete="new-password" placeholder="${publishHasToken.github ? '已配置，留空则不修改' : '粘贴 GitHub Personal Access Token'}">
                  <div class="storage-hint">Token 需要 public_repo 权限。每个站点会创建一个公开仓库并启用 Pages。Token 加密存储。</div>
                </label>
                <label class="settings-label">
                  <span>用户名 / 组织名（可选）</span>
                  <input name="githubOwner" value="${escapeHtml(settings.github_owner || '')}" maxlength="100" placeholder="留空则使用 Token 所属账号">
                </label>
                <label class="settings-label">
                  <span>仓库名称前缀</span>
                  <input name="githubRepoPrefix" value="${escapeHtml(settings.github_repo_prefix || 'demohub')}" maxlength="40" placeholder="demohub">
                  <div class="storage-hint">仓库按「前缀-站点ID前8位」命名，访问地址为 https://用户名.github.io/仓库名/。</div>
                </label>
                ${publishHasToken.github ? '<label class="check-line"><input type="checkbox" name="githubTokenClear" value="1">清除已保存的 Token</label>' : ''}
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
              <div class="settings-divider"></div>
              <form method="post" action="/admin/settings/publish/github/test">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <div class="settings-actions">
                  <button type="submit" class="btn">测试连接</button>
                </div>
              </form>
            </div>
          </section>

          <section class="settings-panel${activeTab === 'update' ? ' active' : ''}" data-settings-panel="update">
            <div class="settings-card">
              <div class="settings-title">系统更新</div>
              <form class="settings-form" method="post" action="/admin/settings" enctype="multipart/form-data">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="update">
                <div class="settings-switch-row">
                  <div>
                    <div class="settings-switch-title">自动检查更新</div>
                    <div class="storage-hint">每 6 小时检查一次 GitHub，只提示新版本，不会自动替换代码。</div>
                  </div>
                  <label class="switch">
                    <input type="checkbox" name="updateEnabled" value="1" ${update.enabled ? 'checked' : ''}>
                    <span class="switch-ui" aria-hidden="true"></span>
                  </label>
                </div>
                <label class="settings-label">
                  <span>GitHub 仓库</span>
                  <input name="updateRepo" value="${escapeHtml(update.repo || 'gislat-zack/DemoHub')}" maxlength="120" placeholder="owner/repo">
                </label>
                <label class="settings-label">
                  <span>分支</span>
                  <input name="updateBranch" value="${escapeHtml(update.branch || 'main')}" maxlength="100" placeholder="main">
                </label>
                <label class="settings-label">
                  <span>GitHub Token（可选）</span>
                  <input name="updateToken" type="password" autocomplete="new-password" placeholder="${updateHasToken ? '已配置，留空则不修改' : '公开仓库可留空，私有仓库需填写'}">
                  <div class="storage-hint">用于访问私有仓库或避免 GitHub 限流，Token 加密存储。</div>
                </label>
                ${updateHasToken ? '<label class="check-line"><input type="checkbox" name="updateTokenClear" value="1">清除已保存的 Token</label>' : ''}
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
              <div class="settings-divider"></div>
              <div class="settings-title">更新状态</div>
              <div class="update-state">
                <div>当前版本：<code>${escapeHtml((updateState.currentCommit || '').slice(0, 12) || '未记录')}</code></div>
                <div>最新版本：<code>${escapeHtml((updateState.latestCommit || '').slice(0, 12) || '未检查')}</code></div>
                <div>上次检查：${escapeHtml(updateState.checkedAt ? new Date(updateState.checkedAt).toLocaleString('zh-CN', { hour12: false }) : '从未检查')}</div>
                <div>状态：${updateState.available ? '发现新版本' : (!update.localKnown ? '未记录当前版本' : '已是最新或未检查')}</div>
                ${updateState.lastError ? `<div class="update-error">${escapeHtml(updateState.lastError)}</div>` : ''}
              </div>
              ${!update.localKnown
                ? `<div class="storage-hint">部署目录${update.hasGit ? '的 .git 无法读取' : '中没有 .git'}，无法自动识别当前版本。点「记录当前版本」会写入版本标记文件 <code>${escapeHtml(update.markerFile || '.demohub-version')}</code>，之后即可正常检查更新；也可直接填写当前部署的提交哈希。</div>
              <form class="update-mark-form" method="post" action="/admin/settings/update/mark-current">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input name="commit" maxlength="40" autocomplete="off" placeholder="可选：40 位提交哈希，留空则记录为最新版本">
                <button type="submit" class="btn">记录当前版本</button>
              </form>`
                : ''}
              <div class="update-actions">
                <form method="post" action="/admin/settings/update/check">
                  <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                  <button type="submit" class="btn">检查更新</button>
                </form>
                <form method="post" action="/admin/settings/update/apply" data-confirm="更新会替换代码并重启服务，确认继续吗？">
                  <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                  <button type="submit" class="btn btn-primary">立即更新</button>
                </form>
              </div>
              <div id="updateStatus" class="netlify-status" hidden></div>
              <div class="storage-hint">更新会保留 data 目录和 config.json；依赖有变化时会执行 npm ci，失败会自动回滚代码。</div>
            </div>
          </section>

          <section class="settings-panel${activeTab === 'storage' ? ' active' : ''}" data-settings-panel="storage">
            <div class="settings-card">
              <div class="settings-title">存储位置</div>
              <div class="storage-info">
                <div class="storage-current">
                  <span class="storage-label">当前数据目录</span>
                  <code class="storage-path">${escapeHtml(currentDataDir || '')}</code>
                </div>
                <form class="settings-form" method="post" action="/admin/settings/data-dir" id="dataDirForm">
                  <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                  <label class="settings-label">
                    <span>自定义数据目录（留空使用默认值）</span>
                    <div class="dir-picker-input-row">
                      <input name="dataDir" id="dataDirInput" value="" placeholder="例如: D:\\my-data" class="storage-input">
                      <button type="button" class="dir-picker-browse-btn" id="dirPickerOpen">浏览</button>
                    </div>
                    <div class="storage-hint">修改后将在下次重启时生效，当前目录不会自动迁移数据。浏览在页面内列出服务器目录，Windows 从磁盘列表开始，Linux 从根目录开始。</div>
                  </label>
                  <div class="settings-actions">
                    <button type="submit" class="btn btn-primary">保存</button>
                  </div>
                </form>
              </div>
            </div>
            <div class="settings-card">
              <div class="settings-title">回收站</div>
              <form class="settings-form" method="post" action="/admin/settings">
                <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                <input type="hidden" name="section" value="trash">
                <label class="settings-label">
                  <span>自动清理天数</span>
                  <input type="number" name="trashRetentionDays" min="0" max="3650" class="settings-number-input" value="${escapeHtml(String(settings.trash_retention_days == null ? 30 : settings.trash_retention_days))}" required>
                  <div class="storage-hint">删除的文件先进入回收站，超过设定天数后自动彻底删除；设为 0 表示不自动清理。</div>
                </label>
                <div class="settings-actions">
                  <button type="submit" class="btn btn-primary">保存</button>
                </div>
              </form>
            </div>
          </section>

          <section class="settings-panel${activeTab === 'nav' ? ' active' : ''}" data-settings-panel="nav">
            <div class="settings-card">
              <div class="settings-title">导航分组</div>
              <p class="storage-hint">分组只在这里管理。导航页只展示网址图标，新添加的网址会归入第一个分组。</p>
              <div class="nav-group-toolbar">
                <button type="button" class="btn btn-primary" id="navGroupOpen">新增</button>
              </div>
              <div class="table-scroll">
                <table class="nav-group-table">
                  <thead><tr><th>分组名称</th><th style="width:96px">网址数</th><th style="width:88px">操作</th></tr></thead>
                  <tbody>
                    ${navGroups.length === 0 ? '<tr><td colspan="3" class="empty-cell">还没有分组。</td></tr>' : navGroups.map((group) => `
                      <tr>
                        <td>
                          <form method="post" action="/admin/nav/groups/${escapeHtml(group.id)}/rename" class="nav-group-rename-form">
                            <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                            <input name="name" value="${escapeHtml(group.name)}" maxlength="40" required>
                            <button type="submit">保存</button>
                          </form>
                        </td>
                        <td>${Number(group.linkCount) || 0}</td>
                        <td>
                          <form method="post" action="/admin/nav/groups/${escapeHtml(group.id)}/delete" class="actions" data-confirm="确认删除分组「${escapeHtml(group.name)}」吗？分组内的网址会保留。">
                            <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
                            <button type="submit" class="act act-danger">删除</button>
                          </form>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      </div>

      <div class="tree-modal" id="keyModal" style="display:none" role="dialog" aria-modal="true" aria-labelledby="keyModalTitle">
        <div class="tree-modal-overlay" id="keyModalOverlay"></div>
        <div class="tree-modal-card nav-group-dialog">
          <div class="tree-modal-header">
            <span class="tree-modal-title" id="keyModalTitle">新增密钥</span>
            <button type="button" class="tree-modal-close" id="keyModalClose" aria-label="关闭"></button>
          </div>
          <form method="post" action="/admin/settings/api-tokens">
            <div class="nav-group-dialog-body">
              <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
              <label class="settings-label">
                <span>密钥名称</span>
                <input name="name" maxlength="50" required placeholder="例如：Dify 发布机器人">
              </label>
              <div class="key-scope-group">
                <span class="key-scope-title">权限</span>
                <label class="key-scope-option"><input type="checkbox" name="scopes" value="sites:read" checked>读取站点与版本</label>
                <label class="key-scope-option"><input type="checkbox" name="scopes" value="sites:write" checked>发布、更新、回滚</label>
                <label class="key-scope-option"><input type="checkbox" name="scopes" value="sites:delete">删除站点</label>
              </div>
              <label class="settings-label">
                <span>有效期（天，留空为永久）</span>
                <input name="expiresDays" type="number" min="1" max="3650">
              </label>
            </div>
            <div class="nav-group-dialog-footer">
              <button type="button" class="btn" id="keyModalCancel">取消</button>
              <button type="submit" class="btn btn-primary">生成密钥</button>
            </div>
          </form>
        </div>
      </div>

      <div class="tree-modal" id="navGroupModal" style="display:none" role="dialog" aria-modal="true" aria-labelledby="navGroupTitle">
        <div class="tree-modal-overlay" id="navGroupOverlay"></div>
        <div class="tree-modal-card nav-group-dialog">
          <div class="tree-modal-header">
            <span class="tree-modal-title" id="navGroupTitle">新增分组</span>
            <button type="button" class="tree-modal-close" id="navGroupClose" aria-label="关闭"></button>
          </div>
          <form method="post" action="/admin/nav/groups">
            <div class="nav-group-dialog-body">
              <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
              <label class="settings-label">
                <span>分组名称</span>
                <input name="name" maxlength="40" required placeholder="请输入分组名称">
              </label>
            </div>
            <div class="nav-group-dialog-footer">
              <button type="button" class="btn" id="navGroupCancel">取消</button>
              <button type="submit" class="btn btn-primary">保存</button>
            </div>
          </form>
        </div>
      </div>

      <div class="tree-modal" id="dirPickerModal" hidden>
        <div class="tree-modal-overlay" id="dirPickerOverlay"></div>
        <div class="tree-modal-card dir-picker-card">
          <div class="tree-modal-header">
            <span class="tree-modal-title">选择数据目录</span>
            <button type="button" class="tree-modal-close" id="dirPickerClose" aria-label="关闭"></button>
          </div>
          <div class="tree-modal-body dir-picker-body">
            <div class="dir-picker-path-row">
              <input id="dirPickerPath" placeholder="输入服务器上的目录路径">
              <button type="button" class="btn" id="dirPickerGo">打开</button>
            </div>
            <div class="dir-picker-error" id="dirPickerError"></div>
            <div class="dir-picker-list" id="dirPickerList"></div>
          </div>
          <div class="tree-modal-actions">
            <button type="button" class="btn" id="dirPickerUp">上级</button>
            <button type="button" class="btn" id="dirPickerRoots">磁盘/根目录</button>
            <button type="button" class="btn" id="dirPickerCancel">取消</button>
            <button type="button" class="btn btn-primary" id="dirPickerChoose">选择此目录</button>
          </div>
        </div>
      </div>
      <script>
      (function () {
        document.querySelectorAll('[data-settings-tab]').forEach(function (button) {
          button.addEventListener('click', function () {
            var id = button.getAttribute('data-settings-tab');
            document.querySelectorAll('[data-settings-tab]').forEach(function (item) {
              item.classList.toggle('active', item === button);
            });
            document.querySelectorAll('[data-settings-panel]').forEach(function (panel) {
              panel.classList.toggle('active', panel.getAttribute('data-settings-panel') === id);
            });
          });
        });

        var keyModal = document.getElementById('keyModal');
        var createKeyBtn = document.getElementById('createKeyBtn');
        function openKeyModal() {
          if (!keyModal) return;
          keyModal.style.display = 'flex';
          document.body.style.overflow = 'hidden';
          var nameInput = keyModal.querySelector('input[name="name"]');
          if (nameInput) nameInput.focus();
        }
        function closeKeyModal() {
          if (!keyModal) return;
          keyModal.style.display = 'none';
          document.body.style.overflow = '';
        }
        if (createKeyBtn) createKeyBtn.addEventListener('click', openKeyModal);
        var keyModalOverlay = document.getElementById('keyModalOverlay');
        var keyModalClose = document.getElementById('keyModalClose');
        var keyModalCancel = document.getElementById('keyModalCancel');
        if (keyModalOverlay) keyModalOverlay.addEventListener('click', closeKeyModal);
        if (keyModalClose) keyModalClose.addEventListener('click', closeKeyModal);
        if (keyModalCancel) keyModalCancel.addEventListener('click', closeKeyModal);
        document.addEventListener('keydown', function (event) {
          if (event.key === 'Escape' && keyModal && keyModal.style.display === 'flex') closeKeyModal();
        });

        document.querySelectorAll('[data-copy-target]').forEach(function (button) {          button.addEventListener('click', function () {
            var target = document.getElementById(button.getAttribute('data-copy-target'));
            if (!target) return;
            var text = target.textContent.trim();
            var done = function () {
              var original = button.textContent;
              button.textContent = '已复制';
              setTimeout(function () { button.textContent = original; }, 1500);
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(text).then(done, function () {});
            } else {
              var area = document.createElement('textarea');
              area.value = text;
              document.body.appendChild(area);
              area.select();
              document.execCommand('copy');
              document.body.removeChild(area);
              done();
            }
          });
        });

        var navGroupModal = document.getElementById('navGroupModal');
        function openNavGroup() {
          if (!navGroupModal) return;
          navGroupModal.style.display = 'flex';
          document.body.style.overflow = 'hidden';
          var input = navGroupModal.querySelector('input[name="name"]');
          if (input) input.focus();
        }
        function closeNavGroup() {
          if (!navGroupModal) return;
          navGroupModal.style.display = 'none';
          document.body.style.overflow = '';
        }
        var navGroupOpen = document.getElementById('navGroupOpen');
        var navGroupOverlay = document.getElementById('navGroupOverlay');
        var navGroupClose = document.getElementById('navGroupClose');
        var navGroupCancel = document.getElementById('navGroupCancel');
        if (navGroupOpen) navGroupOpen.addEventListener('click', openNavGroup);
        if (navGroupOverlay) navGroupOverlay.addEventListener('click', closeNavGroup);
        if (navGroupClose) navGroupClose.addEventListener('click', closeNavGroup);
        if (navGroupCancel) navGroupCancel.addEventListener('click', closeNavGroup);
        document.addEventListener('keydown', function (event) {
          if (event.key === 'Escape' && navGroupModal && navGroupModal.style.display === 'flex') closeNavGroup();
        });

        var currentPath = ${JSON.stringify(currentDataDir || '')};
        var dataDirInput = document.getElementById('dataDirInput');
        var openBtn = document.getElementById('dirPickerOpen');
        var modal = document.getElementById('dirPickerModal');
        var pathInput = document.getElementById('dirPickerPath');
        var listEl = document.getElementById('dirPickerList');
        var errorEl = document.getElementById('dirPickerError');
        var chooseBtn = document.getElementById('dirPickerChoose');
        var upBtn = document.getElementById('dirPickerUp');
        var state = { current: '', parent: '', atRoots: false };

        function closePicker() {
          if (modal) modal.hidden = true;
        }

        function renderDirs(data) {
          state = data || {};
          if (pathInput) pathInput.value = state.current || '';
          if (chooseBtn) chooseBtn.disabled = !state.current;
          if (upBtn) upBtn.disabled = !state.parent;
          if (errorEl) errorEl.textContent = state.error || '';
          if (!listEl) return;
          var dirs = state.dirs || [];
          if (!dirs.length) {
            listEl.innerHTML = '<div class="dir-picker-empty">' + (state.atRoots ? '没有可用磁盘' : '没有可进入的子目录') + '</div>';
            return;
          }
          listEl.innerHTML = dirs.map(function (dir) {
            return '<button type="button" class="dir-picker-item" data-path="' + String(dir.path).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;') + '"><span>' + String(dir.name).replace(/&/g,'&amp;').replace(/</g,'&lt;') + '</span></button>';
          }).join('');
        }

        function loadDir(target) {
          if (errorEl) errorEl.textContent = '';
          if (listEl) listEl.innerHTML = '<div class="dir-picker-empty">读取中...</div>';
          fetch('/admin/browse-dir?path=' + encodeURIComponent(target || ''))
            .then(function (response) { return response.json(); })
            .then(renderDirs)
            .catch(function () {
              if (errorEl) errorEl.textContent = '读取目录失败';
            });
        }

        if (openBtn && modal) {
          openBtn.addEventListener('click', function () {
            modal.hidden = false;
            loadDir(dataDirInput && dataDirInput.value.trim() ? dataDirInput.value.trim() : currentPath);
          });
        }
        if (listEl) {
          listEl.addEventListener('click', function (event) {
            var item = event.target.closest('[data-path]');
            if (item) loadDir(item.getAttribute('data-path'));
          });
        }
        var goBtn = document.getElementById('dirPickerGo');
        if (goBtn && pathInput) goBtn.addEventListener('click', function () { loadDir(pathInput.value.trim()); });
        if (pathInput) pathInput.addEventListener('keydown', function (event) {
          if (event.key === 'Enter') { event.preventDefault(); loadDir(pathInput.value.trim()); }
        });
        if (upBtn) upBtn.addEventListener('click', function () { if (state.parent) loadDir(state.parent); });
        var rootsBtn = document.getElementById('dirPickerRoots');
        if (rootsBtn) rootsBtn.addEventListener('click', function () { loadDir(''); });
        if (chooseBtn && dataDirInput) chooseBtn.addEventListener('click', function () {
          if (!state.current) return;
          dataDirInput.value = state.current;
          closePicker();
        });
        ['dirPickerClose', 'dirPickerCancel'].forEach(function (id) {
          var button = document.getElementById(id);
          if (button) button.addEventListener('click', closePicker);
        });
        var overlay = document.getElementById('dirPickerOverlay');
        if (overlay) overlay.addEventListener('click', closePicker);
      })();

      (function () {
        var jobId = ${JSON.stringify(query.updateJob || '')};
        var statusEl = document.getElementById('updateStatus');
        if (!jobId || !statusEl) return;
        statusEl.hidden = false;
        statusEl.textContent = '正在更新…';
        var timer = setInterval(function () {
          fetch('/admin/settings/update/status?jobId=' + encodeURIComponent(jobId))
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
              } else if (data.status === 'error') {
                clearInterval(timer);
                statusEl.classList.add('is-error');
              }
            })
            .catch(function () {});
        }, 2000);
      })();
      </script>
    `
  });
}

module.exports = { settingsPage };

# 静态网页托管系统部署指引

本文说明三种部署方式：用 Node.js 直接运行源码、在 Linux 上以 systemd 常驻运行，或在 Windows 上打包成可执行文件后分发。服务端代码不区分操作系统。Windows 安装包和图形启动器不能在 Linux 上使用。默认管理端口 `3000`、站点端口 `3001`，均监听 `0.0.0.0`。

## 环境要求

源码运行：

- Node.js 22.13 或更高版本（数据库使用 Node.js 内置 `node:sqlite`）
- 不需要安装 C++ 构建工具，也不需要编译原生模块

## 方式一：源码运行

在项目根目录执行：

```powershell
npm install
npm start
```

启动成功时控制台会输出：

```text
Static HTML Host running at http://0.0.0.0:3000/admin
站点访问地址：http://0.0.0.0:3001/sites/{siteId}/
```

浏览器打开该地址。数据库为空时，第一个注册用户自动成为已审批管理员；之后注册的用户需要管理员审批。

停止服务：在运行 `npm start` 的终端按 `Ctrl+C`。

## 方式二：Linux 部署

以下命令以 Debian/Ubuntu 为例，项目目录使用 `/opt/static-html-host`，数据目录使用 `/var/lib/static-html-host`。其他发行版把安装包命令换成对应的包管理器即可。

安装 Node.js 22.13+（无需编译工具链，数据库使用 Node.js 内置的 `node:sqlite`）：

```bash
sudo apt update
sudo apt install -y nodejs npm
node -v   # 需要 v22.13.0 或更高
```

将项目放到 `/opt/static-html-host` 后安装依赖并前台验证：

```bash
cd /opt/static-html-host
npm ci --omit=dev
npm start
```

确认管理页可访问后，按 `Ctrl+C` 停止前台进程，再交给 systemd。创建 `/etc/systemd/system/static-html-host.service`：

```ini
[Unit]
Description=Static HTML Host
After=network.target

[Service]
WorkingDirectory=/opt/static-html-host
Environment=HOST=0.0.0.0
Environment=PORT=3000
Environment=SITES_PORT=3001
Environment=STATIC_HTML_HOST_DATA_DIR=/var/lib/static-html-host
ExecStart=/usr/bin/node scripts/start.js
Restart=on-failure
User=www-data

[Install]
WantedBy=multi-user.target
```

`ExecStart` 里的 `node` 路径需与 `command -v node` 的结果一致。`User` 必须对项目目录和数据目录有写权限。

```bash
sudo mkdir -p /var/lib/static-html-host
sudo chown www-data:www-data /var/lib/static-html-host
sudo systemctl daemon-reload
sudo systemctl enable --now static-html-host
sudo systemctl status static-html-host
```

也可以不设 `STATIC_HTML_HOST_DATA_DIR`，改在项目根目录写 `config.json`。该文件存在且 `data_dir` 有效时，优先级高于环境变量：

```json
{
  "data_dir": "/var/lib/static-html-host"
}
```

查看日志和停止服务：

```bash
sudo journalctl -u static-html-host -f
sudo systemctl stop static-html-host
```

默认 `HOST=0.0.0.0` 会监听所有网卡。只给本机使用时改为 `HOST=127.0.0.1`，再用 Nginx 反向代理到公网。直接对外监听时，务必在防火墙放行管理端口和站点端口，不要裸奔管理端口。

「系统更新」通过部署目录的 `.git` 识别当前版本。若部署目录不含 `.git`（例如只复制了源码），用 `DEMOHUB_COMMIT=<提交SHA>` 指定当前版本，否则检查更新时只能显示“无法识别当前版本”。站内执行过一次更新后，版本会记录在项目根目录的 `.demohub-version` 与数据目录的 `update-state.json` 中。

## 方式三：Windows 自包含运行包

在项目根目录执行：

```powershell
npm run build:bundle
```

需要同时生成 zip 时：

```powershell
npm run build:bundle -- --zip
```

脚本会安装生产依赖、复制当前机器的 Node.js 运行时，输出到 `dist\DemoHub-win-x64`：

| 内容 | 作用 |
|---|---|
| `start.bat` | 启动脚本，默认监听 `0.0.0.0:3000` |
| `runtime\node.exe` | 随包 Node.js，目标机器无需安装 |
| `src`、`node_modules` | 应用代码与生产依赖（无原生模块） |
| `data` | 首次启动自动生成 |

把整个文件夹复制到 Windows 服务器，双击 `start.bat` 即可，浏览器访问 `http://服务器IP:3000/admin`。

如需指定其他 Node 运行时：

```powershell
$env:DEMOHUB_BUNDLE_NODE = "D:\nodejs\node.exe"
npm run build:bundle
```

## 配置

监听地址和端口使用环境变量，未设置时为 `0.0.0.0`、管理端口 `3000`、站点端口 `3001`：

```powershell
$env:HOST = "0.0.0.0"
$env:PORT = "3000"
$env:SITES_PORT = "3001"
npm start
```

站点端口用于隔离上传内容，不能与 `PORT` 相同；不设置时自动取 `PORT + 1`。

数据目录按下面的顺序决定：

1. 项目根目录 `config.json` 里的 `data_dir`（文件存在且字段有效时优先）
2. 环境变量 `STATIC_HTML_HOST_DATA_DIR`
3. 项目根目录下的 `data`

`config.json` 示例：

```json
{
  "data_dir": "D:\\static-html-host-data"
}
```

`data` 目录包含：

- `app.db`：站点、用户、会话和系统设置
- `sites`、`uploads`：已发布站点
- `logo`、`nav-icons`：界面资源

迁移或备份时，停止服务后复制整个 `data` 目录。不要在服务运行时复制 `app.db`。

上传限制（代码内固定，不由配置文件修改）：单个上传 50 MB；ZIP 最多 1000 个条目、解压后合计 200 MB、单个文件 25 MB。

## 对外访问

默认监听 `0.0.0.0`，局域网内可直接访问管理端口和站点端口。只想本机访问时，把 `HOST` 设为 `127.0.0.1`，或修改 systemd 单元中的 `Environment=HOST=...` 后执行 `sudo systemctl daemon-reload` 和 `sudo systemctl restart static-html-host`。

运行包的 `start.bat` 默认 `HOST=0.0.0.0`，双击即可对外监听。站点端口默认 `3001`，需要时用 `SITES_PORT` 覆盖。

不要把管理端口直接暴露到公网。如需公网使用，放在反向代理后面，并只开放代理端口。

## 开机启动

Linux 使用方式二中的 systemd 单元，`systemctl enable` 之后会随系统启动。

Windows 运行包可以把 `start.bat` 放到启动文件夹，或在任务计划程序中创建开机任务。

## 升级

源码升级：拉取新代码后执行 `npm ci --omit=dev`，再重启服务。Linux 上执行 `sudo systemctl restart static-html-host`。数据库迁移会在启动时自动执行。

运行包升级：停止正在运行的 `start.bat` / Node 进程，替换整个运行包目录，保留原目录中的 `data`。

## 常见问题

- 端口被占用：修改 `PORT`，或结束已有的 `node` 进程。Linux 上可用 `sudo ss -ltnp | grep 3000` 查看占用进程。
- 启动时报 Node.js 版本过低：数据库依赖 Node.js 内置的 `node:sqlite`，需升级到 22.13 或更高版本，或使用带运行时的 Windows 运行包。
- Linux 上 systemd 启动失败：用 `journalctl -u static-html-host -n 50` 查看原因。常见情况是 `node` 路径不对，或运行用户不能写数据目录。
- 页面没有原来的站点：数据在旧的 `data` 目录，把运行包/源码的 `STATIC_HTML_HOST_DATA_DIR` 指向它，或直接复制过去。

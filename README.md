# AsyWL · 忆廿

**AsyWL**（全称 **AsyWordLearning**），中文名 **忆廿**，是 **卢盛兴** 个人开发的单词学习工具。

## 应用简介

AsyWL 是一款面向英语学习者的本地单词学习工具，覆盖「单词识别 → 生词收录 → 间隔复习 → 测验巩固 → 学习统计」的完整学习闭环。

它支持从图片、Excel、Word、PDF、TXT 中批量识别英语单词与词组，自动查询音标与中文释义，一键收录到生词本；再通过三档自评（忘记 / 模糊 / 认识）的间隔复习、选择题与拼写测验、错词专项复习帮助记忆；统计页提供学习热力图、连续学习天数、每日目标与高频错词，让学习进度清晰可见。桌面版数据保存在本地，移动端 / Web 通过服务端按设备隔离，均无需注册账号。

## 主要功能

- **多形式识别**：图片（联网 OCR，支持 Ctrl+V 粘贴截图）、Excel（xlsx/xls/csv）、Word（docx）、PDF、TXT
- **生词本管理**：搜索、状态筛选、逐词美式/英式发音、编辑、批量删除、导出 Excel、导出挖空题
- **间隔复习**：三档自评 + 简化 SM-2 调度，翻卡与朗读互不干扰
- **跟读练习**：标准发音、浏览器语音识别评分（支持时）、录音回放
- **测验**：英译中 / 中译英选择题与挖空题分开练习，错题回顾
- **学习统计**：月 / 年学习日历、掌握程度、每日学习量、连续学习、每日目标、易错词 Top 10，可导出学习报告
- **识别历史**：时间范围筛选、批量删除、导出选中单词、详情逐词入库
- **桌面应用**：Windows（安装版 / 免安装版）与 macOS（dmg / zip）

## 桌面版

应用使用 Electron 封装，启动时会在本机回环地址上运行内置服务并加载界面，数据保存在系统用户数据目录中，不依赖外部服务器。

### Windows

```bash
npm install
npm run dist:win
```

产物输出到 `release/`：

- `AsyWL-Setup-<version>.exe`：安装版，可选择安装目录、创建桌面快捷方式
- `AsyWL-Portable-<version>.exe`：免安装版，双击直接运行

### macOS

macOS 安装包（dmg / zip）需要在 macOS 系统上构建，无法在 Windows 上交叉编译：

```bash
npm install
npm run dist:mac
```

也可以通过仓库内的 GitHub Actions 工作流 `.github/workflows/desktop-build.yml` 在 macOS 运行器上自动构建，产物在 Actions 页面下载。

### 版本推送与在线升级

桌面版内置了自研的轻量更新器（不依赖 electron-updater）：

- **版本清单**：公开 Gitee 仓库 `LikQ0317/asy-wl-update` 的 `raw/main/latest.json`
- **安装包**：阿里云 OSS 公共读 bucket `asywl-update`（广州）根目录的 `AsyWL-Setup.exe`，每次发版覆盖同名对象
- **交互**：启动 4 秒后检查；发现新版本时弹窗，可立即更新 / 跳过此版本 / 下次再说 / 不再提醒此版本；清单可用 `"force": true` 标记强制更新
- **静默自动更新**：默认关闭，可在 设置 → 关于 AsyWL 开启；开启后自动下载，退出应用时用 NSIS `/S` 安装（AsyWL 为 perMachine 安装，仍会弹一次 Windows UAC 管理员授权）
- **校验**：下载完成后校验 SHA256；安装包完整性以清单中的 `sha256` 为准

发版流程（版本号必须递增，否则旧版识别不到）：

```bash
# 1. 改 package.json 版本号，并在 update-notes.json 里补充该版本的更新日志
#    公开发版必须用 public 构建：不会把项目根目录的 .env 打进安装包
npm run dist:win:public

# 2. 把 release/AsyWL-Setup-<version>.exe 上传到 OSS 固定对象
ossutil cp release/AsyWL-Setup-<version>.exe oss://asywl-update/AsyWL-Setup.exe -f

# 3. 生成清单（默认安装包地址就是上面的 OSS 对象）
npm run release:manifest
#    需要强制更新时：npm run release:manifest -- --force

# 4. 把 release/latest.json 放到 LikQ0317/asy-wl-update 的 main 根目录并 push

# 5. 打开旧版 → 设置 → 关于 AsyWL → 检查更新
```

首次接入更新器的版本（1.3.0）需要用户手动安装一次；之后的新版本才会被自动发现。

> ⚠️ `npm run dist:win` 是本地构建，会把项目根目录 `.env`（百度 OCR Key/Secret、数据库口令）复制进 `resources/env/.env`，**只能自己用，不能上传到公开 OSS**。公开发版请用 `npm run dist:win:public`；`release:manifest` 检测到安装包携带 `.env` 会直接拒绝生成清单。公开构建的用户如需 OCR，可在 `%APPDATA%\AsyWL\.env` 自行填写密钥（见下一节）。

测试时可用环境变量覆盖：`ASYWL_UPDATE_MANIFEST`（清单地址）、`ASYWL_UPDATE_ALLOW_HTTP=1`（允许本地 HTTP 清单）、`ASYWL_DISABLE_UPDATE_CHECK=1`（关闭启动检查）。

### 首次运行与 OCR 配置

桌面版首次运行会在用户数据目录自动创建数据库。**公开安装包默认使用开发者部署的共享 OCR 服务，不需要配置 Key**；本地没有 `VITE_OCR_*` 时，内置服务会把识别请求转发到共享服务（`OCR_PROXY_URL` 可覆盖）。

想使用自己的百度智能云 OCR 密钥时，在用户数据目录放置 `.env`：

- Windows：`%APPDATA%\AsyWL\.env`
- macOS：`~/Library/Application Support/AsyWL/.env`

```env
VITE_OCR_API_KEY=你的_API_Key
VITE_OCR_SECRET_KEY=你的_Secret_Key
```

`.env` 是明文，仅保存在自己的电脑/服务器上。公开构建不会携带项目根目录的 `.env`；`npm run dist:win` 只用于本机自用，不要上传到公开 OSS。

共享 OCR 服务端在自己的 `.env` 中配置 `VITE_OCR_API_KEY` / `VITE_OCR_SECRET_KEY`，并用 `OCR_DAILY_LIMIT_PER_CLIENT`、`OCR_DAILY_LIMIT_PER_IP`、`OCR_DAILY_LIMIT_GLOBAL` 控制每日额度。客户端默认代理地址是 HTTP；正式分发建议配置 HTTPS 并用 `OCR_PROXY_URL` 覆盖。

## 移动端（Android）

移动端使用 Capacitor 封装同一套前端，数据通过已部署的服务访问：

```bash
npm install
npm run android:apk
```

产物：`android/app/build/outputs/apk/debug/app-debug.apk`（可复制为 `release/AsyWL-Android-<version>.apk`）

- 后端地址在 `.env.android` 的 `VITE_API_BASE` 中配置，修改后需重新构建
- 同一后端的多台设备数据互相隔离（按 `X-Client-Id` 设备标识）；旧版 APK 不携带该标识，业务接口会返回 400，需同步升级
- 当前为调试签名 APK，可直接安装；正式分发建议配置 release keystore
- 详细使用说明见 [USER-GUIDE.md](USER-GUIDE.md)

## 本地开发

```bash
npm install
npm run start:dev   # 同时启动前端（Vite, /api 代理到 3001）与后端（Express）
```

其他命令：

```bash
npm run server      # 仅启动后端
npm run build       # 构建前端
npm run desktop     # 构建并启动 Electron 桌面版（开发调试）
```

## 技术栈

React 18 + TypeScript + Vite + Tailwind CSS + shadcn/ui；Express + sql.js（SQLite）；Electron + electron-builder。

## 作者

卢盛兴

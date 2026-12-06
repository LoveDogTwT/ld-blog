# AIGO Studio — 本地文章管理台

一个只在你电脑上运行的文章管理控制台。它直接读写 `src/content/posts`，不参与 Astro 构建，也不会部署到生产站。

## 启动

推荐直接双击项目根目录的 `启动博客控制台.cmd`：

- 会自动检查管理台是否已经运行
- 没有运行就启动本地服务，等服务就绪后打开浏览器
- 关闭启动器窗口即可停止服务

也可以在终端手动启动：

```bash
# 终端 1：博客预览（可选）
pnpm dev

# 终端 2：管理台
pnpm admin
```

然后打开 [http://127.0.0.1:4400](http://127.0.0.1:4400)。博客预览在 [http://localhost:3000](http://localhost:3000)。

管理台默认只监听 `127.0.0.1`。可以用 `ADMIN_PORT` 改端口：

```bash
ADMIN_PORT=4401 pnpm admin
```

## 功能

- 文章列表、搜索、公开/草稿筛选
- 新建草稿、编辑、移入回收站（不永久删除）
- Front Matter 常用字段 + 高级字段
- Markdown 编辑、分屏预览、工具栏、`Ctrl/Cmd+S` 保存
- 文章支持从磁盘重新读取，方便接住外部的小修改
- 封面和正文图片上传：自动转 WebP，限制大小与格式
- 旅行微调：编辑每个地点的城市列表
- 一键构建 + 提交 + 推送，由 Vercel 自动部署

## 发布规则

- 只提交 `src/content/posts/`、`public/images/posts/` 和 `src/config/travelConfig.ts`。
- 其他未提交改动会显示出来，但**不会**被提交。
- 发布前必须先保存文章或旅行微调；构建失败不会提交，也不会推送。
- 推送目标是 `origin main`；如果当前不在 `main` 或 `ENABLE_CONTENT_SYNC` 不是 `false`，会拒绝发布。
- 构建时建议先停止 `pnpm dev`，避免 dev server 与 build 争内存。
- 如果 push 失败，本地 commit 会保留，可以稍后手动 push。

## 数据与安全

- 日期只写 `YYYY-MM-DD`，不会自动转成 ISO 时间。
- 不会写入 `prev*` / `next*` / `_publishedDateOnly` / `_updatedDateOnly` 等内部字段。
- 保留已有 Front Matter 的未知字段。
- 旅行微调只写 `src/config/travelConfig.ts` 中各地点的 `cities` 数组，不接收任意文件路径。
- 仅本机访问；写操作需要本次启动生成的 session token。
- 上传只接受 PNG/JPEG/WebP，解码后最大 10MB。
- 移入回收站的文件在 `cache/admin-trash/`（已被 gitignore），不会进构建。

## 相关文件

- `启动博客控制台.cmd`：双击启动器
- `admin/launcher.ps1`：启动器主逻辑
- `admin/launcher-open.ps1`：服务就绪后打开浏览器
- `admin/server.mjs`：本地 Node 服务与 API
- `admin/public/`：控制台页面
- `src/content/posts/`：文章 Markdown
- `public/images/posts/`：文章图片
- `src/config/travelConfig.ts`：旅行地点与城市列表

管理台不修改 Astro 页面、schema 或生产构建；只写文章、文章图片和旅行地点城市列表，`admin/` 也不会进入 `dist/`。

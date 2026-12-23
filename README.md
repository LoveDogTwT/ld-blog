# It's AIGO !

基于 [Mizuki](https://github.com/LyraVoid/Mizuki) 主题的个人博客，使用 **Astro** 构建，部署在 **Vercel**。

首页是官网式的单页 Landing：首屏大标题 + 头像视觉 + 浮动平台标签，下方依次是 About / Projects / Find Me / Travel / Notes / Contact 分区块；整体蓝白配色、无侧栏。文章通过「文章 / 归档」页浏览。

> 界面语言为简体中文；文章内容中英文均可，frontmatter 里的 `lang` 字段用于标注文章语言。

---

## 本地开发

环境要求：**Node.js >= 22.12**、**pnpm**。

```bash
pnpm install
pnpm dev
```

打开 http://localhost:3000 即可预览。

### 日常启动（Windows）

双击项目根目录的 **`start-dev.bat`**：会自动检查 Node.js / pnpm 与依赖，启动 Astro 并打开浏览器。关闭窗口或按 `Ctrl+C` 即可停止。

也可以在终端里手动启动：

```bash
pnpm dev
```

> 开发服务器是前台进程，窗口需要保持打开；如果 3000 端口被占用，Astro 会自动改用 3001。  
> 想在手机上通过同一 Wi-Fi 访问，运行 `pnpm dev --host`，再打开终端里显示的 Network 地址。

其他常用命令：

```bash
pnpm build      # 生产构建（输出到 dist/，含 Pagefind 搜索索引）
pnpm preview    # 预览生产构建
pnpm new-post -- my-post-name   # 新建文章
pnpm check      # Astro 类型检查
```

## 目录速览

| 路径 | 说明 |
| --- | --- |
| `src/config/siteConfig.ts` | 站点标题、副标题、URL、语言、主题色、功能页开关 |
| `src/config/homeLinksConfig.ts` | **首页**：首屏文案、关于我段落、各平台入口（名称/链接/图标/颜色） |
| `src/config/projectsConfig.ts` | **首页企划板块**：同人企划条目（标题/简介/状态/标签/封面/链接） |
| `src/config/worksConfig.ts` | **给木Time ! 页**：Online 在线项目与 Downloadable 本地项目 |
| `src/config/travelConfig.ts` | **首页旅行地图**：地点列表、区域与经纬度 |
| `src/pages/index.astro` | 首页官网式布局与样式 |
| `src/config/profileConfig.ts` | 头像、昵称、简介、社交链接 |
| `src/config/navBarConfig.ts` | 顶部导航栏 |
| `src/config/sidebarConfig.ts` | 侧边栏组件与顺序（当前为空，保持极简） |
| `src/config/commentConfig.ts` | 评论系统（Twikoo / Giscus，默认关闭） |
| `src/content/posts/` | 文章（Markdown / MDX） |
| `src/content/spec/` | 关于页、友链页正文 |
| `src/data/friends.ts` | 友链数据 |
| `src/styles/custom-theme.css` | 蓝白底色与全站内容宽度 |
| `public/` | 静态资源（Logo、favicon 等） |

## 首页内容与平台入口

首屏标语、英文副标题、handle、关于我段落都在 `homeIntro` 中修改；平台入口在 `homeLinks` 中维护：

```ts
{
	name: "GitHub",
	description: "代码与开源",
	url: "https://github.com/your-username", // 换成你的主页
	icon: "fa7-brands:github",               // Iconify 图标名
	accent: "#57606a",                       // 图标主色
	external: true,
}
```

增删数组项即可调整平台的数量与顺序；图标名可在 [Iconify](https://icon-sets.iconify.design/) 查询。
问候语、状态胶囊文案和页脚小字在同一个文件的 `homeIntro` 中修改。

### 企划板块

`src/config/projectsConfig.ts` 中的 `doujinProjects` 用来展示近期在做的同人企划：

```ts
{
	title: "企划名称",
	subtitle: "DOUJIN PROJECT",
	description: "一句话介绍这个企划的内容、进度和想做的事。",
	status: "进行中", // 进行中 | 筹备中 | 已发布
	tags: ["同人", "原创"],
	cover: "/assets/projects/example.webp", // 可留空，显示渐变占位
	url: "https://example.com",            // 可留空，卡片不可跳转
	external: true,
}
```

数组为空时，首页会自动显示「新的同人企划筹备中」的空态卡片。

### 作品页

`src/pages/works.astro` 是独立的「给木Time !」页，`src/config/worksConfig.ts` 中的 `works` 数组按 `kind` 自动分成 **Online** 和 **Downloadable** 两组：

```ts
{
	title: "项目名称",
	subtitle: "一句话副标题",
	description: "这个项目是做什么的。",
	kind: "web",                          // web = Online | local = Downloadable
	url: "https://example.com",           // 在线地址，local 项目也用它放项目主页
	downloadUrl: "https://example.com/dl", // 仅 local 项目需要，填了主按钮才显示「下载」
	sourceUrl: "https://github.com/...",  // 可选，显示「源码」按钮
	cover: "/assets/projects/example.webp", // 可留空，用 icon 占位
	icon: "material-symbols:widgets",     // Iconify 图标名
	accent: "#4f7cff",                    // 卡片强调色
	platform: "Web",                      // 运行平台
	status: "持续更新",
	tags: ["Astro", "TypeScript"],
}
```

`kind: "local"` 且没有 `downloadUrl` 时，主按钮会退回 `url` 并显示「查看」，适合只提供源码或说明页的项目。

### 旅行地图

`src/config/travelConfig.ts` 中的 `travelPlaces` 控制地点列表与地图落点：

```ts
{ name: "云南", region: "西南", lat: 25.0, lon: 101.5 }
```

`lat` / `lon` 是真实经纬度，首页会按同一套投影换算成地图位置。当前地图范围：东经 95°–146°，北纬 16°–47°（中国东部与日本）；`travelConfig` 控制标题、说明、地图标注和「下一站」文案。

## 写一篇新文章

```bash
pnpm new-post -- hello-world
```

生成的 `src/content/posts/hello-world.md`：

```yaml
---
title: 文章标题
published: 2026-11-27
description: 一句话摘要
tags: [标签1, 标签2]
category: 分类
pinned: false
draft: false
lang: zh_CN
---
```

`draft: true` 的文章不会出现在线上。文章默认地址为 `/posts/<文件名>/`。

## 部署到 Vercel

1. 把本仓库推送到 GitHub（见下）。
2. 打开 [vercel.com/new](https://vercel.com/new)，导入该仓库。
3. Framework Preset 会自动识别为 **Astro**；构建命令 `pnpm build`、输出目录 `dist` 已在 `vercel.json` 中配置好。
4. 部署完成后，把 `src/config/siteConfig.ts` 里的 `siteURL` 改成真实域名（以 `/` 结尾），再提交推送一次。
5. 后续每次推送到 `main` 分支，Vercel 会自动重新部署。

> [!IMPORTANT]
> `.env` 已被 `.gitignore` 忽略，不要提交任何密钥。若之后使用评论、B 站数据等功能，请在 Vercel 项目的 Environment Variables 中配置。

## 首次推送到 GitHub

```bash
git init -b main
git add -A
git commit -m "初始化博客"
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

如果还没有 GitHub 仓库，先在 GitHub 上新建一个空仓库（不要勾选 README），再执行上面的命令。

## 待办

- [ ] 修改 `siteConfig.ts` 中的 `siteURL` 为实际域名
- [ ] 按需填写 `src/content/spec/about.md` 中的更多介绍
- [ ] 可选：在 `commentConfig.ts` 中开启评论

## 说明

- 主题：[LyraVoid/Mizuki](https://github.com/LyraVoid/Mizuki)（Apache-2.0）。该主题目前已归档，后继项目为 [Shirone](https://github.com/LyraVoid/Shirone)；本项目锁定在当前可用的 v9 版本。
- 主题内置的 i18n 在构建时按 `siteConfig.lang` 固定为一种界面语言，没有运行时语言切换器。当前使用 `zh_CN`。

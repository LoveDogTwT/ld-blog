# LD 的博客

基于 [Mizuki](https://github.com/LyraVoid/Mizuki) 主题的个人博客，使用 **Astro** 构建，部署在 **Vercel**。

> 界面语言为简体中文；文章内容中英文均可，frontmatter 里的 `lang` 字段用于标注文章语言。

---

## 本地开发

环境要求：**Node.js >= 22.12**、**pnpm**。

```bash
pnpm install
pnpm dev
```

打开 http://localhost:3000 即可预览。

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
| `src/config/siteConfig.ts` | 站点标题、副标题、URL、语言、主题色、横幅、功能页开关 |
| `src/config/profileConfig.ts` | 头像、昵称、简介、社交链接 |
| `src/config/navBarConfig.ts` | 顶部导航栏 |
| `src/config/sidebarConfig.ts` | 侧边栏组件与顺序 |
| `src/config/commentConfig.ts` | 评论系统（Twikoo / Giscus，默认关闭） |
| `src/content/posts/` | 文章（Markdown / MDX） |
| `src/content/spec/` | 关于页、友链页正文 |
| `src/data/friends.ts` | 友链数据 |
| `public/` | 静态资源（横幅、头像等） |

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
- [ ] 修改 `profileConfig.ts` 与 `navBarConfig.ts` 中的 GitHub 链接
- [ ] 替换 `src/assets/images/avatar-ld.webp` 为自己的头像
- [ ] 按需填写 `src/content/spec/about.md` 中的联系方式
- [ ] 可选：在 `commentConfig.ts` 中开启评论

## 说明

- 主题：[LyraVoid/Mizuki](https://github.com/LyraVoid/Mizuki)（Apache-2.0）。该主题目前已归档，后继项目为 [Shirone](https://github.com/LyraVoid/Shirone)；本项目锁定在当前可用的 v9 版本。
- 主题内置的 i18n 在构建时按 `siteConfig.lang` 固定为一种界面语言，没有运行时语言切换器。当前使用 `zh_CN`。

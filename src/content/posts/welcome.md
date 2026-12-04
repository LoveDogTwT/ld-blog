---
title: 你好，世界！我的博客开张啦
published: 2026-11-27
description: 第一篇博客，聊聊这个小站的由来、用到的技术，以及以后打算写些什么。
image: ""
tags: [博客, Astro, Mizuki]
category: 随笔
pinned: true
draft: false
lang: zh_CN
---

## 为什么要写博客

一直以来都有「把学过的东西记下来」的念头：踩过的坑、读过的书、突然冒出来的想法。散落在备忘录和聊天记录里总归会丢，索性搭一个自己的小站，慢慢写、慢慢积累。

这里会记录：

- 编程与技术笔记（前端、后端、工具链……）
- 折腾各种软件与硬件的经过
- 偶尔的生活碎片和读书感想

## 这个小站是怎么搭的

- **框架**：[Astro](https://astro.build/)，静态站点，构建快、加载快
- **主题**：[Mizuki](https://github.com/LyraVoid/Mizuki)，Material Design 3 风格，自带深色模式、搜索、目录、代码高亮
- **托管**：部署在 [Vercel](https://vercel.com/)，代码放在 GitHub

整个站点的界面语言是简体中文，文章内容中英文都可以写。每篇文章的 frontmatter 里有一个 `lang` 字段，写上 `zh_CN` 或 `en`，页面会自动标注正确的语言（对 SEO 友好）。

## 以后怎么发新文章

在项目根目录执行：

```bash
pnpm new-post -- my-new-post
```

这会在 `src/content/posts/` 下生成一个带 frontmatter 的 Markdown 文件，直接写正文即可。写完保存，本地开发服务器会自动刷新。

几个常用的 frontmatter 字段：

| 字段 | 说明 |
| --- | --- |
| `title` | 文章标题（必填） |
| `published` | 发布日期（必填） |
| `description` | 摘要，用于首页卡片和 SEO |
| `tags` / `category` | 标签与分类 |
| `pinned` | 是否置顶 |
| `draft` | 设为 `true` 则不会发布 |
| `lang` | 文章语言，如 `zh_CN`、`en` |

## 接下来

站点信息、头像和社交链接都已经就位，接下来会慢慢把以前攒的笔记搬过来。如果你也在搭建自己的博客，欢迎来交换友链。

> [!TIP]
> 本站基于 Astro + Mizuki 构建。喜欢这个风格的话，可以去主题仓库点个 Star：
> [LyraVoid/Mizuki](https://github.com/LyraVoid/Mizuki)

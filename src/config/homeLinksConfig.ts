/**
 * 首页个人主页（Official-style Landing）配置
 *
 * - homeIntro：首屏文案、关于我段落、联系区文案
 * - homeLinks：各平台入口卡片，按数组顺序展示
 *
 * 图标使用 Iconify 名称（格式 "集合:名称"），常用集合：
 *   fa7-brands / fa7-solid / simple-icons / material-symbols
 * 可用图标可在 https://icon-sets.iconify.design/ 查询。
 */

export interface HomeLink {
	name: string;
	description: string;
	url: string;
	icon: string;
	/** 图标主色，用于卡片图标底色与悬浮描边 */
	accent: string;
	/** 是否为外部链接（新标签页打开） */
	external?: boolean;
}

export interface HomeIntro {
	heroLatin: string;
	handle: string;
	handleUrl: string;
	tagline: string;
	meta: string;
	about: string[];
	linksLabel: string;
	projectsLabel: string;
	projectsSub: string;
	projectsEmptyTitle: string;
	projectsEmptyDesc: string;
	footnote: string;
}

export const homeIntro: HomeIntro = {
	heroLatin: "LOVEDOG · LD AIGO",
	handle: "@LoveDogTwT",
	handleUrl: "https://github.com/LoveDogTwT",
	tagline: "在代码与生活之间，认真收集每一点可爱。",
	meta: "代码 · 设计 · 生活记录",
	about: [
		"我是 LD，一个喜欢写代码、也喜欢记录生活的人。白天和代码打交道，晚上把脑子里冒出来的想法写成文章。",
		"这个站点是我的数字客厅：放文章、项目和那些不想忘记的小事。欢迎随便逛逛，也欢迎来找我聊天。",
	],
	linksLabel: "在这些地方找到我",
	projectsLabel: "近期企划",
	projectsSub: "正在进行的同人企划与创作记录，点击卡片可以跳转到企划主页或归档。",
	projectsEmptyTitle: "新的同人企划筹备中",
	projectsEmptyDesc: "设定和第一版草图正在整理，完成后会在这里放出。",
	footnote: "愿每一次相遇都温柔",
};

export const homeLinks: HomeLink[] = [
	{
		name: "GitHub",
		description: "代码与开源",
		url: "https://github.com/LoveDogTwT",
		icon: "fa7-brands:github",
		accent: "#57606a",
		external: true,
	},
	{
		name: "Bilibili",
		description: "视频与日常",
		url: "https://space.bilibili.com/298893454",
		icon: "fa7-brands:bilibili",
		accent: "#00a1d6",
		external: true,
	},
	{
		name: "知乎",
		description: "回答与文章",
		url: "https://www.zhihu.com/people/lovedog-16",
		icon: "fa7-brands:zhihu",
		accent: "#1772f6",
		external: true,
	},
	{
		name: "小红书",
		description: "生活碎片",
		url: "https://www.xiaohongshu.com/user/profile/635806f8000000001802eca7",
		icon: "simple-icons:xiaohongshu",
		accent: "#ff2442",
		external: true,
	},
	{
		name: "微博",
		description: "随手记录",
		url: "https://weibo.com/u/7433043088",
		icon: "fa7-brands:weibo",
		accent: "#e6162d",
		external: true,
	},
	{
		name: "X",
		description: "碎碎念",
		url: "https://x.com/LovedogGetOwO",
		icon: "fa7-brands:x-twitter",
		accent: "#1d1f23",
		external: true,
	},
	{
		name: "邮箱",
		description: "写信给我",
		url: "mailto:lovedog@qwq.re",
		icon: "fa7-solid:envelope",
		accent: "#4f7cff",
		external: true,
	},
	{
		name: "RSS",
		description: "订阅更新",
		url: "/rss.xml",
		icon: "fa7-solid:rss",
		accent: "#f59e0b",
		external: true,
	},
];

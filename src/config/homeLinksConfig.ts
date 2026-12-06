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
	/** 可选本地图标路径，优先级高于 icon */
	image?: string;
	/** 图标主色，用于卡片图标底色与悬浮描边 */
	accent: string;
	/** 是否为外部链接（新标签页打开） */
	external?: boolean;
}

export interface HomeStat {
	value: string;
	label: string;
}

export interface HomeIntro {
	heroLatin: string;
	handle: string;
	handleUrl: string;
	tagline: string;
	meta: string;
	stats: HomeStat[];
	about: string[];
	linksLabel: string;
	projectsLabel: string;
	projectsSub: string;
	projectsEmptyTitle: string;
	projectsEmptyDesc: string;
	footnote: string;
}

export const homeIntro: HomeIntro = {
	heroLatin: "爱狗 ▪ AIGO ▪ LOVEDOG",
	handle: "@LoveDogTwT",
	handleUrl: "https://github.com/LoveDogTwT",
	tagline: "在每一个日常中，留下我们追寻奇迹的足迹",
	meta: "代码 · 创造 ▪ 设计 · 生活",
	stats: [
		{ value: "25%", label: "浓缩咖啡" },
		{ value: "25%", label: "奶泡" },
		{ value: "50%", label: "甜牛奶" },
	],
	about: [
		"屏幕前的朋友你好呀~这里是 爱狗 ，喜欢享受糖，牛奶，和轻松愉快的创作生活φ(゜▽゜*)♪",
		"平时主要会玩玩音游，看看游戏开发部的孩子们，听听歌",
		"感谢你查看这个博客页面ya~其实其实我也不知道该写点什么好233",
	],
	linksLabel: "在这些地方找到我",
	projectsLabel: "企划",
	projectsSub: "同人企划与创作记录。",
	projectsEmptyTitle: "新的同人企划筹备中",
	projectsEmptyDesc: "设定和第一版草图正在整理，完成后会在这里放出。",
	footnote: "与你的日常就是奇迹，愿此行终抵群星",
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
		name: "Pixiv",
		description: "插画与作品",
		url: "https://www.pixiv.net/users/66113907",
		icon: "fa7-brands:pixiv",
		accent: "#0096fa",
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
		name: "YouTube",
		description: "视频与直播",
		url: "https://www.youtube.com/@LoveDog-GDD",
		icon: "fa7-brands:youtube",
		accent: "#ff0033",
		external: true,
	},
	{
		name: "NicoNico",
		description: "生放送与投稿",
		url: "https://www.nicovideo.jp/user/126097964",
		icon: "simple-icons:niconico",
		accent: "#3a3a3a",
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
		name: "Bluesky",
		description: "社交动态",
		url: "https://bsky.app/profile/lovedoggetowo.bsky.social",
		icon: "simple-icons:bluesky",
		accent: "#1185fe",
		external: true,
	},
	{
		name: "小黑盒",
		description: "游戏社区",
		url: "https://www.xiaoheihe.cn/bbs/user_profile_share?user_id=be0f69febc61&h_src=heyboxapp",
		icon: "fa7-solid:gamepad",
		image: "/images/social/xiaoheihe.webp",
		accent: "#ff7a45",
		external: true,
	},
	{
		name: "网易云音乐",
		description: "音乐与歌单",
		url: "https://y.music.163.com/m/user?id=1291319314",
		icon: "simple-icons:neteasecloudmusic",
		accent: "#c20c0c",
		external: true,
	},
	{
		name: "抖音",
		description: "短视频与日常",
		url: "https://www.iesdouyin.com/share/user/MS4wLjABAAAAGXbf73zyy2xp6wPgNP0jdJd7RjOPPBPqNr2qeETQoA4",
		icon: "simple-icons:tiktok",
		accent: "#161823",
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

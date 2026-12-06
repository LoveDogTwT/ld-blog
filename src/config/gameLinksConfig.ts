/**
 * 关于页底部：常玩游戏官网入口
 *
 * 图标来自各游戏官方 App Store 图标或官网图标。
 */

export interface GameLink {
	name: string;
	url: string;
	icon: string;
	accent: string;
}

export const gameLinks: GameLink[] = [
	{
		name: "蔚蓝档案",
		url: "https://bluearchive-cn.com/",
		icon: "/images/games/blue-archive.webp",
		accent: "#6cb8ff",
	},
	{
		name: "maimai",
		url: "https://maimai.sega.jp/",
		icon: "/images/games/maimai.webp",
		accent: "#ff9ec4",
	},
	{
		name: "Phigros",
		url: "https://apps.apple.com/cn/app/phigros/id1454809109",
		icon: "/images/games/phigros.webp",
		accent: "#9a8cff",
	},
	{
		name: "Muse Dash",
		url: "https://musedash.peropero.net/",
		icon: "/images/games/muse-dash.webp",
		accent: "#ffa8c8",
	},
	{
		name: "明日方舟",
		url: "https://ak.hypergryph.com/",
		icon: "/images/games/arknights.webp",
		accent: "#6f7d8f",
	},
	{
		name: "终末地",
		url: "https://endfield.hypergryph.com/",
		icon: "/images/games/endfield.webp",
		accent: "#e4c35e",
	},
	{
		name: "异环",
		url: "https://yh.wanmei.com/",
		icon: "/images/games/nte.webp",
		accent: "#9b7bff",
	},
	{
		name: "原神",
		url: "https://ys.mihoyo.com/",
		icon: "/images/games/genshin.webp",
		accent: "#68c7d8",
	},
	{
		name: "吉星派对",
		url: "https://se.feimogames.com/home",
		icon: "/images/games/astral-party.webp",
		accent: "#ffb36b",
	},
	{
		name: "雀魂",
		url: "https://www.maj-soul.com/",
		icon: "/images/games/mahjong-soul.webp",
		accent: "#68c9a4",
	},
	{
		name: "卡拉彼丘",
		url: "https://klbq.qq.com/",
		icon: "/images/games/katopia.webp",
		accent: "#ff9a74",
	},
	{
		name: "Arcaea",
		url: "https://arcaea.lowiro.com/",
		icon: "/images/games/arcaea.webp",
		accent: "#8fd8ff",
	},
	{
		name: "星穹铁道",
		url: "https://sr.mihoyo.com/",
		icon: "/images/games/honkai-star-rail.webp",
		accent: "#8da4ff",
	},
];

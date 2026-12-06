/**
 * 关于页底部：常玩游戏官网入口
 *
 * mark 是卡片上的简短识别字，不额外显示说明文字。
 */

export interface GameLink {
	name: string;
	url: string;
	mark: string;
	accent: string;
}

export const gameLinks: GameLink[] = [
	{
		name: "蔚蓝档案",
		url: "https://bluearchive-cn.com/",
		mark: "BA",
		accent: "#6cb8ff",
	},
	{
		name: "maimai",
		url: "https://maimai.sega.jp/",
		mark: "M",
		accent: "#ff9ec4",
	},
	{
		name: "Phigros",
		url: "https://apps.apple.com/cn/app/phigros/id1454809109",
		mark: "P",
		accent: "#9a8cff",
	},
	{
		name: "Muse Dash",
		url: "https://musedash.peropero.net/",
		mark: "MD",
		accent: "#ffa8c8",
	},
	{
		name: "明日方舟",
		url: "https://ak.hypergryph.com/",
		mark: "AK",
		accent: "#6f7d8f",
	},
	{
		name: "终末地",
		url: "https://endfield.hypergryph.com/",
		mark: "EF",
		accent: "#e4c35e",
	},
	{
		name: "异环",
		url: "https://yh.wanmei.com/",
		mark: "NTE",
		accent: "#9b7bff",
	},
	{
		name: "原神",
		url: "https://ys.mihoyo.com/",
		mark: "GI",
		accent: "#68c7d8",
	},
	{
		name: "吉星派对",
		url: "https://se.feimogames.com/home",
		mark: "AP",
		accent: "#ffb36b",
	},
	{
		name: "雀魂",
		url: "https://www.maj-soul.com/",
		mark: "雀",
		accent: "#68c9a4",
	},
	{
		name: "卡拉彼丘",
		url: "https://klbq.qq.com/",
		mark: "CB",
		accent: "#ff9a74",
	},
	{
		name: "Arcaea",
		url: "https://arcaea.lowiro.com/",
		mark: "A",
		accent: "#8fd8ff",
	},
	{
		name: "星穹铁道",
		url: "https://sr.mihoyo.com/",
		mark: "HSR",
		accent: "#8da4ff",
	},
];

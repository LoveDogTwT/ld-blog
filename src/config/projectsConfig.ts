/**
 * 首页「企划」板块与企划列表页数据
 *
 * 只填真实信息；description / status / tags / cover 都是可选的。
 */

export type DoujinProjectStatus =
	| "制作中"
	| "招募中"
	| "已举办"
	| "已投稿";
export type DoujinProjectRole = "主办" | "Staff" | "参与";

export interface DoujinProjectLink {
	label: string;
	url: string;
	external?: boolean;
}

export interface DoujinProject {
	title: string;
	subtitle?: string;
	description?: string;
	status?: DoujinProjectStatus;
	/** 与企划的关系：主办 / Staff / 参与 */
	role: DoujinProjectRole;
	tags?: string[];
	/** 封面图路径（public 下），留空则显示渐变占位 */
	cover?: string;
	/** 参与类作品可用于对照的活动主视觉 */
	secondaryCover?: string;
	/** 点击卡片跳转的地址；留空则卡片不可跳转 */
	url?: string;
	/** 是否外部链接（新标签页打开） */
	external?: boolean;
	/** 参与类作品的多个入口，例如单品与活动 */
	links?: DoujinProjectLink[];
	/** 参与类作品使用内嵌缩略图，而不是整块封面 */
	variant?: "standard" | "contribution";
}

export const doujinProjects: DoujinProject[] = [
	{
		title: "2027天童双子生日会",
		subtitle: "ARIS & KEI",
		status: "制作中",
		role: "主办",
		cover: "/images/projects/tendo-twins-2027.webp",
		url: "https://bth.tendouaris.fans/",
		external: true,
	},
	{
		title: "2026天童爱丽丝生日会",
		subtitle: "ARIS",
		status: "已举办",
		role: "主办",
		cover: "/images/projects/tendo-alice-2026.webp",
		url: "https://bth.tendouaris.fans/2026/",
		external: true,
	},
	{
		title: "2027BA同人新春会",
		subtitle: "花羊颂锦辰",
		status: "招募中",
		role: "Staff",
		cover: "/images/projects/ba-2027-newyear.webp",
		url: "https://www.bilibili.com/festival/buruaka3rd?bvid=BV1qcYu6uE57",
		external: true,
	},
	{
		title: "2024芙宁娜生日会",
		subtitle: "单品投稿",
		status: "已投稿",
		role: "参与",
		variant: "contribution",
		cover: "/images/projects/furina-2024-single.webp",
		secondaryCover: "/images/projects/furina-2024-event.webp",
		tags: ["手书"],
		links: [
			{
				label: "看单品",
				url: "https://www.bilibili.com/video/BV1Ta2qY6EEN",
				external: true,
			},
			{
				label: "生日会",
				url: "https://www.bilibili.com/video/BV1rP2zYiEAE/",
				external: true,
			},
		],
	},
];

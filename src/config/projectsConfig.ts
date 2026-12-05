/**
 * 首页「企划」板块与企划列表页数据
 *
 * 只填真实信息；description / status / tags / cover 都是可选的。
 */

export type DoujinProjectStatus = "进行中" | "筹备中" | "已发布";

export interface DoujinProject {
	title: string;
	subtitle?: string;
	description?: string;
	status?: DoujinProjectStatus;
	tags?: string[];
	/** 封面图路径（public 下），留空则显示渐变占位 */
	cover?: string;
	/** 点击卡片跳转的地址；留空则卡片不可跳转 */
	url?: string;
	/** 是否外部链接（新标签页打开） */
	external?: boolean;
}

export const doujinProjects: DoujinProject[] = [
	{
		title: "2027天童双子生日会",
		cover: "/images/projects/tendo-twins-2027.webp",
		url: "https://bth.tendouaris.fans/",
		external: true,
	},
];

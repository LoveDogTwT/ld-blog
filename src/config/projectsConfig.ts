/**
 * 首页「企划」板块数据
 *
 * 在 doujinProjects 中添加条目即可自动生成卡片；为空时首页会显示筹备中的空态。
 * 封面图放在 public/ 下，例如 public/assets/projects/my-project.webp，
 * cover 填 "/assets/projects/my-project.webp"。
 */

export type DoujinProjectStatus = "进行中" | "筹备中" | "已发布";

export interface DoujinProject {
	title: string;
	subtitle?: string;
	description: string;
	status: DoujinProjectStatus;
	tags: string[];
	/** 封面图路径（public 下），留空则显示渐变占位 */
	cover?: string;
	/** 点击卡片跳转的地址；留空则卡片不可跳转 */
	url?: string;
	/** 是否外部链接（新标签页打开） */
	external?: boolean;
}

export const doujinProjects: DoujinProject[] = [
	// 示例：填好内容后取消注释即可
	// {
	// 	title: "企划名称",
	// 	subtitle: "DOUJIN PROJECT",
	// 	description: "一句话介绍这个企划的内容、进度和想做的事。",
	// 	status: "进行中",
	// 	tags: ["同人", "原创"],
	// 	cover: "/assets/projects/example.webp",
	// 	url: "https://example.com",
	// 	external: true,
	// },
];

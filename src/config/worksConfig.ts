/**
 * 作品页（/works/）数据
 *
 * kind:
 * - "web"   在线就能用，卡片主按钮是「打开」
 * - "local" 需要下载或在本地运行；填了 downloadUrl 主按钮是「下载」，
 *           否则用 url 显示「查看」，适合只提供源码或说明页的项目
 *
 * 新增作品只要往 works 数组里加一项；除了 title / description / kind，
 * 其余字段都可选。cover 填 public 下的图片路径，留空则用 icon 做窗口图标。
 */

export type WorkKind = "web" | "local";

export interface WorkProject {
	id: string;
	title: string;
	subtitle?: string;
	description: string;
	kind: WorkKind;
	/** 在线地址；local 项目也可以是项目主页或说明页 */
	url?: string;
	/** 本地项目的下载地址（GitHub Releases、网盘等） */
	downloadUrl?: string;
	/** 源码仓库 */
	sourceUrl?: string;
	/** 封面图，public 下的路径 */
	cover?: string;
	/** 封面图的填充方式；logo 类图片用 contain */
	coverFit?: "cover" | "contain";
	/** Iconify 图标名，没有 cover 时显示在窗口里 */
	icon?: string;
	/** 卡片强调色，默认主题蓝 */
	accent?: string;
	platform?: string;
	version?: string;
	status?: string;
	tags?: string[];
}

export const works: WorkProject[] = [
	{
		id: "aigo-beat",
		title: "AIGO BEAT !",
		subtitle: "4K 在线音游",
		description:
			"导入本地音频，自动识别节拍并生成四键谱面。Basic / Normal / Hard / Master 四难度，实时计算 1–15 难度系数；支持判定偏移校准、流速与音量调整。音频只在浏览器内存中处理，不保存也不上传。",
		kind: "web",
		url: "/rhythm/",
		icon: "material-symbols:graphic-eq-rounded",
		accent: "#4f7cff",
		platform: "浏览器 · 键盘 / 触屏",
		version: "v1.0",
		status: "在线",
		tags: ["4K", "自动谱面", "Web Audio"],
	},
	{
		id: "reaction-arcade",
		title: "反应力小游戏集",
		subtitle: "AIGO ARCADE",
		description:
			"几个短平快的反应力小游戏。目前能玩的是「架狙挑战」：八个原创架点分组轮换，练习中门、A 门、B 通和 A 小等远点，分辨跳探、干拉和蹲拉，按距离与姿态判定命中，独立统计反应时间。点靶、追踪跟枪、声光反应筹备中。",
		kind: "web",
		url: "/games/",
		cover: "/assets/projects/arcade.svg",
		accent: "#6c8cff",
		platform: "浏览器 · 鼠标 / 触屏",
		version: "v0.1",
		status: "在线",
		tags: ["反应力", "FPS 架点", "小游戏"],
	},
];

export const webWorks = works.filter((work) => work.kind === "web");
export const localWorks = works.filter((work) => work.kind === "local");

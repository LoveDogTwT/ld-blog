/**
 * 首页「旅行地图」与旅行相册配置
 *
 * 地点使用真实经纬度（lat / lon），首页会按同一套投影换算成地图位置。
 * 当前地图范围：东经 95°–146°，北纬 16°–47°。
 *
 * cities：去过的城市，首页右侧与相册页展示。
 * albumImages：旅行相册图片路径（public 下），留空则相册显示「暂无照片」。
 */

import { travelAlbumImages } from "../data/travel-albums";

export interface TravelPlace {
	name: string;
	region: string;
	/** 相册页锚点 */
	slug: string;
	/** 纬度 */
	lat: number;
	/** 经度 */
	lon: number;
	/** 仅用于地图展示的偏移（单位与地图 viewBox 一致），避免相邻地点挤在一起 */
	mapOffset?: { dx: number; dy: number };
	cities?: string[];
	albumImages?: string[];
}

export const travelConfig = {
	label: "旅行地图",
	sub: "和爱丽丝走过的路，标在一张慢慢长大的地图上",
	note: "序号不代表经过时间顺序",
	mapNote: "EAST ASIA · 足迹地图",
	mapDisclaimer: "地图经过抽象化处理，不代表现实边界",
	nextLabel: "下一站",
	nextValue: "待定",
};

export const travelPlaces: TravelPlace[] = [
	{
		name: "云南",
		region: "西南",
		slug: "yunnan",
		lat: 25.0,
		lon: 101.5,
		cities: ["大理", "丽江", "版纳", "昆明"],
		albumImages: [],
	},
	{
		name: "广东",
		region: "华南",
		slug: "guangdong",
		lat: 23.1,
		lon: 113.3,
		cities: ["广州", "深圳", "佛山", "东莞"],
		albumImages: [],
	},
	{
		name: "香港",
		region: "华南",
		slug: "hongkong",
		lat: 22.32,
		lon: 114.17,
		mapOffset: { dx: 30, dy: 14 },
		albumImages: [],
	},
	{
		name: "江西",
		region: "华东",
		slug: "jiangxi",
		lat: 27.6,
		lon: 115.9,
		cities: ["南昌"],
		albumImages: [],
	},
	{
		name: "浙江",
		region: "华东",
		slug: "zhejiang",
		lat: 29.2,
		lon: 120.2,
		cities: ["温州", "宁波", "绍兴", "杭州"],
		albumImages: [],
	},
	{
		name: "上海",
		region: "华东",
		slug: "shanghai",
		lat: 31.2,
		lon: 121.5,
		albumImages: [],
	},
	{
		name: "江苏",
		region: "华东",
		slug: "jiangsu",
		lat: 32.1,
		lon: 118.8,
		cities: ["苏州", "南京"],
		albumImages: [],
	},
	{
		name: "山东",
		region: "华东",
		slug: "shandong",
		lat: 36.07,
		lon: 120.38,
		cities: ["青岛"],
		albumImages: [],
	},
	{
		name: "北京",
		region: "华北",
		slug: "beijing",
		lat: 39.9,
		lon: 116.4,
		albumImages: [],
	},
	{
		name: "日本",
		region: "海外",
		slug: "japan",
		lat: 36.2,
		lon: 138.2,
		cities: ["大阪", "神户", "京都", "奈良", "东京", "箱根", "千叶"],
		albumImages: [],
	},
];

for (const place of travelPlaces) {
	const images = travelAlbumImages[place.slug];
	if (images?.length) {
		place.albumImages = images;
	}
}

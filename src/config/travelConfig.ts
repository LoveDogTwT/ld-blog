/**
 * 首页「旅行地图」板块配置
 *
 * 地点使用真实经纬度（lat / lon），首页会按同一套投影换算成地图上的位置。
 * 当前地图范围：东经 95°–146°，北纬 16°–47°，覆盖中国东部与日本。
 */

export interface TravelPlace {
	name: string;
	region: string;
	/** 纬度 */
	lat: number;
	/** 经度 */
	lon: number;
}

export const travelConfig = {
	label: "旅行地图",
	sub: "和爱丽丝走过的路，标在一张慢慢长大的地图上",
	note: "序号不代表经过时间顺序",
	mapNote: "EAST ASIA · 足迹地图",
	nextLabel: "下一站",
	nextValue: "待定",
};

export const travelPlaces: TravelPlace[] = [
	{ name: "云南", region: "西南", lat: 25.0, lon: 101.5 },
	{ name: "广东", region: "华南", lat: 23.1, lon: 113.3 },
	{ name: "江西", region: "华东", lat: 27.6, lon: 115.9 },
	{ name: "浙江", region: "华东", lat: 29.2, lon: 120.2 },
	{ name: "上海", region: "华东", lat: 31.2, lon: 121.5 },
	{ name: "江苏", region: "华东", lat: 32.1, lon: 118.8 },
	{ name: "北京", region: "华北", lat: 39.9, lon: 116.4 },
	{ name: "日本", region: "海外", lat: 36.2, lon: 138.2 },
];

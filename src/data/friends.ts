// 友情链接数据配置
// 用于管理友情链接页面的数据

export interface FriendItem {
	id: number;
	title: string;
	imgurl: string;
	desc: string;
	siteurl: string;
	tags: string[];
}

// 友情链接数据：按下面的格式添加自己的友链
// 示例：
// {
// 	id: 1,
// 	title: "朋友的博客",
// 	imgurl: "https://example.com/avatar.png",
// 	desc: "一句话简介",
// 	siteurl: "https://example.com",
// 	tags: ["Blog"],
// },
export const friendsData: FriendItem[] = [
	{
		id: 1,
		title: "梦夜の小窝",
		imgurl: "/images/friends/dreamnight.webp",
		desc: "DreamNight's Blog",
		siteurl: "https://blog.dreamnight.net.cn/",
		tags: ["Blog"],
	},
	{
		id: 2,
		title: "游冒部",
		imgurl: "/images/friends/youmaobu.webp",
		desc: "我组织的同人社团 Bilibili 空间",
		siteurl: "https://space.bilibili.com/3546860086102828",
		tags: ["同人社团", "Bilibili"],
	},
];

// 获取所有友情链接数据
export function getFriendsList(): FriendItem[] {
	return friendsData;
}

// 获取随机排序的友情链接数据
export function getShuffledFriendsList(): FriendItem[] {
	const shuffled = [...friendsData];
	for (let i = shuffled.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
	}
	return shuffled;
}

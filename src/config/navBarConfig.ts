import type { NavBarConfig } from "../types/config";

/**
 * 导航栏：首页 / 文章（归档）/ 企划 / 友链 / 关于 / 联系 / GitHub
 * 使用自定义链接以便显示简短的中文名称。
 */
export const navBarConfig: NavBarConfig = {
	links: [
		{
			name: "首页",
			url: "/",
			icon: "material-symbols:home-rounded",
		},
		{
			name: "文章",
			url: "/archive/",
			icon: "material-symbols:archive-rounded",
		},
		{
			name: "企划",
			url: "/projects/",
			icon: "material-symbols:event",
		},
		{
			name: "友链",
			url: "/friends/",
			icon: "material-symbols:group",
		},
		{
			name: "关于",
			url: "/about/",
			icon: "material-symbols:person",
		},
		{
			name: "联系",
			url: "mailto:lovedog@qwq.re",
			icon: "material-symbols:mail",
			external: true,
		},
		{
			name: "GitHub",
			url: "https://github.com/LoveDogTwT",
			icon: "fa7-brands:github",
			external: true,
		},
	],
};

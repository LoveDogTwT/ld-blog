import type { NavBarConfig } from "../types/config";
import { LinkPreset } from "../types/config";

/**
 * 导航栏菜单配置
 *
 * links 数组顺序即导航栏从左到右的顺序。
 * 预设链接（LinkPreset.Home / Archive / About / Friends 等）会自动使用当前语言的文案与图标。
 * 自定义链接格式：{ name, url, icon, external, children }
 * icon 使用 Iconify 格式，例如 "material-symbols:home"。
 */
export const navBarConfig: NavBarConfig = {
	links: [
		LinkPreset.Home,
		LinkPreset.Archive,
		LinkPreset.Friends,
		LinkPreset.About,
		{
			name: "GitHub",
			url: "https://github.com/your-username", // TODO: 换成你的 GitHub 主页
			icon: "fa7-brands:github",
			external: true,
		},
	],
};

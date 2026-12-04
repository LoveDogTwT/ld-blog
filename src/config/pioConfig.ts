import type { PioConfig } from "../types/config";

// Pio 看板娘配置
export const pioConfig: PioConfig = {
	enable: false, // 桌面看板娘开关：代码保留，仅隐藏显示
	models: ["/pio/models/NOIR/noir.model3.json"], // 默认模型路径
	position: "right", // 模型位置（左侧会挡住侧边栏的个人资料卡片）
	width: 280, // 默认宽度
	height: 250, // 默认高度
	mode: "draggable", // 默认为可拖拽模式
	hiddenOnMobile: true, // 默认在移动设备上隐藏
	hideAboutMenu: false, // 隐藏内置 About 菜单按钮
	dialog: {
		welcome: "欢迎来到 LD 的博客～", // 欢迎词
		touch: ["别戳我啦～", "再戳就要生气了！", "诶嘿，被你发现了"], // 触摸提示
		home: "点这里回首页哦！", // 首页提示
		skin: ["想看看我的新衣服吗？", "新衣服好看吧～"], // 换装提示
		close: "QWQ 下次再见啦～", // 关闭提示
		link: "https://github.com/LyraVoid/Mizuki", // 关于链接
	},
};

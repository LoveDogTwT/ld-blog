/**
 * 音游演奏区的画布调色板
 *
 * 主题包通过 html[data-theme-pack] 切换；Canvas 里不能直接用 CSS 变量，
 * 所以这里为默认主题、Kivotos 物语与包豪斯分别维护一份调色板。
 * 判定、谱面与时间轴不依赖这些颜色，只影响绘制。
 */

export type RhythmVisualThemeId = "default" | "kivotos" | "bauhaus";

export interface RhythmLanePalette {
	/** 音符 / 长条主体色 */
	color: string;
	/** 音符底部渐变深色 */
	deep: string;
	/** 激活态按钮、判定块上的前景字色 */
	on: string;
}

export interface RhythmVisualTheme {
	id: RhythmVisualThemeId;
	dark: boolean;
	lanes: readonly RhythmLanePalette[];
	muted: string;
	mutedDeep: string;
	ink: string;
	paper: string;
	card: string;
	accent: string;
	accentAlt: string;
	shadow: string;
}

const DEFAULT_THEME: RhythmVisualTheme = {
	id: "default",
	dark: false,
	lanes: [
		{ color: "#8cc6ff", deep: "#4f8fe8", on: "#ffffff" },
		{ color: "#ff9ec4", deep: "#e8739f", on: "#ffffff" },
		{ color: "#8fe3c6", deep: "#5fbfa5", on: "#ffffff" },
		{ color: "#bbabff", deep: "#8e7ce0", on: "#ffffff" },
	],
	muted: "#96a3b7",
	mutedDeep: "#657085",
	ink: "#ffffff",
	paper: "#0a1733",
	card: "#0f2449",
	accent: "#8cc6ff",
	accentAlt: "#ff9ec4",
	shadow: "#000000",
};

const KIVOTOS_THEME: RhythmVisualTheme = {
	id: "kivotos",
	dark: false,
	lanes: [
		{ color: "#72daff", deep: "#2fb6e8", on: "#0b223c" },
		{ color: "#ffd340", deep: "#e5a51d", on: "#2d2a1a" },
		{ color: "#8fe3b4", deep: "#4abd96", on: "#0b223c" },
		{ color: "#eaf4ff", deep: "#a5c8e0", on: "#12304a" },
	],
	muted: "#7e97ae",
	mutedDeep: "#566d83",
	ink: "#eaf6ff",
	paper: "#0d2238",
	card: "#0f2844",
	accent: "#72daff",
	accentAlt: "#ffd340",
	shadow: "#061426",
};

const BAUHAUS_LIGHT: RhythmVisualTheme = {
	id: "bauhaus",
	dark: false,
	lanes: [
		{ color: "#d7261e", deep: "#a51b15", on: "#fff8ea" },
		{ color: "#1f4e9a", deep: "#153a75", on: "#fff8ea" },
		{ color: "#f2b705", deep: "#c39100", on: "#151515" },
		{ color: "#151515", deep: "#000000", on: "#f8f1e3" },
	],
	muted: "#a29783",
	mutedDeep: "#756c5d",
	ink: "#151515",
	paper: "#f2e9d8",
	card: "#f8f1e3",
	accent: "#d7261e",
	accentAlt: "#f2b705",
	shadow: "#151515",
};

const BAUHAUS_DARK: RhythmVisualTheme = {
	id: "bauhaus",
	dark: true,
	lanes: [
		{ color: "#f04a3e", deep: "#b83229", on: "#151515" },
		{ color: "#5c8ee0", deep: "#3f6db8", on: "#151515" },
		{ color: "#f5c518", deep: "#c39a0b", on: "#151515" },
		{ color: "#f2e9d8", deep: "#c9bea8", on: "#151515" },
	],
	muted: "#7f776a",
	mutedDeep: "#5b554b",
	ink: "#f2e9d8",
	paper: "#141414",
	card: "#1c1b19",
	accent: "#f04a3e",
	accentAlt: "#f5c518",
	shadow: "#000000",
};

export function resolveRhythmVisualTheme(
	pack: string | null | undefined,
	dark: boolean,
): RhythmVisualTheme {
	if (pack === "kivotos") return KIVOTOS_THEME;
	if (pack === "bauhaus") return dark ? BAUHAUS_DARK : BAUHAUS_LIGHT;
	return DEFAULT_THEME;
}

export function getRhythmVisualTheme(): RhythmVisualTheme {
	const root = document.documentElement;
	return resolveRhythmVisualTheme(
		root.getAttribute("data-theme-pack"),
		root.classList.contains("dark"),
	);
}

/**
 * 包装主题（Theme Pack）切换
 *
 * 主题本身完全由 html[data-theme-pack] 驱动，样式在 src/styles/theme-*.css。
 * 这里负责：把存储值同步到根元素、跨标签页同步、以及切换时播放一次
 * 与主题对应的转场幕布（Kivotos 斜切光带 / 包豪斯红楔形）。
 */

import {
	applyThemePack,
	getStoredThemePack,
	normalizeThemePack,
} from "@utils/setting-utils";

const SWITCH_DURATION = 880;

function playSwitchCurtain(pack: string): void {
	const existing = document.querySelector(".pack-switch-curtain");
	if (existing) {
		existing.remove();
	}

	const curtain = document.createElement("div");
	curtain.className = "pack-switch-curtain";
	curtain.setAttribute("data-pack", pack);
	curtain.setAttribute("aria-hidden", "true");
	curtain.innerHTML = `
		<span class="psc-a"></span>
		<span class="psc-b"></span>
		<span class="psc-c"></span>
		<span class="psc-mark"></span>
	`;
	document.body.appendChild(curtain);

	let finished = false;
	const cleanup = () => {
		if (finished) return;
		finished = true;
		curtain.remove();
	};
	curtain.addEventListener("animationend", (event) => {
		if (event.target === curtain) cleanup();
	});
	window.setTimeout(cleanup, SWITCH_DURATION + 200);
}

export function setupThemePack(): void {
	applyThemePack(getStoredThemePack());

	window.addEventListener("theme-pack-change", (event) => {
		const detail = (event as CustomEvent<{ pack?: string }>).detail;
		const pack = normalizeThemePack(detail?.pack);
		if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			playSwitchCurtain(pack);
		}
	});

	window.addEventListener("storage", (event) => {
		if (event.key !== "themePack") return;
		const pack = normalizeThemePack(event.newValue);
		if (document.documentElement.getAttribute("data-theme-pack") === pack) {
			return;
		}
		applyThemePack(pack);
		if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			playSwitchCurtain(pack);
		}
		window.dispatchEvent(
			new CustomEvent("theme-pack-synced", { detail: { pack } }),
		);
	});
}

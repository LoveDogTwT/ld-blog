/**
 * 首页首次进入的可爱开场
 *
 * - 只在首页首次加载时出现，同一标签页只展示一次
 * - 动画结束后从 DOM 移除，避免遮挡或影响布局
 */
export function setupPageIntro(): void {
	const intro = document.querySelector<HTMLElement>("[data-page-intro]");
	if (!intro) {
		return;
	}

	let seen = false;
	try {
		seen = sessionStorage.getItem("aigo-intro-seen") === "1";
	} catch {
		// sessionStorage 不可用时，仍然展示一次
	}

	if (seen) {
		intro.remove();
		return;
	}

	try {
		sessionStorage.setItem("aigo-intro-seen", "1");
	} catch {
		// 忽略隐私模式等限制
	}

	if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
		intro.remove();
		return;
	}

	const cleanup = () => intro.remove();

	intro.addEventListener("animationend", (event) => {
		if (
			event.target === intro &&
			event.animationName.endsWith("curtain-out")
		) {
			cleanup();
		}
	});

	// 动画被浏览器中断或用户切换标签页时的兜底
	window.setTimeout(cleanup, 3900);
}

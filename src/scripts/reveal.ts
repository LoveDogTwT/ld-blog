/**
 * 首页区块滚动入场动画
 *
 * 通过 IntersectionObserver 给 [data-reveal] 元素添加 is-revealed。
 * 同时挂到 Swup 的 page:view 上，保证站内切页返回首页后动画仍然生效。
 * 未开启 JS 或用户偏好减少动态效果时，内容保持直接可见。
 */

interface SwupHooks {
	on(event: string, handler: () => void): void;
}

type RevealWindow = Window & {
	swup?: { hooks?: SwupHooks };
	__revealHooked?: boolean;
};

const REVEAL_SELECTOR = "[data-reveal]";
let observer: IntersectionObserver | undefined;
let hookAttempts = 0;

function prefersReducedMotion(): boolean {
	return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function initReveal(): void {
	if (prefersReducedMotion()) {
		document.documentElement.classList.remove("reveal-ready");
		return;
	}

	const elements = Array.from(
		document.querySelectorAll<HTMLElement>(REVEAL_SELECTOR),
	);
	if (elements.length === 0) {
		return;
	}

	document.documentElement.classList.add("reveal-ready");
	observer?.disconnect();
	observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (entry.isIntersecting) {
					entry.target.classList.add("is-revealed");
					observer?.unobserve(entry.target);
				}
			}
		},
		{
			threshold: 0.12,
			rootMargin: "0px 0px -8% 0px",
		},
	);

	for (const element of elements) {
		observer.observe(element);
	}
}

function hookSwup(): void {
	const target = window as RevealWindow;
	if (target.__revealHooked) {
		return;
	}
	if (target.swup?.hooks?.on) {
		target.swup.hooks.on("page:view", initReveal);
		target.__revealHooked = true;
		return;
	}
	hookAttempts += 1;
	if (hookAttempts < 40) {
		window.setTimeout(hookSwup, 150);
	}
}

export function setupReveal(): void {
	initReveal();

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", initReveal, { once: true });
	}

	// Astro/Swup 兼容：部分集成会派发该事件
	document.addEventListener("astro:page-load", initReveal);

	hookSwup();
}

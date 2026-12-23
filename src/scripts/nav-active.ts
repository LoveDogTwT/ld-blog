/**
 * 导航栏当前页高亮
 *
 * 导航栏在 Swup 站内切页时不会重新渲染，所以这里根据当前路径给对应链接加上
 * aria-current="page"：既是无障碍语义，也供样式做高亮。
 */

interface SwupHooks {
	on(event: string, handler: () => void): void;
}

type NavWindow = Window & {
	swup?: { hooks?: SwupHooks };
	__navActiveHooked?: boolean;
};

// 只看导航项，不含左上角的站点 Logo
const NAV_LINK_SELECTOR =
	'#navbar-links-container a[href^="/"], #nav-menu-panel a[href^="/"]';

// 文章详情页没有自己的导航项，归到「文章」下面；音游属于「作品/项目」。
const PATH_ALIAS: Record<string, string> = {
	"/posts": "/archive",
	"/rhythm": "/works",
	"/games": "/works",
};

let hookAttempts = 0;

function normalizePath(value: string): string {
	return value.replace(/\/+$/, "") || "/";
}

function markActiveNav(): void {
	const path = normalizePath(window.location.pathname);
	const alias = PATH_ALIAS[`/${path.split("/")[1] ?? ""}`];

	for (const link of document.querySelectorAll<HTMLAnchorElement>(
		NAV_LINK_SELECTOR,
	)) {
		const target = normalizePath(link.getAttribute("href") ?? "/");
		// 首页只在根路径高亮，其余页面连同其子路径一起高亮
		const isActive =
			target === "/"
				? path === "/"
				: path === target ||
					path.startsWith(`${target}/`) ||
					alias === target;

		if (isActive) {
			link.setAttribute("aria-current", "page");
		} else {
			link.removeAttribute("aria-current");
		}
	}
}

function hookSwup(): void {
	const target = window as NavWindow;
	if (target.__navActiveHooked) {
		return;
	}
	if (target.swup?.hooks?.on) {
		target.swup.hooks.on("page:view", markActiveNav);
		target.__navActiveHooked = true;
		return;
	}
	hookAttempts += 1;
	if (hookAttempts < 40) {
		window.setTimeout(hookSwup, 150);
	}
}

export function setupNavActive(): void {
	markActiveNav();

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", markActiveNav, {
			once: true,
		});
	}

	hookSwup();
}

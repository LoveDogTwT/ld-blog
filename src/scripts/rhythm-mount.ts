/**
 * AIGO BEAT ! 挂载器
 *
 * 游戏本体走动态 import，只有站内出现 #rhythm-app 时才下载并初始化。
 * Swup 换页时立刻销毁旧的 AudioContext 与演奏，避免离开页面后音乐继续响。
 */

import type { MountedRhythmGame } from "./rhythm-game";

interface SwupHooks {
	on: (event: string, handler: () => void) => void;
}

type SwupScope = Window & {
	swup?: { hooks?: SwupHooks };
};

let current: { root: HTMLElement; game: MountedRhythmGame } | null = null;
let mountToken = 0;
let hooked = false;
let hookTries = 0;

function destroyCurrent(): void {
	if (!current) return;
	current.game.destroy();
	current = null;
}

async function sync(): Promise<void> {
	const root = document.getElementById("rhythm-app");
	if (!root) {
		destroyCurrent();
		return;
	}
	if (current?.root === root) return;
	destroyCurrent();

	const token = (mountToken += 1);
	try {
		const module = await import("./rhythm-game");
		if (token !== mountToken) return;
		const latest = document.getElementById("rhythm-app");
		if (latest !== root || !root.isConnected) return;
		current = { root, game: module.mountRhythmGame(root) };
	} catch (error) {
		console.error("[AIGO BEAT] 初始化失败", error);
		const status = root.querySelector<HTMLElement>('[data-role="status"]');
		if (status) status.textContent = "加载失败";
	}
}

function handleVisitStart(): void {
	mountToken += 1;
	destroyCurrent();
}

function hookSwup(): void {
	if (hooked) return;
	const scope = window as SwupScope;
	if (scope.swup?.hooks?.on) {
		scope.swup.hooks.on("page:view", () => {
			void sync();
		});
		scope.swup.hooks.on("visit:start", handleVisitStart);
		hooked = true;
		return;
	}
	hookTries += 1;
	if (hookTries < 40) {
		window.setTimeout(hookSwup, 150);
	}
}

export function setupRhythmGame(): void {
	if (document.readyState === "loading") {
		document.addEventListener(
			"DOMContentLoaded",
			() => {
				void sync();
			},
			{ once: true },
		);
	} else {
		void sync();
	}
	hookSwup();
}

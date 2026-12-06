/**
 * 首页咖啡彩蛋
 *
 * - 点击「浓缩咖啡 / 奶泡 / 甜牛奶」的数值区域或配方色块
 * - 三种材料都选中后，合成一杯分层咖啡
 * - 同一标签页、同一份页面 DOM 只绑定一次；兼容 Swup 页面切换
 */

const INGREDIENT_SELECTOR = "[data-coffee-ingredient]";
const REWARD_SELECTOR = "[data-coffee-reward]";

interface SwupHooks {
	on(event: string, handler: () => void): void;
}

type CoffeeWindow = Window & {
	swup?: { hooks?: SwupHooks };
	__coffeeEggHooked?: boolean;
};

const initializedRewards = new WeakSet<HTMLElement>();

function initCoffeeEgg(): void {
	const reward = document.querySelector<HTMLElement>(REWARD_SELECTOR);
	const triggers = Array.from(
		document.querySelectorAll<HTMLElement>(INGREDIENT_SELECTOR),
	);

	if (!reward || triggers.length === 0 || initializedRewards.has(reward)) {
		return;
	}

	initializedRewards.add(reward);

	const closeButton = reward.querySelector<HTMLButtonElement>(
		"[data-coffee-close]",
	);
	const picked = new Set<string>();
	let brewing = false;
	let closeTimer: number | undefined;
	let brewTimer: number | undefined;
	let previousTrigger: HTMLElement | null = null;

	const setTriggerState = (ingredient: string, active: boolean) => {
		for (const trigger of triggers) {
			if (trigger.dataset.coffeeIngredient !== ingredient) continue;
			trigger.classList.toggle("is-picked", active);
			trigger.setAttribute("aria-pressed", String(active));
		}
	};

	const resetIngredients = () => {
		picked.clear();
		for (const trigger of triggers) {
			trigger.classList.remove("is-picked");
			trigger.setAttribute("aria-pressed", "false");
		}
	};

	const closeReward = () => {
		if (!reward.classList.contains("is-open")) return;
		window.clearTimeout(closeTimer);
		reward.classList.remove("is-open");

		window.setTimeout(() => {
			if (reward.classList.contains("is-open")) return;
			if (reward.open) reward.close();
			brewing = false;
			resetIngredients();
			if (previousTrigger?.isConnected) {
				previousTrigger.focus({ preventScroll: true });
			}
		}, 420);
	};

	const openReward = () => {
		if (reward.open) return;
		reward.showModal();
		window.requestAnimationFrame(() => {
			reward.classList.add("is-open");
			closeButton?.focus({ preventScroll: true });
		});
		window.clearTimeout(closeTimer);
		closeTimer = window.setTimeout(closeReward, 5200);
	};

	const toggleIngredient = (trigger: HTMLElement) => {
		if (brewing) return;
		const ingredient = trigger.dataset.coffeeIngredient;
		if (!ingredient) return;

		if (picked.has(ingredient)) {
			picked.delete(ingredient);
			setTriggerState(ingredient, false);
			return;
		}

		picked.add(ingredient);
		setTriggerState(ingredient, true);
		previousTrigger = trigger;

		if (picked.size === 3) {
			brewing = true;
			window.clearTimeout(brewTimer);
			brewTimer = window.setTimeout(() => {
				if (reward.isConnected) openReward();
			}, 240);
		}
	};

	for (const trigger of triggers) {
		trigger.addEventListener("click", () => toggleIngredient(trigger));
		trigger.addEventListener("keydown", (event) => {
			if (event.key !== "Enter" && event.key !== " ") return;
			event.preventDefault();
			toggleIngredient(trigger);
		});
	}

	reward.addEventListener("click", closeReward);
	reward.addEventListener("cancel", (event) => {
		event.preventDefault();
		closeReward();
	});
	reward.addEventListener("keydown", (event) => {
		if (event.key !== "Escape") return;
		event.preventDefault();
		closeReward();
	});
	closeButton?.addEventListener("click", (event) => {
		event.stopPropagation();
		closeReward();
	});
}

function hookSwup(): void {
	const target = window as CoffeeWindow;
	if (target.__coffeeEggHooked) return;
	if (target.swup?.hooks?.on) {
		target.swup.hooks.on("page:view", initCoffeeEgg);
		target.__coffeeEggHooked = true;
		return;
	}
	window.setTimeout(hookSwup, 150);
}

export function setupCoffeeEasterEgg(): void {
	initCoffeeEgg();

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", initCoffeeEgg, {
			once: true,
		});
	}

	document.addEventListener("astro:page-load", initCoffeeEgg);
	hookSwup();
}

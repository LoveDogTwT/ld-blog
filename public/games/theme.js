/* 反应力小游戏集 · 包装主题桥
 * 与博客顶栏「包装主题」共用 localStorage.themePack：
 *   default = 日系清新 / kivotos = Kivotos 物语 / bauhaus = 现代主义包豪斯
 * 站内切换后 storage 事件会实时同步；小游戏画布通过 palette() 取主题色。
 */
(function () {
	"use strict";

	var KEY = "themePack";

	function normalize(value) {
		return value === "kivotos" || value === "bauhaus" ? value : "default";
	}

	function readStored() {
		try {
			return normalize(localStorage.getItem(KEY));
		} catch (e) {
			return "default";
		}
	}

	var palettes = {
		default: {
			bg: ["#ffffff", "#eef7ff", "#d9ecfb"],
			grid: "rgba(70,130,200,0.12)",
			vignette: "rgba(60,110,170,0.10)",
			ink: "#16325c",
			muted: "#5c7896",
			dim: "#8aa2bd",
			target: {
				glow: "rgba(80,150,255,0.30)",
				core: ["#ffffff", "#8cc4ff", "#4f8ef7"],
				ring: "rgba(79,142,247,0.55)",
				dot: "rgba(255,255,255,0.95)"
			},
			success: {
				glow: "rgba(70,200,150,0.28)",
				core: ["#f0fff8", "#8fe3c0", "#22a06b"],
				ring: "rgba(34,160,107,0.85)",
				pulse: "rgba(34,160,107,0.32)",
				text: "rgba(22,120,80,0.95)",
				panel: ["#e8fbf2", "#d5f4e6"],
				panelStroke: "rgba(34,160,107,0.45)"
			},
			danger: {
				text: "rgba(200,60,80,0.95)",
				sub: "rgba(200,60,80,0.6)",
				stroke: "rgba(226,85,107,0.55)",
				panel: ["#fde8ec", "#f8d2da"],
				panelStroke: "rgba(226,85,107,0.5)"
			},
			warm: {
				glow: "rgba(255,196,96,0.40)",
				core: ["#fff8e4", "#ffdf9a", "#f0b040"],
				shadow: "rgba(240,180,80,0.6)",
				text: "rgba(160,100,20,0.95)"
			},
			idlePanel: "#f8fbff",
			idleStroke: "rgba(60,110,170,0.2)",
			waitDot: "rgba(80,140,220,0.55)",
			waitText: "rgba(60,90,130,0.65)",
			overText: "rgba(60,90,130,0.55)",
			trailIdle: "rgba(79,142,247,0.14)",
			trailLocked: "rgba(34,160,107,0.18)",
			fx: {
				hit: "rgba(34,160,107,0.9)",
				miss: "rgba(226,85,107,0.9)",
				timeout: "rgba(217,139,23,0.85)",
				text: "rgba(34,160,107,0.95)"
			},
			sniperFlash: "255,236,200",
			hitMark: "#4f8ef7"
		},
		kivotos: {
			bg: ["#f8fcff", "#eaf4fb", "#d9efff"],
			grid: "rgba(45,76,114,0.10)",
			vignette: "rgba(45,76,114,0.10)",
			ink: "#2d4664",
			muted: "#4c5866",
			dim: "#7b93a8",
			target: {
				glow: "rgba(114,218,255,0.34)",
				core: ["#ffffff", "#a8ecff", "#35b8ee"],
				ring: "rgba(45,76,114,0.72)",
				dot: "rgba(45,76,114,0.92)"
			},
			success: {
				glow: "rgba(63,191,143,0.26)",
				core: ["#f0fff8", "#a8f0d2", "#3fbf8f"],
				ring: "rgba(45,76,114,0.72)",
				pulse: "rgba(63,191,143,0.34)",
				text: "rgba(28,127,92,0.95)",
				panel: ["#e9fbf3", "#d3f4e6"],
				panelStroke: "rgba(63,191,143,0.5)"
			},
			danger: {
				text: "rgba(190,60,58,0.95)",
				sub: "rgba(190,60,58,0.6)",
				stroke: "rgba(217,83,79,0.55)",
				panel: ["#fceceb", "#f7d9d7"],
				panelStroke: "rgba(217,83,79,0.5)"
			},
			warm: {
				glow: "rgba(255,211,64,0.42)",
				core: ["#fffbe8", "#ffe58a", "#ffd340"],
				shadow: "rgba(255,196,60,0.55)",
				text: "rgba(45,76,114,0.95)"
			},
			idlePanel: "#f5fbff",
			idleStroke: "rgba(45,76,114,0.22)",
			waitDot: "rgba(53,184,238,0.6)",
			waitText: "rgba(45,76,114,0.65)",
			overText: "rgba(45,76,114,0.55)",
			trailIdle: "rgba(53,184,238,0.16)",
			trailLocked: "rgba(63,191,143,0.2)",
			fx: {
				hit: "rgba(63,191,143,0.9)",
				miss: "rgba(217,83,79,0.9)",
				timeout: "rgba(184,132,0,0.85)",
				text: "rgba(28,127,92,0.95)"
			},
			sniperFlash: "255,255,255",
			hitMark: "#2d4c72"
		},
		bauhaus: {
			bg: ["#fbf5e9", "#f2e9d8", "#e5d7bd"],
			grid: "rgba(21,21,21,0.15)",
			vignette: "rgba(21,21,21,0.08)",
			ink: "#151515",
			muted: "#5f574b",
			dim: "#857a69",
			target: {
				glow: "rgba(215,38,30,0.16)",
				core: ["#ff9a8e", "#d7261e", "#a8140e"],
				ring: "rgba(21,21,21,0.9)",
				dot: "#f2b705"
			},
			success: {
				glow: "rgba(31,78,154,0.2)",
				core: ["#dbe8ff", "#1f4e9a", "#14356b"],
				ring: "rgba(21,21,21,0.9)",
				pulse: "rgba(31,78,154,0.34)",
				text: "rgba(31,78,154,0.95)",
				panel: ["#e3edff", "#c9dcfa"],
				panelStroke: "rgba(21,21,21,0.75)"
			},
			danger: {
				text: "rgba(215,38,30,0.95)",
				sub: "rgba(215,38,30,0.6)",
				stroke: "rgba(21,21,21,0.8)",
				panel: ["#fbd9d5", "#f3bdb7"],
				panelStroke: "rgba(21,21,21,0.8)"
			},
			warm: {
				glow: "rgba(242,183,5,0.32)",
				core: ["#fff3c4", "#f2b705", "#b98a00"],
				shadow: "rgba(242,183,5,0.5)",
				text: "rgba(21,21,21,0.95)"
			},
			idlePanel: "#f8f1e3",
			idleStroke: "rgba(21,21,21,0.65)",
			waitDot: "rgba(215,38,30,0.75)",
			waitText: "rgba(21,21,21,0.65)",
			overText: "rgba(21,21,21,0.55)",
			trailIdle: "rgba(215,38,30,0.16)",
			trailLocked: "rgba(31,78,154,0.2)",
			fx: {
				hit: "rgba(31,78,154,0.95)",
				miss: "rgba(215,38,30,0.95)",
				timeout: "rgba(242,183,5,0.95)",
				text: "rgba(31,78,154,0.95)"
			},
			sniperFlash: "255,211,64",
			hitMark: "#d7261e"
		}
	};

	function apply(pack, notify) {
		pack = normalize(pack);
		var root = document.documentElement;
		root.setAttribute("data-theme-pack", pack);
		root.classList.toggle("theme-pack-kivotos", pack === "kivotos");
		root.classList.toggle("theme-pack-bauhaus", pack === "bauhaus");
		var meta = document.querySelector('meta[name="theme-color"]');
		if (meta) {
			meta.setAttribute(
				"content",
				pack === "bauhaus" ? "#f2e9d8" : pack === "kivotos" ? "#eaf4fb" : "#f2f8ff",
			);
		}
		if (notify) {
			window.dispatchEvent(
				new CustomEvent("game-theme-change", { detail: { pack: pack } }),
			);
		}
	}

	apply(readStored(), false);

	window.addEventListener("storage", function (event) {
		if (event.key === KEY) apply(event.newValue, true);
	});

	window.AigoGameTheme = {
		get: function () {
			return normalize(document.documentElement.getAttribute("data-theme-pack"));
		},
		palette: function () {
			return palettes[this.get()] || palettes.default;
		},
		refresh: function (pack) {
			apply(pack, true);
		}
	};
})();

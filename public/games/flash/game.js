/* 声光反应 · 等它亮，一亮就按
 * 简单反应测试：次数可选 5～50 次，抢跑这一轮作废。
 *
 * 计时口径（对齐 arealme 等主流反应测试）：
 *   起点 = 灯真正显示到屏幕上的那一帧（rAF 时间戳 + 一帧）
 *   终点 = 按键 / 点击事件本身的时间戳
 *   再乘 LATENCY_FIX，扣掉显示与输入链路的固有延迟
 */
(function () {
	"use strict";

	const $ = (id) => document.getElementById(id);
	const stage = $("stage");
	const canvas = $("scene");
	const ctx = canvas.getContext("2d");
	const Sfx = window.GameSfx;
	const Timing = window.GameTiming;
	const pal = () => window.AigoGameTheme.palette();

	const TRIAL_OPTS = [5, 10, 15, 20, 30, 50];
	const DEFAULT_TRIALS = 10;
	const WAIT_MIN = 1200;
	const WAIT_MAX = 3600;
	const READY_DELAY = 1300; // 点开始后先给一点准备时间，手好放到键盘上
	const NEXT_DELAY = 1150;
	const LATENCY_FIX = 0.8; // 与 arealme 相同的显示延迟修正系数
	const BEST_KEY = "aigo-arcade-flash-best-v1";
	const SETUP_KEY = "aigo-arcade-flash-trials";
	const MUTE_KEY = "aigo-arcade-muted";
	const TAU = Math.PI * 2;

	const rand = (a, b) => a + Math.random() * (b - a);

	const state = {
		phase: "idle", // idle | ready | wait | go | show | over
		size: 0,
		dpr: 1,
		trials: DEFAULT_TRIALS,
		trial: 0,
		records: [], // {time} | {false:true}
		readyUntil: 0,
		waitUntil: 0,
		goAt: 0,
		showUntil: 0,
		result: null, // {type:'hit'|'false', time}
		lastTime: null,
	};

	let bg = null;
	let lit = null; // 亮灯那一帧整幅预渲染好，切换时只做一次 drawImage

	/* ---------------- 尺寸 ---------------- */

	function resize() {
		const rect = stage.getBoundingClientRect();
		const size = Math.max(200, Math.round(rect.width));
		state.size = size;
		state.dpr = Math.min(window.devicePixelRatio || 1, 2);

		canvas.width = Math.round(size * state.dpr);
		canvas.height = Math.round(size * state.dpr);
		canvas.style.width = `${size}px`;
		canvas.style.height = `${size}px`;
		ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

		buildBg();
		buildLit();
	}

	function buildBg() {
		const size = state.size;
		const colors = pal();
		bg = document.createElement("canvas");
		bg.width = Math.round(size * state.dpr);
		bg.height = Math.round(size * state.dpr);
		const g = bg.getContext("2d");
		g.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

		const rg = g.createRadialGradient(size * 0.5, size * 0.45, 0, size * 0.5, size * 0.5, size * 0.78);
		rg.addColorStop(0, colors.bg[0]);
		rg.addColorStop(0.55, colors.bg[1]);
		rg.addColorStop(1, colors.bg[2]);
		g.fillStyle = rg;
		g.fillRect(0, 0, size, size);

		const vg = g.createRadialGradient(size / 2, size / 2, size * 0.36, size / 2, size / 2, size * 0.8);
		vg.addColorStop(0, "rgba(0,0,0,0)");
		vg.addColorStop(1, colors.vignette);
		g.fillStyle = vg;
		g.fillRect(0, 0, size, size);
	}

	/* 亮灯帧：背景 + 整屏泛光 + 发光的灯块。
	   带大半径 shadowBlur 的绘制很吃 CPU，如果每帧现画，亮灯那一帧可能被拖慢 1～2 帧，
	   测出来的反应时间就会凭空变长。这里提前画好，亮灯时只贴一张图。 */
	function buildLit() {
		const size = state.size;
		const colors = pal();
		lit = document.createElement("canvas");
		lit.width = Math.round(size * state.dpr);
		lit.height = Math.round(size * state.dpr);
		const g = lit.getContext("2d");
		g.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
		if (bg) g.drawImage(bg, 0, 0, size, size);

		const cx = size / 2;
		const cy = size / 2;
		const w = size * 0.56;
		const h = size * 0.56;
		const x = cx - w / 2;
		const y = cy - h / 2;
		const r = size * 0.075;

		const bloom = g.createRadialGradient(cx, cy, 0, cx, cy, size * 0.72);
		bloom.addColorStop(0, colors.warm.glow);
		bloom.addColorStop(1, "rgba(0,0,0,0)");
		g.fillStyle = bloom;
		g.fillRect(0, 0, size, size);

		roundRect(g, x, y, w, h, r);
		const core = g.createLinearGradient(x, y, x, y + h);
		core.addColorStop(0, colors.warm.core[0]);
		core.addColorStop(0.55, colors.warm.core[1]);
		core.addColorStop(1, colors.warm.core[2]);
		g.fillStyle = core;
		g.shadowColor = colors.warm.shadow;
		g.shadowBlur = size * 0.14;
		g.fill();
		g.shadowBlur = 0;
	}

	window.addEventListener("game-theme-change", () => {
		buildBg();
		buildLit();
	});

	/* ---------------- 流程 ---------------- */

	function arm(now) {
		state.phase = "wait";
		state.result = null;
		state.waitUntil = now + rand(WAIT_MIN, WAIT_MAX);
		stage.classList.add("is-live");
		updateHud();
	}

	function startGame() {
		closeOverlay($("startOverlay"));
		closeOverlay($("endOverlay"));
		Sfx.ready();

		state.trial = 0;
		state.records = [];
		state.lastTime = null;
		state.result = null;
		stage.classList.remove("is-over");

		if (document.activeElement && document.activeElement.blur) document.activeElement.blur();

		// 先「准备…」一下，别让人还在挪手就开始计时
		state.phase = "ready";
		state.readyUntil = performance.now() + READY_DELAY;
		stage.classList.add("is-live");
		updateHud();
	}

	function recordFalse(real) {
		state.records.push({ false: true });
		state.result = { type: "false" };
		state.phase = "show";
		state.showUntil = real + NEXT_DELAY;
		Sfx.fail();
		updateHud();
	}

	function press(e) {
		const real = performance.now();
		if (state.phase === "wait") {
			recordFalse(real); // 抢跑
		} else if (state.phase === "go") {
			const raw = Timing.eventTime(e) - state.goAt;
			if (raw < 0) {
				// 灯还没真正显示到屏幕上就按了，同样算抢跑
				recordFalse(real);
				return;
			}
			const time = raw * LATENCY_FIX;
			state.records.push({ time });
			state.lastTime = time;
			state.result = { type: "hit", time };
			state.phase = "show";
			state.showUntil = real + NEXT_DELAY;
			Sfx.hit();
			updateHud();
		}
	}

	function advance() {
		state.trial += 1;
		if (state.trial >= state.trials) {
			finish();
			return;
		}
		arm(performance.now());
	}

	/* ---------------- 渲染 ---------------- */

	function roundRect(g, x, y, w, h, r) {
		g.beginPath();
		g.moveTo(x + r, y);
		g.arcTo(x + w, y, x + w, y + h, r);
		g.arcTo(x + w, y + h, x, y + h, r);
		g.arcTo(x, y + h, x, y, r);
		g.arcTo(x, y, x + w, y, r);
		g.closePath();
	}

	function draw(now) {
		const size = state.size;
		const colors = pal();
		if (state.phase === "idle") {
			if (bg) ctx.drawImage(bg, 0, 0, size, size);
			return;
		}
		if (state.phase === "go" && lit) {
			ctx.drawImage(lit, 0, 0, size, size);
			return;
		}
		if (bg) ctx.drawImage(bg, 0, 0, size, size);

		const cx = size / 2;
		const cy = size / 2;
		const w = size * 0.56;
		const h = size * 0.56;
		const x = cx - w / 2;
		const y = cy - h / 2;
		const r = size * 0.075;

		let tone = null;
		if (state.phase === "show" && state.result) tone = state.result.type;

		// 命中时整屏泛一点冷光
		if (tone === "hit") {
			const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.72);
			g.addColorStop(0, colors.success.glow);
			g.addColorStop(1, "rgba(0,0,0,0)");
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, size, size);
		}

		roundRect(ctx, x, y, w, h, r);
		if (tone === "hit") {
			const g = ctx.createLinearGradient(x, y, x, y + h);
			g.addColorStop(0, colors.success.panel[0]);
			g.addColorStop(1, colors.success.panel[1]);
			ctx.fillStyle = g;
			ctx.fill();
			ctx.strokeStyle = colors.success.panelStroke;
			ctx.lineWidth = 2;
			ctx.stroke();
		} else if (tone === "false") {
			const g = ctx.createLinearGradient(x, y, x, y + h);
			g.addColorStop(0, colors.danger.panel[0]);
			g.addColorStop(1, colors.danger.panel[1]);
			ctx.fillStyle = g;
			ctx.fill();
			ctx.strokeStyle = colors.danger.panelStroke;
			ctx.lineWidth = 2;
			ctx.stroke();
		} else {
			ctx.fillStyle = colors.idlePanel;
			ctx.fill();
			ctx.strokeStyle = colors.idleStroke;
			ctx.lineWidth = 2;
			ctx.stroke();
		}

		ctx.textAlign = "center";
		ctx.textBaseline = "middle";

		if (state.phase === "ready") {
			ctx.fillStyle = colors.waitText;
			ctx.font = `500 ${Math.round(size * 0.038)}px ui-monospace, "SF Mono", Consolas, monospace`;
			ctx.fillText("准备…", cx, cy);
		} else if (state.phase === "wait") {
			const pulse = 0.5 + 0.5 * Math.sin(now * 0.004);
			ctx.save();
			ctx.globalAlpha = 0.35 + pulse * 0.55;
			ctx.fillStyle = colors.waitDot;
			ctx.beginPath();
			ctx.arc(cx, cy - size * 0.035, size * 0.012, 0, TAU);
			ctx.fill();
			ctx.restore();

			ctx.fillStyle = colors.waitText;
			ctx.font = `500 ${Math.round(size * 0.036)}px ui-monospace, "SF Mono", Consolas, monospace`;
			ctx.fillText("等它亮…", cx, cy + size * 0.035);
		} else if (state.phase === "show" && state.result) {
			if (state.result.type === "hit") {
				ctx.fillStyle = colors.success.text;
				ctx.font = `700 ${Math.round(size * 0.105)}px ui-monospace, "SF Mono", Consolas, monospace`;
				ctx.fillText(String(Math.round(state.result.time)), cx, cy - size * 0.012);
				ctx.fillStyle = colors.muted;
				ctx.font = `500 ${Math.round(size * 0.03)}px ui-monospace, "SF Mono", Consolas, monospace`;
				ctx.fillText("ms", cx, cy + size * 0.072);
			} else {
				ctx.fillStyle = colors.danger.text;
				ctx.font = `700 ${Math.round(size * 0.072)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
				ctx.fillText("抢跑", cx, cy);
				ctx.fillStyle = colors.danger.sub;
				ctx.font = `500 ${Math.round(size * 0.028)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
				ctx.fillText("灯还没亮", cx, cy + size * 0.06);
			}
		} else if (state.phase === "over") {
			ctx.fillStyle = colors.overText;
			ctx.font = `500 ${Math.round(size * 0.034)}px ui-monospace, "SF Mono", Consolas, monospace`;
			ctx.fillText("结束", cx, cy);
		}
	}

	/* ---------------- 主循环 ---------------- */

	function frame(now) {
		requestAnimationFrame(frame);
		Timing.tick(now);

		if (state.phase === "ready" && now >= state.readyUntil) {
			arm(now);
		} else if (state.phase === "wait" && now >= state.waitUntil) {
			state.phase = "go";
			state.goAt = now + Timing.frame(); // 这一帧画完，下一帧才真正显示
			Sfx.go();
		} else if (state.phase === "show" && now >= state.showUntil) {
			advance();
		}

		draw(now);
	}

	/* ---------------- HUD ---------------- */

	const hudIndex = $("hudIndex");
	const hudLast = $("hudLast");
	const hudAvg = $("hudAvg");
	const hudPips = $("hudPips");

	function buildPips() {
		hudPips.innerHTML = "";
		hudPips.classList.toggle("is-dense", state.trials > 12);
		for (let i = 0; i < state.trials; i++) {
			const el = document.createElement("i");
			el.className = "pip";
			hudPips.appendChild(el);
		}
	}

	function stats() {
		const hits = state.records.filter((r) => r.time != null);
		const avg = hits.length ? hits.reduce((a, r) => a + r.time, 0) / hits.length : 0;
		const best = hits.length ? Math.min(...hits.map((r) => r.time)) : 0;
		const worst = hits.length ? Math.max(...hits.map((r) => r.time)) : 0;
		const falses = state.records.filter((r) => r.false).length;
		return { hits, avg, best, worst, falses };
	}

	function updateHud() {
		const s = stats();
		hudIndex.textContent = `${String(Math.min(state.trial + 1, state.trials)).padStart(2, "0")} / ${state.trials}`;
		hudLast.textContent = state.lastTime == null ? "—" : `${Math.round(state.lastTime)}ms`;
		hudAvg.textContent = s.hits.length ? `${Math.round(s.avg)}ms` : "—";

		const pips = hudPips.children;
		for (let i = 0; i < pips.length; i++) {
			const rec = state.records[i];
			pips[i].className = "pip" + (rec ? (rec.false ? " is-miss" : " is-hit") : "");
		}
	}

	/* ---------------- 结算 ---------------- */

	function minHits(trials) {
		return Math.max(3, Math.round(trials * 0.7));
	}

	function finish() {
		state.phase = "over";
		state.result = null;
		stage.classList.remove("is-live");
		stage.classList.add("is-over");
		Sfx.end();

		const s = stats();
		const grade = gradeOf(s.avg, s.hits.length, state.trials);

		$("gradeRank").textContent = grade.rank;
		$("gradeRank").dataset.rank = grade.rank;
		$("gradeLabel").textContent = grade.label;
		$("gradeDesc").textContent = grade.desc;

		$("statAvg").textContent = s.hits.length ? `${Math.round(s.avg)}ms` : "—";
		$("statBest").textContent = s.hits.length ? `${Math.round(s.best)}ms` : "—";
		$("statWorst").textContent = s.hits.length ? `${Math.round(s.worst)}ms` : "—";
		$("statFalse").textContent = `${s.falses} 次`;

		const strip = $("trialStrip");
		strip.innerHTML = "";
		strip.classList.toggle("is-dense", state.trials > 12);
		state.records.forEach((r) => {
			const el = document.createElement("span");
			if (r.time != null) {
				el.textContent = String(Math.round(r.time));
				if (r.time === s.best) el.className = "is-best";
			} else {
				el.textContent = "抢";
				el.className = "is-bad";
			}
			strip.appendChild(el);
		});

		const saved = saveBest(s);
		$("endFoot").textContent = saved ? `新纪录！平均 ${Math.round(s.avg)}ms` : bestLineText();

		updateHud();
		openOverlay($("endOverlay"));
		renderBestLine();
	}

	/* 分档（数值已含 0.8 延迟修正，相当于把原阈值整体缩到 0.8） */
	function gradeOf(avg, hits, trials) {
		if (!hits) return { rank: "—", label: "没有有效成绩", desc: `${trials} 次全抢跑了，等灯亮再按` };
		if (hits < minHits(trials)) return { rank: "D", label: "抢跑太多", desc: "沉住气，灯亮了再按" };
		if (avg <= 145) return { rank: "S", label: "神经反射", desc: "这个速度已经接近生理极限了" };
		if (avg <= 170) return { rank: "A", label: "职业选手", desc: "反应比绝大多数人快一截" };
		if (avg <= 200) return { rank: "B", label: "正常水准", desc: "普通人的反应速度就在这一档" };
		if (avg <= 240) return { rank: "C", label: "略慢半拍", desc: "可能是手慢了，也可能是没睡好" };
		return { rank: "D", label: "需要热身", desc: "先活动活动手指再来一把" };
	}

	/* ---------------- 最佳成绩（按次数分别记） ---------------- */

	function loadBest() {
		try {
			const raw = localStorage.getItem(BEST_KEY);
			const v = raw ? JSON.parse(raw) : null;
			if (!v) return null;
			if (v.byTrials && typeof v.byTrials === "object") return v;
			// 旧版单条记录：默认 6 次
			if (typeof v.avg === "number") return { byTrials: { "6": { avg: v.avg, best: v.best, trials: 6, date: v.date } } };
			return null;
		} catch (e) {
			return null;
		}
	}

	function bestFor(trials) {
		const b = loadBest();
		return b && b.byTrials ? b.byTrials[String(trials)] || null : null;
	}

	function saveBest(s) {
		if (s.hits.length < minHits(state.trials)) return false;
		const all = loadBest() || { byTrials: {} };
		const key = String(state.trials);
		const prev = all.byTrials[key];
		if (prev && prev.avg <= s.avg) return false;
		all.byTrials[key] = {
			avg: Math.round(s.avg),
			best: Math.round(s.best),
			trials: state.trials,
			date: Date.now(),
		};
		try {
			localStorage.setItem(BEST_KEY, JSON.stringify(all));
		} catch (e) {
			return false;
		}
		return true;
	}

	function bestLineText() {
		const best = bestFor(state.trials);
		if (!best) return `个人最佳（${state.trials} 次）：—`;
		return `个人最佳（${state.trials} 次）：${best.avg}ms（最快一轮 ${best.best}ms）`;
	}

	function renderBestLine() {
		$("bestLine").textContent = bestLineText();
	}

	/* ---------------- 交互 ---------------- */

	stage.addEventListener("pointerdown", (e) => {
		if (e.pointerType === "mouse" && e.button !== 0) return;
		press(e);
	});

	window.addEventListener("keydown", (e) => {
		if (e.code !== "Space" && e.code !== "Enter" && e.code !== "NumpadEnter") return;
		if (state.phase !== "ready" && state.phase !== "wait" && state.phase !== "go") return;
		e.preventDefault();
		if (e.repeat) return;
		press(e);
	});

	stage.addEventListener("contextmenu", (e) => e.preventDefault());

	/* ---------------- 遮罩 / 通用 UI ---------------- */

	function openOverlay(el) {
		el.classList.add("is-open");
	}

	function closeOverlay(el) {
		el.classList.remove("is-open");
	}

	let toastTimer = 0;
	function toast(text) {
		const el = $("toast");
		el.textContent = text;
		el.classList.add("is-show");
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => el.classList.remove("is-show"), 1600);
	}

	$("btnStart").addEventListener("click", startGame);
	$("btnAgain").addEventListener("click", startGame);

	$("btnCopy").addEventListener("click", async () => {
		const s = stats();
		const grade = gradeOf(s.avg, s.hits.length, state.trials);
		const text = `声光反应 · 平均 ${Math.round(s.avg)}ms · 最快 ${Math.round(s.best)}ms · ${state.trials} 次 · 抢跑 ${s.falses} 次 · 评级 ${grade.rank}`;
		try {
			await navigator.clipboard.writeText(text);
			toast("成绩已复制");
		} catch (e) {
			toast("复制失败，请手动截图");
		}
	});

	const trialGroup = $("trialGroup");
	trialGroup.addEventListener("click", (e) => {
		const btn = e.target.closest("button[data-trials]");
		if (!btn || (state.phase !== "idle" && state.phase !== "over")) return;
		const n = parseInt(btn.dataset.trials, 10);
		if (!TRIAL_OPTS.includes(n)) return;
		state.trials = n;
		[...trialGroup.children].forEach((b) => b.setAttribute("aria-pressed", b === btn ? "true" : "false"));
		$("trialNote").textContent = `${n} 次`;
		try {
			localStorage.setItem(SETUP_KEY, String(n));
		} catch (err) {}
		// 换档位时把上一局的残留清掉，HUD 从 01 开始
		state.trial = 0;
		state.records = [];
		state.lastTime = null;
		buildPips();
		updateHud();
		renderBestLine();
	});

	$("btnSetup").addEventListener("click", () => {
		closeOverlay($("endOverlay"));
		openOverlay($("startOverlay"));
	});

	const btnSound = $("btnSound");
	function applyMute(m) {
		Sfx.setMuted(m);
		btnSound.setAttribute("aria-pressed", m ? "false" : "true");
		try {
			localStorage.setItem(MUTE_KEY, m ? "1" : "0");
		} catch (e) {}
	}
	btnSound.addEventListener("click", () => applyMute(!Sfx.isMuted()));

	$("btnFull").addEventListener("click", () => {
		const el = document.documentElement;
		if (document.fullscreenElement) document.exitFullscreen();
		else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
	});

	/* 初始化 */

	try {
		applyMute(localStorage.getItem(MUTE_KEY) === "1");
	} catch (e) {}

	// 记住上次选的次数
	try {
		const saved = parseInt(localStorage.getItem(SETUP_KEY), 10);
		if (TRIAL_OPTS.includes(saved)) {
			state.trials = saved;
			[...trialGroup.children].forEach((b) => b.setAttribute("aria-pressed", b.dataset.trials === String(saved) ? "true" : "false"));
			$("trialNote").textContent = `${saved} 次`;
		}
	} catch (e) {}

	buildPips();
	resize();
	renderBestLine();
	updateHud();
	if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
	else window.addEventListener("resize", resize);
	requestAnimationFrame(frame);
})();

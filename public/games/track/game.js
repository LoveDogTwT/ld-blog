/* 追踪跟枪 · 目标持续变向，准星要黏住它
   命中率 = 准星落在目标圆内的时间 / 总时间 */
(function () {
	"use strict";

	const $ = (id) => document.getElementById(id);
	const stage = $("stage");
	const canvas = $("scene");
	const ctx = canvas.getContext("2d");
	const Sfx = window.GameSfx;
	const pal = () => window.AigoGameTheme.palette();

	const DURATION = 20000; // 20 秒
	const BEST_KEY = "aigo-arcade-track-best-v1";
	const MUTE_KEY = "aigo-arcade-muted";
	const TAU = Math.PI * 2;

	const rand = (a, b) => a + Math.random() * (b - a);

	const state = {
		phase: "idle", // idle | live | over
		size: 0,
		dpr: 1,
		targetR: 30,
		speedK: 1,
		elapsed: 0,
		onTime: 0,
		offTime: 0,
		streak: 0,
		maxStreak: 0,
		locked: false,
		everLocked: false,
		offStart: 0,
		gaps: [],
		errSum: 0,
		errCount: 0,
		pointer: null,
		trail: [],
		t: { x: 0, y: 0, angle: 0, tAngle: 0, speed: 0, turnIn: 0 },
	};

	let bg = null;
	let hudAt = 0;

	/* ---------------- 尺寸 ---------------- */

	function resize() {
		const rect = stage.getBoundingClientRect();
		const size = Math.max(200, Math.round(rect.width));
		state.size = size;
		state.dpr = Math.min(window.devicePixelRatio || 1, 2);
		state.targetR = Math.max(20, size * 0.05);

		canvas.width = Math.round(size * state.dpr);
		canvas.height = Math.round(size * state.dpr);
		canvas.style.width = `${size}px`;
		canvas.style.height = `${size}px`;
		ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

		buildBg();

		const t = state.t;
		const m = state.targetR + 6;
		t.x = Math.min(size - m, Math.max(m, t.x || size / 2));
		t.y = Math.min(size - m, Math.max(m, t.y || size / 2));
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

		const step = size / 12;
		g.strokeStyle = colors.grid;
		g.lineWidth = 1;
		for (let i = 1; i < 12; i++) {
			const p = Math.round(i * step) + 0.5;
			g.beginPath();
			g.moveTo(p, 0);
			g.lineTo(p, size);
			g.stroke();
			g.beginPath();
			g.moveTo(0, p);
			g.lineTo(size, p);
			g.stroke();
		}

		const vg = g.createRadialGradient(size / 2, size / 2, size * 0.34, size / 2, size / 2, size * 0.78);
		vg.addColorStop(0, "rgba(0,0,0,0)");
		vg.addColorStop(1, colors.vignette);
		g.fillStyle = vg;
		g.fillRect(0, 0, size, size);
	}

	window.addEventListener("game-theme-change", () => buildBg());

	/* ---------------- 目标运动 ---------------- */

	function baseSpeed() {
		return state.size * 0.4 * state.speedK;
	}

	function resetTarget() {
		const size = state.size;
		const m = state.targetR + 8;
		const t = state.t;
		t.x = rand(size * 0.3, size * 0.7);
		t.y = rand(size * 0.3, size * 0.7);
		t.angle = rand(0, TAU);
		t.tAngle = t.angle;
		t.speed = baseSpeed();
		t.turnIn = rand(0.4, 0.9);
		state.trail = [];
	}

	function step(dt) {
		const t = state.t;
		const size = state.size;
		const m = state.targetR + 6;

		t.turnIn -= dt;
		if (t.turnIn <= 0) {
			t.turnIn = rand(0.45, 1.15);
			const flip = Math.random() < 0.28;
			t.tAngle = t.angle + rand(-1.9, 1.9) + (flip ? Math.PI : 0);
			t.speed = baseSpeed() * rand(0.78, 1.22);
		}

		let diff = t.tAngle - t.angle;
		while (diff > Math.PI) diff -= TAU;
		while (diff < -Math.PI) diff += TAU;
		const maxTurn = 4.4 * dt;
		t.angle += Math.max(-maxTurn, Math.min(maxTurn, diff));

		t.x += Math.cos(t.angle) * t.speed * dt;
		t.y += Math.sin(t.angle) * t.speed * dt;

		if (t.x < m) {
			t.x = m;
			t.angle = Math.PI - t.angle;
			t.tAngle = t.angle;
			t.turnIn = rand(0.35, 0.7);
		} else if (t.x > size - m) {
			t.x = size - m;
			t.angle = Math.PI - t.angle;
			t.tAngle = t.angle;
			t.turnIn = rand(0.35, 0.7);
		}
		if (t.y < m) {
			t.y = m;
			t.angle = -t.angle;
			t.tAngle = t.angle;
			t.turnIn = rand(0.35, 0.7);
		} else if (t.y > size - m) {
			t.y = size - m;
			t.angle = -t.angle;
			t.tAngle = t.angle;
			t.turnIn = rand(0.35, 0.7);
		}

		state.trail.push({ x: t.x, y: t.y });
		if (state.trail.length > 10) state.trail.shift();
	}

	/* ---------------- 判定 ---------------- */

	function evaluate(dt) {
		const t = state.t;
		const p = state.pointer;
		const d = p ? Math.hypot(p.x - t.x, p.y - t.y) : Infinity;
		const on = d <= state.targetR;

		if (on) {
			state.onTime += dt;
			state.streak += dt;
			if (state.streak > state.maxStreak) state.maxStreak = state.streak;
			state.errSum += d;
			state.errCount += 1;
			if (!state.locked) {
				state.locked = true;
				if (state.everLocked) state.gaps.push(state.elapsed - state.offStart);
				state.everLocked = true;
				Sfx.tick();
			}
		} else {
			state.offTime += dt;
			state.streak = 0;
			if (state.locked) {
				state.locked = false;
				state.offStart = state.elapsed;
			}
		}
	}

	/* ---------------- 渲染 ---------------- */

	function draw(now) {
		const size = state.size;
		const palColors = pal();
		if (bg) ctx.drawImage(bg, 0, 0, size, size);

		const t = state.t;
		if (state.phase === "idle") return;

		// 拖尾
		for (let i = 0; i < state.trail.length; i++) {
			const p = state.trail[i];
			const k = (i + 1) / state.trail.length;
			ctx.save();
			ctx.globalAlpha = k;
			ctx.fillStyle = state.locked ? palColors.trailLocked : palColors.trailIdle;
			ctx.beginPath();
			ctx.arc(p.x, p.y, state.targetR * (0.25 + k * 0.45), 0, TAU);
			ctx.fill();
			ctx.restore();
		}

		const r = state.targetR;
		const locked = state.locked;

		const glow = ctx.createRadialGradient(t.x, t.y, r * 0.3, t.x, t.y, r * 1.9);
		glow.addColorStop(0, locked ? palColors.success.glow : palColors.target.glow);
		glow.addColorStop(1, "rgba(0,0,0,0)");
		ctx.fillStyle = glow;
		ctx.beginPath();
		ctx.arc(t.x, t.y, r * 1.9, 0, TAU);
		ctx.fill();

		const core = ctx.createRadialGradient(t.x - r * 0.3, t.y - r * 0.34, r * 0.08, t.x, t.y, r);
		const coreStops = locked ? palColors.success.core : palColors.target.core;
		core.addColorStop(0, coreStops[0]);
		core.addColorStop(0.55, coreStops[1]);
		core.addColorStop(1, coreStops[2]);
		ctx.fillStyle = core;
		ctx.beginPath();
		ctx.arc(t.x, t.y, r, 0, TAU);
		ctx.fill();

		ctx.strokeStyle = locked ? palColors.success.ring : palColors.target.ring;
		ctx.lineWidth = Math.max(1, r * 0.06);
		ctx.beginPath();
		ctx.arc(t.x, t.y, r, 0, TAU);
		ctx.stroke();

		if (locked) {
			const pulse = 0.5 + 0.5 * Math.sin(now * 0.009);
			ctx.save();
			ctx.globalAlpha = 0.4 + pulse * 0.5;
			ctx.strokeStyle = palColors.success.pulse;
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.arc(t.x, t.y, r * (1.22 + pulse * 0.12), 0, TAU);
			ctx.stroke();
			ctx.restore();
		}
	}

	/* ---------------- 主循环 ---------------- */

	let last = 0;

	function frame(now) {
		requestAnimationFrame(frame);
		if (!last) last = now;
		let dt = (now - last) / 1000;
		last = now;
		if (dt > 0.05) dt = 0.05; // 切后台回来不跳表

		if (state.phase === "live") {
			state.elapsed += dt * 1000;
			if (state.elapsed >= DURATION) {
				state.elapsed = DURATION;
				finish();
			} else {
				step(dt);
				evaluate(dt);
			}
			if (now - hudAt > 90) {
				hudAt = now;
				updateHud();
			}
		}

		draw(now);
	}

	/* ---------------- HUD ---------------- */

	const hudTime = $("hudTime");
	const hudLock = $("hudLock");
	const hudAcc = $("hudAcc");
	const hudErr = $("hudErr");
	const progressFill = $("progressFill");

	function accuracy() {
		const total = state.onTime + state.offTime;
		return total > 0 ? state.onTime / total : 0;
	}

	function updateHud() {
		const remain = Math.max(0, DURATION - state.elapsed) / 1000;
		hudTime.textContent = `${remain.toFixed(1)}s`;
		hudLock.textContent = `${state.streak.toFixed(1)}s`;
		hudAcc.textContent = state.onTime + state.offTime > 0 ? `${Math.round(accuracy() * 100)}%` : "—";
		hudErr.textContent = state.errCount ? `${Math.round(state.errSum / state.errCount)}px` : "—";
		progressFill.style.width = `${Math.min(100, (state.elapsed / DURATION) * 100)}%`;
	}

	/* ---------------- 开局 / 结算 ---------------- */

	function startGame() {
		closeOverlay($("startOverlay"));
		closeOverlay($("endOverlay"));
		Sfx.ready();

		state.phase = "live";
		state.elapsed = 0;
		state.onTime = 0;
		state.offTime = 0;
		state.streak = 0;
		state.maxStreak = 0;
		state.locked = false;
		state.everLocked = false;
		state.offStart = 0;
		state.gaps = [];
		state.errSum = 0;
		state.errCount = 0;
		state.trail = [];
		last = 0;
		hudAt = 0;
		stage.classList.remove("is-over");

		resetTarget();
		updateHud();
	}

	function finish() {
		state.phase = "over";
		stage.classList.add("is-over");
		Sfx.end();

		const acc = accuracy();
		const grade = gradeOf(acc);
		const err = state.errCount ? state.errSum / state.errCount : 0;
		const reacq = state.gaps.length ? state.gaps.reduce((a, b) => a + b, 0) / state.gaps.length : 0;

		$("gradeRank").textContent = grade.rank;
		$("gradeRank").dataset.rank = grade.rank;
		$("gradeLabel").textContent = grade.label;
		$("gradeDesc").textContent = grade.desc;

		$("statAcc").textContent = `${(acc * 100).toFixed(1)}%`;
		$("statStreak").textContent = `${state.maxStreak.toFixed(1)}s`;
		$("statErr").textContent = state.errCount ? `${Math.round(err)}px` : "—";
		$("statReacq").textContent = state.gaps.length ? `${Math.round(reacq)}ms` : "—";

		const saved = saveBest(acc, err);
		$("endFoot").textContent = saved ? `新纪录！命中率 ${(acc * 100).toFixed(1)}%` : bestLineText();

		updateHud();
		openOverlay($("endOverlay"));
		renderBestLine();
	}

	function gradeOf(acc) {
		const p = acc * 100;
		if (p <= 0) return { rank: "—", label: "没贴住", desc: "把鼠标移到目标上再开始" };
		if (p >= 85) return { rank: "S", label: "人枪合一", desc: "目标怎么拐都甩不掉你" };
		if (p >= 75) return { rank: "A", label: "职业水准", desc: "预判很到位，只被甩掉几次" };
		if (p >= 65) return { rank: "B", label: "老练枪手", desc: "跟得住，急拐的时候还差半拍" };
		if (p >= 50) return { rank: "C", label: "合格", desc: "能跟上，但一直在追尾巴" };
		return { rank: "D", label: "新兵", desc: "别追它现在的位置，追它要去的地方" };
	}

	/* ---------------- 最佳成绩 ---------------- */

	function loadBest() {
		try {
			const raw = localStorage.getItem(BEST_KEY);
			const v = raw ? JSON.parse(raw) : null;
			return v && typeof v.acc === "number" ? v : null;
		} catch (e) {
			return null;
		}
	}

	function saveBest(acc, err) {
		if (acc <= 0) return false; // 一下都没贴住，不算成绩
		const best = loadBest();
		if (best && best.acc >= acc) return false;
		const rec = {
			acc: Math.round(acc * 1000) / 10,
			err: Math.round(err),
			streak: Math.round(state.maxStreak * 10) / 10,
			date: Date.now(),
		};
		try {
			localStorage.setItem(BEST_KEY, JSON.stringify(rec));
		} catch (e) {
			return false;
		}
		return true;
	}

	function bestLineText() {
		const best = loadBest();
		if (!best) return "个人最佳：—";
		return `个人最佳：命中率 ${best.acc}% · 最长连续 ${best.streak}s`;
	}

	function renderBestLine() {
		$("bestLine").textContent = bestLineText();
	}

	/* ---------------- 交互 ---------------- */

	function localPoint(e) {
		const rect = stage.getBoundingClientRect();
		return { x: e.clientX - rect.left, y: e.clientY - rect.top };
	}

	stage.addEventListener("pointermove", (e) => {
		state.pointer = localPoint(e);
	});

	stage.addEventListener("pointerdown", (e) => {
		state.pointer = localPoint(e);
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
		const acc = accuracy();
		const grade = gradeOf(acc);
		const text = `追踪跟枪 · 命中率 ${(acc * 100).toFixed(1)}% · 最长连续 ${state.maxStreak.toFixed(1)}s · 评级 ${grade.rank}`;
		try {
			await navigator.clipboard.writeText(text);
			toast("成绩已复制");
		} catch (e) {
			toast("复制失败，请手动截图");
		}
	});

	const speedGroup = $("speedGroup");
	speedGroup.addEventListener("click", (e) => {
		const btn = e.target.closest("button[data-speed]");
		if (!btn || state.phase === "live") return;
		state.speedK = parseFloat(btn.dataset.speed);
		[...speedGroup.children].forEach((b) => b.setAttribute("aria-pressed", b === btn ? "true" : "false"));
		$("speedNote").textContent = { "0.8": "慢", 1: "标准", "1.3": "快" }[btn.dataset.speed] || "标准";
		renderBestLine();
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

	resize();
	resetTarget();
	renderBestLine();
	updateHud();
	if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
	else window.addEventListener("resize", resize);
	requestAnimationFrame(frame);
})();

/* 点靶 · 目标随机位置闪现，看到就点
 * 计时起点 = 靶子真正显示到屏幕上的那一帧（rAF 时间戳 + 一帧）
 * 计时终点 = 点击事件本身的时间戳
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

	const TOTAL_OPTS = [6, 12, 18, 24, 30];
	const DEFAULT_TOTAL = 12;
	const TIMEOUT = 3000; // 3 秒没打中算漏
	const BEST_KEY = "aigo-arcade-flick-best-v1";
	const SETUP_KEY = "aigo-arcade-flick-setup";
	const MUTE_KEY = "aigo-arcade-muted";

	const state = {
		phase: "idle", // idle | live | over
		size: 0,
		dpr: 1,
		targetR: 27,
		sizeK: 0.09, // 靶子直径 / 画面宽度
		total: DEFAULT_TOTAL,
		done: 0,
		records: [], // {ok, time} | {ok:false, timeout:true}
		misses: 0,
		lastHit: null,
		target: null, // {x, y, pending}
		t0: 0,
		pointer: null,
		fx: [],
	};

	let bg = null;

	/* ---------------- 尺寸 ---------------- */

	function resize() {
		const rect = stage.getBoundingClientRect();
		const size = Math.max(200, Math.round(rect.width));
		state.size = size;
		state.dpr = Math.min(window.devicePixelRatio || 1, 2);
		state.targetR = (state.sizeK * size) / 2;

		canvas.width = Math.round(size * state.dpr);
		canvas.height = Math.round(size * state.dpr);
		canvas.style.width = `${size}px`;
		canvas.style.height = `${size}px`;
		ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

		buildBg();

		// 正在进行的回合被缩放打断时，把靶子收回画面内
		if (state.target) {
			const m = state.targetR + 10;
			state.target.x = Math.min(size - m, Math.max(m, state.target.x));
			state.target.y = Math.min(size - m, Math.max(m, state.target.y));
		}
	}

	function buildBg() {
		const size = state.size;
		const colors = pal();
		bg = document.createElement("canvas");
		bg.width = Math.round(size * state.dpr);
		bg.height = Math.round(size * state.dpr);
		const g = bg.getContext("2d");
		g.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

		const rg = g.createRadialGradient(size * 0.5, size * 0.42, 0, size * 0.5, size * 0.5, size * 0.78);
		rg.addColorStop(0, colors.bg[0]);
		rg.addColorStop(0.55, colors.bg[1]);
		rg.addColorStop(1, colors.bg[2]);
		g.fillStyle = rg;
		g.fillRect(0, 0, size, size);

		// 靶场网格
		const step = size / 10;
		g.strokeStyle = colors.grid;
		g.lineWidth = 1;
		for (let i = 1; i < 10; i++) {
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

		// 暗角
		const vg = g.createRadialGradient(size / 2, size / 2, size * 0.3, size / 2, size / 2, size * 0.76);
		vg.addColorStop(0, "rgba(0,0,0,0)");
		vg.addColorStop(1, colors.vignette);
		g.fillStyle = vg;
		g.fillRect(0, 0, size, size);
	}

	window.addEventListener("game-theme-change", () => buildBg());

	/* ---------------- 靶子 ---------------- */

	function spawnTarget() {
		const size = state.size;
		const r = state.targetR;
		const margin = Math.max(r + 12, size * 0.085);
		const span = Math.max(1, size - margin * 2);
		const minDist = size * 0.34;

		let best = null;
		for (let i = 0; i < 24; i++) {
			const x = margin + Math.random() * span;
			const y = margin + Math.random() * span;
			const p = state.pointer;
			const d = p ? Math.hypot(x - p.x, y - p.y) : 1e9;
			if (!best || d > best.d) best = { x, y, d };
			if (d >= minDist) break;
		}
		state.target = { x: best.x, y: best.y, pending: true };
		state.t0 = 0;
	}

	function drawTarget(t, now) {
		const colors = pal().target;
		const r = state.targetR;
		const age = Math.max(0, now - state.t0);
		const pop = Math.min(1, age / 110);
		const rr = r * (0.72 + 0.28 * (1 - Math.pow(1 - pop, 3)));
		const cx = t.x;
		const cy = t.y;

		const glow = ctx.createRadialGradient(cx, cy, rr * 0.2, cx, cy, rr * 1.9);
		glow.addColorStop(0, colors.glow);
		glow.addColorStop(1, "rgba(0,0,0,0)");
		ctx.fillStyle = glow;
		ctx.beginPath();
		ctx.arc(cx, cy, rr * 1.9, 0, Math.PI * 2);
		ctx.fill();

		const core = ctx.createRadialGradient(cx - rr * 0.26, cy - rr * 0.3, rr * 0.08, cx, cy, rr);
		core.addColorStop(0, colors.core[0]);
		core.addColorStop(0.55, colors.core[1]);
		core.addColorStop(1, colors.core[2]);
		ctx.fillStyle = core;
		ctx.beginPath();
		ctx.arc(cx, cy, rr, 0, Math.PI * 2);
		ctx.fill();

		ctx.strokeStyle = colors.ring;
		ctx.lineWidth = Math.max(1, rr * 0.07);
		ctx.beginPath();
		ctx.arc(cx, cy, rr * 0.6, 0, Math.PI * 2);
		ctx.stroke();
		ctx.beginPath();
		ctx.arc(cx, cy, rr, 0, Math.PI * 2);
		ctx.stroke();

		ctx.fillStyle = colors.dot;
		ctx.beginPath();
		ctx.arc(cx, cy, rr * 0.15, 0, Math.PI * 2);
		ctx.fill();
	}

	function drawFx(now) {
		const colors = pal().fx;
		for (let i = state.fx.length - 1; i >= 0; i--) {
			const f = state.fx[i];
			const k = (now - f.t) / f.life;
			if (k >= 1) {
				state.fx.splice(i, 1);
				continue;
			}
			const a = 1 - k;
			ctx.save();
			ctx.globalAlpha = a;
			if (f.type === "hit") {
				ctx.strokeStyle = colors.hit;
				ctx.lineWidth = 3 * a + 1;
				ctx.beginPath();
				ctx.arc(f.x, f.y, f.r * (1 + k * 2.4), 0, Math.PI * 2);
				ctx.stroke();
			} else if (f.type === "miss") {
				ctx.strokeStyle = colors.miss;
				ctx.lineWidth = 2;
				const s = f.r;
				ctx.beginPath();
				ctx.moveTo(f.x - s, f.y - s);
				ctx.lineTo(f.x + s, f.y + s);
				ctx.moveTo(f.x + s, f.y - s);
				ctx.lineTo(f.x - s, f.y + s);
				ctx.stroke();
			} else if (f.type === "timeout") {
				ctx.strokeStyle = colors.timeout;
				ctx.lineWidth = 2;
				ctx.beginPath();
				ctx.arc(f.x, f.y, f.r * (1 + k * 0.9), 0, Math.PI * 2);
				ctx.stroke();
			} else if (f.type === "text") {
				ctx.fillStyle = colors.text;
				ctx.font = `600 ${f.size}px ui-monospace, "SF Mono", Consolas, monospace`;
				ctx.textAlign = "center";
				ctx.textBaseline = "middle";
				ctx.fillText(f.text, f.x, f.y - k * 34);
			}
			ctx.restore();
		}
	}

	/* ---------------- 主循环 ---------------- */

	function frame(now) {
		requestAnimationFrame(frame);
		Timing.tick(now);

		if (state.phase === "live" && state.target && !state.target.pending && now - state.t0 > TIMEOUT) {
			state.records.push({ ok: false, timeout: true });
			state.fx.push({ type: "timeout", x: state.target.x, y: state.target.y, r: state.targetR, t: now, life: 420 });
			Sfx.miss();
			state.done += 1;
			if (state.done >= state.total) finish();
			else spawnTarget();
			updateHud();
		}

		if (bg) ctx.drawImage(bg, 0, 0, state.size, state.size);

		if (state.phase === "live" && state.target) {
			if (state.target.pending) {
				state.target.pending = false;
				state.t0 = now + Timing.frame(); // 这一帧画完，下一帧才真正显示
			}
			drawTarget(state.target, now);
		}

		drawFx(now);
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
		if (state.phase !== "live") return;
		if (e.pointerType === "mouse" && e.button !== 0) return;
		e.preventDefault();
		const p = localPoint(e);
		state.pointer = p;
		hitAt(p.x, p.y, e);
	});

	stage.addEventListener("contextmenu", (e) => e.preventDefault());

	function hitAt(x, y, e) {
		const t = state.target;
		if (!t || t.pending) return;
		const now = Timing.eventTime(e);
		const d = Math.hypot(x - t.x, y - t.y);

		if (d <= state.targetR) {
			const time = Math.max(0, now - state.t0);
			state.records.push({ ok: true, time });
			state.lastHit = time;
			state.fx.push({ type: "hit", x: t.x, y: t.y, r: state.targetR, t: now, life: 380 });
			state.fx.push({
				type: "text",
				x: t.x,
				y: t.y,
				text: `${Math.round(time)}ms`,
				size: Math.max(13, state.targetR * 0.62),
				t: now,
				life: 560,
			});
			Sfx.hit();
			state.done += 1;
			if (state.done >= state.total) {
				finish();
			} else {
				spawnTarget();
				Sfx.tick();
			}
		} else {
			state.misses += 1;
			state.fx.push({ type: "miss", x, y, r: 7, t: now, life: 300 });
			Sfx.miss();
		}
		updateHud();
	}

	/* ---------------- HUD ---------------- */

	const hudIndex = $("hudIndex");
	const hudLast = $("hudLast");
	const hudAvg = $("hudAvg");
	const hudPips = $("hudPips");

	function buildPips() {
		hudPips.innerHTML = "";
		hudPips.classList.toggle("is-dense", state.total > 12);
		for (let i = 0; i < state.total; i++) {
			const el = document.createElement("i");
			el.className = "pip";
			hudPips.appendChild(el);
		}
	}

	function stats() {
		const hits = state.records.filter((r) => r.ok);
		const avg = hits.length ? hits.reduce((a, r) => a + r.time, 0) / hits.length : 0;
		const best = hits.length ? Math.min(...hits.map((r) => r.time)) : 0;
		return { hits, avg, best };
	}

	function updateHud() {
		const s = stats();
		hudIndex.textContent = `${String(Math.min(state.done + 1, state.total)).padStart(2, "0")} / ${state.total}`;
		hudLast.textContent = state.lastHit == null ? "—" : `${Math.round(state.lastHit)}ms`;
		hudAvg.textContent = s.hits.length ? `${Math.round(s.avg)}ms` : "—";

		const pips = hudPips.children;
		for (let i = 0; i < pips.length; i++) {
			const rec = state.records[i];
			pips[i].className = "pip" + (rec ? (rec.ok ? " is-hit" : " is-miss") : "");
		}
	}

	/* ---------------- 开局 / 结算 ---------------- */

	function startGame() {
		closeOverlay($("startOverlay"));
		closeOverlay($("endOverlay"));
		Sfx.ready();
		state.phase = "live";
		state.done = 0;
		state.records = [];
		state.misses = 0;
		state.lastHit = null;
		state.fx = [];
		state.t0 = 0;
		state.target = null;
		stage.classList.remove("is-over");
		spawnTarget();
		updateHud();
	}

	function finish() {
		state.phase = "over";
		state.target = null;
		stage.classList.add("is-over");
		Sfx.end();

		const s = stats();
		const acc = state.records.length ? s.hits.length / state.records.length : 0;
		const grade = gradeOf(s.avg, s.hits.length, acc, state.total);

		$("gradeRank").textContent = grade.rank;
		$("gradeRank").dataset.rank = grade.rank;
		$("gradeLabel").textContent = grade.label;
		$("gradeDesc").textContent = grade.desc;

		$("statAvg").textContent = s.hits.length ? `${Math.round(s.avg)}ms` : "—";
		$("statBest").textContent = s.hits.length ? `${Math.round(s.best)}ms` : "—";
		$("statHits").textContent = `${s.hits.length} / ${state.total}`;
		$("statMiss").textContent = `${state.misses} 次`;

		const strip = $("trialStrip");
		strip.innerHTML = "";
		strip.classList.toggle("is-dense", state.total > 12);
		state.records.forEach((r) => {
			const el = document.createElement("span");
			if (r.ok) {
				el.textContent = String(Math.round(r.time));
				if (r.time === s.best) el.className = "is-best";
			} else {
				el.textContent = "漏";
				el.className = "is-bad";
			}
			strip.appendChild(el);
		});

		const saved = saveBest(s, acc);
		$("endFoot").textContent = saved ? `新纪录！平均 ${Math.round(s.avg)}ms` : bestLineText();
		openOverlay($("endOverlay"));
		renderBestLine();
		updateHud();
	}

	function minHits(total) {
		return Math.max(3, Math.round(total * 0.66));
	}

	function gradeOf(avg, hits, acc, total) {
		if (hits === 0) return { rank: "—", label: "一靶未中", desc: "先把准星放到靶上，再点下去" };
		if (hits < minHits(total)) return { rank: "D", label: "命中不足", desc: "脱靶太多，先求准再求快" };
		const t = avg + (1 - acc) * 260; // 脱靶惩罚
		if (t <= 430) return { rank: "S", label: "一枪一个", desc: "几乎是看到就中，手比眼快" };
		if (t <= 520) return { rank: "A", label: "职业水准", desc: "甩得又准又稳" };
		if (t <= 640) return { rank: "B", label: "老练枪手", desc: "稳定，但还能再快一点" };
		if (t <= 800) return { rank: "C", label: "合格", desc: "能点中，就是慢半拍" };
		return { rank: "D", label: "新兵", desc: "多练几把就上来了" };
	}

	/* ---------------- 最佳成绩（按靶数分别记） ---------------- */

	function loadBest() {
		try {
			const raw = localStorage.getItem(BEST_KEY);
			const v = raw ? JSON.parse(raw) : null;
			if (!v) return null;
			if (v.byTotal && typeof v.byTotal === "object") return v;
			// 旧版单条记录：默认 12 靶
			if (typeof v.avg === "number") return { byTotal: { "12": Object.assign({ total: 12 }, v) } };
			return null;
		} catch (e) {
			return null;
		}
	}

	function bestFor(total) {
		const b = loadBest();
		return b && b.byTotal ? b.byTotal[String(total)] || null : null;
	}

	function saveBest(s, acc) {
		if (s.hits.length < minHits(state.total)) return false;
		const all = loadBest() || { byTotal: {} };
		const key = String(state.total);
		const prev = all.byTotal[key];
		const score = s.avg + (1 - acc) * 260;
		if (prev && prev.score <= score) return false;
		all.byTotal[key] = {
			avg: Math.round(s.avg),
			hits: s.hits.length,
			total: state.total,
			acc: Math.round(acc * 100),
			score: Math.round(score),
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
		const best = bestFor(state.total);
		if (!best) return `个人最佳（${state.total} 靶）：—`;
		return `个人最佳（${state.total} 靶）：${best.avg}ms · 命中 ${best.hits}/${best.total || state.total}`;
	}

	function renderBestLine() {
		$("bestLine").textContent = bestLineText();
	}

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
		const acc = state.records.length ? Math.round((s.hits.length / state.records.length) * 100) : 0;
		const grade = gradeOf(s.avg, s.hits.length, s.hits.length / Math.max(1, state.records.length), state.total);
		const text = `点靶 · 平均 ${Math.round(s.avg)}ms · 命中 ${s.hits.length}/${state.total} · 命中率 ${acc}% · 脱靶 ${state.misses} 次 · 评级 ${grade.rank}`;
		try {
			await navigator.clipboard.writeText(text);
			toast("成绩已复制");
		} catch (e) {
			toast("复制失败，请手动截图");
		}
	});

	function saveSetup() {
		try {
			localStorage.setItem(SETUP_KEY, JSON.stringify({ total: state.total, sizeK: state.sizeK }));
		} catch (e) {}
	}

	const totalGroup = $("totalGroup");
	totalGroup.addEventListener("click", (e) => {
		const btn = e.target.closest("button[data-total]");
		if (!btn || state.phase === "live") return;
		const n = parseInt(btn.dataset.total, 10);
		if (!TOTAL_OPTS.includes(n)) return;
		state.total = n;
		[...totalGroup.children].forEach((b) => b.setAttribute("aria-pressed", b === btn ? "true" : "false"));
		$("totalNote").textContent = `${n} 靶`;
		saveSetup();
		// 换档位时把上一局的残留清掉，HUD 从 00 开始
		state.done = 0;
		state.records = [];
		state.lastHit = null;
		buildPips();
		updateHud();
		renderBestLine();
	});

	const sizeGroup = $("sizeGroup");
	sizeGroup.addEventListener("click", (e) => {
		const btn = e.target.closest("button[data-size]");
		if (!btn || state.phase === "live") return;
		state.sizeK = parseFloat(btn.dataset.size);
		[...sizeGroup.children].forEach((b) => b.setAttribute("aria-pressed", b === btn ? "true" : "false"));
		$("sizeNote").textContent = `直径 ${Math.round(state.sizeK * 100)}% 画面`;
		saveSetup();
		resize();
		renderBestLine();
	});

	$("btnSetup").addEventListener("click", () => {
		closeOverlay($("endOverlay"));
		openOverlay($("startOverlay"));
	});

	/* 音效 / 全屏 */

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

	// 记住上次选的靶数与靶子大小
	try {
		const raw = localStorage.getItem(SETUP_KEY);
		const v = raw ? JSON.parse(raw) : null;
		if (v && TOTAL_OPTS.includes(v.total)) {
			state.total = v.total;
			[...totalGroup.children].forEach((b) => b.setAttribute("aria-pressed", b.dataset.total === String(v.total) ? "true" : "false"));
			$("totalNote").textContent = `${v.total} 靶`;
		}
		if (v && typeof v.sizeK === "number" && v.sizeK > 0.02 && v.sizeK < 0.4) {
			state.sizeK = v.sizeK;
			[...sizeGroup.children].forEach((b) => b.setAttribute("aria-pressed", parseFloat(b.dataset.size) === v.sizeK ? "true" : "false"));
			$("sizeNote").textContent = `直径 ${Math.round(v.sizeK * 100)}% 画面`;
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

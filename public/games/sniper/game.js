/* global Drill */
(() => {
	"use strict";

	const ROUND_TOTAL = 10;
	const BAR_RANGE = Drill.windowSeconds * 1000;
	const BEST_KEY = "aigo-reaction-challenge-best-v5";
	const HOLD_MS = 1500;
	/* ---------------- DOM ---------------- */

	const $ = (id) => document.getElementById(id);
	const app = $("app");
	const stage = $("stage");
	const view = $("view");
	const canvas = $("scene");
	const ctx = canvas.getContext("2d");

	const endOverlay = $("endOverlay");
	const diffGroup = $("diffGroup");
	const bestLine = $("bestLine");

	const hudRound = $("hudRound");
	const hudHit = $("hudHit");
	const hudAvg = $("hudAvg");
	const hudScene = $("hudScene");
	const hudPips = $("hudPips");

	const resultBox = $("result");
	const resultValue = $("resultValue");
	const resultUnit = $("resultUnit");
	const resultSub = $("resultSub");
	const windowBar = $("windowBar");
	const windowMark = $("windowMark");

	const toastEl = $("toast");


	const state = {
		phase: "idle", // idle | waiting | peek | hidden | live | result | over
		round: 0,
		speed: 5.8,
		mapIndex: -1,
		pack: 0,
		mapPool: [],
		actionPool: [],
		muted: false,
		records: [],
		plan: null,
		began: 0,
		shot: null,
		ready: false,
	};
	const playing = () => ["waiting", "peek", "hidden", "live"].includes(state.phase);
	const angles = [new Image(), new Image()];
	const operator = new Image();
	angles[0].src = "./long-angles.webp";
	angles[1].src = "./angles.webp";
	operator.src = "./operator.webp";

	/* ---------------- 音效 ---------------- */

	const Sound = {
		ac: null,
		ready() {
			if (state.muted) return null;
			if (!this.ac) {
				const AC = window.AudioContext || window.webkitAudioContext;
				if (!AC) return null;
				this.ac = new AC();
			}
			if (this.ac.state === "suspended") this.ac.resume();
			return this.ac;
		},
		shot() {
			const ac = this.ready();
			if (!ac) return;
			const t = ac.currentTime;
			const dur = 0.36;
			const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * dur), ac.sampleRate);
			const d = buf.getChannelData(0);
			for (let i = 0; i < d.length; i++) {
				const p = i / d.length;
				d[i] = (Math.random() * 2 - 1) * Math.pow(1 - p, 5);
			}
			const src = ac.createBufferSource();
			src.buffer = buf;
			const lp = ac.createBiquadFilter();
			lp.type = "lowpass";
			lp.frequency.value = 2400;
			const g = ac.createGain();
			g.gain.setValueAtTime(0.5, t);
			g.gain.exponentialRampToValueAtTime(0.001, t + dur);
			src.connect(lp).connect(g).connect(ac.destination);
			src.start(t);

			const o = ac.createOscillator();
			o.type = "sine";
			o.frequency.setValueAtTime(190, t);
			o.frequency.exponentialRampToValueAtTime(46, t + 0.16);
			const og = ac.createGain();
			og.gain.setValueAtTime(0.48, t);
			og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
			o.connect(og).connect(ac.destination);
			o.start(t);
			o.stop(t + 0.22);
		},
		hit() {
			const ac = this.ready();
			if (!ac) return;
			const t = ac.currentTime + 0.02;
			[1180, 1760].forEach((f, i) => {
				const o = ac.createOscillator();
				o.type = "triangle";
				o.frequency.setValueAtTime(f, t);
				const g = ac.createGain();
				g.gain.setValueAtTime(0.0001, t);
				g.gain.exponentialRampToValueAtTime(0.15 - i * 0.05, t + 0.008);
				g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
				o.connect(g).connect(ac.destination);
				o.start(t);
				o.stop(t + 0.3);
			});
		},
		fail() {
			const ac = this.ready();
			if (!ac) return;
			const t = ac.currentTime;
			const o = ac.createOscillator();
			o.type = "square";
			o.frequency.setValueAtTime(150, t);
			o.frequency.exponentialRampToValueAtTime(70, t + 0.26);
			const g = ac.createGain();
			g.gain.setValueAtTime(0.0001, t);
			g.gain.exponentialRampToValueAtTime(0.1, t + 0.02);
			g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
			const lp = ac.createBiquadFilter();
			lp.type = "lowpass";
			lp.frequency.value = 900;
			o.connect(lp).connect(g).connect(ac.destination);
			o.start(t);
			o.stop(t + 0.3);
		},
	};


	// 场景图集与角色图集只解码一次。裁切路径和角色投影共用同一套镜头参数。
	function clipCover(plan) {
		const { map, cx, cy, size } = plan;
		const left = map.left ?? [[0, 0], [627, 0]];
		const right = map.right ?? [[0, 627], [627, 627]];
		ctx.beginPath();
		for (const [y, x] of [...left, ...right.slice().reverse()]) {
			ctx.lineTo(0.5 + (x - cx) / size, 0.5 + (y - cy) / size);
		}
		ctx.closePath();
		ctx.clip();
	}

	function drawActor(plan, pose) {
		const { x, lift, frame } = pose;
		const { aim, dir } = plan;
		const unit = Drill.projection(plan, x);
		ctx.save();
		clipCover(plan);
		ctx.translate(0.5 + dir * x * unit, 0.5 + aim * unit);
		ctx.scale(dir * unit, unit);
		if (frame < 84) {
			ctx.fillStyle = `rgba(25,15,20,${0.36 - lift * 0.44})`;
			ctx.beginPath();
			ctx.ellipse(0.04, 0, 0.43, 0.071, 0, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.drawImage(operator, frame % 10 * 320, Math.floor(frame / 10) * 320, 320, 320,
			-1.04, -2.02 - lift, 2.08, 2.08);
		ctx.restore();
	}

	function draw(now) {
		const p = state.plan;
		if (!p || !state.ready) return;
		const { mapIndex, size, cx, cy } = p;
		const t = (now - state.began) / 1000;
		ctx.setTransform(canvas.width, 0, 0, canvas.width, 0, 0);
		const tile = mapIndex % 4;
		ctx.drawImage(angles[state.pack], (tile % 2) * 627 + cx - size / 2,
			Math.floor(tile / 2) * 627 + cy - size / 2, size, size, 0, 0, 1, 1);

		if (state.phase === "idle") drawActor(p, { x: -0.32, lift: 0, frame: 37 });
		if (state.phase === "peek") drawActor(p, Drill.feint(p, t));
		if (state.phase === "live") drawActor(p, Drill.pose(p, t));
		if (state.phase !== "result") return;

		const { type, time } = state.shot;
		// 命中定格。被勾后放完假动作并展示真正过点，让玩家能看到空枪后果。
		if (type === "hit" || type === "empty" || type === "late") {
			drawActor(p, Drill.pose(p, time));
		} else if (type === "bait") {
			const elapsed = t + time;
			const run = elapsed - Drill.peekTime - 0.13;
			if (elapsed < Drill.peekTime) drawActor(p, Drill.feint(p, elapsed));
			if (run >= 0 && run <= p.duration) drawActor(p, Drill.pose(p, run));
		}
		const pal = window.AigoGameTheme ? window.AigoGameTheme.palette() : null;
		if (type !== "escape" && t < 0.1) {
			ctx.fillStyle = `rgba(${pal ? pal.sniperFlash : "255,229,186"},${(0.1 - t) * 2.7})`;
			ctx.fillRect(0, 0, 1, 1);
		}
		if (type === "hit" && t < 0.4) {
			ctx.save();
			ctx.translate(0.5, 0.5);
			ctx.rotate(Math.PI / 4);
			ctx.fillStyle = pal ? pal.hitMark : "#fff";
			for (let i = 0; i < 4; i++) {
				ctx.rotate(Math.PI / 2);
				ctx.fillRect(0.012 + t * 0.03, -0.0016, 0.016, 0.0032);
			}
			ctx.restore();
		}
	}

	function resize() {
		const size = Math.round(view.clientWidth * Math.min(window.devicePixelRatio || 1, 2));
		if (size && size !== canvas.width) canvas.width = canvas.height = size;
		draw(performance.now());
	}

	function phase(name, now) {
		state.phase = name;
		state.began = now;
	}

	// 每组随机无放回，换组时也避免连续抽到同一项。
	function drawNext(pool, all, last) {
		if (!pool.length) pool.push(...all);
		const choices = pool.filter(value => value !== last);
		const value = choices[Math.floor(Math.random() * choices.length)];
		pool.splice(pool.indexOf(value), 1);
		return value;
	}

	function beginRound(now) {
		const index = state.mapIndex < 0
			? drawNext(state.mapPool, packIndices(), state.plan?.mapIndex)
			: state.mapIndex;
		const action = drawNext(state.actionPool, Object.keys(Drill.actions), state.plan?.action);
		state.plan = Drill.plan(state.speed, index, action);
		hudScene.textContent = `${state.plan.map.name} · ${state.plan.distance} m`;
		phase("waiting", now);
		hideResult();
		updateHud();
		draw(now);
	}

	function shoot(stamp) {
		if (!playing()) return;
		const now = performance.now();
		// 按输入时间采样连续轨迹，避免用上一帧的坐标裁决窄窗口。
		const t = ((stamp > 0 && stamp <= now ? stamp : now) - state.began) / 1000;
		if (state.phase === "live") {
			finish(Drill.judge(state.plan, t), t, now);
		} else {
			const peek = state.phase === "peek";
			const bait = (peek && t >= 0.06) || state.phase === "hidden";
			finish({ type: bait ? "bait" : "prefire" }, peek ? t : Drill.peekTime, now);
		}
	}

	function finish(rec, time, now) {
		state.shot = { type: rec.type, time };
		rec.scene = state.plan.map.name;
		rec.action = Drill.actions[state.plan.action];
		state.records.push(rec);
		phase("result", now);
		if (rec.type !== "escape") {
			view.classList.add("is-punch");
			setTimeout(() => view.classList.remove("is-punch"), 100);
			Sound.shot();
		}
		if (rec.type === "hit") setTimeout(() => Sound.hit(), 40);
		else setTimeout(() => Sound.fail(), 90);
		showResult(rec);
		updateHud();
		draw(now);
	}

	function endGame(now) {
		phase("over", now);
		hideResult();
		$("btnExit").hidden = true;
		updateHud();
		renderReport();
		openOverlay(endOverlay);
	}

	// 仅在实际送出第一帧时开始计时，后台切回重新等待，调整窗口大小不改变轨迹。
	function frame(now) {
		if (state.phase === "idle" || state.phase === "over") return;
		nextFrame = requestAnimationFrame(frame);
		if (document.hidden) return;
		const t = Math.max(0, now - state.began) / 1000;
		const p = state.plan;
		if (state.phase === "waiting") {
			if (t < p.wait) return;
			phase(p.bait ? "peek" : "live", now);
		} else if (state.phase === "peek" && t >= Drill.peekTime) {
			phase("hidden", now);
		} else if (state.phase === "hidden") {
			if (t < p.reset) return;
			phase("live", now);
		} else if (state.phase === "live" && t > p.duration) {
			finish({ type: "escape" }, t, now);
		} else if (state.phase === "result" && now - state.began >= HOLD_MS) {
			state.round++;
			if (state.round === ROUND_TOTAL) endGame(now);
			else beginRound(now);
		}
		draw(now);
	}

	function showResult(rec) {
		const hit = rec.type === "hit";
		const labels = { prefire: "提前开枪", empty: "空枪", late: "迟枪", bait: "被勾了", escape: "漏靶" };
		const hints = {
			prefire: "目标还没有露出掩体",
			bait: "跳探骗枪，等下一次真过点",
			escape: "错过了开火机会",
		};
		resultValue.textContent = hit ? Math.round(rec.reaction) : labels[rec.type];
		resultUnit.textContent = hit ? "ms" : "";
		windowBar.hidden = rec.offset == null;
		let description = hints[rec.type];
		if (rec.offset != null) {
			const offset = Math.round(rec.offset * 1000);
			const timing = offset === 0 ? "正好过线" : `${offset < 0 ? "早" : "晚"} ${Math.abs(offset)} ms`;
			const intervals = Drill.windows(state.plan, rec.crossing);
			const total = intervals.reduce((sum, [a, b]) => sum + b - a, 0);
			description = `${timing} · 可命中 ${total} ms`;
			if (!hit) description = `${Math.round(rec.reaction)} ms · ${description}`;
			const percent = ms => Math.max(0, Math.min(100, 50 + ms / BAR_RANGE * 50));
			windowBar.replaceChildren(windowMark);
			for (const [from, to] of intervals) {
				const zone = document.createElement("span");
				zone.className = "window-zone";
				zone.style.left = percent(from) + "%";
				zone.style.width = (percent(to) - percent(from)) + "%";
				windowBar.prepend(zone);
			}
			windowMark.style.left = percent(offset) + "%";
		}
		resultSub.textContent = rec.type === "prefire" || rec.type === "bait"
			? description : rec.action + " · " + description;
		resultBox.dataset.tone = hit ? "hit" : "fail";
		resultBox.classList.add("is-show");
	}

	function hideResult() {
		resultBox.classList.remove("is-show");
	}

	function buildPips() {
		hudPips.innerHTML = "";
		for (let i = 0; i < ROUND_TOTAL; i++) hudPips.appendChild(document.createElement("i"));
	}

	function updateHud() {
		const roundNo = Math.min(state.round + 1, ROUND_TOTAL);
		hudRound.textContent = `${String(roundNo).padStart(2, "0")} / ${ROUND_TOTAL}`;

		const stats = Drill.stats(state.records);
		hudHit.textContent = String(stats.hits);
		hudAvg.textContent = stats.count ? `${Math.round(stats.avg)}ms` : "—";

		const pips = hudPips.children;
		for (let i = 0; i < pips.length; i++) {
			const rec = state.records[i];
			const el = pips[i];
			el.className = "";
			if (rec) el.classList.add(rec.type === "hit" ? "is-hit" : "is-fail");
			else if (i === state.round && playing()) {
				el.classList.add("is-cur");
			}
		}

		stage.classList.toggle("is-live", playing());
	}

	/* ---------------- 结算 ---------------- */

	function gradeOf(avg, hits) {
		if (hits === 0) return { rank: "—", label: "一枪未中", desc: "先别急，看清楚哪一次才是真过点" };
		if (hits < 5) return { rank: "D", label: "命中不足", desc: "命中率还撑不起评级，多打几局找找手感" };
		if (avg <= 245) return { rank: "S", label: "神枪手", desc: "几乎是肌肉记忆级别的架点" };
		if (avg <= 295) return { rank: "A", label: "快枪手", desc: "反应和耐心都在线" };
		if (avg <= 350) return { rank: "B", label: "老练枪手", desc: "稳定，但还能再快一点" };
		if (avg <= 420) return { rank: "C", label: "合格", desc: "能跟上目标，时机还差半拍" };
		return { rank: "D", label: "新兵", desc: "多练几把就上来了" };
	}

	function loadBest() {
		try {
			const raw = localStorage.getItem(BEST_KEY);
			return raw ? JSON.parse(raw) : null;
		} catch (e) {
			return null;
		}
	}

	function saveBest(stats) {
		if (stats.hits < 5) return null;
		const best = loadBest();
		if (best && best.avg <= Math.round(stats.avg)) return null;
		const rec = { avg: Math.round(stats.avg), hits: stats.hits, date: Date.now() };
		try {
			localStorage.setItem(BEST_KEY, JSON.stringify(rec));
		} catch (e) {
			return null;
		}
		return rec;
	}

	function renderBestLine() {
		const best = loadBest();
		bestLine.textContent = best ? `个人最佳：${best.avg}ms（命中 ${best.hits}/${ROUND_TOTAL}）` : "个人最佳：—";
	}

	function renderReport() {
		const stats = Drill.stats(state.records);
		const grade = gradeOf(stats.avg, stats.hits);
		const saved = saveBest(stats);

		$("gradeRank").textContent = grade.rank;
		$("gradeRank").dataset.rank = grade.rank;
		$("gradeLabel").textContent = grade.label;
		$("gradeDesc").textContent = grade.desc;

		$("statAvg").textContent = stats.count ? `${Math.round(stats.avg)}ms` : "—";
		$("statBest").textContent = stats.count ? `${Math.round(stats.best)}ms` : "—";
		$("statAcc").textContent = `${stats.hits}/${ROUND_TOTAL}`;
		$("statShots").textContent = `${stats.count} 枪`;

		const strip = $("roundStrip");
		strip.innerHTML = "";
		const MARKS = { empty: "空", late: "迟", bait: "勾", prefire: "抢", escape: "漏" };
		for (let i = 0; i < ROUND_TOTAL; i++) {
			const rec = state.records[i];
			const el = document.createElement("i");
			if (!rec) {
				el.textContent = "—";
			} else if (rec.type === "hit") {
				el.textContent = String(Math.round(rec.reaction));
				el.classList.add("is-hit");
			} else {
				el.textContent = (MARKS[rec.type] || "×") + (rec.reaction != null ? " " + Math.round(rec.reaction) : "");
				el.classList.add("is-fail");
			}
			if (rec) el.title = rec.scene + " · " + rec.action;
			strip.appendChild(el);
		}

		const parts = [];
		if (saved) parts.push("新纪录！");
		if (stats.hits < 5) parts.push("至少命中 5 枪才记录个人最佳");
		$("endFoot").textContent =
			parts.join(" · ") || `真过点开火都计时，含空枪和迟枪 · ${state.speed} m/s`;
	}

	/* ---------------- 遮罩 ---------------- */

	function openOverlay(el) {
		el.classList.add("is-open");
	}

	function closeOverlay(el) {
		el.classList.remove("is-open");
	}

	function toast(msg) {
		toastEl.textContent = msg;
		toastEl.classList.add("is-show");
		clearTimeout(toast.timer);
		toast.timer = setTimeout(() => toastEl.classList.remove("is-show"), 1600);
	}

	/* ---------------- 交互 ---------------- */

	let nextFrame;
	function startGame() {
		if (!state.ready) return;
		cancelAnimationFrame(nextFrame);
		state.records = [];
		state.mapPool = [];
		state.actionPool = [];
		state.round = 0;
		state.plan = null;
		app.classList.remove("setup");
		$("btnExit").hidden = false;
		buildPips();
		closeOverlay(endOverlay);
		Sound.ready();
		beginRound(performance.now());
		resize();
		nextFrame = requestAnimationFrame(frame);
	}

	function preview() {
		const index = state.mapIndex === -1 ? state.pack * 4 : state.mapIndex;
		state.plan = Drill.plan(state.speed, index, "stop", false);
		const map = state.plan.map;
		$("selectedMap").textContent = state.mapIndex < 0 ? "四点随机轮换"
			: `${map.name} · ${map.range.join("–")} m`;
		resize();
	}

	function settings() {
		cancelAnimationFrame(nextFrame);
		phase("idle", performance.now());
		closeOverlay(endOverlay);
		hideResult();
		stage.classList.remove("is-live");
		app.classList.add("setup");
		$("btnExit").hidden = true;
		renderBestLine();
		preview();
	}

	$("btnSetup").addEventListener("click", settings);
	$("btnExit").addEventListener("click", settings);
	stage.addEventListener("pointerdown", e => {
		if (e.button !== 0 || !e.isPrimary || !playing()) return;
		e.preventDefault();
		shoot(e.timeStamp);
	});
	stage.addEventListener("contextmenu", e => e.preventDefault());
	window.addEventListener("keydown", e => {
		if (e.code === "Escape" && !document.fullscreenElement && state.phase !== "idle") settings();
		if (e.code !== "Space" || !playing()) return;
		e.preventDefault();
		if (!e.repeat) shoot(e.timeStamp);
	});

	$("btnStart").addEventListener("click", startGame);
	$("btnAgain").addEventListener("click", startGame);

	$("btnCopy").addEventListener("click", async () => {
		const stats = Drill.stats(state.records);
		const grade = gradeOf(stats.avg, stats.hits);
		const text =
			`【反应力挑战】${grade.rank} ${grade.label}\n` +
			`命中 ${stats.hits}/${ROUND_TOTAL} · 速度上限 ${state.speed} m/s\n` +
			(stats.count ? `平均反应 ${Math.round(stats.avg)}ms · 最快 ${Math.round(stats.best)}ms · 计时 ${stats.count} 枪（含空枪和迟枪）` : "没有可计时的开火");
		try {
			await navigator.clipboard.writeText(text);
			toast("成绩已复制");
		} catch (e) {
			toast("复制失败，请手动选择文本");
		}
	});

	function packIndices() {
		return [0, 1, 2, 3].map(i => i + state.pack * 4);
	}

	const mapGroup = $("mapGroup");
	Drill.maps.forEach((map, i) => {
		const button = document.createElement("button");
		button.type = "button";
		button.dataset.map = i;
		button.setAttribute("aria-pressed", "false");
		const thumb = document.createElement("i");
		thumb.style.backgroundPosition = (i % 2 ? "100%" : "0%") + (i < 2 ? " 12%" : " 88%");
		if (i >= 4) thumb.style.backgroundImage = 'url("./angles.webp")';
		button.hidden = i >= 4;
		button.title = `${map.name} · ${map.range.join("–")} m`;
		button.append(thumb, map.short ?? map.name);
		mapGroup.append(button);
	});

	$("packGroup").addEventListener("click", e => {
		const button = e.target.closest("button");
		if (!button || state.pack === Number(button.dataset.pack)) return;
		state.pack = Number(button.dataset.pack);
		for (const b of $("packGroup").children) b.setAttribute("aria-pressed", String(b === button));
		for (const b of mapGroup.children) {
			const i = Number(b.dataset.map);
			b.hidden = i >= 0 && !packIndices().includes(i);
			b.setAttribute("aria-pressed", String(i === -1));
		}
		state.mapIndex = -1;
		preview();
	});

	for (const group of [mapGroup, diffGroup]) {
		group.addEventListener("click", e => {
			const button = e.target.closest("button");
			if (!button) return;
			for (const b of group.children) b.setAttribute("aria-pressed", String(b === button));
			if (group === diffGroup) state.speed = Number(button.dataset.speed);
			else {
				state.mapIndex = Number(button.dataset.map);
				preview();
			}
		});
	}

	$("btnSound").addEventListener("click", (e) => {
		state.muted = !state.muted;
		e.currentTarget.setAttribute("aria-pressed", String(!state.muted));
		if (!state.muted) Sound.ready();
	});

	$("btnFull").addEventListener("click", () => {
		if (document.fullscreenElement) document.exitFullscreen();
		else if (app.requestFullscreen) app.requestFullscreen().catch(() => {});
	});

	document.addEventListener("visibilitychange", () => {
		if (!document.hidden && playing()) {
			phase("waiting", performance.now());
			draw(state.began);
		}
	});
	new ResizeObserver(resize).observe(view);
	window.addEventListener("resize", resize);
	renderBestLine();
	preview();
	Promise.all([...angles, operator].map(image => image.decode())).then(() => {
		state.ready = true;
		resize();
		$("btnStart").textContent = "开始挑战";
		$("btnStart").disabled = false;
	}).catch(() => {
		$("btnStart").textContent = "场景加载失败，请刷新重试";
	});
})();

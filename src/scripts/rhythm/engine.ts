/**
 * 4K 演奏引擎
 *
 * 时间轴以 AudioContext.currentTime 为唯一时钟；音符位置与判定都从它换算，
 * 因此不会出现 setInterval / rAF 累积漂移。判定偏移只作用在“谱面时间”上，
 * 正值代表谱面整体延后。
 */

import {
	LANE_LABELS,
	type Chart,
	type ChartNote,
	type EngineSettings,
	type HudState,
	type JudgeEvent,
	type JudgementKind,
	type JudgementStats,
} from "./types";
import {
	getRhythmVisualTheme,
	type RhythmVisualTheme,
} from "./visual-theme";

const LEAD_IN = 3;
const CRITICAL_WINDOW = 40;
const PERFECT_WINDOW = 75;
const GREAT_WINDOW = 100;
const GOOD_WINDOW = 125;
const MISS_GRACE = 135;
/** 长条尾部松手 / 重按的宽容窗口 */
const RELEASE_TOLERANCE = 0.125;

const KEY_TO_LANE: Record<string, number> = {
	KeyD: 0,
	KeyF: 1,
	KeyJ: 2,
	KeyK: 3,
};

interface NoteRuntime {
	judged: boolean;
	missed: boolean;
	/** 当前是否正按着长条 */
	holding: boolean;
	/** 长条头部已命中、仍停在判定线等待尾端结算 */
	anchored: boolean;
	/** 中途松过手（即使之后按回去，最终也只能算 Good） */
	interrupted: boolean;
	finished: boolean;
	headQuality: number;
	headKind: Exclude<JudgementKind, "miss" | "break"> | null;
	headDelta: number;
	/** 漏掉时的谱面时间，用于让音符继续下落并淡出 */
	missedAt: number;
	/** 已按住的长条失败后，灰化下落的起点与视觉长度 */
	failedAt: number;
	failedHeight: number;
}

interface ActiveHold {
	note: ChartNote;
	state: NoteRuntime;
}

interface Particle {
	x: number;
	y: number;
	vx: number;
	vy: number;
	life: number;
	maxLife: number;
	color: string;
	size: number;
}

export interface EngineCallbacks {
	onHud: (hud: HudState) => void;
	onJudge: (event: JudgeEvent) => void;
	onHold: (
		kind: "complete" | "break",
		quality:
			| Exclude<JudgementKind, "miss" | "break">
			| "miss",
	) => void;
	onCountdown: (label: string | null) => void;
	onFinish: (stats: JudgementStats) => void;
}

interface EngineOptions {
	canvas: HTMLCanvasElement;
	chart: Chart;
	audioBuffer: AudioBuffer;
	context: AudioContext;
	settings: EngineSettings;
	callbacks: EngineCallbacks;
}

function clamp(value: number, min: number, max: number): number {
	return value < min ? min : value > max ? max : value;
}

function colorWithAlpha(hex: string, alpha: number): string {
	const value = hex.replace("#", "");
	const r = Number.parseInt(value.slice(0, 2), 16);
	const g = Number.parseInt(value.slice(2, 4), 16);
	const b = Number.parseInt(value.slice(4, 6), 16);
	return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

function roundRect(
	context: CanvasRenderingContext2D,
	x: number,
	y: number,
	width: number,
	height: number,
	radius: number,
): void {
	const r = Math.min(radius, width / 2, height / 2);
	context.beginPath();
	context.moveTo(x + r, y);
	context.arcTo(x + width, y, x + width, y + height, r);
	context.arcTo(x + width, y + height, x, y + height, r);
	context.arcTo(x, y + height, x, y, r);
	context.arcTo(x, y, x + width, y, r);
	context.closePath();
}

function qualityForDelta(
	deltaMs: number,
): Exclude<JudgementKind, "miss" | "break"> {
	const absolute = Math.abs(deltaMs);
	if (absolute <= CRITICAL_WINDOW) return "critical";
	if (absolute <= PERFECT_WINDOW) return "perfect";
	if (absolute <= GREAT_WINDOW) return "great";
	return "good";
}

function qualityValue(
	kind: Exclude<JudgementKind, "miss" | "break">,
): number {
	// 权重：Critical 100%，Perfect 99%，Great 75%，Good 45%。
	if (kind === "critical") return 1;
	if (kind === "perfect") return 0.99;
	if (kind === "great") return 0.75;
	return 0.45;
}

export class RhythmEngine {
	private readonly canvas: HTMLCanvasElement;
	private readonly context2d: CanvasRenderingContext2D;
	private readonly chart: Chart;
	private readonly audioBuffer: AudioBuffer;
	private readonly context: AudioContext;
	private readonly callbacks: EngineCallbacks;

	private readonly notes: ChartNote[];
	private readonly notesByLane: ChartNote[][];
	private readonly laneCursors = [0, 0, 0, 0];
	private readonly runtime: NoteRuntime[];
	private readonly activeHolds = new Map<number, ActiveHold>();
	private readonly laneSources: Set<string>[] = [
		new Set(),
		new Set(),
		new Set(),
		new Set(),
	];
	private readonly laneFlash = [0, 0, 0, 0];

	private gain: GainNode | null = null;
	private source: AudioBufferSourceNode | null = null;
	private startTime = 0;
	private pausedAt: number | null = null;
	private offsetSeconds = 0;
	private speed = 4.5;
	private volume = 0.7;
	private animationFrame = 0;
	private lastFrameTime = 0;
	private lastCountdown: string | null | undefined;
	private lastHudSignature = "";
	private running = false;
	private paused = false;
	private disposed = false;
	private finished = false;
	private ended = false;
	private missCursor = 0;

	private stats = {
		critical: 0,
		perfect: 0,
		great: 0,
		good: 0,
		miss: 0,
		breakCount: 0,
		combo: 0,
		maxCombo: 0,
		weighted: 0,
		resolvedWeight: 0,
		hitCount: 0,
		deltaSum: 0,
	};

	private particles: Particle[] = [];
	private lastParticleTime = 0;
	private lastEndTime = 0;

	private width = 0;
	private height = 0;
	private dpr = 1;
	private boardX = 0;
	private boardW = 0;
	private laneW = 0;
	private judgeY = 0;
	private topPad = 0;
	private pxPerSecond = 300;
	private readonly resizeObserver: ResizeObserver | null;

	constructor(options: EngineOptions) {
		this.canvas = options.canvas;
		const context2d = this.canvas.getContext("2d", { alpha: true });
		if (!context2d) {
			throw new Error("Canvas 2D 不可用");
		}
		this.context2d = context2d;
		this.chart = options.chart;
		this.audioBuffer = options.audioBuffer;
		this.context = options.context;
		this.callbacks = options.callbacks;
		this.offsetSeconds = options.settings.offsetMs / 1000;
		this.speed = options.settings.speed;
		this.volume = options.settings.volume / 100;

		this.notes = options.chart.notes;
		this.notesByLane = [[], [], [], []];
		for (const note of this.notes) {
			this.notesByLane[note.lane]?.push(note);
		}
		this.runtime = this.notes.map(() => ({
			judged: false,
			missed: false,
			holding: false,
			anchored: false,
			interrupted: false,
			finished: false,
			headQuality: 0,
			headKind: null,
			headDelta: 0,
			missedAt: 0,
			failedAt: 0,
			failedHeight: 0,
		}));
		for (const note of this.notes) {
			const end = note.endTime ?? note.time;
			if (end > this.lastEndTime) this.lastEndTime = end;
		}

		this.resizeObserver = new ResizeObserver(() => this.resize());
		if (this.canvas.parentElement) {
			this.resizeObserver.observe(this.canvas.parentElement);
		}
		this.resize();

		window.addEventListener("keydown", this.handleKeyDown, { passive: false });
		window.addEventListener("keyup", this.handleKeyUp);
		window.addEventListener("blur", this.handleBlur);
		this.canvas.addEventListener("pointerdown", this.handlePointerDown);
		this.canvas.addEventListener("pointerup", this.handlePointerUp);
		this.canvas.addEventListener("pointercancel", this.handlePointerUp);
	}

	get isRunning(): boolean {
		return this.running;
	}

	get isPaused(): boolean {
		return this.paused;
	}

	start(): void {
		if (this.running || this.disposed) return;
		if (this.context.state === "suspended") {
			void this.context.resume().catch(() => {
				// 自动播放策略拒绝时保持静音待机，由点击/暂停继续触发恢复。
			});
		}
		this.gain = this.context.createGain();
		const targetVolume = this.volume * 0.9;
		this.gain.gain.setValueAtTime(targetVolume, this.context.currentTime);
		this.gain.connect(this.context.destination);

		this.source = this.context.createBufferSource();
		this.source.buffer = this.audioBuffer;
		this.source.connect(this.gain);
		this.source.onended = () => {
			this.ended = true;
		};

		this.startTime = this.context.currentTime + LEAD_IN;
		this.source.start(this.startTime);
		this.running = true;
		this.paused = false;
		this.finished = false;
		this.lastFrameTime = performance.now();
		this.emitHud();
		this.loop();
	}

	pause(): void {
		if (!this.running || this.paused || this.disposed) return;
		this.paused = true;
		this.pausedAt = this.context.currentTime;
		cancelAnimationFrame(this.animationFrame);
		// 暂停时把正在进行的长条按完成处理，避免恢复后必须重新摸一次键盘。
		for (const lane of Array.from(this.activeHolds.keys())) {
			this.completeHold(lane, true);
		}
		this.clearAllSources();
		void this.context.suspend().catch(() => {
			// 页面正在被销毁时可能已经关闭。
		});
	}

	resume(): void {
		if (!this.running || !this.paused || this.disposed) return;
		const resume = () => {
			if (this.disposed) return;
			if (this.pausedAt !== null) {
				this.startTime += this.context.currentTime - this.pausedAt;
				this.pausedAt = null;
			}
			this.paused = false;
			this.lastFrameTime = performance.now();
			this.loop();
		};
		if (this.context.state === "suspended") {
			void this.context
				.resume()
				.then(resume)
				.catch(() => {
					// 保持暂停状态，用户可再次点击继续。
				});
		} else {
			resume();
		}
	}

	setVolume(volume: number): void {
		this.volume = clamp(volume, 0, 1);
		if (this.gain && this.context.state !== "closed") {
			this.gain.gain.setTargetAtTime(
				this.volume * 0.9,
				this.context.currentTime,
				0.03,
			);
		}
	}

	setSpeed(speed: number): void {
		this.speed = clamp(speed, 1, 12);
		this.updateMetrics();
	}

	setOffset(offsetMs: number): void {
		this.offsetSeconds = offsetMs / 1000;
	}

	destroy(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.running = false;
		this.paused = false;
		cancelAnimationFrame(this.animationFrame);
		this.resizeObserver?.disconnect();
		window.removeEventListener("keydown", this.handleKeyDown);
		window.removeEventListener("keyup", this.handleKeyUp);
		window.removeEventListener("blur", this.handleBlur);
		this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
		this.canvas.removeEventListener("pointerup", this.handlePointerUp);
		this.canvas.removeEventListener("pointercancel", this.handlePointerUp);
		this.stopAudio();
	}

	private stopAudio(): void {
		if (this.source) {
			try {
				this.source.stop();
			} catch {
				// 已经自然结束
			}
			this.source.disconnect();
			this.source = null;
		}
		if (this.gain) {
			this.gain.disconnect();
			this.gain = null;
		}
	}

	private get playTime(): number {
		return this.context.currentTime - this.startTime - this.offsetSeconds;
	}

	private resize(): void {
		const parent = this.canvas.parentElement;
		if (!parent) return;
		const width = parent.clientWidth;
		const height = parent.clientHeight;
		if (width <= 0 || height <= 0) return;
		this.dpr = Math.min(window.devicePixelRatio || 1, 2);
		this.width = width;
		this.height = height;
		this.canvas.width = Math.round(width * this.dpr);
		this.canvas.height = Math.round(height * this.dpr);
		this.updateMetrics();
	}

	private updateMetrics(): void {
		if (this.width <= 0 || this.height <= 0) return;
		const narrow = this.width < 560;
		this.boardW = Math.min(
			this.width * (narrow ? 0.94 : 0.56),
			narrow ? 480 : 520,
		);
		this.boardX = (this.width - this.boardW) / 2;
		this.laneW = this.boardW / 4;
		this.topPad = this.height * 0.055;
		this.judgeY = this.height - clamp(this.height * 0.165, 78, 132);
		const travel = clamp(2.6 / this.speed, 0.24, 2.4);
		this.pxPerSecond = (this.judgeY - this.topPad) / travel;
	}

	private loop = (): void => {
		if (!this.running || this.paused || this.disposed) return;
		const now = performance.now();
		const delta = Math.min(0.05, (now - this.lastFrameTime) / 1000);
		this.lastFrameTime = now;

		const audioPosition = this.context.currentTime - this.startTime;
		const playTime = audioPosition - this.offsetSeconds;
		const countdown =
			audioPosition < 0
				? String(Math.max(1, Math.ceil(-audioPosition)))
				: audioPosition < 0.75
					? "GO"
					: null;
		if (countdown !== this.lastCountdown) {
			this.lastCountdown = countdown;
			this.callbacks.onCountdown(countdown);
		}

		this.processMisses(playTime);
		this.processHolds(playTime);
		this.emitHud();
		this.draw(playTime, delta, countdown !== null);

		if (
			(!this.finished &&
				(playTime > this.lastEndTime + 1.25 ||
					(audioPosition > this.chart.duration + 0.25 && this.ended))) ||
			audioPosition > this.chart.duration + 2
		) {
			this.finish();
			return;
		}

		this.animationFrame = requestAnimationFrame(this.loop);
	};

	private handleKeyDown = (event: KeyboardEvent): void => {
		if (!this.running || this.paused || this.disposed) return;
		if (event.repeat) return;
		const lane = KEY_TO_LANE[event.code];
		if (lane === undefined) return;
		event.preventDefault();
		this.pressLane(lane, `key:${event.code}`);
	};

	private handleKeyUp = (event: KeyboardEvent): void => {
		const lane = KEY_TO_LANE[event.code];
		if (lane === undefined) return;
		this.releaseLane(lane, `key:${event.code}`);
	};

	private handleBlur = (): void => {
		this.clearAllSources();
		for (const hold of this.activeHolds.values()) {
			hold.state.holding = false;
			hold.state.interrupted = true;
		}
		this.emitHud();
	};

	private handlePointerDown = (event: PointerEvent): void => {
		if (!this.running || this.paused || this.disposed) return;
		event.preventDefault();
		const source = `pointer:${event.pointerId}`;
		const lane = this.laneFromEvent(event);
		if (lane < 0) return;
		try {
			this.canvas.setPointerCapture(event.pointerId);
		} catch {
			// 某些浏览器在指针已经释放时会抛错
		}
		const existing = this.pointerLanes.get(event.pointerId);
		if (existing !== undefined && existing !== lane) {
			this.releaseLane(existing, source);
		}
		this.pointerLanes.set(event.pointerId, lane);
		this.pressLane(lane, source);
	};

	private handlePointerUp = (event: PointerEvent): void => {
		const lane = this.pointerLanes.get(event.pointerId);
		if (lane === undefined) return;
		this.pointerLanes.delete(event.pointerId);
		this.releaseLane(lane, `pointer:${event.pointerId}`);
	};

	private readonly pointerLanes = new Map<number, number>();

	private laneFromEvent(event: PointerEvent): number {
		const rect = this.canvas.getBoundingClientRect();
		const x = event.clientX - rect.left;
		if (x < this.boardX - this.laneW * 0.4) {
			return -1;
		}
		if (x > this.boardX + this.boardW + this.laneW * 0.4) {
			return -1;
		}
		return clamp(
			Math.floor((x - this.boardX) / Math.max(1, this.laneW)),
			0,
			3,
		);
	}

	private pressLane(lane: number, source: string): void {
		const sources = this.laneSources[lane];
		if (sources.has(source)) return;
		sources.add(source);
		if (sources.size > 1) return;
		this.laneFlash[lane] = 1;

		// 中断的长条可以按回去，但本次最终只能算 Good。
		const interrupted = this.activeHolds.get(lane);
		if (interrupted?.state.anchored && !interrupted.state.holding) {
			interrupted.state.holding = true;
			interrupted.state.interrupted = true;
			this.emitHud();
			return;
		}

		const list = this.notesByLane[lane];
		let cursor = this.laneCursors[lane];
		while (cursor < list.length && this.runtime[list[cursor].id].judged) {
			cursor += 1;
		}
		this.laneCursors[lane] = cursor;

		const now = this.playTime;
		let target: ChartNote | null = null;
		let deltaMs = 0;
		for (let index = cursor; index < Math.min(cursor + 4, list.length); index += 1) {
			const note = list[index];
			const state = this.runtime[note.id];
			if (state.judged) continue;
			const delta = (now - note.time) * 1000;
			if (delta < -GOOD_WINDOW) break;
			if (delta > MISS_GRACE) continue;
			// 纵连的判定窗可能重叠，漏掉前一键后应能准确击中下一键。
			if (
				Math.abs(delta) <= GOOD_WINDOW &&
				(!target || Math.abs(delta) < Math.abs(deltaMs))
			) {
				target = note;
				deltaMs = delta;
			}
		}

		if (!target) {
			this.spawnEmptyHit(lane);
			return;
		}

		const kind = qualityForDelta(deltaMs);
		const quality = qualityValue(kind);
		const state = this.runtime[target.id];
		state.judged = true;
		state.headKind = kind;
		state.headQuality = quality;
		state.headDelta = deltaMs;

		if (target.endTime !== undefined) {
			// 头部按普通 tap 起判；尾端再统一结算分数、判定和 combo。
			state.holding = true;
			state.anchored = true;
			state.interrupted = false;
			state.failedAt = 0;
			this.activeHolds.set(lane, { note: target, state });
			this.callbacks.onJudge({
				kind,
				deltaMs,
				combo: this.stats.combo,
			});
			this.spawnHitParticles(lane, quality);
			this.advanceLaneCursor(lane);
			this.emitHud();
			return;
		}

		state.finished = true;
		this.stats.hitCount += 1;
		this.stats.deltaSum += deltaMs;
		if (kind === "critical") this.stats.critical += 1;
		else if (kind === "perfect") this.stats.perfect += 1;
		else if (kind === "great") this.stats.great += 1;
		else this.stats.good += 1;
		this.stats.weighted += quality;
		this.stats.resolvedWeight += 1;
		this.stats.combo += 1;
		this.stats.maxCombo = Math.max(this.stats.combo, this.stats.maxCombo);
		this.callbacks.onJudge({
			kind,
			deltaMs,
			combo: this.stats.combo,
		});
		this.spawnHitParticles(lane, quality);
		this.advanceLaneCursor(lane);
		this.emitHud();
	}

	private releaseLane(lane: number, source: string): void {
		const sources = this.laneSources[lane];
		if (!sources.has(source)) return;
		sources.delete(source);
		if (sources.size > 0) return;
		const hold = this.activeHolds.get(lane);
		if (!hold || !hold.state.holding) return;
		const remaining = hold.note.endTime! - this.playTime;
		if (remaining <= RELEASE_TOLERANCE) {
			this.completeHold(lane);
			return;
		}
		// 提前松手不立刻判死，允许之后按回去；但这次长条最终只能拿 Good。
		hold.state.holding = false;
		hold.state.interrupted = true;
		this.emitHud();
	}

	private completeHold(lane: number, silent = false): void {
		const hold = this.activeHolds.get(lane);
		if (!hold) return;
		this.activeHolds.delete(lane);
		const state = hold.state;
		const finalKind = state.interrupted
			? "good"
			: (state.headKind ?? "good");
		const finalQuality = state.interrupted
			? qualityValue("good")
			: state.headQuality;
		state.holding = false;
		state.anchored = false;
		state.finished = true;

		if (finalKind === "critical") this.stats.critical += 1;
		else if (finalKind === "perfect") this.stats.perfect += 1;
		else if (finalKind === "great") this.stats.great += 1;
		else this.stats.good += 1;
		this.stats.weighted += finalQuality;
		this.stats.resolvedWeight += 1;
		this.stats.hitCount += 1;
		this.stats.deltaSum += state.headDelta;
		this.stats.combo += 1;
		this.stats.maxCombo = Math.max(this.stats.combo, this.stats.maxCombo);
		if (!silent) {
			this.callbacks.onHold("complete", finalKind);
			this.spawnHoldParticles(lane);
		}
		this.emitHud();
	}

	private failHold(lane: number): void {
		const hold = this.activeHolds.get(lane);
		if (!hold) return;
		this.activeHolds.delete(lane);
		const state = hold.state;
		state.holding = false;
		state.anchored = false;
		state.missed = true;
		state.missedAt = this.playTime;
		state.failedAt = this.playTime;
		state.failedHeight = clamp(
			(hold.note.endTime! - this.playTime) * this.pxPerSecond,
			40,
			220,
		);
		this.stats.miss += 1;
		this.stats.breakCount += 1;
		this.stats.combo = 0;
		this.stats.resolvedWeight += 1;
		this.callbacks.onHold("break", "miss");
		this.emitHud();
	}

	private processHolds(playTime: number): void {
		for (const [lane, hold] of Array.from(this.activeHolds.entries())) {
			const endTime = hold.note.endTime!;
			if (hold.state.holding) {
				if (playTime >= endTime - 0.01) {
					this.completeHold(lane);
				}
			} else if (playTime >= endTime - RELEASE_TOLERANCE) {
				// 松手后一直到尾部宽容窗口都没有按回来，判 Miss。
				this.failHold(lane);
			}
		}
	}

	private processMisses(playTime: number): void {
		while (this.missCursor < this.notes.length) {
			const note = this.notes[this.missCursor];
			const state = this.runtime[note.id];
			if (!state.judged && note.time + MISS_GRACE / 1000 < playTime) {
				state.judged = true;
				state.missed = true;
				state.missedAt = playTime;
				state.holding = false;
				state.anchored = false;
				if (note.endTime !== undefined) {
					// 长条没有按住：在判定线附近留一段灰色残影，再缓慢下落，
					// 而不是让整条按时间轴直接滑出屏幕。
					state.failedAt = playTime;
					state.failedHeight = 110;
				}
				this.stats.miss += 1;
				this.stats.combo = 0;
				this.stats.resolvedWeight += 1;
				this.callbacks.onJudge({
					kind: "miss",
					deltaMs: MISS_GRACE,
					combo: 0,
				});
			}
			if (
				state.judged ||
				note.time + MISS_GRACE / 1000 < playTime
			) {
				this.missCursor += 1;
				continue;
			}
			break;
		}
	}

	private advanceLaneCursor(lane: number): void {
		const list = this.notesByLane[lane];
		let cursor = this.laneCursors[lane];
		while (cursor < list.length && this.runtime[list[cursor].id].judged) {
			cursor += 1;
		}
		this.laneCursors[lane] = cursor;
	}

	private clearAllSources(): void {
		for (let lane = 0; lane < 4; lane += 1) {
			this.laneSources[lane].clear();
		}
		this.pointerLanes.clear();
	}

	private emitHud(): void {
		const total = Math.max(1, this.notes.length);
		const resolved = Math.max(0, this.stats.resolvedWeight);
		const accuracy =
			resolved > 0 ? (this.stats.weighted / resolved) * 100 : 100;
		const score = Math.round((this.stats.weighted / total) * 1_000_000);
		const progress = clamp(
			(this.playTime + LEAD_IN) / (this.chart.duration + LEAD_IN),
			0,
			1,
		);
		const signature = `${score}|${accuracy.toFixed(2)}|${this.stats.combo}|${this.stats.maxCombo}|${progress.toFixed(3)}|${this.stats.critical}|${this.stats.perfect}|${this.stats.great}|${this.stats.good}|${this.stats.miss}`;
		if (signature === this.lastHudSignature) return;
		this.lastHudSignature = signature;
		this.callbacks.onHud({
			score,
			accuracy,
			combo: this.stats.combo,
			maxCombo: this.stats.maxCombo,
			progress,
			critical: this.stats.critical,
			perfect: this.stats.perfect,
			great: this.stats.great,
			good: this.stats.good,
			miss: this.stats.miss,
		});
	}

	private finish(): void {
		if (this.finished) return;
		this.finished = true;
		this.running = false;
		cancelAnimationFrame(this.animationFrame);

		for (const lane of Array.from(this.activeHolds.keys())) {
			this.completeHold(lane, true);
		}
		for (let index = 0; index < this.notes.length; index += 1) {
			const note = this.notes[index];
			const state = this.runtime[note.id];
			if (!state.judged) {
				state.judged = true;
				state.missed = true;
				this.stats.miss += 1;
				this.stats.resolvedWeight += 1;
			}
		}

		this.stopAudio();
		const total = Math.max(1, this.notes.length);
		const accuracy = (this.stats.weighted / total) * 100;
		const score = Math.round((this.stats.weighted / total) * 1_000_000);
		const stats: JudgementStats = {
			critical: this.stats.critical,
			perfect: this.stats.perfect,
			great: this.stats.great,
			good: this.stats.good,
			miss: this.stats.miss,
			breakCount: this.stats.breakCount,
			maxCombo: this.stats.maxCombo,
			score,
			accuracy,
			meanDelta:
				this.stats.hitCount > 0
					? this.stats.deltaSum / this.stats.hitCount
					: 0,
			noteCount: this.notes.length,
			holdCount: this.chart.holdCount,
		};
		this.callbacks.onHud({
			score,
			accuracy,
			combo: 0,
			maxCombo: this.stats.maxCombo,
			progress: 1,
			critical: this.stats.critical,
			perfect: this.stats.perfect,
			great: this.stats.great,
			good: this.stats.good,
			miss: this.stats.miss,
		});
		this.callbacks.onFinish(stats);
	}

	private spawnEmptyHit(lane: number): void {
		const x = this.boardX + lane * this.laneW + this.laneW / 2;
		const now = performance.now();
		if (now - this.lastParticleTime > 30) {
			const theme = getRhythmVisualTheme();
			this.particles.push({
				x,
				y: this.judgeY,
				vx: (Math.random() - 0.5) * 40,
				vy: 40 + Math.random() * 30,
				life: 0.22,
				maxLife: 0.22,
				color:
					theme.id === "default"
						? "#ffffff"
						: theme.lanes[lane].color,
				size: 2,
			});
			this.lastParticleTime = now;
		}
	}

	private spawnHitParticles(lane: number, quality: number): void {
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		const x = this.boardX + lane * this.laneW + this.laneW / 2;
		const count = quality >= 0.9 ? 12 : quality >= 0.7 ? 8 : 5;
		const color = getRhythmVisualTheme().lanes[lane].color;
		for (let i = 0; i < count; i += 1) {
			const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
			const speed = 90 + Math.random() * 180;
			this.particles.push({
				x,
				y: this.judgeY + (Math.random() - 0.5) * 12,
				vx: Math.cos(angle) * speed,
				vy: Math.sin(angle) * speed,
				life: 0.45 + Math.random() * 0.35,
				maxLife: 0.8,
				color,
				size: 2 + Math.random() * 3,
			});
		}
	}

	private spawnHoldParticles(lane: number): void {
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		const x = this.boardX + lane * this.laneW + this.laneW / 2;
		const theme = getRhythmVisualTheme();
		for (let i = 0; i < 8; i += 1) {
			this.particles.push({
				x,
				y: this.judgeY - Math.random() * 40,
				vx: (Math.random() - 0.5) * 90,
				vy: -40 - Math.random() * 100,
				life: 0.5,
				maxLife: 0.5,
				color: theme.lanes[lane].color,
				size: 2,
			});
		}
	}

	private draw(playTime: number, delta: number, countdown: boolean): void {
		const context = this.context2d;
		const theme = getRhythmVisualTheme();
		context.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
		context.clearRect(0, 0, this.width, this.height);

		this.drawBoard(playTime, theme);
		this.drawBeatLines(playTime, theme);
		this.drawLaneGlows(theme);
		this.drawJudgeBar(theme);
		this.drawNotes(playTime, theme);
		this.drawParticles(delta, theme);
		this.drawKeyLabels(theme);

		if (countdown) {
			// 倒计时期间保留画面，DOM 负责显示数字
		}
	}

	private getBeatPulse(playTime: number): number {
		const beatLength = Math.max(0.05, this.chart.beatLength ?? 60 / this.chart.bpm);
		const lastBeat = Math.floor(
			(playTime - this.chart.beatOffset) / beatLength,
		);
		const beatTime = this.chart.beatOffset + lastBeat * beatLength;
		const phase = clamp((playTime - beatTime) / beatLength, 0, 1);
		return Math.pow(1 - phase, 3);
	}

	private drawBoard(playTime: number, theme: RhythmVisualTheme): void {
		if (theme.id === "kivotos") {
			this.drawKivotosBoard(playTime, theme);
			return;
		}
		if (theme.id === "bauhaus") {
			this.drawBauhausBoard(playTime, theme);
			return;
		}

		const context = this.context2d;
		const boardHeight = this.height;
		const radius = Math.min(26, this.boardW * 0.06);

		const panel = context.createLinearGradient(
			this.boardX,
			0,
			this.boardX + this.boardW,
			boardHeight,
		);
		panel.addColorStop(0, "rgba(9, 20, 44, 0.55)");
		panel.addColorStop(0.55, "rgba(8, 18, 40, 0.42)");
		panel.addColorStop(1, "rgba(6, 14, 32, 0.6)");
		roundRect(context, this.boardX, 0, this.boardW, boardHeight, radius);
		context.fillStyle = panel;
		context.fill();

		context.strokeStyle = "rgba(160, 200, 255, 0.14)";
		context.lineWidth = 1;
		roundRect(
			context,
			this.boardX + 0.5,
			0.5,
			this.boardW - 1,
			boardHeight - 1,
			radius,
		);
		context.stroke();

		for (let lane = 0; lane < 4; lane += 1) {
			const x = this.boardX + lane * this.laneW;
			const active = this.laneSources[lane].size > 0;
			const flash = this.laneFlash[lane];
			const laneGradient = context.createLinearGradient(
				0,
				this.topPad,
				0,
				this.judgeY,
			);
			laneGradient.addColorStop(
				0,
				`rgba(140, 198, 255, ${active ? 0.1 : 0.015})`,
			);
			laneGradient.addColorStop(
				1,
				`rgba(${lane === 1 || lane === 3 ? "255, 158, 196" : "140, 198, 255"}, ${
					(active ? 0.16 : 0.03) + flash * 0.12
				})`,
			);
			context.fillStyle = laneGradient;
			context.fillRect(
				x + 1,
				this.topPad * 0.4,
				this.laneW - 2,
				this.judgeY - this.topPad * 0.4,
			);

			if (lane > 0) {
				context.strokeStyle = "rgba(180, 210, 255, 0.08)";
				context.beginPath();
				context.moveTo(x, 8);
				context.lineTo(x, this.judgeY + 64);
				context.stroke();
			}
		}

		const topFade = context.createLinearGradient(0, 0, 0, this.height * 0.22);
		topFade.addColorStop(0, "rgba(4, 10, 24, 0.55)");
		topFade.addColorStop(1, "rgba(4, 10, 24, 0)");
		context.fillStyle = topFade;
		context.fillRect(0, 0, this.width, this.height * 0.22);

		const pulse = this.getBeatPulse(playTime);
		if (pulse > 0.02) {
			const glow = context.createRadialGradient(
				this.boardX + this.boardW / 2,
				this.judgeY * 0.42,
				0,
				this.boardX + this.boardW / 2,
				this.judgeY * 0.42,
				this.boardW * 0.6,
			);
			glow.addColorStop(0, `rgba(120, 180, 255, ${0.12 * pulse})`);
			glow.addColorStop(1, "rgba(120, 180, 255, 0)");
			context.fillStyle = glow;
			context.fillRect(this.boardX, 0, this.boardW, this.judgeY);
		}
	}

	private drawKivotosBoard(playTime: number, theme: RhythmVisualTheme): void {
		const context = this.context2d;
		const boardHeight = this.height;
		const radius = 6;
		const pulse = this.getBeatPulse(playTime);

		const panel = context.createLinearGradient(
			this.boardX,
			0,
			this.boardX + this.boardW,
			boardHeight,
		);
		panel.addColorStop(0, "rgba(14, 40, 70, 0.94)");
		panel.addColorStop(0.55, "rgba(8, 27, 50, 0.9)");
		panel.addColorStop(1, "rgba(5, 18, 36, 0.96)");
		roundRect(context, this.boardX, 0, this.boardW, boardHeight, radius);
		context.fillStyle = panel;
		context.fill();

		context.save();
		roundRect(context, this.boardX, 0, this.boardW, boardHeight, radius);
		context.clip();

		// 斜切光带与半调网点：呼应 Kivotos 的平面 UI 语言
		context.fillStyle = colorWithAlpha(theme.accent, 0.055);
		context.beginPath();
		context.moveTo(this.boardX + this.boardW * 0.56, 0);
		context.lineTo(this.boardX + this.boardW * 0.78, 0);
		context.lineTo(this.boardX + this.boardW * 0.36, boardHeight);
		context.lineTo(this.boardX + this.boardW * 0.14, boardHeight);
		context.closePath();
		context.fill();

		context.fillStyle = colorWithAlpha(
			theme.accentAlt,
			0.07 + pulse * 0.08,
		);
		context.beginPath();
		context.moveTo(this.boardX, 0);
		context.lineTo(this.boardX + this.boardW * 0.1, 0);
		context.lineTo(this.boardX, boardHeight * 0.24);
		context.closePath();
		context.fill();

		context.fillStyle = colorWithAlpha(theme.accent, 0.13);
		for (let row = 0; row < 7; row += 1) {
			for (let col = 0; col < 4; col += 1) {
				const dx =
					this.boardX +
					this.boardW -
					20 -
					col * 10 -
					row * 4;
				const dy = 20 + row * 11;
				context.beginPath();
				context.arc(dx, dy, 1.35, 0, Math.PI * 2);
				context.fill();
			}
		}

		context.fillStyle = colorWithAlpha(theme.accent, 0.045);
		context.beginPath();
		context.moveTo(this.boardX, boardHeight);
		context.lineTo(this.boardX + this.boardW * 0.24, boardHeight);
		context.lineTo(this.boardX + this.boardW * 0.1, boardHeight * 0.78);
		context.lineTo(this.boardX, boardHeight * 0.78);
		context.closePath();
		context.fill();
		context.restore();

		for (let lane = 0; lane < 4; lane += 1) {
			const x = this.boardX + lane * this.laneW;
			const active = this.laneSources[lane].size > 0;
			const flash = this.laneFlash[lane];
			const laneColor = theme.lanes[lane].color;
			const laneGradient = context.createLinearGradient(
				0,
				this.topPad,
				0,
				this.judgeY,
			);
			laneGradient.addColorStop(
				0,
				colorWithAlpha(laneColor, active ? 0.1 : 0.018),
			);
			laneGradient.addColorStop(
				1,
				colorWithAlpha(
					laneColor,
					(active ? 0.17 : 0.035) + flash * 0.13,
				),
			);
			context.fillStyle = laneGradient;
			context.fillRect(
				x + 1,
				this.topPad * 0.35,
				this.laneW - 2,
				this.judgeY - this.topPad * 0.35 + 26,
			);

			if (lane > 0) {
				context.strokeStyle = colorWithAlpha(theme.accent, 0.16);
				context.lineWidth = 1;
				context.beginPath();
				context.moveTo(x, 6);
				context.lineTo(x, this.judgeY + 62);
				context.stroke();
			}
		}

		const topFade = context.createLinearGradient(0, 0, 0, this.height * 0.2);
		topFade.addColorStop(0, colorWithAlpha(theme.shadow, 0.5));
		topFade.addColorStop(1, colorWithAlpha(theme.shadow, 0));
		context.fillStyle = topFade;
		context.fillRect(0, 0, this.width, this.height * 0.2);

		if (pulse > 0.02) {
			const glow = context.createRadialGradient(
				this.boardX + this.boardW / 2,
				this.judgeY * 0.42,
				0,
				this.boardX + this.boardW / 2,
				this.judgeY * 0.42,
				this.boardW * 0.62,
			);
			glow.addColorStop(0, colorWithAlpha(theme.accent, 0.1 * pulse));
			glow.addColorStop(1, colorWithAlpha(theme.accent, 0));
			context.fillStyle = glow;
			context.fillRect(this.boardX, 0, this.boardW, this.judgeY);
		}

		context.strokeStyle = colorWithAlpha(theme.accent, 0.46);
		context.lineWidth = 1.5;
		roundRect(
			context,
			this.boardX + 0.75,
			0.75,
			this.boardW - 1.5,
			boardHeight - 1.5,
			radius,
		);
		context.stroke();
	}

	private drawBauhausBoard(playTime: number, theme: RhythmVisualTheme): void {
		const context = this.context2d;
		const boardHeight = this.height - 6;
		const pulse = this.getBeatPulse(playTime);

		// 硬投影 + 平涂纸面
		context.fillStyle = theme.shadow;
		context.fillRect(this.boardX + 6, 6, this.boardW, boardHeight);
		context.fillStyle = theme.card;
		context.fillRect(this.boardX, 0, this.boardW, boardHeight);

		context.save();
		context.beginPath();
		context.rect(this.boardX, 0, this.boardW, boardHeight);
		context.clip();

		context.fillStyle = colorWithAlpha(
			theme.accentAlt,
			0.08 + pulse * 0.06,
		);
		context.beginPath();
		context.arc(
			this.boardX + this.boardW * 0.84,
			boardHeight * 0.74,
			this.boardW * 0.34,
			0,
			Math.PI * 2,
		);
		context.fill();

		context.fillStyle = colorWithAlpha(theme.accent, 0.075 + pulse * 0.05);
		context.beginPath();
		context.moveTo(this.boardX, 0);
		context.lineTo(this.boardX + this.boardW * 0.56, 0);
		context.lineTo(this.boardX, boardHeight * 0.32);
		context.closePath();
		context.fill();
		context.restore();

		for (let lane = 0; lane < 4; lane += 1) {
			const x = this.boardX + lane * this.laneW;
			const active = this.laneSources[lane].size > 0;
			const flash = this.laneFlash[lane];
			const laneColor = theme.lanes[lane].color;

			if (lane % 2 === 1) {
				context.fillStyle = colorWithAlpha(theme.ink, 0.035);
				context.fillRect(x + 1, 0, this.laneW - 2, boardHeight);
			}

			if (active || flash > 0.01) {
				context.fillStyle = colorWithAlpha(
					laneColor,
					(active ? 0.1 : 0.02) + flash * 0.12,
				);
				context.fillRect(
					x + 1,
					this.topPad * 0.35,
					this.laneW - 2,
					this.judgeY - this.topPad * 0.35 + 30,
				);
			}

			if (lane > 0) {
				context.strokeStyle = colorWithAlpha(theme.ink, 0.3);
				context.lineWidth = 1.4;
				context.beginPath();
				context.moveTo(x, 0);
				context.lineTo(x, boardHeight);
				context.stroke();
			}
		}

		// 左侧三原色装订边
		const spineColors = [
			theme.lanes[0].color,
			theme.lanes[2].color,
			theme.lanes[1].color,
		];
		context.save();
		context.beginPath();
		context.rect(this.boardX, 0, this.boardW, boardHeight);
		context.clip();
		let spineY = 0;
		let spineIndex = 0;
		while (spineY < boardHeight) {
			context.fillStyle = spineColors[spineIndex % spineColors.length];
			context.fillRect(
				this.boardX,
				spineY,
				5,
				Math.min(24, boardHeight - spineY),
			);
			spineY += 28;
			spineIndex += 1;
		}
		context.restore();

		context.strokeStyle = theme.ink;
		context.lineWidth = 3;
		context.strokeRect(
			this.boardX + 1.5,
			1.5,
			this.boardW - 3,
			boardHeight - 3,
		);
	}

	private drawBeatLines(
		playTime: number,
		theme: RhythmVisualTheme,
	): void {
		const context = this.context2d;
		const beatLength = Math.max(0.05, this.chart.beatLength ?? 60 / this.chart.bpm);
		const visibleSeconds = (this.judgeY - this.topPad) / this.pxPerSecond;
		const from = Math.floor(
			(playTime - this.chart.beatOffset) / beatLength,
		) - 1;
		const to = Math.ceil(
			(playTime + visibleSeconds - this.chart.beatOffset) / beatLength,
		) + 1;
		for (let beat = from; beat <= to; beat += 1) {
			const time = this.chart.beatOffset + beat * beatLength;
			const y = this.judgeY - (time - playTime) * this.pxPerSecond;
			if (y < 0 || y > this.judgeY + 4) continue;
			const major = beat % 4 === 0;

			if (theme.id === "kivotos") {
				context.strokeStyle = major
					? colorWithAlpha(theme.accent, 0.3)
					: colorWithAlpha(theme.accent, 0.1);
				context.lineWidth = major ? 1.2 : 1;
				context.beginPath();
				context.moveTo(this.boardX + 8, y);
				context.lineTo(this.boardX + this.boardW - 8, y);
				context.stroke();
				if (major) {
					context.fillStyle = colorWithAlpha(theme.accentAlt, 0.85);
					context.fillRect(this.boardX + 10, y - 1, 9, 2);
					context.fillRect(
						this.boardX + this.boardW - 19,
						y - 1,
						9,
						2,
					);
				}
				continue;
			}

			if (theme.id === "bauhaus") {
				context.strokeStyle = major
					? colorWithAlpha(theme.ink, 0.3)
					: colorWithAlpha(theme.ink, 0.11);
				context.lineWidth = major ? 2.2 : 1;
				context.beginPath();
				context.moveTo(this.boardX + 6, y);
				context.lineTo(this.boardX + this.boardW - 6, y);
				context.stroke();
				if (major) {
					context.fillStyle = theme.accent;
					context.fillRect(this.boardX + 11, y - 3, 6, 6);
					context.fillRect(
						this.boardX + this.boardW - 17,
						y - 3,
						6,
						6,
					);
				}
				continue;
			}

			context.strokeStyle = major
				? "rgba(160, 200, 255, 0.14)"
				: "rgba(160, 200, 255, 0.055)";
			context.lineWidth = major ? 1.2 : 1;
			context.beginPath();
			context.moveTo(this.boardX + 6, y);
			context.lineTo(this.boardX + this.boardW - 6, y);
			context.stroke();
		}
	}

	private drawLaneGlows(theme: RhythmVisualTheme): void {
		const context = this.context2d;
		for (let lane = 0; lane < 4; lane += 1) {
			const flash = this.laneFlash[lane];
			if (flash <= 0.01) continue;
			const x = this.boardX + lane * this.laneW;
			const laneColor = theme.lanes[lane].color;

			if (theme.id === "kivotos") {
				const gradient = context.createLinearGradient(
					0,
					this.judgeY - 140,
					0,
					this.judgeY + 28,
				);
				gradient.addColorStop(0, colorWithAlpha(laneColor, 0));
				gradient.addColorStop(1, colorWithAlpha(laneColor, flash * 0.42));
				context.fillStyle = gradient;
				context.fillRect(
					x + 2,
					this.judgeY - 140,
					this.laneW - 4,
					168,
				);
				continue;
			}

			if (theme.id === "bauhaus") {
				context.fillStyle = colorWithAlpha(laneColor, flash * 0.2);
				context.fillRect(
					x + 2,
					this.judgeY - 122,
					this.laneW - 4,
					146,
				);
				context.fillStyle = colorWithAlpha(laneColor, flash * 0.34);
				context.fillRect(
					x + 2,
					this.judgeY - 34,
					this.laneW - 4,
					34,
				);
				continue;
			}

			const gradient = context.createLinearGradient(
				0,
				this.judgeY - 120,
				0,
				this.judgeY + 24,
			);
			gradient.addColorStop(0, `${laneColor}00`);
			gradient.addColorStop(
				1,
				`${laneColor}${Math.round(flash * 70)
					.toString(16)
					.padStart(2, "0")}`,
			);
			context.fillStyle = gradient;
			context.fillRect(
				x + 1,
				this.judgeY - 120,
				this.laneW - 2,
				150,
			);
		}
	}

	private drawJudgeBar(theme: RhythmVisualTheme): void {
		const context = this.context2d;

		if (theme.id === "kivotos") {
			const barHeight = 34;
			for (let lane = 0; lane < 4; lane += 1) {
				const laneColor = theme.lanes[lane].color;
				const centerX =
					this.boardX + lane * this.laneW + this.laneW / 2;
				const active = this.laneSources[lane].size > 0;
				const flash = this.laneFlash[lane];
				const width = this.laneW * 0.72;
				context.save();
				context.translate(centerX, this.judgeY);
				context.transform(1, 0, -0.18, 1, 0, 0);
				roundRect(
					context,
					-width / 2,
					-barHeight / 2,
					width,
					barHeight,
					5,
				);
				context.fillStyle = active
					? colorWithAlpha(laneColor, 0.94)
					: "rgba(7, 22, 42, 0.84)";
				if (active) {
					context.shadowColor = laneColor;
					context.shadowBlur = 16 + flash * 12;
				}
				context.fill();
				context.shadowBlur = 0;
				context.strokeStyle = active
					? "rgba(255, 255, 255, 0.92)"
					: colorWithAlpha(laneColor, 0.72);
				context.lineWidth = active ? 1.8 : 1.2;
				context.stroke();
				context.strokeStyle = active
					? "rgba(255, 255, 255, 0.38)"
					: colorWithAlpha(laneColor, 0.22);
				context.lineWidth = 1;
				context.beginPath();
				context.moveTo(-width / 2 + 7, -barHeight / 2 + 5);
				context.lineTo(width / 2 - 7, -barHeight / 2 + 5);
				context.stroke();
				context.restore();
			}

			context.strokeStyle = colorWithAlpha(theme.ink, 0.72);
			context.lineWidth = 1.5;
			context.shadowColor = theme.accent;
			context.shadowBlur = 14;
			context.beginPath();
			context.moveTo(this.boardX + 10, this.judgeY);
			context.lineTo(this.boardX + this.boardW - 10, this.judgeY);
			context.stroke();
			context.shadowBlur = 0;

			context.fillStyle = theme.accentAlt;
			context.save();
			context.translate(this.boardX + this.boardW / 2, this.judgeY);
			context.rotate(Math.PI / 4);
			context.fillRect(-2.6, -2.6, 5.2, 5.2);
			context.restore();
			return;
		}

		if (theme.id === "bauhaus") {
			const barHeight = 30;
			for (let lane = 0; lane < 4; lane += 1) {
				const laneColor = theme.lanes[lane].color;
				const centerX =
					this.boardX + lane * this.laneW + this.laneW / 2;
				const active = this.laneSources[lane].size > 0;
				const width = this.laneW * 0.7;
				const left = centerX - width / 2;
				const top = this.judgeY - barHeight / 2;
				context.fillStyle = theme.shadow;
				context.fillRect(left + 3, top + 3, width, barHeight);
				context.fillStyle = active ? laneColor : theme.card;
				context.fillRect(left, top, width, barHeight);
				if (active) {
					context.fillStyle = colorWithAlpha(
						theme.lanes[lane].on,
						0.55,
					);
					context.fillRect(left + 7, top + 5, width - 14, 2);
				}
				context.strokeStyle = theme.ink;
				context.lineWidth = 2.2;
				context.strokeRect(
					left + 1.1,
					top + 1.1,
					width - 2.2,
					barHeight - 2.2,
				);
			}

			context.strokeStyle = theme.ink;
			context.lineWidth = 2.5;
			context.beginPath();
			context.moveTo(this.boardX + 6, this.judgeY);
			context.lineTo(this.boardX + this.boardW - 6, this.judgeY);
			context.stroke();
			return;
		}

		const barHeight = 34;
		for (let lane = 0; lane < 4; lane += 1) {
			const laneColor = theme.lanes[lane].color;
			const x = this.boardX + lane * this.laneW;
			const width = this.laneW * 0.72;
			const left = x + (this.laneW - width) / 2;
			const active = this.laneSources[lane].size > 0;
			const flash = this.laneFlash[lane];
			roundRect(
				context,
				left,
				this.judgeY - barHeight / 2,
				width,
				barHeight,
				10,
			);
			context.fillStyle = active
				? `${laneColor}44`
				: "rgba(8, 18, 38, 0.58)";
			context.fill();
			context.strokeStyle = active ? laneColor : `${laneColor}88`;
			context.lineWidth = active ? 2 : 1.2;
			context.shadowColor = laneColor;
			context.shadowBlur = active ? 18 + flash * 12 : 6;
			context.stroke();
			context.shadowBlur = 0;
		}

		context.strokeStyle = "rgba(235, 246, 255, 0.48)";
		context.lineWidth = 1.5;
		context.shadowColor = "rgba(120, 180, 255, 0.9)";
		context.shadowBlur = 16;
		context.beginPath();
		context.moveTo(this.boardX + 8, this.judgeY);
		context.lineTo(this.boardX + this.boardW - 8, this.judgeY);
		context.stroke();
		context.shadowBlur = 0;
	}

	private drawKeyLabels(theme: RhythmVisualTheme): void {
		const context = this.context2d;
		context.textAlign = "center";
		context.textBaseline = "middle";

		if (theme.id === "kivotos") {
			context.font = `700 ${Math.min(15, this.laneW * 0.2)}px "Aigo Outfit", "Zen Maru Gothic", "PingFang SC", sans-serif`;
			for (let lane = 0; lane < 4; lane += 1) {
				const x = this.boardX + lane * this.laneW + this.laneW / 2;
				const active = this.laneSources[lane].size > 0;
				context.fillStyle = active
					? theme.lanes[lane].on
					: colorWithAlpha(theme.ink, 0.62);
				context.fillText(LANE_LABELS[lane], x, this.judgeY + 1);
			}
			return;
		}

		if (theme.id === "bauhaus") {
			context.font = `800 ${Math.min(17, this.laneW * 0.22)}px "Aigo Barlow Condensed", "Aigo Jost", "PingFang SC", sans-serif`;
			for (let lane = 0; lane < 4; lane += 1) {
				const x = this.boardX + lane * this.laneW + this.laneW / 2;
				const active = this.laneSources[lane].size > 0;
				context.fillStyle = active
					? theme.lanes[lane].on
					: colorWithAlpha(theme.ink, 0.72);
				context.fillText(LANE_LABELS[lane], x, this.judgeY + 1);
			}
			return;
		}

		context.font = `600 ${Math.min(15, this.laneW * 0.2)}px "Zen Maru Gothic", "PingFang SC", sans-serif`;
		for (let lane = 0; lane < 4; lane += 1) {
			const x = this.boardX + lane * this.laneW + this.laneW / 2;
			context.fillStyle =
				this.laneSources[lane].size > 0
					? "#ffffff"
					: "rgba(226, 240, 255, 0.55)";
			context.fillText(LANE_LABELS[lane], x, this.judgeY + 1);
		}
	}

	private drawHoldBody(
		x: number,
		width: number,
		top: number,
		bottom: number,
		color: string,
		theme: RhythmVisualTheme,
	): void {
		if (bottom <= top) return;
		const context = this.context2d;

		if (theme.id === "kivotos") {
			const centerX = x + width / 2;
			const centerY = (top + bottom) / 2;
			const half = (bottom - top) / 2;
			context.save();
			context.translate(centerX, centerY);
			context.transform(1, 0, -0.1, 1, 0, 0);
			const gradient = context.createLinearGradient(0, -half, 0, half);
			gradient.addColorStop(0, colorWithAlpha(color, 0.18));
			gradient.addColorStop(0.55, colorWithAlpha(color, 0.58));
			gradient.addColorStop(1, colorWithAlpha(color, 0.88));
			roundRect(context, -width / 2, -half, width, half * 2, 4);
			context.fillStyle = gradient;
			context.fill();
			context.strokeStyle = colorWithAlpha(color, 0.85);
			context.lineWidth = 1;
			context.stroke();

			context.save();
			roundRect(context, -width / 2, -half, width, half * 2, 4);
			context.clip();
			context.strokeStyle = "rgba(255, 255, 255, 0.13)";
			context.lineWidth = 2;
			for (
				let stripeY = -half - width;
				stripeY < half + width;
				stripeY += 16
			) {
				context.beginPath();
				context.moveTo(-width / 2 - 8, stripeY);
				context.lineTo(width / 2 + 8, stripeY - 12);
				context.stroke();
			}
			context.restore();
			context.restore();
			return;
		}

		if (theme.id === "bauhaus") {
			const height = bottom - top;
			context.fillStyle = color;
			context.fillRect(x, top, width, height);
			context.save();
			context.beginPath();
			context.rect(x, top, width, height);
			context.clip();
			context.strokeStyle = colorWithAlpha(theme.ink, 0.42);
			context.lineWidth = 1.2;
			for (
				let offset = -width;
				offset < height + width;
				offset += 11
			) {
				context.beginPath();
				context.moveTo(x, top + offset);
				context.lineTo(x + width, top + offset - width * 0.6);
				context.stroke();
			}
			context.restore();
			context.strokeStyle = theme.ink;
			context.lineWidth = 2;
			context.strokeRect(
				x + 1,
				top + 1,
				Math.max(0.5, width - 2),
				Math.max(0.5, height - 2),
			);
			return;
		}

		const gradient = context.createLinearGradient(0, top, 0, bottom);
		gradient.addColorStop(0, `${color}55`);
		gradient.addColorStop(0.6, `${color}99`);
		gradient.addColorStop(1, `${color}e6`);
		roundRect(context, x, top, width, bottom - top, width * 0.42);
		context.fillStyle = gradient;
		context.fill();
		context.strokeStyle = `${color}aa`;
		context.lineWidth = 1;
		context.stroke();

		context.strokeStyle = "rgba(255, 255, 255, 0.24)";
		context.beginPath();
		context.moveTo(x + width * 0.5, top + 5);
		context.lineTo(x + width * 0.5, bottom - 5);
		context.stroke();
	}

	private drawTailCap(
		x: number,
		width: number,
		y: number,
		color: string,
		theme: RhythmVisualTheme,
	): void {
		if (y < -12 || y > this.height + 12) return;
		const context = this.context2d;

		if (theme.id === "kivotos") {
			context.save();
			context.translate(x + width / 2, y);
			context.transform(1, 0, -0.16, 1, 0, 0);
			roundRect(context, -width / 2, -3.5, width, 7, 3.5);
			context.fillStyle = colorWithAlpha(color, 0.85);
			context.fill();
			context.strokeStyle = "rgba(255, 255, 255, 0.72)";
			context.lineWidth = 1;
			context.stroke();
			context.restore();
			return;
		}

		if (theme.id === "bauhaus") {
			const height = 8;
			context.fillStyle = theme.shadow;
			context.fillRect(x + 2, y - height / 2 + 2, width, height);
			context.fillStyle = color;
			context.fillRect(x, y - height / 2, width, height);
			context.strokeStyle = theme.ink;
			context.lineWidth = 2;
			context.strokeRect(
				x + 1,
				y - height / 2 + 1,
				width - 2,
				height - 2,
			);
			return;
		}

		roundRect(context, x, y - 3.5, width, 7, 3.5);
		context.fillStyle = `${color}cc`;
		context.fill();
		context.strokeStyle = "rgba(255, 255, 255, 0.42)";
		context.stroke();
	}

	private drawNoteHead(
		x: number,
		y: number,
		width: number,
		height: number,
		color: string,
		deep: string,
		glow: boolean,
		muted: boolean,
		theme: RhythmVisualTheme,
		onColor: string,
	): void {
		const context = this.context2d;

		if (theme.id === "kivotos") {
			context.save();
			context.translate(x + width / 2, y);
			context.transform(1, 0, -0.16, 1, 0, 0);
			const halfW = width / 2;
			const halfH = height / 2;
			const gradient = context.createLinearGradient(
				0,
				-halfH,
				0,
				halfH,
			);
			gradient.addColorStop(0, muted ? "#c7d2dd" : "#ffffff");
			gradient.addColorStop(0.32, color);
			gradient.addColorStop(1, deep);
			roundRect(
				context,
				-halfW,
				-halfH,
				width,
				height,
				Math.min(5, height * 0.28),
			);
			context.fillStyle = gradient;
			if (glow && !muted) {
				context.shadowColor = color;
				context.shadowBlur = 20;
			}
			context.fill();
			context.shadowBlur = 0;
			context.strokeStyle = muted
				? "rgba(234, 246, 255, 0.2)"
				: "rgba(255, 255, 255, 0.8)";
			context.lineWidth = 1.2;
			context.stroke();
			if (!muted) {
				context.strokeStyle = "rgba(255, 255, 255, 0.55)";
				context.lineWidth = 1;
				context.beginPath();
				context.moveTo(-halfW + 5, -halfH + 3.6);
				context.lineTo(halfW - 5, -halfH + 3.6);
				context.stroke();
			}
			context.restore();
			return;
		}

		if (theme.id === "bauhaus") {
			const left = x;
			const top = y - height / 2;
			context.fillStyle = theme.shadow;
			context.fillRect(left + 3, top + 3, width, height);
			context.fillStyle = color;
			context.fillRect(left, top, width, height);
			if (!muted) {
				context.save();
				context.globalAlpha *= 0.85;
				context.fillStyle = onColor;
				context.fillRect(
					left + width * 0.16,
					top + height * 0.22,
					width * 0.68,
					Math.max(2, height * 0.12),
				);
				context.restore();
			}
			context.strokeStyle = theme.ink;
			context.lineWidth = 2.2;
			context.strokeRect(
				left + 1.1,
				top + 1.1,
				width - 2.2,
				height - 2.2,
			);
			return;
		}

		const gradient = context.createLinearGradient(
			0,
			y - height / 2,
			0,
			y + height / 2,
		);
		gradient.addColorStop(0, muted ? "#e4e9f0" : "#ffffff");
		gradient.addColorStop(0.32, color);
		gradient.addColorStop(1, deep);
		roundRect(context, x, y - height / 2, width, height, height * 0.42);
		context.fillStyle = gradient;
		if (glow && !muted) {
			context.shadowColor = color;
			context.shadowBlur = 22;
		}
		context.fill();
		context.shadowBlur = 0;
		context.strokeStyle = muted
			? "rgba(255, 255, 255, 0.25)"
			: "rgba(255, 255, 255, 0.65)";
		context.lineWidth = 1;
		context.stroke();
	}

	private drawNotes(
		playTime: number,
		theme: RhythmVisualTheme,
	): void {
		const context = this.context2d;
		const noteHeight = Math.min(24, Math.max(14, this.laneW * 0.24));
		const noteWidth = this.laneW * 0.64;
		const horizon =
			playTime + (this.judgeY - this.topPad) / this.pxPerSecond + 0.6;

		context.save();
		context.beginPath();
		context.rect(this.boardX, 0, this.boardW, this.height);
		context.clip();

		for (let index = 0; index < this.notes.length; index += 1) {
			const note = this.notes[index];
			if (note.time > horizon) break;
			const state = this.runtime[note.id];
			if (state.finished) continue;

			const endTime = note.endTime;
			const headY =
				this.judgeY - (note.time - playTime) * this.pxPerSecond;
			const tailY =
				endTime !== undefined
					? this.judgeY - (endTime - playTime) * this.pxPerSecond
					: headY;
			const x =
				this.boardX +
				note.lane * this.laneW +
				(this.laneW - noteWidth) / 2;
			const laneColor = theme.lanes[note.lane].color;
			const laneDeep = theme.lanes[note.lane].deep;
			const laneOn = theme.lanes[note.lane].on;

			const fade = state.missed
				? clamp(1 - (playTime - state.missedAt) / 0.8, 0, 1)
				: 1;
			if (fade <= 0) continue;
			const muted = state.missed;
			const color = muted ? theme.muted : laneColor;
			const deep = muted ? theme.mutedDeep : laneDeep;
			context.globalAlpha = muted ? fade * 0.72 : 1;

			if (endTime !== undefined) {
				// 已命中头部的长条：头部停在判定线，拖尾继续缩小。
				if (state.anchored) {
					const interrupted = state.interrupted || !state.holding;
					const holdColor = interrupted ? theme.muted : laneColor;
					const bodyTop = Math.max(this.topPad * 0.4, tailY);
					this.drawHoldBody(
						x + noteWidth * 0.16,
						noteWidth * 0.68,
						bodyTop,
						this.judgeY,
						holdColor,
						theme,
					);
					this.drawTailCap(
						x + noteWidth * 0.2,
						noteWidth * 0.6,
						tailY,
						holdColor,
						theme,
					);
					this.drawNoteHead(
						x,
						this.judgeY,
						noteWidth,
						noteHeight,
						holdColor,
						interrupted ? theme.mutedDeep : laneDeep,
						!interrupted,
						interrupted,
						theme,
						laneOn,
					);
					context.globalAlpha = 1;
					continue;
				}

				// 曾经按住、但最终没有按回来的长条：灰掉并继续下落。
				if (state.missed && state.failedAt > 0) {
					const fall =
						(playTime - state.failedAt) *
						this.pxPerSecond *
						0.45;
					const drawHeadY = this.judgeY + fall;
					if (drawHeadY > this.height + 120) {
						context.globalAlpha = 1;
						continue;
					}
					const bodyTop = drawHeadY - state.failedHeight;
					this.drawHoldBody(
						x + noteWidth * 0.16,
						noteWidth * 0.68,
						Math.max(this.topPad * 0.4, bodyTop),
						drawHeadY,
						color,
						theme,
					);
					this.drawTailCap(
						x + noteWidth * 0.2,
						noteWidth * 0.6,
						Math.max(this.topPad * 0.4, bodyTop),
						color,
						theme,
					);
					this.drawNoteHead(
						x,
						drawHeadY,
						noteWidth,
						noteHeight,
						color,
						deep,
						false,
						true,
						theme,
						laneOn,
					);
					context.globalAlpha = 1;
					continue;
				}

				// 还没被命中（或从头漏掉）的长条按时间正常下落。
				if (!state.missed && headY > this.height + 40) {
					context.globalAlpha = 1;
					continue;
				}
				if (headY > this.height + 120) {
					context.globalAlpha = 1;
					continue;
				}
				if (headY < -60 && tailY < -60) {
					context.globalAlpha = 1;
					continue;
				}
				const bodyTop = Math.max(this.topPad * 0.4, tailY);
				const bodyBottom = Math.min(
					this.height + 20,
					headY + noteHeight * 0.4,
				);
				this.drawHoldBody(
					x + noteWidth * 0.16,
					noteWidth * 0.68,
					bodyTop,
					bodyBottom,
					color,
					theme,
				);
				this.drawTailCap(
					x + noteWidth * 0.2,
					noteWidth * 0.6,
					tailY,
					color,
					theme,
				);
				if (
					headY >= -noteHeight &&
					headY <= this.height + noteHeight
				) {
					this.drawNoteHead(
						x,
						headY,
						noteWidth,
						noteHeight,
						color,
						deep,
						false,
						muted,
						theme,
						laneOn,
					);
				}
				context.globalAlpha = 1;
				continue;
			}

			// 普通 tap
			if (headY > this.height + 100) {
				context.globalAlpha = 1;
				continue;
			}
			if (headY < -noteHeight) {
				context.globalAlpha = 1;
				continue;
			}
			this.drawNoteHead(
				x,
				headY,
				noteWidth,
				noteHeight,
				color,
				deep,
				!muted,
				muted,
				theme,
				laneOn,
			);
			context.globalAlpha = 1;
		}

		context.restore();
	}

	private drawParticles(
		delta: number,
		theme: RhythmVisualTheme,
	): void {
		const context = this.context2d;
		const next: Particle[] = [];
		for (const particle of this.particles) {
			particle.life -= delta;
			if (particle.life <= 0) continue;
			particle.x += particle.vx * delta;
			particle.y += particle.vy * delta;
			particle.vy += 260 * delta;
			const alpha = clamp(particle.life / particle.maxLife, 0, 1);
			context.fillStyle = particle.color;
			context.globalAlpha = alpha;

			if (theme.id === "kivotos") {
				const size = particle.size * alpha * 1.15;
				context.beginPath();
				context.moveTo(particle.x, particle.y - size);
				context.lineTo(particle.x + size, particle.y);
				context.lineTo(particle.x, particle.y + size);
				context.lineTo(particle.x - size, particle.y);
				context.closePath();
				context.fill();
			} else if (theme.id === "bauhaus") {
				const size = particle.size * alpha * 1.6;
				context.fillRect(
					particle.x - size / 2,
					particle.y - size / 2,
					size,
					size,
				);
			} else {
				context.beginPath();
				context.arc(
					particle.x,
					particle.y,
					particle.size * alpha,
					0,
					Math.PI * 2,
				);
				context.fill();
			}
			next.push(particle);
		}
		context.globalAlpha = 1;
		if (next.length > 240) next.splice(0, next.length - 240);
		this.particles = next;

		for (let lane = 0; lane < 4; lane += 1) {
			this.laneFlash[lane] = Math.max(
				0,
				this.laneFlash[lane] - delta * 5.5,
			);
		}
	}
}


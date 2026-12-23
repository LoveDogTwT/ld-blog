/**
 * AIGO BEAT ! —— 页面编排
 *
 * 负责文件导入、分析进度、难度重生成、设置持久化、延迟校准与结算 UI。
 * 音频与谱面从不写入 localStorage / IndexedDB，离开页面即释放。
 */

import "../styles/rhythm.css";
import { analyzeAudioBuffer } from "./rhythm/analysis";
import { buildChart } from "./rhythm/chart";
import { CalibrationSession } from "./rhythm/calibration";
import { RhythmEngine } from "./rhythm/engine";
import {
	DEFAULT_SETTINGS,
	DIFFICULTY_LABELS,
	type AudioAnalysis,
	type Chart,
	type Difficulty,
	type HudState,
	type JudgeEvent,
	type JudgementStats,
	type StoredSettings,
} from "./rhythm/types";

const STORAGE_KEY = "aigo-beat-settings-v1";
const MAX_FILE_BYTES = 120 * 1024 * 1024;
const MAX_DURATION_SECONDS = 600;

type ScreenState =
	| "idle"
	| "analyzing"
	| "ready"
	| "playing"
	| "paused"
	| "result";

const STATUS_TEXT: Record<ScreenState, string> = {
	idle: "等待音频",
	analyzing: "正在分析",
	ready: "已就绪",
	playing: "演奏中",
	paused: "已暂停",
	result: "演奏完成",
};

function clamp(value: number, min: number, max: number): number {
	return value < min ? min : value > max ? max : value;
}

function formatTime(seconds: number): string {
	const safe = Math.max(0, Math.floor(seconds));
	const minutes = Math.floor(safe / 60);
	const remainder = safe % 60;
	return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function formatOffset(milliseconds: number): string {
	const rounded = Math.round(milliseconds);
	return `${rounded > 0 ? "+" : ""}${rounded} ms`;
}

function formatScore(value: number): string {
	return String(Math.max(0, Math.round(value))).padStart(7, "0");
}

function rankFor(accuracy: number): "S" | "A" | "B" | "C" | "D" {
	if (accuracy >= 99) return "S";
	if (accuracy >= 95) return "A";
	if (accuracy >= 88) return "B";
	if (accuracy >= 75) return "C";
	return "D";
}

function isAudioFile(file: File): boolean {
	const name = file.name.toLowerCase();
	return (
		file.type.startsWith("audio/") ||
		/\.(mp3|wav|wave|ogg|oga|flac|m4a|aac|opus|weba|webm)$/.test(name)
	);
}

function loadSettings(): StoredSettings {
	const fallback: StoredSettings = { ...DEFAULT_SETTINGS };
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return fallback;
		const parsed = JSON.parse(raw) as Partial<StoredSettings>;
		const rawDifficulty = parsed.difficulty as string | undefined;
		const difficulty: Difficulty =
			rawDifficulty === "easy"
				? "basic"
				: rawDifficulty === "basic" ||
					  rawDifficulty === "normal" ||
					  rawDifficulty === "hard" ||
					  rawDifficulty === "master"
					? rawDifficulty
					: fallback.difficulty;
		return {
			offsetMs: Number.isFinite(parsed.offsetMs)
				? clamp(Number(parsed.offsetMs), -250, 250)
				: fallback.offsetMs,
			speed: Number.isFinite(parsed.speed)
				? clamp(Number(parsed.speed), 1.5, 10)
				: fallback.speed,
			volume: Number.isFinite(parsed.volume)
				? clamp(Number(parsed.volume), 0, 100)
				: fallback.volume,
			difficulty,
		};
	} catch {
		return fallback;
	}
}

export interface MountedRhythmGame {
	destroy: () => void;
}

export function mountRhythmGame(root: HTMLElement): MountedRhythmGame {
	const controller = new AbortController();
	const signal = controller.signal;

	/* 一次性收集 data-role，避免反复查询 DOM。 */
	const registry = new Map<string, HTMLElement>();
	for (const node of root.querySelectorAll<HTMLElement>("[data-role]")) {
		const role = node.dataset.role;
		if (role) registry.set(role, node);
	}
	const pick = <T extends HTMLElement>(role: string): T => {
		const node = registry.get(role);
		if (!node) {
			throw new Error("AIGO BEAT 页面元素不完整");
		}
		return node as T;
	};

	/* ── DOM ── */
	const stage = pick("stage");
	const canvas = pick<HTMLCanvasElement>("canvas");
	const status = pick("status");
	const hud = pick("hud");
	const score = pick("score");
	const accuracy = pick("accuracy");
	const progress = pick("progress");
	const combo = pick("combo");
	const comboValue = pick("combo-value");
	const judgement = pick("judgement");
	const judgementText = pick("judgement-text");
	const judgementOffset = pick("judgement-offset");
	const countdown = pick("countdown");

	const idleOverlay = pick("idle-overlay");
	const dropView = pick("drop-view");
	const readyView = pick("ready-view");
	const analyzingOverlay = pick("analyzing");
	const pauseOverlay = pick("pause-overlay");
	const resultOverlay = pick("result-overlay");

	const pickButton = pick<HTMLButtonElement>("pick");
	const startButton = pick<HTMLButtonElement>("start");
	const deckPick = pick<HTMLButtonElement>("deck-pick");
	const songCard = pick<HTMLButtonElement>("song-card");
	const fileInput = pick<HTMLInputElement>("file-input");

	const songName = pick("song-name");
	const songMeta = pick("song-meta");
	const analysisNote = pick("analysis-note");
	const chartDuration = pick("chart-duration");
	const chartBpm = pick("chart-bpm");
	const chartNotes = pick("chart-notes");
	const chartHolds = pick("chart-holds");
	const chartNps = pick("chart-nps");
	const chartRating = pick("chart-rating");

	const readyName = pick("ready-name");
	const readyMeta = pick("ready-meta");
	const readyDuration = pick("ready-duration");
	const readyBpm = pick("ready-bpm");
	const readyNotes = pick("ready-notes");
	const readyDiff = pick("ready-diff");
	const readyRating = pick("ready-rating");

	const offsetInput = pick<HTMLInputElement>("offset");
	const offsetValue = pick<HTMLOutputElement>("offset-value");
	const speedInput = pick<HTMLInputElement>("speed");
	const speedValue = pick<HTMLOutputElement>("speed-value");
	const volumeInput = pick<HTMLInputElement>("volume");
	const volumeValue = pick<HTMLOutputElement>("volume-value");
	const calibrateButton = pick<HTMLButtonElement>("calibrate");

	const pauseButton = pick<HTMLButtonElement>("pause");
	const resumeButton = pick<HTMLButtonElement>("resume");
	const restartButton = pick<HTMLButtonElement>("restart");
	const quitButton = pick<HTMLButtonElement>("quit");
	const retryButton = pick<HTMLButtonElement>("retry");
	const backButton = pick<HTMLButtonElement>("back");
	const changeButton = pick<HTMLButtonElement>("change");
	const applyOffsetButton = pick<HTMLButtonElement>("apply-offset");
	const syncTip = pick("sync-tip");
	const syncTipText = pick("sync-tip-text");

	const analyzingLabel = pick("analyzing-label");
	const analyzingBar = pick("analyzing-bar");
	const analyzingPct = pick("analyzing-pct");

	const resultSong = pick("result-song");
	const resultRank = pick("result-rank");
	const resultScore = pick("result-score");
	const resultAcc = pick("result-acc");
	const resultCombo = pick("result-combo");
	const resultCritical = pick("result-critical");
	const resultPerfect = pick("result-perfect");
	const resultGreat = pick("result-great");
	const resultGood = pick("result-good");
	const resultMiss = pick("result-miss");
	const resultDelta = pick("result-delta");
	const resultRating = pick("result-rating");
	const toast = pick("toast");

	const calibrateModal = pick("calibrate-modal");
	const calibrateClose = pick<HTMLButtonElement>("calibrate-close");
	const calibrateCancel = pick<HTMLButtonElement>("calibrate-cancel");
	const calibrateApply = pick<HTMLButtonElement>("calibrate-apply");
	const tapButton = pick<HTMLButtonElement>("tap");
	const tapCount = pick("tap-count");
	const tapOffset = pick("tap-offset");
	const metronomePulse = pick("metronome-pulse");
	const metronomeStatus = pick("metronome-status");

	const difficultyButtons = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-difficulty]"),
	);

	/* ── state ── */
	let settings = loadSettings();
	let screen: ScreenState = "idle";
	let audioContext: AudioContext | null = null;
	let audioBuffer: AudioBuffer | null = null;
	let analysis: AudioAnalysis | null = null;
	let chart: Chart | null = null;
	let fileName = "";
	let engine: RhythmEngine | null = null;
	let resultStats: JudgementStats | null = null;
	let loadToken = 0;
	let starting = false;
	let toastTimer: number | null = null;
	let saveTimer: number | null = null;
	let calibration: CalibrationSession | null = null;

	/* ── 设置 ── */
	function scheduleSave(): void {
		if (saveTimer !== null) window.clearTimeout(saveTimer);
		saveTimer = window.setTimeout(() => {
			saveTimer = null;
			persistSettings();
		}, 220);
	}

	function persistSettings(): void {
		try {
			// 只保存调校偏好，不保存音频、谱面或文件名。
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
		} catch {
			// 隐私模式下 localStorage 可能不可用，保持静默。
		}
	}

	function applySettingsToUI(): void {
		offsetInput.value = String(settings.offsetMs);
		offsetValue.textContent = formatOffset(settings.offsetMs);
		speedInput.value = settings.speed.toFixed(1);
		speedValue.textContent = `${settings.speed.toFixed(1)}×`;
		volumeInput.value = String(settings.volume);
		volumeValue.textContent = `${Math.round(settings.volume)}%`;
		for (const button of difficultyButtons) {
			const active = button.dataset.difficulty === settings.difficulty;
			button.setAttribute("aria-checked", active ? "true" : "false");
		}
		readyDiff.textContent = DIFFICULTY_LABELS[settings.difficulty];
	}

	/* ── AudioContext ── */
	function getAudioContext(): AudioContext {
		let context = audioContext;
		if (context && context.state !== "closed") {
			return context;
		}
		const legacy = window as unknown as {
			webkitAudioContext?: typeof AudioContext;
		};
		const Constructor =
			typeof AudioContext !== "undefined"
				? AudioContext
				: legacy.webkitAudioContext;
		if (!Constructor) {
			throw new Error("当前浏览器不支持 Web Audio。");
		}
		context = new Constructor({ latencyHint: "interactive" });
		audioContext = context;
		return context;
	}

	/* ── 屏幕状态 ── */
	function setScreen(next: ScreenState): void {
		screen = next;
		root.dataset.state = next;
		status.textContent = STATUS_TEXT[next];

		const idleVisible = next === "idle" || next === "ready";
		idleOverlay.hidden = !idleVisible;
		dropView.hidden = next !== "idle";
		readyView.hidden = next !== "ready";
		analyzingOverlay.hidden = next !== "analyzing";
		pauseOverlay.hidden = next !== "paused";
		resultOverlay.hidden = next !== "result";
		hud.hidden = next !== "playing" && next !== "paused";
		if (next !== "playing") {
			countdown.hidden = true;
		}

		const locked =
			next === "analyzing" || next === "playing" || next === "paused";
		songCard.disabled = locked;
		deckPick.disabled = locked;
		pickButton.disabled = locked;
		for (const button of difficultyButtons) {
			button.disabled = locked;
		}
		calibrateButton.disabled = next === "analyzing";
	}

	function setAnalysisProgress(label: string, progressValue: number): void {
		const percent = Math.round(clamp(progressValue, 0, 1) * 100);
		analyzingLabel.textContent = label;
		analyzingBar.style.width = `${percent}%`;
		analyzingPct.textContent = `${percent}%`;
	}

	function resetHud(): void {
		score.textContent = "0000000";
		accuracy.textContent = "100.00%";
		progress.style.transform = "scaleX(0)";
		combo.hidden = true;
		comboValue.textContent = "0";
		judgement.classList.remove("is-visible");
		judgement.removeAttribute("data-kind");
		judgementText.textContent = "";
		judgementOffset.textContent = "";
		countdown.hidden = true;
		countdown.textContent = "";
	}

	/* ── 曲目 / 谱面 UI ── */
	function updateSongUI(): void {
		if (!fileName) {
			songName.textContent = "还没有导入音频";
			songMeta.textContent = "拖入文件或点击选择";
			songCard.classList.remove("is-loaded");
			readyName.textContent = "song.mp3";
			readyMeta.textContent = "—";
			return;
		}
		songName.textContent = fileName;
		songCard.classList.add("is-loaded");
		if (chart) {
			const meta = `${formatTime(chart.duration)} · ${Math.round(chart.bpm)} BPM`;
			songMeta.textContent = meta;
			readyName.textContent = fileName;
			readyMeta.textContent = meta;
		} else if (audioBuffer) {
			songMeta.textContent = "正在分析节拍…";
			readyName.textContent = fileName;
			readyMeta.textContent = formatTime(audioBuffer.duration);
		} else {
			songMeta.textContent = "正在读取音频…";
			readyName.textContent = fileName;
			readyMeta.textContent = "—";
		}
	}

	function updateChartUI(): void {
		if (!chart) {
			chartDuration.textContent = "--";
			chartBpm.textContent = "--";
			chartNotes.textContent = "--";
			chartHolds.textContent = "--";
			chartNps.textContent = "--";
			chartRating.textContent = "--";
			analysisNote.textContent = "自动生成";
			readyDuration.textContent = "0:00";
			readyBpm.textContent = "--";
			readyNotes.textContent = "0";
			readyDiff.textContent = DIFFICULTY_LABELS[settings.difficulty];
			readyRating.textContent = "Lv.--";
			startButton.disabled = true;
			return;
		}
		chartDuration.textContent = formatTime(chart.duration);
		chartBpm.textContent = String(Math.round(chart.bpm));
		chartNotes.textContent = String(chart.notes.length);
		chartHolds.textContent = String(chart.holdCount);
		chartNps.textContent = `${chart.nps.toFixed(1)} / ${chart.peakNps}`;
		chartRating.textContent = `Lv.${chart.rating.toFixed(1)}`;
		chartRating.title =
			"按平均密度、繁忙段密度、BPM、时长、和弦、长条与同指连打估算";
		analysisNote.textContent = `${chart.onsetCount} 个起音`;
		readyDuration.textContent = formatTime(chart.duration);
		readyBpm.textContent = String(Math.round(chart.bpm));
		readyNotes.textContent = String(chart.notes.length);
		readyDiff.textContent = DIFFICULTY_LABELS[settings.difficulty];
		readyRating.textContent = `Lv.${chart.rating.toFixed(1)}`;
		startButton.disabled = chart.notes.length === 0;
	}

	/* ── 清理 ── */
	function clearStageCanvas(): void {
		const context = canvas.getContext("2d");
		if (!context) return;
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.clearRect(0, 0, canvas.width, canvas.height);
	}

	function stopEngine(): void {
		engine?.destroy();
		engine = null;
		countdown.hidden = true;
	}

	function clearSongData(): void {
		stopEngine();
		audioBuffer = null;
		analysis = null;
		chart = null;
		fileName = "";
		fileInput.value = "";
		clearStageCanvas();
		resetHud();
		updateSongUI();
		updateChartUI();
	}

	function showToast(message: string): void {
		if (!root.isConnected) return;
		if (toastTimer !== null) window.clearTimeout(toastTimer);
		toast.textContent = message;
		toast.hidden = false;
		toastTimer = window.setTimeout(() => {
			toast.hidden = true;
			toastTimer = null;
		}, 4800);
	}

	/* ── 文件导入 ── */
	async function handleFile(file: File): Promise<void> {
		if (screen === "playing" || screen === "paused") {
			showToast("演奏中不能更换音频，先退出演奏。");
			return;
		}
		if (screen === "analyzing") {
			showToast("正在分析上一首，稍等一下。");
			return;
		}
		if (!isAudioFile(file)) {
			showToast("请选择音频文件（MP3 / WAV / OGG / M4A 等）。");
			return;
		}
		if (file.size > MAX_FILE_BYTES) {
			showToast("音频文件超过 120 MB，请换一个更小的文件。");
			return;
		}

		const token = (loadToken += 1);
		stopEngine();
		audioBuffer = null;
		analysis = null;
		chart = null;
		fileName = file.name;
		fileInput.value = "";
		updateSongUI();
		updateChartUI();
		resetHud();
		clearStageCanvas();
		setScreen("analyzing");
		setAnalysisProgress("正在解码音频…", 0.02);

		try {
			const context = getAudioContext();
			if (context.state === "suspended") {
				await context.resume();
			}
			const data = await file.arrayBuffer();
			if (token !== loadToken) return;

			let decoded: AudioBuffer;
			try {
				decoded = await context.decodeAudioData(data);
			} catch {
				throw new Error("解码失败，请换一个浏览器支持的音频格式。");
			}
			if (token !== loadToken) return;
			if (decoded.duration < 5) {
				throw new Error("音频太短了，至少需要 5 秒。");
			}
			if (decoded.duration > MAX_DURATION_SECONDS) {
				throw new Error("音频超过 10 分钟，暂时无法分析。");
			}

			audioBuffer = decoded;
			updateSongUI();
			setAnalysisProgress("正在分析节拍…", 0.05);

			const result = await analyzeAudioBuffer(decoded, {
				onProgress: (label, value) => {
					if (token === loadToken) {
						setAnalysisProgress(label, 0.05 + value * 0.9);
					}
				},
				shouldAbort: () => token !== loadToken,
			});
			if (token !== loadToken) return;
			analysis = result;

			setAnalysisProgress("正在生成谱面…", 0.97);
			await new Promise<void>((resolve) => {
				// 不用 rAF：后台标签页的 rAF 会被暂停，会让分析永远停在 97%。
				window.setTimeout(resolve, 0);
			});
			if (token !== loadToken) return;

			chart = buildChart(result, settings.difficulty);
			if (chart.notes.length === 0) {
				throw new Error("没有识别到可用的节拍，换一首节奏更清晰的音频吧。");
			}

			updateSongUI();
			updateChartUI();
			setScreen("ready");
		} catch (error) {
			if (token !== loadToken) return;
			if (error instanceof DOMException && error.name === "AbortError") {
				return;
			}
			clearSongData();
			setScreen("idle");
			showToast(
				error instanceof Error
					? error.message
					: "分析失败，请换一个音频试试。",
			);
		}
	}

	/* ── 演奏流程 ── */
	async function startGame(): Promise<void> {
		const currentChart = chart;
		const currentBuffer = audioBuffer;
		if (!currentChart || !currentBuffer || starting) return;
		if (!root.isConnected) return;
		starting = true;
		stopEngine();
		setScreen("playing");
		resetHud();

		try {
			const context = getAudioContext();
			if (context.state === "suspended") {
				await context.resume();
			}
			if (!root.isConnected) return;

			engine = new RhythmEngine({
				canvas,
				chart: currentChart,
				audioBuffer: currentBuffer,
				context,
				settings: {
					offsetMs: settings.offsetMs,
					speed: settings.speed,
					volume: settings.volume,
				},
				callbacks: {
					onHud: updateHud,
					onJudge: showJudgement,
					onHold: showHoldFeedback,
					onCountdown: showCountdown,
					onFinish: handleFinish,
				},
			});
			engine.start();
		} catch (error) {
			engine = null;
			setScreen("ready");
			showToast(
				error instanceof Error
					? error.message
					: "无法开始演奏，请再试一次。",
			);
		} finally {
			starting = false;
		}
	}

	function handleFinish(stats: JudgementStats): void {
		const finishedEngine = engine;
		engine = null;
		resultStats = stats;
		showResult(stats);
		setScreen("result");
		window.requestAnimationFrame(() => finishedEngine?.destroy());
	}

	function pauseGame(): void {
		if (screen !== "playing" || !engine) return;
		engine.pause();
		setScreen("paused");
	}

	function resumeGame(): void {
		if (screen !== "paused" || !engine) return;
		setScreen("playing");
		engine.resume();
	}

	function restartGame(): void {
		stopEngine();
		resetHud();
		void startGame();
	}

	function leaveToReady(): void {
		stopEngine();
		clearStageCanvas();
		resetHud();
		updateSongUI();
		updateChartUI();
		setScreen(chart ? "ready" : "idle");
	}

	/* ── HUD / 判定 ── */
	function updateHud(state: HudState): void {
		score.textContent = formatScore(state.score);
		accuracy.textContent = `${state.accuracy.toFixed(2)}%`;
		progress.style.transform = `scaleX(${state.progress.toFixed(4)})`;
		if (state.combo > 0) {
			combo.hidden = false;
			comboValue.textContent = String(state.combo);
		} else {
			combo.hidden = true;
		}
	}

	function triggerJudgement(): void {
		judgement.classList.remove("is-visible");
		void judgement.offsetWidth;
		judgement.classList.add("is-visible");
	}

	const JUDGEMENT_TEXT: Record<string, string> = {
		critical: "CRITICAL",
		perfect: "PERFECT",
		great: "GREAT",
		good: "GOOD",
		miss: "MISS",
		break: "BREAK",
	};

	function showJudgement(event: JudgeEvent): void {
		judgement.dataset.kind = event.kind;
		judgementText.textContent = JUDGEMENT_TEXT[event.kind] ?? "GOOD";
		if (
			(event.kind === "critical" ||
				event.kind === "perfect" ||
				event.kind === "great" ||
				event.kind === "good") &&
			Math.abs(event.deltaMs) >= 15
		) {
			judgementOffset.textContent = `${event.deltaMs < 0 ? "偏早" : "偏晚"} ${Math.round(
				Math.abs(event.deltaMs),
			)} ms`;
		} else {
			judgementOffset.textContent = "";
		}
		triggerJudgement();
	}

	function showHoldFeedback(
		_kind: "complete" | "break",
		quality:
			| "critical"
			| "perfect"
			| "great"
			| "good"
			| "miss",
	): void {
		judgement.dataset.kind = quality;
		judgementText.textContent = JUDGEMENT_TEXT[quality] ?? "GOOD";
		judgementOffset.textContent = "";
		triggerJudgement();
	}

	function showCountdown(label: string | null): void {
		if (!label) {
			countdown.hidden = true;
			countdown.textContent = "";
			return;
		}
		if (countdown.textContent === label && !countdown.hidden) return;
		countdown.hidden = false;
		countdown.textContent = label;
		countdown.dataset.go = label === "GO" ? "true" : "false";
		countdown.style.animation = "none";
		void countdown.offsetWidth;
		countdown.style.animation = "";
	}

	/* ── 结算 ── */
	function showResult(stats: JudgementStats): void {
		const rank = rankFor(stats.accuracy);
		const difficulty = DIFFICULTY_LABELS[settings.difficulty];
		const rating = chart ? `Lv.${chart.rating.toFixed(1)}` : "Lv.--";
		resultSong.textContent = `${fileName} · ${difficulty} · ${rating}`;
		resultRank.textContent = rank;
		resultRank.parentElement?.setAttribute("data-rank", rank);
		resultScore.textContent = formatScore(stats.score);
		resultAcc.textContent = `${stats.accuracy.toFixed(2)}%`;
		resultCombo.textContent = String(stats.maxCombo);
		resultCritical.textContent = String(stats.critical);
		resultPerfect.textContent = String(stats.perfect);
		resultGreat.textContent = String(stats.great);
		resultGood.textContent = String(stats.good);
		resultMiss.textContent = String(stats.miss);
		resultDelta.textContent = formatOffset(stats.meanDelta);
		resultRating.textContent = rating;

		if (Math.abs(stats.meanDelta) >= 8) {
			syncTip.hidden = false;
			syncTipText.textContent = `击打平均${stats.meanDelta > 0 ? "偏晚" : "偏早"} ${Math.round(
				Math.abs(stats.meanDelta),
			)} ms`;
			applyOffsetButton.disabled = false;
			applyOffsetButton.textContent = "按此校准";
		} else {
			syncTip.hidden = true;
		}
	}

	function applyResultOffset(): void {
		if (!resultStats) return;
		const delta = Math.round(resultStats.meanDelta);
		settings.offsetMs = clamp(settings.offsetMs + delta, -250, 250);
		applySettingsToUI();
		scheduleSave();
		syncTipText.textContent = `已校准到 ${formatOffset(settings.offsetMs)}`;
		applyOffsetButton.disabled = true;
		applyOffsetButton.textContent = "已应用";
		showToast(`判定偏移已更新为 ${formatOffset(settings.offsetMs)}。`);
	}

	/* ── 校准弹窗 ── */
	function updateCalibrationUI(
		taps: number,
		median: number | null,
		lastDelta: number | null,
	): void {
		tapCount.textContent = String(taps);
		tapOffset.textContent =
			median === null ? "-- ms" : formatOffset(median);
		if (lastDelta !== null) {
			metronomeStatus.textContent =
				Math.abs(lastDelta) < 12
					? "很准，继续保持"
					: `刚才${lastDelta < 0 ? "偏早" : "偏晚"} ${Math.round(
							Math.abs(lastDelta),
						)} ms`;
		}
		calibrateApply.disabled = taps < 8 || median === null;
	}

	async function openCalibration(): Promise<void> {
		if (calibration) return;
		if (screen === "playing") {
			pauseGame();
		}
		calibrateModal.hidden = false;
		tapCount.textContent = "0";
		tapOffset.textContent = "-- ms";
		metronomeStatus.textContent = "正在准备节拍…";
		calibrateApply.disabled = true;
		const session = new CalibrationSession({
			volume: settings.volume,
			onBeat: (accent) => {
				metronomePulse.classList.remove("is-pulsing");
				void metronomePulse.offsetWidth;
				metronomePulse.classList.add("is-pulsing");
				metronomePulse.dataset.accent = accent ? "true" : "false";
			},
			onUpdate: ({ taps, median, lastDelta }) => {
				updateCalibrationUI(taps, median, lastDelta);
			},
		});
		calibration = session;
		try {
			await session.start();
			if (calibration !== session) return;
			metronomeStatus.textContent = "跟着节拍点击";
			tapButton.focus({ preventScroll: true });
		} catch (error) {
			calibration = null;
			session.close();
			calibrateModal.hidden = true;
			showToast(
				error instanceof Error
					? error.message
					: "无法启动校准节拍器。",
			);
		}
	}

	function closeCalibration(apply: boolean): void {
		if (!calibration) {
			calibrateModal.hidden = true;
			return;
		}
		const session = calibration;
		const median = session.median;
		calibration = null;
		session.close();
		calibrateModal.hidden = true;
		metronomePulse.classList.remove("is-pulsing");
		if (apply && median !== null) {
			settings.offsetMs = clamp(Math.round(median), -250, 250);
			applySettingsToUI();
			scheduleSave();
			showToast(`延迟已校准为 ${formatOffset(settings.offsetMs)}。`);
		}
	}

	function tapCalibration(): void {
		calibration?.tap();
	}

	/* ── 事件 ── */
	function openFilePicker(): void {
		if (screen === "playing" || screen === "paused") {
			showToast("演奏中不能更换音频，先退出演奏。");
			return;
		}
		if (screen === "analyzing") {
			showToast("正在分析上一首，稍等一下。");
			return;
		}
		fileInput.click();
	}

	pickButton.addEventListener("click", openFilePicker, { signal });
	deckPick.addEventListener("click", openFilePicker, { signal });
	songCard.addEventListener("click", openFilePicker, { signal });
	changeButton.addEventListener("click", openFilePicker, { signal });

	fileInput.addEventListener(
		"change",
		() => {
			const file = fileInput.files?.[0];
			if (file) void handleFile(file);
		},
		{ signal },
	);

	startButton.addEventListener(
		"click",
		() => {
			void startGame();
		},
		{ signal },
	);
	pauseButton.addEventListener("click", pauseGame, { signal });
	resumeButton.addEventListener("click", resumeGame, { signal });
	restartButton.addEventListener("click", restartGame, { signal });
	quitButton.addEventListener("click", leaveToReady, { signal });
	retryButton.addEventListener(
		"click",
		() => {
			stopEngine();
			resetHud();
			void startGame();
		},
		{ signal },
	);
	backButton.addEventListener("click", leaveToReady, { signal });
	applyOffsetButton.addEventListener("click", applyResultOffset, { signal });

	for (const button of difficultyButtons) {
		button.addEventListener(
			"click",
			() => {
				const value = button.dataset.difficulty as Difficulty | undefined;
				if (!value || screen === "playing" || screen === "paused") {
					return;
				}
				if (value === settings.difficulty) return;
				settings.difficulty = value;
				applySettingsToUI();
				scheduleSave();
				if (analysis) {
					chart = buildChart(analysis, settings.difficulty);
					updateChartUI();
					updateSongUI();
				}
			},
			{ signal },
		);
	}

	offsetInput.addEventListener(
		"input",
		() => {
			settings.offsetMs = clamp(Number(offsetInput.value), -250, 250);
			offsetValue.textContent = formatOffset(settings.offsetMs);
			engine?.setOffset(settings.offsetMs);
			scheduleSave();
		},
		{ signal },
	);

	speedInput.addEventListener(
		"input",
		() => {
			settings.speed = clamp(Number(speedInput.value), 1.5, 10);
			speedValue.textContent = `${settings.speed.toFixed(1)}×`;
			engine?.setSpeed(settings.speed);
			scheduleSave();
		},
		{ signal },
	);

	volumeInput.addEventListener(
		"input",
		() => {
			settings.volume = clamp(Number(volumeInput.value), 0, 100);
			volumeValue.textContent = `${Math.round(settings.volume)}%`;
			engine?.setVolume(settings.volume / 100);
			scheduleSave();
		},
		{ signal },
	);

	calibrateButton.addEventListener(
		"click",
		() => {
			void openCalibration();
		},
		{ signal },
	);
	calibrateClose.addEventListener("click", () => closeCalibration(false), {
		signal,
	});
	calibrateCancel.addEventListener("click", () => closeCalibration(false), {
		signal,
	});
	tapButton.addEventListener("click", tapCalibration, { signal });
	calibrateApply.addEventListener(
		"click",
		() => {
			closeCalibration(true);
		},
		{ signal },
	);

	/* 拖拽导入 */
	const handleDragOver = (event: DragEvent): void => {
		if (!event.dataTransfer?.types.includes("Files")) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = "copy";
		stage.classList.add("is-dragging");
	};
	const handleDragLeave = (event: DragEvent): void => {
		const related = event.relatedTarget as Node | null;
		if (!related || !stage.contains(related)) {
			stage.classList.remove("is-dragging");
		}
	};
	const handleDrop = (event: DragEvent): void => {
		event.preventDefault();
		stage.classList.remove("is-dragging");
		const file = event.dataTransfer?.files?.[0];
		if (file) void handleFile(file);
	};
	stage.addEventListener("dragover", handleDragOver, { signal });
	stage.addEventListener("dragleave", handleDragLeave, { signal });
	stage.addEventListener("drop", handleDrop, { signal });

	/* 键盘 */
	const handleKeyDown = (event: KeyboardEvent): void => {
		if (!calibrateModal.hidden) {
			if (event.code === "Space") {
				event.preventDefault();
				tapCalibration();
				return;
			}
			if (event.code === "Escape") {
				event.preventDefault();
				closeCalibration(false);
				return;
			}
			return;
		}
		if (event.code !== "Escape") return;
		if (screen === "playing") {
			event.preventDefault();
			pauseGame();
		} else if (screen === "paused") {
			event.preventDefault();
			resumeGame();
		} else if (screen === "result") {
			event.preventDefault();
			leaveToReady();
		} else if (screen === "analyzing") {
			event.preventDefault();
			loadToken += 1;
			clearSongData();
			setScreen("idle");
			showToast("已取消分析。");
		}
	};
	window.addEventListener("keydown", handleKeyDown, { signal });

	const handleVisibility = (): void => {
		if (document.hidden && screen === "playing") {
			pauseGame();
		}
	};
	document.addEventListener("visibilitychange", handleVisibility, { signal });

	/* 初始化 */
	applySettingsToUI();
	updateSongUI();
	updateChartUI();
	resetHud();
	setScreen("idle");

	if (import.meta.env.DEV) {
		// 仅开发环境暴露谱面，便于用 CDP 检查键形与采音结果；生产构建会摇掉。
		(
			window as unknown as {
				__aigoBeatDebug?: {
					readonly chart: Chart | null;
					readonly analysis: AudioAnalysis | null;
					readonly state: ScreenState;
					buildChart: typeof buildChart;
					engineDebug: () => unknown;
				};
			}
		).__aigoBeatDebug = {
			get chart() {
				return chart;
			},
			get analysis() {
				return analysis;
			},
			get state() {
				return screen;
			},
			buildChart,
			engineDebug: () => {
				if (!engine) return null;
				const runtime = engine as unknown as {
					playTime: number;
					notes: Chart["notes"];
					runtime: Array<{
						judged: boolean;
						missed: boolean;
						holding: boolean;
						finished: boolean;
					}>;
					activeHolds: Map<
						number,
						{ note: Chart["notes"][number]; headQuality: number }
					>;
				};
				return {
					playTime: runtime.playTime,
					activeHolds: Array.from(
						runtime.activeHolds.entries(),
					).map(([lane, hold]) => ({
						lane,
						time: hold.note.time,
						endTime: hold.note.endTime,
						headQuality: hold.headQuality,
					})),
					holds: runtime.notes
						.map((note, index) => ({
							index,
							lane: note.lane,
							time: note.time,
							endTime: note.endTime,
							...runtime.runtime[index],
						}))
						.filter((note) => note.endTime !== undefined),
				};
			},
		};
	}

	function destroy(): void {
		loadToken += 1;
		controller.abort();
		if (toastTimer !== null) window.clearTimeout(toastTimer);
		if (saveTimer !== null) {
			window.clearTimeout(saveTimer);
			saveTimer = null;
		}
		persistSettings();
		if (calibration) {
			calibration.close();
			calibration = null;
		}
		stopEngine();
		const context = audioContext;
		audioContext = null;
		if (context) {
			void context.close().catch(() => {
				// 已经关闭
			});
		}
		audioBuffer = null;
		analysis = null;
		chart = null;
		fileName = "";
	}

	return { destroy };
}

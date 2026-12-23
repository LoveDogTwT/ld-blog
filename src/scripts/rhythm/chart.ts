/**
 * 4K 自动写谱
 *
 * 目标不是“每个起音随机塞一个键”，而是先按小节判断能量，再在每小节里保留
 * 强拍和完整的快速音群，最后用常见的 4K 键形模板（楼梯、回折、trill、对拍、
 * 三押、跳流）分配轨道。这样生成的谱面会更接近常规音游的读谱习惯。
 *
 * 设计要点：
 * - 先量化到难度对应的网格（Basic 1/4、Normal 1/8、Hard / Master 1/16）
 * - 以 4 拍小节为单位，根据 RMS 能量和起音密度决定该小节的音符预算
 * - 保留连续音群，避免把一段 16 分音符削成零散的单击
 * - 键形按“低频→外侧、高频→内侧、左右手平衡”选模板
 * - Master 额外允许三押、跳流（音群里的和弦）和少量 Jack
 * - 长条只放在同轨空档，长度跟着持续音长度走
 */

import type {
	AudioAnalysis,
	Chart,
	ChartNote,
	ChartRating,
	Difficulty,
} from "./types";

interface DifficultyConfig {
	subdivisions: number;
	minGap: number;
	maxNps: number;
	strengthPercentile: number;
	barNoteTarget: number;
	chordChance: number;
	maxChordShare: number;
	holdChance: number;
	maxHoldShare: number;
	offGridTolerance: number;
	/** 快速音群里同轨连打的惩罚（Master 放宽以允许少量 Jack） */
	sameLanePenalty: number;
	/** 单键重复上一轨的概率（Master 专用） */
	jackChance: number;
	/** 是否允许音群中出现和弦（跳流） */
	allowJumpstream: boolean;
	/** 和弦里出现三押的概率（Master 专用） */
	tripleChordChance: number;
}

const CONFIG: Record<Difficulty, DifficultyConfig> = {
	basic: {
		subdivisions: 1,
		minGap: 0.24,
		maxNps: 3.2,
		strengthPercentile: 0.48,
		barNoteTarget: 3.2,
		chordChance: 0,
		maxChordShare: 0,
		holdChance: 0.055,
		maxHoldShare: 0.07,
		offGridTolerance: 0.44,
		sameLanePenalty: -2.5,
		jackChance: 0,
		allowJumpstream: false,
		tripleChordChance: 0,
	},
	normal: {
		subdivisions: 2,
		minGap: 0.14,
		maxNps: 5.2,
		strengthPercentile: 0.24,
		barNoteTarget: 5.2,
		chordChance: 0.14,
		maxChordShare: 0.16,
		holdChance: 0.09,
		maxHoldShare: 0.1,
		offGridTolerance: 0.58,
		sameLanePenalty: -2.2,
		jackChance: 0,
		allowJumpstream: false,
		tripleChordChance: 0,
	},
	hard: {
		subdivisions: 4,
		minGap: 0.095,
		maxNps: 8.8,
		strengthPercentile: 0.08,
		barNoteTarget: 8.4,
		chordChance: 0.22,
		maxChordShare: 0.2,
		holdChance: 0.11,
		maxHoldShare: 0.12,
		offGridTolerance: 0.7,
		sameLanePenalty: -1.8,
		jackChance: 0,
		allowJumpstream: false,
		tripleChordChance: 0,
	},
	master: {
		subdivisions: 4,
		minGap: 0.078,
		maxNps: 11.2,
		strengthPercentile: 0.03,
		barNoteTarget: 11,
		chordChance: 0.32,
		maxChordShare: 0.26,
		holdChance: 0.12,
		maxHoldShare: 0.14,
		offGridTolerance: 0.78,
		sameLanePenalty: -0.9,
		jackChance: 0.055,
		allowJumpstream: true,
		tripleChordChance: 0.2,
	},
};

const RATING_RANGE: Record<Difficulty, [number, number]> = {
	basic: [1, 5],
	normal: [5, 9],
	hard: [9, 12],
	master: [12, 15],
};

/* ── 通用工具 ───────────────────────────────────────────── */

function clamp(value: number, min: number, max: number): number {
	return value < min ? min : value > max ? max : value;
}

function percentile(sorted: number[], p: number): number {
	if (sorted.length === 0) return 0;
	const index = clamp(Math.floor(sorted.length * p), 0, sorted.length - 1);
	return sorted[index];
}

function mulberry32(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), 1 | t);
		t = t + Math.imul(t ^ (t >>> 7), 61 | t) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/* ── 网格量化 ───────────────────────────────────────────── */

interface GridEvent {
	slot: number;
	time: number;
	strength: number;
	low: number;
	mid: number;
	high: number;
}

function quantizeEvents(
	analysis: AudioAnalysis,
	config: DifficultyConfig,
): GridEvent[] {
	const grid = analysis.beatLength / config.subdivisions;
	const map = new Map<number, GridEvent>();
	for (const onset of analysis.onsets) {
		const rawSlot = (onset.time - analysis.beatOffset) / grid;
		const slot = Math.round(rawSlot);
		if (Math.abs(rawSlot - slot) > config.offGridTolerance) continue;
		const time = analysis.beatOffset + slot * grid;
		if (time < 2 || time > analysis.duration - 1.2) continue;
		const existing = map.get(slot);
		if (existing) {
			if (onset.strength > existing.strength) existing.time = time;
			existing.strength = Math.max(existing.strength, onset.strength);
			existing.low = Math.max(existing.low, onset.low);
			existing.mid = Math.max(existing.mid, onset.mid);
			existing.high = Math.max(existing.high, onset.high);
		} else {
			map.set(slot, {
				slot,
				time,
				strength: onset.strength,
				low: onset.low,
				mid: onset.mid,
				high: onset.high,
			});
		}
	}
	return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

/* ── 小节能量 ───────────────────────────────────────────── */

interface BarStat {
	index: number;
	start: number;
	events: GridEvent[];
	energy: number;
	intensity: number;
}

interface SelectedEvent extends GridEvent {
	barIndex: number;
	intensity: number;
	relativeSlot: number;
	runPriority: boolean;
	chord: boolean;
	/** 0 = 单键，2/3 = 和弦音符数 */
	chordSize: number;
}

function rmsAt(analysis: AudioAnalysis, time: number): number {
	const index = clamp(
		Math.round(time * analysis.frameRate),
		0,
		analysis.rms.length - 1,
	);
	return analysis.rms[index] ?? 0;
}

function rmsBetween(
	analysis: AudioAnalysis,
	start: number,
	end: number,
): number {
	const from = clamp(
		Math.round(start * analysis.frameRate),
		0,
		analysis.rms.length - 1,
	);
	const to = clamp(
		Math.round(end * analysis.frameRate),
		from,
		analysis.rms.length - 1,
	);
	let sum = 0;
	for (let i = from; i <= to; i += 1) {
		sum += analysis.rms[i];
	}
	return sum / Math.max(1, to - from + 1);
}

function buildBars(
	events: GridEvent[],
	analysis: AudioAnalysis,
	barLength: number,
): BarStat[] {
	const buckets = new Map<number, GridEvent[]>();
	for (const event of events) {
		const barIndex = Math.max(
			0,
			Math.floor((event.time - analysis.beatOffset) / barLength + 1e-6),
		);
		const list = buckets.get(barIndex) ?? [];
		list.push(event);
		buckets.set(barIndex, list);
	}

	const bars: BarStat[] = [];
	const energies: number[] = [];
	const counts: number[] = [];
	for (const [index, list] of buckets) {
		const start = analysis.beatOffset + index * barLength;
		const energy = rmsBetween(analysis, start, start + barLength);
		bars.push({
			index,
			start,
			events: list,
			energy,
			intensity: 1,
		});
		energies.push(energy);
		counts.push(list.length);
	}
	if (bars.length === 0) return bars;

	const sortedEnergies = [...energies].sort((a, b) => a - b);
	const sortedCounts = [...counts].sort((a, b) => a - b);
	const energyRef = Math.max(0.0001, percentile(sortedEnergies, 0.7));
	const countRef = Math.max(1, percentile(sortedCounts, 0.7));
	for (const bar of bars) {
		const energyNorm = clamp(bar.energy / energyRef, 0.35, 1.6);
		const densityNorm = clamp(bar.events.length / countRef, 0, 1.5);
		bar.intensity = clamp(
			energyNorm * 0.62 + densityNorm * 0.38,
			0.3,
			1.5,
		);
	}
	return bars;
}

/* ── 选音 ───────────────────────────────────────────────── */

interface RunInfo {
	length: number;
	average: number;
}

function buildRunInfo(candidates: GridEvent[]): Map<number, RunInfo> {
	const info = new Map<number, RunInfo>();
	const sorted = [...candidates].sort((a, b) => a.slot - b.slot);
	let index = 0;
	while (index < sorted.length) {
		let end = index;
		while (
			end + 1 < sorted.length &&
			sorted[end + 1].slot === sorted[end].slot + 1
		) {
			end += 1;
		}
		const length = end - index + 1;
		let sum = 0;
		for (let i = index; i <= end; i += 1) sum += sorted[i].strength;
		const average = sum / length;
		for (let i = index; i <= end; i += 1) {
			info.set(sorted[i].slot, { length, average });
		}
		index = end + 1;
	}
	return info;
}

function selectEvents(
	events: GridEvent[],
	bars: BarStat[],
	analysis: AudioAnalysis,
	config: DifficultyConfig,
	rng: () => number,
): SelectedEvent[] {
	if (events.length === 0) return [];
	const strengths = events.map((event) => event.strength).sort((a, b) => a - b);
	const baseCutoff = percentile(strengths, config.strengthPercentile);
	const barLength = analysis.beatLength * 4;
	const barNotesMax = Math.max(
		2,
		Math.ceil(config.maxNps * barLength),
	);
	const selected: SelectedEvent[] = [];

	for (const bar of bars) {
		const candidates = bar.events.filter(
			(event) => event.strength >= baseCutoff * 0.42,
		);
		if (candidates.length === 0) continue;

		const runInfo = buildRunInfo(candidates);
		const runPriority = new Set<number>();
		for (const [slot, info] of runInfo) {
			if (info.length >= 2 && info.average >= baseCutoff * 0.72) {
				runPriority.add(slot);
			}
		}

		const relief = bar.index % 4 === 3 ? 0.78 : 1;
		const target = clamp(
			Math.round(
				config.barNoteTarget *
					(0.6 + 0.6 * bar.intensity) *
					relief,
			),
			2,
			barNotesMax,
		);
		const desired = Math.min(
			barNotesMax,
			Math.max(target, runPriority.size),
		);

		const scoreOf = (event: GridEvent): number => {
			const relative = event.slot - bar.index * config.subdivisions * 4;
			const onBeat =
				((relative % config.subdivisions) + config.subdivisions) %
					config.subdivisions ===
				0;
			const onDownbeat = relative === 0;
			const info = runInfo.get(event.slot);
			return (
				event.strength +
				(onBeat ? 0.08 : 0) +
				(onDownbeat ? 0.16 : 0) +
				(runPriority.has(event.slot) ? 0.12 : 0) +
				(info && info.length >= 3 ? 0.04 : 0) +
				bar.intensity * 0.03 +
				rng() * 0.04
			);
		};

		const ordered = [...candidates].sort((a, b) => scoreOf(b) - scoreOf(a));
		const chosen: GridEvent[] = [];
		const priority = ordered.filter((event) =>
			runPriority.has(event.slot),
		);
		for (const event of priority) {
			if (chosen.length >= desired) break;
			chosen.push(event);
		}
		for (const event of ordered) {
			if (chosen.length >= desired) break;
			if (priority.includes(event)) continue;
			chosen.push(event);
		}

		// 每小节尽量留一个强拍锚点；如果当前选择漏掉了强拍，替换最弱项。
		const hasAnchor = chosen.some(
			(event) =>
				event.slot - bar.index * config.subdivisions * 4 === 0,
		);
		if (!hasAnchor) {
			const anchor = candidates.find(
				(event) =>
					event.slot === bar.index * config.subdivisions * 4 &&
					event.strength >= baseCutoff * 0.55,
			);
			if (anchor) {
				if (chosen.length < barNotesMax) {
					chosen.push(anchor);
				} else if (chosen.length > 0) {
					let weakestIndex = 0;
					let weakestScore = Infinity;
					for (let i = 0; i < chosen.length; i += 1) {
						const score = scoreOf(chosen[i]);
						if (score < weakestScore) {
							weakestScore = score;
							weakestIndex = i;
						}
					}
					chosen[weakestIndex] = anchor;
				}
			}
		}

		chosen.sort((a, b) => a.time - b.time);
		for (const event of chosen) {
			selected.push({
				...event,
				barIndex: bar.index,
				intensity: bar.intensity,
				relativeSlot:
					event.slot - bar.index * config.subdivisions * 4,
				runPriority: runPriority.has(event.slot),
				chord: false,
				chordSize: 0,
			});
		}
	}

	selected.sort((a, b) => a.time - b.time);

	// 全局 NPS 上限；按时间滑动窗口，超过就跳过当前音符。
	const maxPerSecond = Math.max(1, Math.ceil(config.maxNps));
	const capped: SelectedEvent[] = [];
	const window: SelectedEvent[] = [];
	for (const event of selected) {
		while (
			window.length > 0 &&
			event.time - window[0].time > 1
		) {
			window.shift();
		}
		if (window.length >= maxPerSecond) continue;
		if (
			capped.length > 0 &&
			event.time - capped[capped.length - 1].time < config.minGap
		) {
			continue;
		}
		capped.push(event);
		window.push(event);
	}
	return capped;
}

/* ── 和弦标记 ───────────────────────────────────────────── */

function flagChords(
	events: SelectedEvent[],
	config: DifficultyConfig,
	rng: () => number,
	baseCutoff: number,
): SelectedEvent[] {
	if (config.chordChance <= 0 || events.length === 0) return events;
	const maxChords = Math.floor(events.length * config.maxChordShare);
	const maxTriples = Math.floor(events.length * 0.08);
	let chords = 0;
	let triples = 0;
	let lastChordTime = -10;
	for (let index = 0; index < events.length; index += 1) {
		const event = events[index];
		const previous = events[index - 1];
		const next = events[index + 1];
		const gapPrevious = previous ? event.time - previous.time : 10;
		const gapNext = next ? next.time - event.time : 10;
		const accent =
			event.relativeSlot === 0 ||
			event.strength >= baseCutoff * 1.25 ||
			event.intensity >= 1.1;
		const inJumpstream =
			config.allowJumpstream &&
			event.runPriority &&
			(event.relativeSlot === 0 || event.strength >= baseCutoff * 1.35);
		if (event.runPriority && !inJumpstream) continue;
		const minGap = inJumpstream ? 0.09 : 0.22;
		if (
			chords < maxChords &&
			accent &&
			gapPrevious > minGap &&
			gapNext > minGap &&
			event.time - lastChordTime > 0.4 &&
			rng() < config.chordChance * (0.7 + 0.5 * event.intensity)
		) {
			event.chord = true;
			const triple =
				triples < maxTriples &&
				event.relativeSlot % config.subdivisions === 0 &&
				event.strength >= baseCutoff * 1.3 &&
				rng() < config.tripleChordChance;
			event.chordSize = triple ? 3 : 2;
			if (triple) triples += 1;
			chords += 1;
			lastChordTime = event.time;
		}
	}
	return events;
}

/* ── 键形模板 ───────────────────────────────────────────── */

const PAIRS: number[][] = [
	[0, 3],
	[1, 2],
	[0, 2],
	[1, 3],
];

const TRIPLES: number[][] = [
	[0, 1, 2],
	[1, 2, 3],
	[3, 2, 1],
	[2, 1, 0],
	[0, 2, 3],
	[3, 1, 0],
	[1, 3, 2],
	[2, 0, 1],
];

const CYCLES: number[][] = [
	[0, 1, 2, 3, 2, 1, 0, 1],
	[3, 2, 1, 0, 1, 2, 3, 2],
	[0, 2, 1, 3, 0, 2, 1, 3],
	[0, 1, 2, 3, 0, 1, 2, 3],
	[3, 2, 1, 0, 3, 2, 1, 0],
	[0, 3, 1, 2, 0, 3, 1, 2],
	// 更多的回折 / 爬升 / 交叉形
	[0, 1, 2, 1, 0, 1, 2, 3],
	[3, 2, 1, 2, 3, 2, 1, 0],
	[0, 2, 3, 1, 0, 2, 3, 1],
	[0, 1, 0, 2, 1, 3, 2, 3],
	[0, 3, 2, 1, 0, 3, 2, 1],
	[3, 0, 1, 2, 3, 0, 1, 2],
];

const JACK_CYCLES: number[][] = [
	[0, 0, 1, 2, 3, 3, 2, 1],
	[3, 3, 2, 1, 0, 0, 1, 2],
	[0, 1, 1, 2, 3, 2, 2, 1],
	[3, 2, 2, 1, 0, 1, 1, 2],
];

const TRIPLE_CHORDS: number[][] = [
	[0, 1, 3],
	[0, 2, 3],
	[0, 1, 2],
	[1, 2, 3],
];

interface LaneContext {
	leftCount: number;
	rightCount: number;
	laneCounts: number[];
	previousLane: number | null;
	previousTime: number;
	previousChord: string | null;
	previousSequence: string | null;
}

interface DraftNote extends ChartNote {
	lane: number;
}

function laneWeight(event: SelectedEvent, lane: number): number {
	let weight = 0.4;
	if (event.low > event.high * 1.08 && event.low > 0.34) {
		weight += lane === 0 || lane === 3 ? 0.9 : 0.28;
	} else if (event.high > event.low * 1.08 && event.high > 0.3) {
		weight += lane === 1 || lane === 2 ? 0.8 : 0.22;
	} else {
		weight += lane === 0 || lane === 3 ? 0.2 : 0.3;
	}
	if (event.mid > Math.max(event.low, event.high) * 0.82) {
		weight += 0.08;
	}
	return weight;
}

function sequenceScore(
	sequence: number[],
	events: SelectedEvent[],
	context: LaneContext,
	rng: () => number,
	config: DifficultyConfig,
): number {
	let score = 0;
	for (let i = 0; i < sequence.length; i += 1) {
		score += laneWeight(events[i], sequence[i]);
		const previous = i > 0 ? sequence[i - 1] : null;
		if (previous !== null) {
			const distance = Math.abs(sequence[i] - previous);
			if (distance === 0) score += config.sameLanePenalty;
			else if (distance === 1) score += 0.16;
			else if (distance === 2) score += 0.04;
			else score -= 0.04;
			// 快速音群里同手连续两下会更累，优先双手交替。
			if ((sequence[i] < 2) === (previous < 2)) score -= 0.18;
		}
	}

	const left = sequence.filter((lane) => lane < 2).length;
	const right = sequence.length - left;
	score -= Math.abs(
		context.leftCount + left - (context.rightCount + right),
	) * 0.13;

	// 四条轨道都要用起来；否则会出现“整首歌都在 2 轨”的读谱疲劳。
	const minimumUse = Math.min(...context.laneCounts);
	for (const lane of sequence) {
		score -= Math.max(0, context.laneCounts[lane] - minimumUse) * 0.1;
	}

	if (context.previousSequence === sequence.join("-")) {
		score -= 0.6;
	}

	if (context.previousLane !== null) {
		const gap = events[0].time - context.previousTime;
		if (sequence[0] === context.previousLane) score -= 0.9;
		if (Math.abs(sequence[0] - context.previousLane) === 1) {
			score += 0.22;
		}
		if ((sequence[0] < 2) !== (context.previousLane < 2)) {
			score += gap < 0.4 ? 0.24 : 0.08;
		}
	}
	return score + rng() * 0.22;
}

function chooseRunSequence(
	events: SelectedEvent[],
	context: LaneContext,
	rng: () => number,
	config: DifficultyConfig,
): number[] {
	const length = events.length;
	const candidates: number[][] = [];
	if (length === 2) {
		candidates.push(...PAIRS);
	} else if (length === 3) {
		candidates.push(...TRIPLES);
	} else {
		const cycles =
			config.jackChance > 0 ? [...CYCLES, ...JACK_CYCLES] : CYCLES;
		for (const cycle of cycles) {
			for (let offset = 0; offset < 4; offset += 1) {
				const sequence: number[] = [];
				for (let i = 0; i < length; i += 1) {
					sequence.push(cycle[(offset + i) % cycle.length]);
				}
				candidates.push(sequence);
			}
		}
	}

	let best = candidates[0] ?? [0];
	let bestScore = -Infinity;
	for (const candidate of candidates) {
		const score = sequenceScore(
			candidate,
			events,
			context,
			rng,
			config,
		);
		if (score > bestScore) {
			bestScore = score;
			best = candidate;
		}
	}
	return best;
}

function pairScore(
	pair: number[],
	event: SelectedEvent,
	context: LaneContext,
	rng: () => number,
): number {
	let score = 0;
	const lowLead = event.low > event.high * 1.08 && event.low > 0.34;
	const highLead = event.high > event.low * 1.08 && event.high > 0.3;
	if (lowLead) {
		score += pair[0] === 0 && pair[1] === 3 ? 1.1 : 0.25;
	} else if (highLead) {
		score += pair[0] === 1 && pair[1] === 2 ? 1 : 0.3;
	}
	const key = pair.join("-");
	if (context.previousChord === key) score -= 0.9;
	for (const lane of pair) {
		score -= context.laneCounts[lane] * 0.05;
	}
	if (
		context.previousLane !== null &&
		event.time - context.previousTime < 0.3 &&
		pair.includes(context.previousLane)
	) {
		score -= 0.35;
	}
	return score + rng() * 0.3;
}

function chooseChord(
	event: SelectedEvent,
	context: LaneContext,
	rng: () => number,
): number[] {
	let best = PAIRS[0];
	let bestScore = -Infinity;
	for (const pair of PAIRS) {
		const score = pairScore(pair, event, context, rng);
		if (score > bestScore) {
			bestScore = score;
			best = pair;
		}
	}
	return best;
}

function tripleChordScore(
	chord: number[],
	event: SelectedEvent,
	context: LaneContext,
	rng: () => number,
): number {
	let score = 0;
	for (const lane of chord) {
		score += laneWeight(event, lane) * 0.65;
		score -= context.laneCounts[lane] * 0.06;
	}
	const key = chord.join("-");
	if (context.previousChord === key) score -= 1;
	const left = chord.filter((lane) => lane < 2).length;
	const right = chord.length - left;
	score -= Math.abs(
		context.leftCount + left - (context.rightCount + right),
	) * 0.12;
	if (
		context.previousLane !== null &&
		event.time - context.previousTime < 0.3 &&
		chord.includes(context.previousLane)
	) {
		score -= 0.3;
	}
	return score + rng() * 0.3;
}

function chooseTripleChord(
	event: SelectedEvent,
	context: LaneContext,
	rng: () => number,
): number[] {
	let best = TRIPLE_CHORDS[0];
	let bestScore = -Infinity;
	for (const chord of TRIPLE_CHORDS) {
		const score = tripleChordScore(chord, event, context, rng);
		if (score > bestScore) {
			bestScore = score;
			best = chord;
		}
	}
	return best;
}

function chooseSingle(
	event: SelectedEvent,
	context: LaneContext,
	rng: () => number,
	config: DifficultyConfig,
): number {
	let pool = [0, 1, 2, 3];
	const gap =
		context.previousLane === null
			? Infinity
			: event.time - context.previousTime;
	if (context.leftCount - context.rightCount >= 3) {
		pool = [2, 3, 1, 0];
	} else if (context.rightCount - context.leftCount >= 3) {
		pool = [0, 1, 2, 3];
	}

	// 单键也做轨道均衡，避免简单谱面长期集中在同一条轨道。
	const minimumUse = Math.min(...context.laneCounts);
	const balanced = pool.filter(
		(lane) => context.laneCounts[lane] <= minimumUse + 2,
	);
	if (balanced.length >= 2) pool = balanced;

	const previousLane = context.previousLane;
	if (
		config.jackChance > 0 &&
		previousLane !== null &&
		gap < 0.65 &&
		event.strength >= 0.72 &&
		rng() < config.jackChance
	) {
		// Master 的少量单键 Jack：重复上一轨，制造更强的节奏重音。
		return previousLane;
	}
	if (previousLane !== null && gap < 0.5) {
		const withoutPrevious = pool.filter((lane) => lane !== previousLane);
		if (withoutPrevious.length > 0) pool = withoutPrevious;
	}
	if (previousLane !== null && gap < 0.26) {
		const otherHand = previousLane < 2 ? [2, 3] : [0, 1];
		const crossHand = pool.filter((lane) => otherHand.includes(lane));
		if (crossHand.length > 0) pool = crossHand;
	}

	let total = 0;
	const weights = pool.map((lane) => {
		const weight = Math.max(
			0.05,
			laneWeight(event, lane) -
				context.laneCounts[lane] * 0.085,
		);
		total += weight;
		return weight;
	});
	let roll = rng() * total;
	for (let i = 0; i < pool.length; i += 1) {
		roll -= weights[i];
		if (roll <= 0) return pool[i];
	}
	return pool[pool.length - 1] ?? 1;
}

function assignGroup(
	events: SelectedEvent[],
	notes: DraftNote[],
	context: LaneContext,
	rng: () => number,
	config: DifficultyConfig,
): void {
	if (events.length === 0) return;
	if (events.length === 1) {
		const event = events[0];
		if (event.chord) {
			const chord =
				event.chordSize === 3
					? chooseTripleChord(event, context, rng)
					: chooseChord(event, context, rng);
			for (const lane of chord) {
				notes.push({ id: notes.length, lane, time: event.time });
				context.laneCounts[lane] += 1;
				if (lane < 2) context.leftCount += 1;
				else context.rightCount += 1;
			}
			context.previousChord = chord.join("-");
			context.previousLane = chord[chord.length - 1];
			context.previousTime = event.time;
			context.previousSequence = null;
			return;
		}
		const lane = chooseSingle(event, context, rng, config);
		notes.push({ id: notes.length, lane, time: event.time });
		context.laneCounts[lane] += 1;
		if (lane < 2) context.leftCount += 1;
		else context.rightCount += 1;
		context.previousLane = lane;
		context.previousTime = event.time;
		context.previousChord = null;
		context.previousSequence = null;
		return;
	}

	const sequence = chooseRunSequence(events, context, rng, config);
	for (let i = 0; i < events.length; i += 1) {
		const lane = sequence[i];
		notes.push({ id: notes.length, lane, time: events[i].time });
		context.laneCounts[lane] += 1;
		if (lane < 2) context.leftCount += 1;
		else context.rightCount += 1;
	}
	context.previousLane = sequence[sequence.length - 1];
	context.previousTime = events[events.length - 1].time;
	context.previousChord = null;
	context.previousSequence = sequence.join("-");
}

function groupRuns(
	events: SelectedEvent[],
	grid: number,
	beatOffset: number,
	barLength: number,
	maxChunk: number,
): SelectedEvent[][] {
	const groups: SelectedEvent[][] = [];
	let current: SelectedEvent[] = [];
	const maxFastGap = Math.min(0.42, grid * 2.2);
	const barOf = (event: SelectedEvent): number =>
		Math.floor((event.time - beatOffset) / barLength + 1e-6);
	for (const event of events) {
		if (current.length === 0) {
			current = [event];
			continue;
		}
		const previous = current[current.length - 1];
		const fast =
			!event.chord &&
			!previous.chord &&
			event.time - previous.time <= maxFastGap + 1e-6;
		const sameBar = barOf(event) === barOf(previous);
		if (fast && sameBar && current.length < maxChunk) {
			current.push(event);
		} else {
			groups.push(current);
			current = [event];
		}
	}
	if (current.length > 0) groups.push(current);
	return groups;
}

function assignLanes(
	events: SelectedEvent[],
	analysis: AudioAnalysis,
	config: DifficultyConfig,
	rng: () => number,
): DraftNote[] {
	const notes: DraftNote[] = [];
	const context: LaneContext = {
		leftCount: 0,
		rightCount: 0,
		laneCounts: [0, 0, 0, 0],
		previousLane: null,
		previousTime: -10,
		previousChord: null,
		previousSequence: null,
	};
	const grid = analysis.beatLength / config.subdivisions;
	for (const group of groupRuns(
		events,
		grid,
		analysis.beatOffset,
		analysis.beatLength * 4,
		8,
	)) {
		assignGroup(group, notes, context, rng, config);
	}
	notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
	return notes.map((note, index) => ({ ...note, id: index }));
}

/* ── 长条 ───────────────────────────────────────────────── */

function addHolds(
	notes: DraftNote[],
	analysis: AudioAnalysis,
	config: DifficultyConfig,
	rng: () => number,
): DraftNote[] {
	if (notes.length === 0) return notes;
	let rmsSum = 0;
	for (let i = 0; i < analysis.rms.length; i += 1) {
		rmsSum += analysis.rms[i];
	}
	const averageRms = rmsSum / Math.max(1, analysis.rms.length);
	if (averageRms <= 0.0001) return notes;
	const maxHolds = Math.floor(notes.length * config.maxHoldShare);
	if (maxHolds <= 0) return notes;
	const byLane: number[][] = [[], [], [], []];
	notes.forEach((note, index) => byLane[note.lane]?.push(index));
	const laneHoldUntil = [0, 0, 0, 0];
	const removed = new Set<number>();
	const grid = analysis.beatLength / config.subdivisions;
	let holds = 0;

	for (let index = 0; index < notes.length; index += 1) {
		if (holds >= maxHolds) break;
		if (removed.has(index)) continue;
		const note = notes[index];
		if (note.endTime || note.time < 2.4 || note.time > analysis.duration - 2) {
			continue;
		}
		if (rng() >= config.holdChance * 1.2) continue;
		const sustainThreshold = averageRms * 0.5;
		const offsets = [0.2, 0.4, 0.6, 0.8, 1.0, 1.25, 1.5];
		let lastSustained = 0;
		let sustainedCount = 0;
		let missesInRow = 0;
		for (const offset of offsets) {
			const value = rmsAt(analysis, note.time + offset);
			if (value > sustainThreshold) {
				lastSustained = offset;
				sustainedCount += 1;
				missesInRow = 0;
			} else {
				missesInRow += 1;
				if (sustainedCount > 0 && missesInRow >= 2) break;
			}
		}
		// 长度直接跟着“这一段声音还在持续多久”走，而不是固定 1 / 1.5 拍。
		if (sustainedCount < 2 || lastSustained < 0.35) continue;

		const desiredLength = clamp(lastSustained + 0.18, 0.45, 1.6);
		const snapped =
			analysis.beatOffset +
			Math.round(
				(note.time + desiredLength - analysis.beatOffset) / grid,
			) *
				grid;
		const endTime = Math.min(
			analysis.duration - 0.8,
			Math.max(note.time + 0.45, snapped),
		);
		if (endTime - note.time < 0.4) continue;
		if (laneHoldUntil[note.lane] > note.time + 0.02) continue;

		const conflicts: number[] = [];
		for (const otherIndex of byLane[note.lane]) {
			if (otherIndex === index || removed.has(otherIndex)) continue;
			const other = notes[otherIndex];
			if (
				other.time > note.time + 0.05 &&
				other.time < endTime + 0.12
			) {
				conflicts.push(otherIndex);
			}
		}
		// 长条占住这条轨道时，把同轨的几个点击让出来，而不是直接放弃长条。
		// 长条越长允许让出的同轨音符越多，但上限避免破坏整段键形。
		const maxConflicts = endTime - note.time > 0.9 ? 4 : 3;
		if (conflicts.length > maxConflicts) continue;
		for (const conflict of conflicts) removed.add(conflict);

		note.endTime = endTime;
		laneHoldUntil[note.lane] = endTime;
		holds += 1;
	}

	if (removed.size === 0) return notes;
	const kept = notes.filter((_, index) => !removed.has(index));
	kept.sort((a, b) => a.time - b.time || a.lane - b.lane);
	return kept.map((note, index) => ({ ...note, id: index }));
}

/* ── 兜底 ───────────────────────────────────────────────── */

function addFallbackNotes(
	notes: DraftNote[],
	analysis: AudioAnalysis,
	config: DifficultyConfig,
): DraftNote[] {
	if (notes.length >= 10) return notes;
	const averageRms =
		analysis.rms.reduce((sum, value) => sum + value, 0) /
		Math.max(1, analysis.rms.length);
	const grid = analysis.beatLength / config.subdivisions;
	const step = Math.max(grid, analysis.beatLength * 0.5);
	const lanes = [0, 3, 1, 2];
	let laneIndex = 0;
	for (
		let time = analysis.beatOffset + step;
		time < analysis.duration - 1.4;
		time += step
	) {
		if (time < 2.2) continue;
		if (rmsAt(analysis, time) < averageRms * 0.55) continue;
		if (notes.some((note) => Math.abs(note.time - time) < 0.08)) continue;
		const lane = lanes[laneIndex % lanes.length];
		laneIndex += 1;
		notes.push({ id: notes.length, lane, time });
		if (notes.length >= 900) break;
	}
	notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
	return notes.map((note, index) => ({ ...note, id: index }));
}

/* ── 难度系数 ───────────────────────────────────────────── */

/**
 * 难度系数 1.0 ~ 15.0（0.5 一档）
 *
 * 计算标准：
 * 1. 密度分：有效段落的 NPS（物量 / 首尾时长），基准 1.2 NPS，每 +1 NPS 约 +1 分
 * 2. BPM 分：80 BPM 起算，越高越难，最多 +2.4
 * 3. 时长分：30 秒后开始累积耐力分，最多 +1.2
 * 4. 键型丰富度：连续音群比例、和弦/三押比例、长条比例、轨道转换种类
 * 5. 可玩性扣分：同轨快速连打、同手快速连打、三押会略微增加实际难度
 *
 * 最终 raw 分四舍五入到 0.5，并夹在 1 ~ 15。
 */
function computeRating(
	notes: ChartNote[],
	analysis: AudioAnalysis,
): ChartRating {
	if (notes.length === 0) {
		return {
			value: 1,
			density: 0,
			bpm: 0,
			duration: 0,
			patterns: 0,
			playability: 0,
		};
	}
	const sorted = [...notes].sort((a, b) => a.time - b.time || a.lane - b.lane);
	const first = sorted[0].time;
	const last =
		sorted[sorted.length - 1].endTime ?? sorted[sorted.length - 1].time;
	const span = Math.max(1, last - first);
	const nps = sorted.length / span;

	let fastPairs = 0;
	let sameLaneFast = 0;
	let sameHandFast = 0;
	const transitions = new Set<string>();
	const laneCounts = [0, 0, 0, 0];
	for (let index = 0; index < sorted.length; index += 1) {
		const note = sorted[index];
		laneCounts[note.lane] += 1;
		const previous = index > 0 ? sorted[index - 1] : null;
		if (!previous) continue;
		const gap = note.time - previous.time;
		if (note.lane !== previous.lane) {
			transitions.add(`${previous.lane}-${note.lane}`);
		}
		if (gap > 0.001 && gap <= 0.28) {
			fastPairs += 1;
			if (note.lane === previous.lane) sameLaneFast += 1;
			if ((note.lane < 2) === (previous.lane < 2)) sameHandFast += 1;
		}
	}

	const timeGroups = new Map<number, number>();
	for (const note of sorted) {
		const key = Math.round(note.time * 1000);
		timeGroups.set(key, (timeGroups.get(key) ?? 0) + 1);
	}
	let chordNotes = 0;
	let tripleNotes = 0;
	let chordEvents = 0;
	for (const count of timeGroups.values()) {
		if (count >= 2) {
			chordEvents += 1;
			chordNotes += count;
		}
		if (count >= 3) tripleNotes += count;
	}
	const uniqueTimes = [...timeGroups.keys()].sort((a, b) => a - b);
	let jumpstreamChords = 0;
	for (let index = 0; index < uniqueTimes.length; index += 1) {
		const time = uniqueTimes[index];
		if ((timeGroups.get(time) ?? 0) < 2) continue;
		const previous = uniqueTimes[index - 1];
		const next = uniqueTimes[index + 1];
		if (
			(previous !== undefined && time - previous < 200) ||
			(next !== undefined && next - time < 200)
		) {
			jumpstreamChords += 1;
		}
	}

	const holdRatio =
		sorted.filter((note) => note.endTime !== undefined).length /
		sorted.length;
	const runRatio = fastPairs / Math.max(1, sorted.length - 1);
	const chordRatio = chordNotes / sorted.length;
	const tripleRatio = tripleNotes / sorted.length;
	const jumpstreamRatio =
		jumpstreamChords / Math.max(1, chordEvents);
	const jackRatio = sameLaneFast / sorted.length;
	const transitionVariety = transitions.size / 12;
	const sameLaneRate = sameLaneFast / Math.max(1, fastPairs);
	const sameHandRate = sameHandFast / Math.max(1, fastPairs);
	const playability = clamp(
		1 -
			(sameLaneRate * 0.9 +
				sameHandRate * 0.25 +
				tripleRatio * 1.2),
		0.2,
		1,
	);

	const densityScore =
		clamp((nps - 1.2) / 6, 0, 1.35) * 6;
	const bpmScore = clamp((analysis.bpm - 80) / 100, 0, 1.2) * 2;
	const durationScore = clamp((analysis.duration - 30) / 210, 0, 1.2);
	const patternScore =
		clamp(runRatio, 0, 1) * 1.8 +
		clamp(chordRatio, 0, 0.8) * 2.5 +
		clamp(holdRatio, 0, 0.5) * 1.2 +
		clamp(tripleRatio * 8, 0, 1) * 1.8 +
		clamp(jumpstreamRatio, 0, 1) * 2 +
		clamp(jackRatio * 6, 0, 1) * 1 +
		transitionVariety * 1.5;
	const playabilityPenalty = (1 - playability) * 1.2;
	const raw =
		1 +
		densityScore +
		bpmScore +
		durationScore +
		patternScore +
		playabilityPenalty;
	const value = clamp(Math.round(raw * 2) / 2, 1, 15);

	return {
		value,
		density: Math.round(densityScore * 10) / 10,
		bpm: Math.round(bpmScore * 10) / 10,
		duration: Math.round(durationScore * 10) / 10,
		patterns: Math.round(patternScore * 10) / 10,
		playability: Math.round(playabilityPenalty * 10) / 10,
	};
}

/* ── 入口 ───────────────────────────────────────────────── */

export function buildChart(
	analysis: AudioAnalysis,
	difficulty: Difficulty,
): Chart {
	const config = CONFIG[difficulty];
	const rng = mulberry32(
		(0x9e3779b9 ^
			Math.round(analysis.bpm * 131) ^
			difficulty.charCodeAt(0) * 7919 ^
			analysis.onsets.length * 17) >>>
			0,
	);

	const events = quantizeEvents(analysis, config);
	const barLength = analysis.beatLength * 4;
	const bars = buildBars(events, analysis, barLength);
	const selected = selectEvents(events, bars, analysis, config, rng);
	const strengths = events
		.map((event) => event.strength)
		.sort((a, b) => a - b);
	const baseCutoff = percentile(strengths, config.strengthPercentile);
	const flagged = flagChords(selected, config, rng, baseCutoff);
	let notes = assignLanes(flagged, analysis, config, rng);
	notes = addFallbackNotes(notes, analysis, config);
	notes = addHolds(notes, analysis, config, rng);
	notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
	notes = notes.map((note, index) => ({ ...note, id: index }));

	const holdCount = notes.filter(
		(note) => note.endTime !== undefined,
	).length;
	const first = notes[0]?.time ?? 0;
	const last =
		notes[notes.length - 1]?.endTime ??
		notes[notes.length - 1]?.time ??
		first;
	const span = Math.max(1, last - first);
	const ratingDetails = computeRating(notes, analysis);
	// 四难度系数区间：Basic 1–5、Normal 5–9、Hard 9–12、Master 12–15。
	const [ratingMin, ratingMax] = RATING_RANGE[difficulty];
	ratingDetails.value = clamp(
		ratingDetails.value,
		ratingMin,
		ratingMax,
	);

	return {
		notes,
		difficulty,
		bpm: analysis.bpm,
		beatOffset: analysis.beatOffset,
		beatLength: analysis.beatLength,
		duration: analysis.duration,
		holdCount,
		nps: notes.length / span,
		onsetCount: analysis.onsets.length,
		rating: ratingDetails.value,
		ratingDetails,
	};
}

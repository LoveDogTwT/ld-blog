/** 4K 自动写谱。先选真实起音和重音层数，再按小节联合搜索四轨指法。 */
import type {
	AudioAnalysis,
	Chart,
	ChartNote,
	ChartRating,
	Difficulty,
	OnsetEvent,
} from "./types";

interface Profile {
	divisions: number;
	gap: number;
	maxKeys: number;
	rows: number;
	chordShare: number;
	laneGap: number;
	holds: number;
}

const PROFILES: Record<Difficulty, Profile> = {
	basic: {
		divisions: 1,
		gap: 0.255,
		maxKeys: 4,
		rows: 4,
		chordShare: 0,
		laneGap: 0.38,
		holds: 0.07,
	},
	normal: {
		divisions: 2,
		gap: 0.142,
		maxKeys: 7,
		rows: 7,
		chordShare: 0.13,
		laneGap: 0.235,
		holds: 0.09,
	},
	hard: {
		divisions: 4,
		gap: 0.081,
		maxKeys: 13,
		rows: 13,
		chordShare: 0.28,
		laneGap: 0.145,
		holds: 0.07,
	},
	master: {
		divisions: 8,
		gap: 0.054,
		maxKeys: 22,
		rows: 24,
		chordShare: 0.56,
		laneGap: 0.096,
		holds: 0.065,
	},
};

function clamp(v: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, v));
}
function percentile(values: number[], fraction: number): number {
	values.sort((a, b) => a - b);
	return values[Math.floor(values.length * fraction)] ?? 0;
}

interface Row extends OnsetEvent {
	beat: number;
	accent: number;
	size: number;
}

function rmsAt(a: AudioAnalysis, time: number): number {
	return a.rms[Math.round(time * a.frameRate)] ?? 0;
}

// 只有同一拍内存在足够的三等分证据时，才切换到三连音网格。
function tripletBeats(a: AudioAnalysis): Set<number> {
	const evidence = new Map<number, Set<number>>();
	for (const onset of a.onsets) {
		const beat = (onset.time - a.beatOffset) / a.beatLength;
		const tick = Math.round(beat * 6);
		if (tick % 3 === 0 || Math.abs(beat * 6 - tick) > 0.23) continue;
		const index = Math.floor(beat);
		const ticks = evidence.get(index) ?? new Set<number>();
		ticks.add(tick);
		evidence.set(index, ticks);
	}
	const result = new Set<number>();
	for (const [index, ticks] of evidence) if (ticks.size >= 2) result.add(index);
	return result;
}

function collectBars(a: AudioAnalysis, profile: Profile): Map<number, Row[]> {
	const bars = new Map<number, Row[]>();
	const triplets = profile.divisions >= 4 ? tripletBeats(a) : new Set<number>();
	for (const onset of a.onsets) {
		const raw = (onset.time - a.beatOffset) / a.beatLength;
		const div = triplets.has(Math.floor(raw))
			? profile.divisions === 8
				? 6
				: 3
			: profile.divisions;
		const nearest = Math.round(raw * div) / div;
		const error = Math.abs(raw - nearest) * a.beatLength;
		// 对齐只修正小偏差。保留切分、摇摆、变速段的原始时间。
		const snap = error <= Math.min(0.026, (a.beatLength / div) * 0.33);
		const time = snap ? a.beatOffset + nearest * a.beatLength : onset.time;
		if (time < 0.08 || time > a.duration - 0.22) continue;
		const beat = snap ? nearest : raw;
		const index = Math.floor(beat / 4);
		const list = bars.get(index) ?? [];
		const pulse = Math.abs(beat - Math.round(beat)) < 0.065;
		const half = Math.abs(beat * 2 - Math.round(beat * 2)) < 0.13;
		const layers = 1 - Math.max(onset.low, onset.mid, onset.high);
		const accent =
			onset.strength +
			0.22 * onset.low +
			0.32 * layers +
			(pulse ? 0.32 : half ? 0.13 : 0);
		list.push({ ...onset, time, beat, accent, size: 1 });
		bars.set(index, list);
	}
	return bars;
}

function selectRows(
	rows: Row[],
	profile: Profile,
	intensity: number,
	lastTime: number,
): Row[] {
	const budget = Math.max(
		2,
		Math.round(profile.rows * clamp(0.6 + 0.4 * intensity, 0.72, 1.12)),
	);
	const selected: Row[] = [];
	const slots = new Set<number>();
	const ranked = rows
		.map((row) => {
			const tick = row.beat * profile.divisions;
			const distance = Math.abs(tick - Math.round(tick));
			const priority =
				row.accent + (profile.divisions <= 2 ? 1.7 : 0.26) * (0.5 - distance);
			return { row, priority, slot: Math.round(tick) };
		})
		.sort((a, b) => b.priority - a.priority || a.row.time - b.row.time);
	for (const { row, slot } of ranked) {
		if (selected.length >= budget) break;
		if (profile.divisions <= 2 && slots.has(slot)) continue;
		if (
			row.time - lastTime < profile.gap - 1e-6 ||
			selected.some(
				(other) => Math.abs(other.time - row.time) < profile.gap - 1e-6,
			)
		)
			continue;
		selected.push(row);
		slots.add(slot);
	}
	return selected.sort((a, b) => a.time - b.time);
}

// 训练语料仅表示四指组合及其前后关系，1–4 对应 D F J K，不包含音乐时间轴。
const DRILLS = {
	roll: ["1 3 2 4 1 3 2 4", "1 4 2 3 1 4 2 3", "1 3 2 4 2 3 1 4"],
	stair: ["1 2 3 4 1 2 3 4", "1 2 3 4 3 2 1 2 3 4", "1 3 4 2 1 3 4 2"],
	trill: ["1 3 1 3 2 4 2 4", "1 4 1 4 2 3 2 3", "1 2 1 2 3 4 3 4"],
	anchor: ["1 3 1 4 1 2 1 3", "2 4 2 3 2 1 2 4", "13 2 4 2 13 2 4 2"],
	jump: [
		"13 2 4 1 24 3 1 4",
		"14 2 13 4 23 1 24 3",
		"13 4 12 3 24 1 34 2",
		"14 2 3 1 24 3 2 4",
	],
	hand: [
		"123 4 13 2 134 2 14 3",
		"124 3 2 1 234 1 3 4",
		"134 2 14 3 124 3 24 1",
	],
	split: [
		"13 24 13 24 1 3 24 1",
		"14 23 14 23 4 1 23 4",
		"12 34 12 34 2 4 13 2",
	],
	jack: ["1 1 3 2 4 4 2 3", "2 2 4 1 3 3 1 4", "13 1 24 4 13 3 24 2"],
	chordJack: [
		"13 14 23 24 13 14 23 24",
		"14 14 23 23 13 13 24 24",
		"124 24 13 14 123 13 24 23",
	],
};
type Style = keyof typeof DRILLS;

// 每一行用四位掩码表示，条件概率以本行键数为条件。
// 按左右镜像与倒序扩充训练样例，未见过的前缀逐级退回到短上下文。
const LANES = Array.from({ length: 16 }, (_, mask) =>
	[0, 1, 2, 3].filter((lane) => mask & (1 << lane)),
);
const MASKS = [0, 1, 2, 3].map((size) =>
	LANES.map((_, i) => i).filter((i) => LANES[i].length === size),
);
type Model = Map<number, Float32Array>;
function train(drills: string[]): Model {
	const counts: Model = new Map();
	for (const drill of drills) {
		for (const mirror of [true, false]) {
			const masks = drill
				.split(" ")
				.map((token) =>
					[...token].reduce(
						(m, key) => m | (1 << (mirror ? 4 - Number(key) : Number(key) - 1)),
						0,
					),
				);
			for (const sequence of [masks, [...masks].reverse()]) {
				let history = 0;
				for (const mask of sequence) {
					for (const bits of [15, 255, 4095, 65535]) {
						const prefix = history & bits;
						if (!prefix) break;
						const key = prefix * 4 + LANES[mask].length;
						const row = counts.get(key) ?? new Float32Array(16);
						row[mask]++;
						row[0]++;
						counts.set(key, row);
						if (prefix === history) break;
					}
					history = ((history << 4) | mask) & 65535;
				}
			}
		}
	}
	for (const [key, row] of counts) {
		for (const mask of MASKS[key % 4])
			row[mask] = Math.log(
				(row[mask] + 0.35) / (row[0] + 0.35 * MASKS[key % 4].length),
			);
	}
	return counts;
}
const models = Object.fromEntries(
	(Object.keys(DRILLS) as Style[]).map(
		(style) => [style, train(DRILLS[style])] as const,
	),
) as Record<Style, Model>;

function chooseStyle(
	rows: Row[],
	index: number,
	intensity: number,
	difficulty: Difficulty,
): Style {
	const span = rows[rows.length - 1].time - rows[0].time;
	const gap = span / Math.max(1, rows.length - 1);
	const bass = rows.reduce((sum, r) => sum + r.low, 0) / rows.length;
	const phase = Math.abs(index) % 8;
	const treble = rows.reduce((sum, r) => sum + r.high, 0) / rows.length;
	if (rows.length < 4 || intensity < 0.62 || difficulty === "basic")
		return phase % 2 ? "roll" : "stair";
	if (difficulty === "master") {
		// 每个乐句留出单流段，按频段重心与速度切换指法。
		if (phase === 0) return treble > bass ? "roll" : "stair";
		if (phase === 4)
			return bass > 0.3 ? "anchor" : gap < 0.12 ? "stair" : "trill";
		if (gap >= 0.14 && gap <= 0.3 && bass > 0.18 && phase % 4 === 2)
			return "chordJack";
		if (gap >= 0.118 && gap <= 0.26 && phase === 5) return "jack";
		if (intensity >= 0.9 && phase % 3 === 1) return "hand";
		if (phase === 3 || (phase === 6 && gap >= 0.13)) return "split";
		if (intensity > 0.8) return "jump";
	}
	if (difficulty === "hard" && intensity > 0.8 && phase % 2) return "jump";
	return (["roll", "stair", "trill", "anchor"] as const)[phase % 4];
}

// 和弦优先落在重拍、多频段叠加处。跳流倾向隔行加键，双押交替段允许相邻双押。
function layer(
	rows: Row[],
	style: Style,
	profile: Profile,
	intensity: number,
): void {
	const dense = style === "split" || style === "chordJack";
	const singleStream = ["roll", "stair", "trill", "anchor"].includes(style);
	const share =
		profile.chordShare *
		clamp(intensity, 0.4, 1.18) *
		(dense ? 1.4 : singleStream && profile.divisions === 8 ? 0.38 : 1);
	let chords = Math.round(rows.length * share);
	let hands =
		style === "hand" ? Math.ceil(chords / 3) : style === "chordJack" ? 1 : 0;
	const ranked = rows
		.map((row, i) => ({
			row,
			i,
			score: row.accent + (!dense && i % 2 === 0 ? 0.36 : 0),
		}))
		.sort((a, b) => b.score - a.score);
	for (const { row, i } of ranked) {
		if (!chords) break;
		const before = rows[i - 1],
			after = rows[i + 1];
		if (row.strength < 0.27) continue;
		const left = row.time - (before?.time ?? -Infinity),
			right = (after?.time ?? Infinity) - row.time;
		if (
			((before?.size > 1 && left < 0.16) ||
				(after?.size > 1 && right < 0.16)) &&
			!dense
		)
			continue;
		if (
			hands > 0 &&
			row.accent >= 1.05 &&
			Math.min(left, right) >= 0.078 &&
			!(before?.size > 1 || after?.size > 1)
		) {
			row.size = 3;
			hands--;
		} else row.size = 2;
		chords--;
	}
}

interface Path {
	score: number;
	history: number;
	last: number[];
	counts: number[];
	masks: number[];
}

function transitions(model: Model, history: number, size: number) {
	for (const bits of [65535, 4095, 255, 15]) {
		const row = model.get((history & bits) * 4 + size);
		if (row) return row;
	}
	return undefined;
}

// 束搜索保留多个候选路径，避免一次贪心选轨堵住后面的三押。
// 即使跨小节也保留每根手指上次按下的时间。无解时先减和弦层数。
function place(
	rows: Row[],
	style: Style,
	start: Path,
	profile: Profile,
	notes: ChartNote[],
): Path {
	const model = models[style];
	const allowJack = style === "jack" || style === "chordJack";
	let paths = [start];
	let previousTime = notes.at(-1)?.time ?? -Infinity;
	for (const row of rows) {
		const gap = row.time - previousTime;
		const candidates: Path[] = [];
		for (let size = row.size; size >= 1 && !candidates.length; size--) {
			for (const path of paths) {
				const history = gap > 0.48 ? 0 : path.history;
				const likelihood = transitions(model, history, size);
				const prev = history & 15;
				const older = (history >> 4) & 15;
				const minUse = Math.min(...path.counts);
				for (const mask of MASKS[size]) {
					const lanes = LANES[mask];
					if (
						lanes.some((l) => row.time - path.last[l] < profile.laneGap - 1e-6)
					)
						continue;
					if (gap < 0.24 && mask & prev & older) continue;
					let score =
						path.score + (likelihood?.[mask] ?? -Math.log(MASKS[size].length));
					if (mask & prev) score -= allowJack ? 0.08 : gap < 0.19 ? 2.8 : 0.95;
					if (mask === prev && !allowJack) score -= 1;
					const sameHand = Boolean(mask & 3) === Boolean(prev & 3);
					if (size === 1 && LANES[prev].length === 1 && sameHand) score -= 0.32;
					if (mask === 3 || mask === 12)
						score -= style === "split" ? 0.15 : 0.65;
					// 限制同一两行无限循环，保留短交互和短双押交替。
					if (
						mask === older &&
						prev === ((history >> 8) & 15) &&
						mask === ((history >> 12) & 15)
					)
						score -= 2;
					const last = path.last.slice(),
						counts = path.counts.slice();
					for (const lane of lanes) {
						score += (lane === 0 || lane === 3 ? row.low : row.high) * 0.48;
						score -= (counts[lane] - minUse) * 0.16;
						counts[lane]++;
						last[lane] = row.time;
					}
					score -=
						Math.abs(counts[0] + counts[1] - counts[2] - counts[3]) * 0.085;
					candidates.push({
						score,
						history: ((history << 4) | mask) & 65535,
						last,
						counts,
						masks: [...path.masks, mask],
					});
				}
			}
		}
		if (!candidates.length) {
			// 极快的连续三押在指间隔内占满四轨，跳过无法演奏的一行。
			paths = paths.map((p) => ({ ...p, masks: [...p.masks, 0] }));
			continue;
		}
		paths = candidates.sort((a, b) => b.score - a.score).slice(0, 8);
		previousTime = row.time;
	}
	const best = paths[0];
	best.masks.forEach((mask, i) => {
		for (const lane of LANES[mask])
			notes.push({ id: notes.length, lane, time: rows[i].time });
	});
	return { ...best, masks: [], score: 0 };
}

function arrange(
	a: AudioAnalysis,
	difficulty: Difficulty,
	profile: Profile,
): ChartNote[] {
	const bars = collectBars(a, profile);
	const energies = Array.from(
		bars.values(),
		(rows) => rows.reduce((sum, r) => sum + rmsAt(a, r.time), 0) / rows.length,
	);
	const ref = Math.max(1e-6, percentile([...energies], 0.72));
	const densityRef = Math.max(
		1,
		percentile(
			Array.from(bars.values(), (rows) => rows.length),
			0.72,
		),
	);
	const notes: ChartNote[] = [];
	let path: Path = {
		score: 0,
		history: 0,
		last: Array(4).fill(-Infinity),
		counts: [0, 0, 0, 0],
		masks: [],
	};
	let bar = 0;
	const recent: number[] = [];
	for (const [index, events] of bars) {
		const intensity = clamp(
			(0.58 * energies[bar++]) / ref + (0.42 * events.length) / densityRef,
			0.25,
			1.4,
		);
		const rows = selectRows(
			events,
			profile,
			intensity,
			notes.at(-1)?.time ?? -Infinity,
		);
		if (!rows.length) continue;
		const style = chooseStyle(rows, index, intensity, difficulty);
		layer(rows, style, profile, intensity);
		// 在滚动一秒的预算里先给后续起音预留单键，避免加和弦挤掉整串尾音。
		const playable: Row[] = [];
		for (const [i, row] of rows.entries()) {
			while (recent.length && row.time - recent[0] >= 1 - 1e-6) recent.shift();
			let room = profile.maxKeys - recent.length;
			for (
				let j = i + 1;
				j < rows.length && rows[j].time - row.time < 1 - 1e-6;
				j++
			) {
				const earlier = recent.filter(
					(t) => rows[j].time - t < 1 - 1e-6,
				).length;
				room = Math.min(room, Math.max(1, profile.maxKeys - earlier - (j - i)));
			}
			row.size = Math.min(row.size, room);
			if (row.size < 1) continue;
			for (let i = 0; i < row.size; i++) recent.push(row.time);
			playable.push(row);
		}
		path = place(playable, style, path, profile, notes);
	}
	return notes;
}

// 长条只使用持续有声的同轨空档，尾端预留松手时间，不删点击。
function addHolds(
	notes: ChartNote[],
	a: AudioAnalysis,
	profile: Profile,
): number {
	const next = Array(4).fill(Infinity);
	const choices: { note: ChartNote; end: number; score: number }[] = [];
	const unit = a.beatLength / 2;
	for (let i = notes.length - 1; i >= 0; i--) {
		const note = notes[i];
		const limit = Math.min(
			next[note.lane] - 0.16,
			note.time + 1.6,
			a.duration - 0.22,
		);
		next[note.lane] = note.time;
		const level = rmsAt(a, note.time + 0.04);
		if (limit - note.time < 0.36 || level < 0.0001) continue;
		let t = note.time + 0.06;
		while (t <= limit && rmsAt(a, t) > level * 0.42) t += 0.04;
		const length =
			Math.floor((Math.min(limit, t) - note.time + 1e-6) / unit) * unit;
		if (length < 0.36) continue;
		const distance = Math.abs(
			(note.time - a.beatOffset) / a.beatLength -
				Math.round((note.time - a.beatOffset) / a.beatLength),
		);
		choices.push({
			note,
			end: note.time + length,
			score: length + Math.min(level, 0.4) - distance,
		});
	}
	// 按时间标记已占用的区间，避免跨分段边界叠放长条。
	// 长条期间至多再按双键，以免三押变为四指同时占用。
	const occupied = new Uint8Array(Math.ceil(a.duration * 100) + 1);
	for (let i = 2; i < notes.length; i++) {
		if (notes[i].time === notes[i - 2].time) {
			occupied[Math.round(notes[i].time * 100)] = 1;
		}
	}
	const quota = Math.floor(notes.length * profile.holds);
	let count = 0;
	for (const { note, end } of choices.sort((a, b) => b.score - a.score)) {
		if (count >= quota) break;
		const from = Math.round(note.time * 100);
		const to = Math.round(end * 100) + 1;
		if (occupied.subarray(from, to).includes(1)) continue;
		const rest = Math.round(a.beatLength * 100);
		occupied.fill(1, Math.max(0, from - rest), to + rest);
		note.endTime = end;
		count++;
	}
	return count;
}

// 使用全曲平均与繁忙段的两秒窗口，按每根手指的实际间隔统计纵连。
// 档位只控制如何制谱，不给稀疏的 Master 强行保底 12 级。
function rate(
	notes: ChartNote[],
	nps: number,
	span: number,
	a: AudioAnalysis,
	holdCount: number,
): ChartRating {
	const windows: number[] = [];
	let left = 0,
		extras = 0,
		triples = 0,
		jacks = 0;
	const last = [-Infinity, -Infinity, -Infinity, -Infinity];
	for (const [i, note] of notes.entries()) {
		while (note.time - notes[left].time >= 2 - 1e-6) left++;
		if (i === notes.length - 1 || note.time !== notes[i + 1].time)
			windows.push((i - left + 1) / 2);
		if (notes[i - 1]?.time === note.time) extras++;
		if (notes[i - 2]?.time === note.time) triples++;
		if (note.time - last[note.lane] < 0.19) jacks++;
		last[note.lane] = note.time;
	}
	const busy = percentile(windows, 0.9);
	const count = Math.max(1, notes.length);
	const density = nps * 0.78 + busy * 0.38;
	const bpm = clamp((a.bpm - 90) / 100, 0, 1) * Math.min(1, nps / 5);
	const duration = clamp(span / 240, 0, 1) * Math.min(1, nps / 6);
	const patterns = (extras * 4 + triples * 6 + holdCount * 2) / count;
	const playability = Math.min(1.5, (jacks * 6) / count);
	const raw = 0.5 + density + bpm + duration + patterns + playability;
	// 高密度谱面的分数增幅放缓，给持续爆发段留出区分空间。
	const value = clamp(
		Math.round((raw <= 9 ? raw : 9 + (raw - 9) * 0.68) * 2) / 2,
		1,
		15,
	);
	return { value, density, bpm, duration, patterns, playability };
}

export function buildChart(
	analysis: AudioAnalysis,
	difficulty: Difficulty,
): Chart {
	const profile = PROFILES[difficulty];
	const notes = arrange(analysis, difficulty, profile);
	const holdCount = addHolds(notes, analysis, profile);
	const last = notes.reduce((end, n) => Math.max(end, n.endTime ?? n.time), 0);
	const span = Math.max(1, last - (notes[0]?.time ?? 0));
	const nps = notes.length / span;
	let peakNps = 0;
	let left = 0;
	for (const [i, note] of notes.entries()) {
		while (note.time - notes[left].time >= 1 - 1e-6) left++;
		peakNps = Math.max(peakNps, i - left + 1);
	}
	const ratingDetails = rate(notes, nps, span, analysis, holdCount);
	return {
		notes,
		difficulty,
		bpm: analysis.bpm,
		beatOffset: analysis.beatOffset,
		beatLength: analysis.beatLength,
		duration: analysis.duration,
		holdCount,
		nps,
		peakNps,
		onsetCount: analysis.onsets.length,
		rating: ratingDetails.value,
		ratingDetails,
	};
}

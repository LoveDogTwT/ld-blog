/**
 * AIGO BEAT ! —— 共享类型
 *
 * 谱面只在内存里存在：音频与 Chart 都不写入 localStorage / IndexedDB。
 */

export type Difficulty = "basic" | "normal" | "hard" | "master";

export interface OnsetEvent {
	/** 相对歌曲开头的秒数 */
	time: number;
	/** 归一化起音强度，多频带同时起音时可大于 1 */
	strength: number;
	low: number;
	mid: number;
	high: number;
}

export interface AudioAnalysis {
	duration: number;
	/** 检测到的 BPM */
	bpm: number;
	/** 第一拍在歌曲内的秒数，[0, beat) */
	beatOffset: number;
	/** 一拍的秒数 */
	beatLength: number;
	/** RMS / 起音包络的帧率（帧 / 秒） */
	frameRate: number;
	rms: Float32Array;
	low: Float32Array;
	mid: Float32Array;
	high: Float32Array;
	onsets: OnsetEvent[];
}

export interface ChartNote {
	id: number;
	/** 0 ~ 3，对应 D F J K */
	lane: number;
	/** 相对歌曲开头的秒数 */
	time: number;
	/** 长条结束时间；普通音符为 undefined */
	endTime?: number;
}

export interface ChartRating {
	/** 1.0 ~ 15.0，步进 0.5 */
	value: number;
	/** 平均密度和繁忙段密度分 */
	density: number;
	/** BPM 分 */
	bpm: number;
	/** 时长耐力分 */
	duration: number;
	/** 键型丰富度分 */
	patterns: number;
	/** 同指快速连打的额外负担 */
	playability: number;
}

export interface Chart {
	notes: ChartNote[];
	difficulty: Difficulty;
	bpm: number;
	beatOffset: number;
	beatLength: number;
	duration: number;
	holdCount: number;
	/** 有效段落的每秒音符数 */
	nps: number;
	/** 任意连续一秒内最多需要按下的键数 */
	peakNps: number;
	/** 检测到的起音数量，用于展示分析质量 */
	onsetCount: number;
	/** 综合难度系数，1.0 ~ 15.0，0.5 一档 */
	rating: number;
	ratingDetails: ChartRating;
}

export type JudgementKind =
	| "critical"
	| "perfect"
	| "great"
	| "good"
	| "miss"
	| "break";

export interface JudgementStats {
	critical: number;
	perfect: number;
	great: number;
	good: number;
	miss: number;
	/** 长条提前松手次数 */
	breakCount: number;
	maxCombo: number;
	score: number;
	accuracy: number;
	/** 成功击打相对谱面的平均偏差（ms，正数偏晚） */
	meanDelta: number;
	noteCount: number;
	holdCount: number;
}

export interface JudgeEvent {
	kind: JudgementKind;
	/** 输入相对谱面时间的偏差（ms） */
	deltaMs: number;
	combo: number;
}

export interface HudState {
	score: number;
	accuracy: number;
	combo: number;
	maxCombo: number;
	progress: number;
	critical: number;
	perfect: number;
	great: number;
	good: number;
	miss: number;
}

export interface EngineSettings {
	offsetMs: number;
	speed: number;
	volume: number;
}

export interface StoredSettings {
	offsetMs: number;
	speed: number;
	volume: number;
	difficulty: Difficulty;
}

export const DEFAULT_SETTINGS: StoredSettings = {
	offsetMs: 0,
	speed: 4.5,
	volume: 70,
	difficulty: "normal",
};

export const LANE_KEYS = ["d", "f", "j", "k"] as const;
export const LANE_LABELS = ["D", "F", "J", "K"] as const;
export const LANE_COLORS = [
	"#8cc6ff",
	"#ff9ec4",
	"#8fe3c6",
	"#bbabff",
] as const;
export const LANE_COLORS_DEEP = [
	"#4f8fe8",
	"#e8739f",
	"#5fbfa5",
	"#8e7ce0",
] as const;

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
	basic: "Basic",
	normal: "Normal",
	hard: "Hard",
	master: "Master",
};

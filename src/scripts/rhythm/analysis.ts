/**
 * 采音 / 节拍分析
 *
 * 改进点：
 * - SuperFlux 式频谱通量（与前后频点的上一帧最大值比较，抑制颤音误报）
 * - 低 / 中 / 高三个频段分别做自适应峰值检测，再合并成起音事件
 * - 局部均值 + 标准差阈值，适应前奏、主歌、副歌不同响度
 * - 抛物线插值细化起音时间，供谱面按网格对齐
 *
 * 谱面生成在 chart.ts，分析结果只负责“哪里响了、哪个频段响得强”。
 */

import type { AudioAnalysis, OnsetEvent } from "./types";

const TARGET_SR = 22050;
const FFT_SIZE = 1024;
const HOP = 256;
const FFT_BINS = FFT_SIZE >> 1;
const FRAME_RATE = TARGET_SR / HOP;
const ANALYSIS_CHUNK = 192;
/** 频谱通量峰值相对真实起音的系统性提前量，实测约 16ms。 */
const ONSET_TIME_OFFSET = 0.016;

interface AnalysisOptions {
	onProgress?: (label: string, progress: number) => void;
	shouldAbort?: () => boolean;
}

interface EnvelopeResult {
	low: Float32Array;
	mid: Float32Array;
	high: Float32Array;
	rms: Float32Array;
	combined: Float32Array;
}

type BandName = "combined" | "low" | "mid" | "high";

interface BandPeak {
	frame: number;
	time: number;
	value: number;
	strength: number;
	band: BandName;
}

interface PeakConfig {
	radiusSeconds: number;
	stdFactor: number;
	floorFactor: number;
	minGapSeconds: number;
	weight: number;
}

const PEAK_CONFIG: Record<BandName, PeakConfig> = {
	combined: {
		radiusSeconds: 0.3,
		stdFactor: 0.8,
		floorFactor: 0.012,
		minGapSeconds: 0.052,
		weight: 1,
	},
	low: {
		radiusSeconds: 0.32,
		stdFactor: 0.65,
		floorFactor: 0.014,
		minGapSeconds: 0.07,
		weight: 1.12,
	},
	mid: {
		radiusSeconds: 0.3,
		stdFactor: 0.72,
		floorFactor: 0.012,
		minGapSeconds: 0.064,
		weight: 1,
	},
	high: {
		radiusSeconds: 0.26,
		stdFactor: 0.86,
		floorFactor: 0.018,
		minGapSeconds: 0.05,
		weight: 0.86,
	},
};

function clamp(value: number, min: number, max: number): number {
	return value < min ? min : value > max ? max : value;
}

function percentile(sorted: number[], p: number): number {
	if (sorted.length === 0) return 0;
	const index = clamp(Math.floor(sorted.length * p), 0, sorted.length - 1);
	return sorted[index];
}

function yieldToMain(): Promise<void> {
	// MessageChannel 任务不会被后台标签页的定时器节流拖到 1 秒，
	// 同时仍会真正让出事件循环，让界面有机会刷新进度。
	const channel = new MessageChannel();
	return new Promise((resolve) => {
		channel.port1.onmessage = () => {
			channel.port1.close();
			resolve();
		};
		channel.port2.postMessage(0);
	});
}

/* ── FFT ────────────────────────────────────────────────── */

class FFT {
	private readonly size: number;
	private readonly cosTable: Float32Array;
	private readonly sinTable: Float32Array;
	private readonly reverse: Uint32Array;

	constructor(size: number) {
		this.size = size;
		const half = size >> 1;
		this.cosTable = new Float32Array(half);
		this.sinTable = new Float32Array(half);
		for (let i = 0; i < half; i += 1) {
			const angle = (-2 * Math.PI * i) / size;
			this.cosTable[i] = Math.cos(angle);
			this.sinTable[i] = Math.sin(angle);
		}

		const bits = Math.log2(size);
		this.reverse = new Uint32Array(size);
		for (let i = 0; i < size; i += 1) {
			let value = i;
			let reversed = 0;
			for (let bit = 0; bit < bits; bit += 1) {
				reversed = (reversed << 1) | (value & 1);
				value >>= 1;
			}
			this.reverse[i] = reversed;
		}
	}

	transform(real: Float32Array, imag: Float32Array): void {
		const n = this.size;
		const reverse = this.reverse;
		for (let i = 0; i < n; i += 1) {
			const j = reverse[i];
			if (j > i) {
				const tr = real[i];
				real[i] = real[j];
				real[j] = tr;
				const ti = imag[i];
				imag[i] = imag[j];
				imag[j] = ti;
			}
		}

		for (let length = 2; length <= n; length <<= 1) {
			const half = length >> 1;
			const step = n / length;
			for (let start = 0; start < n; start += length) {
				for (let j = 0; j < half; j += 1) {
					const tableIndex = j * step;
					const cos = this.cosTable[tableIndex];
					const sin = this.sinTable[tableIndex];
					const even = start + j;
					const odd = even + half;
					const tr = real[odd] * cos - imag[odd] * sin;
					const ti = real[odd] * sin + imag[odd] * cos;
					real[odd] = real[even] - tr;
					imag[odd] = imag[even] - ti;
					real[even] += tr;
					imag[even] += ti;
				}
			}
		}
	}
}

/* ── 预处理 ─────────────────────────────────────────────── */

function toMono(buffer: AudioBuffer): Float32Array {
	const targets = Math.max(1, Math.floor(buffer.duration * TARGET_SR));
	const channels = Math.min(2, buffer.numberOfChannels);
	const source: Float32Array[] = [];
	for (let channel = 0; channel < channels; channel += 1) {
		source.push(buffer.getChannelData(channel));
	}

	const ratio = buffer.sampleRate / TARGET_SR;
	const mono = new Float32Array(targets);
	for (let i = 0; i < targets; i += 1) {
		const position = i * ratio;
		const index = Math.floor(position);
		const fraction = position - index;
		let sample = 0;
		for (let channel = 0; channel < channels; channel += 1) {
			const data = source[channel];
			const a = data[index] ?? 0;
			const b = data[index + 1] ?? a;
			sample += a + (b - a) * fraction;
		}
		mono[i] = sample / channels;
	}
	return mono;
}

function makeHann(size: number): Float32Array {
	const window = new Float32Array(size);
	for (let i = 0; i < size; i += 1) {
		window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
	}
	return window;
}

/* ── 频谱通量 ───────────────────────────────────────────── */

async function buildEnvelopes(
	mono: Float32Array,
	options: AnalysisOptions,
): Promise<EnvelopeResult> {
	const frameCount = Math.max(
		1,
		Math.floor(Math.max(0, mono.length - FFT_SIZE) / HOP) + 1,
	);
	const low = new Float32Array(frameCount);
	const mid = new Float32Array(frameCount);
	const high = new Float32Array(frameCount);
	const rms = new Float32Array(frameCount);
	const combined = new Float32Array(frameCount);

	const fft = new FFT(FFT_SIZE);
	const hann = makeHann(FFT_SIZE);
	const real = new Float32Array(FFT_SIZE);
	const imag = new Float32Array(FFT_SIZE);
	const windowed = new Float32Array(FFT_SIZE);
	const previousLog = new Float32Array(FFT_BINS);
	const currentLog = new Float32Array(FFT_BINS);
	const binHz = TARGET_SR / FFT_SIZE;

	const lowStart = Math.max(1, Math.round(30 / binHz));
	const lowEnd = Math.round(160 / binHz);
	const midStart = lowEnd + 1;
	const midEnd = Math.round(2000 / binHz);
	const highStart = midEnd + 1;
	const highEnd = Math.min(FFT_BINS - 1, Math.round(8000 / binHz));
	const lowBins = Math.max(1, lowEnd - lowStart + 1);
	const midBins = Math.max(1, midEnd - midStart + 1);
	const highBins = Math.max(1, highEnd - highStart + 1);

	for (let frame = 0; frame < frameCount; frame += 1) {
		const start = frame * HOP;
		let sumSquares = 0;
		for (let i = 0; i < FFT_SIZE; i += 1) {
			const sample = mono[start + i] ?? 0;
			sumSquares += sample * sample;
			windowed[i] = sample * hann[i];
		}
		rms[frame] = Math.sqrt(sumSquares / FFT_SIZE);

		real.set(windowed);
		imag.fill(0);
		fft.transform(real, imag);

		let lowFlux = 0;
		let midFlux = 0;
		let highFlux = 0;
		for (let bin = 1; bin < FFT_BINS; bin += 1) {
			const magnitude =
				Math.sqrt(real[bin] * real[bin] + imag[bin] * imag[bin]) /
				FFT_SIZE;
			const logMagnitude = Math.log1p(magnitude * 12);
			currentLog[bin] = logMagnitude;

			// SuperFlux：和上一帧邻近频点的最大值比较，减少颤音/弯音的误报。
			const reference = Math.max(
				previousLog[bin - 1] ?? 0,
				previousLog[bin],
				previousLog[bin + 1] ?? 0,
			);
			const difference = logMagnitude - reference;
			if (difference <= 0) continue;

			if (bin >= lowStart && bin <= lowEnd) {
				lowFlux += difference;
			} else if (bin >= midStart && bin <= midEnd) {
				midFlux += difference;
			} else if (bin >= highStart && bin <= highEnd) {
				highFlux += difference;
			}
		}

		low[frame] = lowFlux / lowBins;
		mid[frame] = midFlux / midBins;
		high[frame] = highFlux / highBins;
		combined[frame] = low[frame] * 1.22 + mid[frame] + high[frame] * 0.74;
		previousLog.set(currentLog);

		if (frame % ANALYSIS_CHUNK === 0) {
			if (options.shouldAbort?.()) {
				throw new DOMException("Analysis aborted", "AbortError");
			}
			options.onProgress?.("正在分析节拍", 0.08 + (frame / frameCount) * 0.74);
			await yieldToMain();
		}
	}

	options.onProgress?.("正在检测起音", 0.84);
	await yieldToMain();

	return { low, mid, high, rms, combined };
}

function smoothEnvelope(values: Float32Array, radius: number): Float32Array {
	const output = new Float32Array(values.length);
	if (values.length === 0) return output;
	const window = radius * 2 + 1;
	let sum = 0;
	for (let i = 0; i < values.length; i += 1) {
		sum += values[i];
		if (i >= window) sum -= values[i - window];
		output[i] = sum / Math.min(i + 1, window);
	}
	return output;
}

interface LocalStats {
	mean: Float32Array;
	std: Float32Array;
}

function localStats(values: Float32Array, radius: number): LocalStats {
	const count = values.length;
	const mean = new Float32Array(count);
	const std = new Float32Array(count);
	const prefix = new Float64Array(count + 1);
	const prefixSquares = new Float64Array(count + 1);
	for (let i = 0; i < count; i += 1) {
		prefix[i + 1] = prefix[i] + values[i];
		prefixSquares[i + 1] = prefixSquares[i] + values[i] * values[i];
	}
	for (let i = 0; i < count; i += 1) {
		const from = Math.max(0, i - radius);
		const to = Math.min(count - 1, i + radius);
		const size = to - from + 1;
		const average = (prefix[to + 1] - prefix[from]) / size;
		const squareAverage =
			(prefixSquares[to + 1] - prefixSquares[from]) / size;
		mean[i] = average;
		std[i] = Math.sqrt(Math.max(0, squareAverage - average * average));
	}
	return { mean, std };
}

function detectBandPeaks(
	values: Float32Array,
	band: BandName,
	config: PeakConfig,
): BandPeak[] {
	const count = values.length;
	if (count < 8) return [];
	const smoothed = smoothEnvelope(values, 1);
	const radius = Math.max(6, Math.round(FRAME_RATE * config.radiusSeconds));
	const stats = localStats(smoothed, radius);
	let globalMax = 0;
	for (let i = 0; i < count; i += 1) {
		globalMax = Math.max(globalMax, smoothed[i]);
	}
	if (globalMax <= 0) return [];

	const minGap = Math.max(2, Math.round(FRAME_RATE * config.minGapSeconds));
	const peaks: BandPeak[] = [];
	let lastFrame = -minGap * 2;

	for (let frame = 3; frame < count - 3; frame += 1) {
		const value = smoothed[frame];
		const threshold =
			stats.mean[frame] * 1.18 +
			stats.std[frame] * config.stdFactor +
			globalMax * config.floorFactor;
		if (value <= threshold) continue;
		if (value < smoothed[frame - 1] || value < smoothed[frame + 1]) continue;
		if (frame - lastFrame < minGap) {
			const previous = peaks[peaks.length - 1];
			if (previous && value > previous.value) {
				previous.frame = frame;
				previous.value = value;
				previous.band = band;
				lastFrame = frame;
			}
			continue;
		}
		let shift = 0;
		const left = smoothed[frame - 1];
		const middle = smoothed[frame];
		const right = smoothed[frame + 1];
		const denominator = left - 2 * middle + right;
		if (Math.abs(denominator) > 1e-9) {
			shift = clamp((0.5 * (left - right)) / denominator, -1, 1);
		}
		peaks.push({
			frame,
			time: (frame + shift) / FRAME_RATE + ONSET_TIME_OFFSET,
			value,
			strength: Math.max(0, value - stats.mean[frame]),
			band,
		});
		lastFrame = frame;
	}

	if (peaks.length === 0) return [];
	const strengths = peaks.map((peak) => peak.strength).sort((a, b) => a - b);
	const reference = Math.max(0.0001, percentile(strengths, 0.9));
	for (const peak of peaks) {
		peak.strength = clamp(peak.strength / reference, 0, 1.3);
	}
	return peaks;
}

function sampleBandMax(
	values: Float32Array,
	frame: number,
	radius = 1,
): number {
	let max = 0;
	const from = Math.max(0, frame - radius);
	const to = Math.min(values.length - 1, frame + radius);
	for (let i = from; i <= to; i += 1) {
		max = Math.max(max, values[i]);
	}
	return max;
}

function pickOnsets(envelopes: EnvelopeResult): OnsetEvent[] {
	const bands: Array<[BandName, Float32Array]> = [
		["combined", envelopes.combined],
		["low", envelopes.low],
		["mid", envelopes.mid],
		["high", envelopes.high],
	];
	const candidates: BandPeak[] = [];
	for (const [band, values] of bands) {
		candidates.push(
			...detectBandPeaks(values, band, PEAK_CONFIG[band]),
		);
	}
	if (candidates.length === 0) return [];

	candidates.sort((a, b) => a.time - b.time);
	const merged: OnsetEvent[] = [];
	let group: BandPeak[] = [];

	const flush = (): void => {
		if (group.length === 0) return;
		// 取综合通量最强的时间点；再采样三个频段，保留“这是鼓还是镲”的信息。
		let strongest = group[0];
		let strongestScore = -1;
		for (const peak of group) {
			const score =
				sampleBandMax(envelopes.combined, peak.frame, 1) *
				PEAK_CONFIG[peak.band].weight;
			if (score > strongestScore) {
				strongestScore = score;
				strongest = peak;
			}
		}
		const low = sampleBandMax(envelopes.low, strongest.frame, 2);
		const mid = sampleBandMax(envelopes.mid, strongest.frame, 2);
		const high = sampleBandMax(envelopes.high, strongest.frame, 2);
		const combinedValue = sampleBandMax(
			envelopes.combined,
			strongest.frame,
			2,
		);
		merged.push({
			time: strongest.time,
			strength: combinedValue,
			low,
			mid,
			high,
		});
		group = [];
	};

	for (const peak of candidates) {
		const last = group[group.length - 1];
		if (last && peak.time - last.time > 0.045) {
			flush();
		}
		group.push(peak);
	}
	flush();

	if (merged.length === 0) return [];
	const values = merged.map((event) => event.strength).sort((a, b) => a - b);
	const reference = Math.max(0.00001, percentile(values, 0.9));
	for (const event of merged) {
		// 三个频段归一化成比例，写谱时可以直接判断“这一下更像鼓还是镲”。
		const total = event.low + event.mid + event.high;
		if (total > 1e-6) {
			event.low /= total;
			event.mid /= total;
			event.high /= total;
		}
		event.strength = clamp(event.strength / reference, 0, 1.3);
	}
	return merged.filter((event) => event.strength >= 0.025);
}

/* ── BPM / 拍点 ─────────────────────────────────────────── */

interface TempoResult {
	bpm: number;
	beatOffset: number;
	beatLength: number;
}

/**
 * 用已经检测到的起音做一次加权最小二乘拟合：
 * time = offset + beatIndex * beatLength
 *
 * 自相关只能给到“帧”级 BPM（22.05k / 256 帧率下约 0.8% 误差），
 * 对 3 分钟的歌会累积到半拍以上。这里只用落在拍点附近的起音重新拟合，
 * 可以把 BPM 和相位一起收紧，避免谱面越到后面越飘。
 */
function refineTempoWithOnsets(
	onsets: OnsetEvent[],
	bpm: number,
	beatOffset: number,
): TempoResult {
	let beatLength = 60 / bpm;
	let offset = beatOffset;
	if (onsets.length < 8) {
		return { bpm, beatOffset, beatLength };
	}

	for (let iteration = 0; iteration < 3; iteration += 1) {
		let weightSum = 0;
		let weightK = 0;
		let weightT = 0;
		let weightKK = 0;
		let weightKT = 0;
		let count = 0;
		for (const onset of onsets) {
			const beatIndex = Math.round(
				(onset.time - offset) / beatLength,
			);
			if (beatIndex < 0) continue;
			const predicted = offset + beatIndex * beatLength;
			if (Math.abs(onset.time - predicted) > beatLength * 0.22) {
				continue;
			}
			const weight = clamp(onset.strength, 0.25, 1.25);
			weightSum += weight;
			weightK += weight * beatIndex;
			weightT += weight * onset.time;
			weightKK += weight * beatIndex * beatIndex;
			weightKT += weight * beatIndex * onset.time;
			count += 1;
		}
		if (count < 8) break;
		const denominator = weightSum * weightKK - weightK * weightK;
		if (Math.abs(denominator) < 1e-9) break;
		const fittedLength =
			(weightSum * weightKT - weightK * weightT) / denominator;
		const fittedOffset =
			(weightT - fittedLength * weightK) / weightSum;
		if (!Number.isFinite(fittedLength) || fittedLength <= 0) break;
		if (Math.abs(fittedLength - beatLength) > beatLength * 0.06) {
			break;
		}
		beatLength = fittedLength;
		offset =
			((fittedOffset % beatLength) + beatLength) % beatLength;
	}

	const refinedBpm = 60 / beatLength;
	if (refinedBpm < 65 || refinedBpm > 190) {
		return { bpm, beatOffset, beatLength: 60 / bpm };
	}
	return { bpm: refinedBpm, beatOffset: offset, beatLength };
}

function detectTempo(
	envelopes: EnvelopeResult,
	onsets: OnsetEvent[],
	duration: number,
): TempoResult {
	const history = smoothEnvelope(envelopes.combined, 1);
	const stats = localStats(history, Math.round(FRAME_RATE * 0.18));
	const envelope = new Float32Array(history.length);
	for (let i = 0; i < history.length; i += 1) {
		envelope[i] = Math.max(0, history[i] - stats.mean[i] * 0.92);
	}

	const minBpm = 55;
	const maxBpm = 200;
	const minLag = Math.max(2, Math.floor((FRAME_RATE * 60) / maxBpm));
	const maxLag = Math.min(
		Math.floor(envelope.length * 0.6),
		Math.ceil((FRAME_RATE * 60) / minBpm),
	);

	if (maxLag <= minLag) {
		return { bpm: 120, beatOffset: 0, beatLength: 0.5 };
	}

	const acf = new Float32Array(maxLag + 1);
	let energy = 0;
	for (let i = 0; i < envelope.length; i += 1) {
		energy += envelope[i] * envelope[i];
	}
	if (energy <= 1e-9) {
		return { bpm: 120, beatOffset: 0, beatLength: 0.5 };
	}

	const stride = envelope.length > 12000 ? 2 : 1;
	for (let lag = minLag; lag <= maxLag; lag += 1) {
		let sum = 0;
		let samples = 0;
		for (let i = 0; i + lag < envelope.length; i += stride) {
			sum += envelope[i] * envelope[i + lag];
			samples += 1;
		}
		acf[lag] = samples > 0 ? sum / samples : 0;
	}

	let acfMax = 0;
	for (let lag = minLag; lag <= maxLag; lag += 1) {
		acfMax = Math.max(acfMax, acf[lag]);
	}
	if (acfMax <= 0) {
		return { bpm: 120, beatOffset: 0, beatLength: 0.5 };
	}
	for (let lag = minLag; lag <= maxLag; lag += 1) {
		acf[lag] /= acfMax;
	}

	const candidates: number[] = [];
	for (let lag = minLag + 1; lag < maxLag; lag += 1) {
		if (acf[lag] < 0.12) continue;
		if (acf[lag] >= acf[lag - 1] && acf[lag] >= acf[lag + 1]) {
			candidates.push(lag);
		}
	}
	candidates.sort((a, b) => acf[b] - acf[a]);
	if (candidates.length === 0) {
		candidates.push(
			clamp(Math.round((FRAME_RATE * 60) / 120), minLag, maxLag),
		);
	}
	candidates.length = Math.min(candidates.length, 6);

	const interpolateAcf = (lag: number): number => {
		if (lag < minLag || lag > maxLag) return 0;
		const lower = Math.floor(lag);
		const upper = Math.min(maxLag, lower + 1);
		const fraction = lag - lower;
		return acf[lower] * (1 - fraction) + acf[upper] * fraction;
	};

	let bestBpm = 120;
	let bestScore = -1;
	const refineLag = (lag: number): number => {
		const center = clamp(
			Math.round(lag),
			minLag + 1,
			maxLag - 1,
		);
		const left = acf[center - 1];
		const middle = acf[center];
		const right = acf[center + 1];
		const denominator = left - 2 * middle + right;
		const shift =
			Math.abs(denominator) > 1e-9
				? clamp((0.5 * (left - right)) / denominator, -0.5, 0.5)
				: 0;
		return clamp(center + shift, minLag, maxLag);
	};
	for (const lag of candidates) {
		const refinedBase = refineLag(lag);
		const baseBpm = (60 * FRAME_RATE) / refinedBase;
		for (const multiple of [0.5, 1, 2]) {
			const bpm = baseBpm * multiple;
			if (bpm < 65 || bpm > 190) continue;
			const candidateLag = refinedBase / multiple;
			const correlation = interpolateAcf(candidateLag);
			if (correlation <= 0) continue;
			const prior = Math.exp(-0.5 * (Math.log(bpm / 120) / 0.38) ** 2);
			const score = correlation * prior;
			if (score > bestScore) {
				bestScore = score;
				bestBpm = bpm;
			}
		}
	}

	if (bestScore <= 0) {
		bestBpm = clamp((60 * FRAME_RATE) / candidates[0], 70, 180);
	}

	bestBpm = clamp(bestBpm, 65, 190);
	const beatLength = 60 / bestBpm;
	let bestOffset = 0;
	let bestEnergy = -1;
	const phaseSteps = 192;
	for (let step = 0; step < phaseSteps; step += 1) {
		const offset = (step / phaseSteps) * beatLength;
		let sum = 0;
		let beats = 0;
		for (let time = offset; time < duration - 0.05; time += beatLength) {
			const index = Math.round(time * FRAME_RATE);
			if (index < 0 || index >= envelope.length) continue;
			const value = Math.max(
				envelope[index],
				envelope[index - 1] ?? 0,
				envelope[index + 1] ?? 0,
			);
			sum += value;
			beats += 1;
		}
		if (beats > 0) {
			const average = sum / beats;
			if (average > bestEnergy) {
				bestEnergy = average;
				bestOffset = offset;
			}
		}
	}

	if (onsets.length > 0 && bestEnergy <= 0) {
		bestOffset = onsets[0].time % beatLength;
	}

	return refineTempoWithOnsets(onsets, bestBpm, bestOffset);
}

/* ── 入口 ───────────────────────────────────────────────── */

export async function analyzeAudioBuffer(
	buffer: AudioBuffer,
	options: AnalysisOptions = {},
): Promise<AudioAnalysis> {
	options.onProgress?.("正在读取波形", 0.02);
	await yieldToMain();
	const mono = toMono(buffer);
	if (options.shouldAbort?.()) {
		throw new DOMException("Analysis aborted", "AbortError");
	}

	const envelopes = await buildEnvelopes(mono, options);
	if (options.shouldAbort?.()) {
		throw new DOMException("Analysis aborted", "AbortError");
	}
	options.onProgress?.("正在识别起音", 0.9);
	await yieldToMain();

	const onsets = pickOnsets(envelopes);
	if (options.shouldAbort?.()) {
		throw new DOMException("Analysis aborted", "AbortError");
	}
	options.onProgress?.("正在锁定节拍", 0.94);
	await yieldToMain();

	const tempo = detectTempo(envelopes, onsets, buffer.duration);
	options.onProgress?.("正在整理谱面", 1);
	await yieldToMain();

	return {
		duration: buffer.duration,
		bpm: tempo.bpm,
		beatOffset: tempo.beatOffset,
		beatLength: tempo.beatLength,
		frameRate: FRAME_RATE,
		rms: envelopes.rms,
		low: envelopes.low,
		mid: envelopes.mid,
		high: envelopes.high,
		onsets,
	};
}

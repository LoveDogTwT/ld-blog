/** 分频 SuperFlux、按曲目拟合的起音阈值和全曲拍点投票。 */
import type { AudioAnalysis, OnsetEvent } from "./types";

const TARGET_SR = 22050;
const FFT_SIZE = 1024;
const HOP = 128;
const FFT_BINS = FFT_SIZE >> 1;
const FRAME_RATE = TARGET_SR / HOP;
const ANALYSIS_CHUNK = 192;
// 以窗中心为时间基准。两跳差分在 Hann 窗上升沿达到峰值。
const ONSET_TIME_OFFSET = (FFT_SIZE / 4 - HOP) / TARGET_SR;

interface AnalysisOptions {
	onProgress?: (label: string, progress: number) => void;
	shouldAbort?: () => boolean;
}

interface EnvelopeResult {
	low: Float32Array;
	mid: Float32Array;
	high: Float32Array;
	rms: Float32Array;
}

type BandName = "low" | "mid" | "high";

interface BandPeak {
	time: number;
	strength: number;
	band: BandName;
	weak: boolean;
}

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
	let channels = Math.min(2, buffer.numberOfChannels);
	const source: Float32Array[] = [];
	for (let channel = 0; channel < channels; channel += 1) {
		source.push(buffer.getChannelData(channel));
	}

	// 反相立体声直接取平均会消掉瞬态。
	if (channels === 2) {
		let sum = 0,
			power = 0;
		for (let i = 0; i < source[0].length; i++) {
			const l = source[0][i],
				r = source[1][i];
			sum += (l + r) ** 2;
			power += l * l + r * r;
		}
		if (sum < power * 0.1) channels = 1;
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
			// 降采样前按覆盖面积积分，避免 44.1 kHz 输入隔点抽取漏掉短瞬态。
			if (ratio >= 1) {
				const end = position + ratio;
				for (let k = index; k < end; k++) {
					const width = Math.min(end, k + 1) - Math.max(k, position);
					sample += ((data[k] ?? 0) * width) / ratio;
				}
				continue;
			}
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
	const frameCount = Math.max(1, Math.ceil(mono.length / HOP));
	const low = new Float32Array(frameCount);
	const mid = new Float32Array(frameCount);
	const high = new Float32Array(frameCount);
	const rms = new Float32Array(frameCount);

	const fft = new FFT(FFT_SIZE);
	const hann = makeHann(FFT_SIZE);
	const real = new Float32Array(FFT_SIZE);
	const imag = new Float32Array(FFT_SIZE);
	const windowed = new Float32Array(FFT_SIZE);
	const history = [new Float32Array(FFT_BINS), new Float32Array(FFT_BINS)];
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
		const previousLog = history[frame % 2];
		const start = frame * HOP - FFT_SIZE / 2;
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
		for (let bin = 1; bin <= highEnd + 1; bin += 1) {
			const magnitude =
				Math.sqrt(real[bin] * real[bin] + imag[bin] * imag[bin]) / FFT_SIZE;
			const logMagnitude = Math.log1p(magnitude * 180);
			currentLog[bin] = logMagnitude;

			// SuperFlux：和前两跳邻近频点的最大值比较，减少颤音/弯音的误报。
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

	return { low, mid, high, rms };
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
		const squareAverage = (prefixSquares[to + 1] - prefixSquares[from]) / size;
		mean[i] = average;
		std[i] = Math.sqrt(Math.max(0, squareAverage - average * average));
	}
	return { mean, std };
}

// 用曲内局部峰值对比度做一维二均值聚类，分离底噪波动和突出起音。
// 等强脉冲、过短片段可能只有一类，限制分界以保留连续弱音。
function fitThreshold(contrasts: number[]): number {
	let noise = 0.45;
	let attack = 2.6;
	for (let step = 0; step < 8; step++) {
		const split = (noise + attack) / 2;
		let low = 0,
			high = 0,
			n = 0;
		for (const value of contrasts) {
			if (value < split) {
				low += value;
				n++;
			} else high += Math.min(value, 5);
		}
		if (!n || n === contrasts.length) break;
		noise = low / n;
		attack = high / (contrasts.length - n);
	}
	return clamp(noise * 0.62 + attack * 0.38, 1, 1.65);
}

function detectBandPeaks(values: Float32Array, band: BandName): BandPeak[] {
	const smoothed = new Float32Array(values.length);
	for (let i = 1; i < values.length - 1; i++)
		smoothed[i] = (values[i - 1] + 2 * values[i] + values[i + 1]) / 4;
	const stats = localStats(smoothed, Math.round(FRAME_RATE * 0.28));
	const short = localStats(smoothed, Math.round(FRAME_RATE * 0.041));
	const frames: number[] = [];
	const contrasts: number[] = [];
	const heights: number[] = [];
	for (let i = 2; i < values.length - 2; i++) {
		const v = smoothed[i];
		if (v <= smoothed[i - 1] || v < smoothed[i + 1] || v <= short.mean[i])
			continue;
		frames.push(i);
		heights.push(v);
		contrasts.push((v - stats.mean[i]) / (stats.std[i] + 1e-8));
	}
	const floor = Math.max(
		1e-6,
		percentile(
			heights.sort((a, b) => a - b),
			0.98,
		) * 0.018,
	);
	const threshold = fitThreshold(contrasts);
	const peaks: BandPeak[] = [];
	const separation = band === "low" ? 0.051 : 0.036;
	for (const [i, frame] of frames.entries()) {
		const height = smoothed[frame];
		if (height < floor) continue;
		// 强拍抬高长窗阈值时，保留短窗内边界清楚、显著高于局部底噪的弱击。
		const local = (height - short.mean[frame]) / (short.std[frame] + 1e-8);
		const isolated = local > 1.95 && height > 3.4 * short.mean[frame];
		if (contrasts[i] < threshold && !isolated) continue;
		const left = smoothed[frame - 1],
			right = smoothed[frame + 1];
		const shift = (right - left) / (2 * (2 * height - left - right));
		const peak = {
			band,
			weak: contrasts[i] < threshold,
			time: (frame + shift) / FRAME_RATE + ONSET_TIME_OFFSET,
			strength: Math.max(
				(height - stats.mean[frame]) *
					Math.min(1, Math.max(0, contrasts[i]) / 2),
				isolated ? (height - short.mean[frame]) * 0.72 : 0,
			),
		};
		const prev = peaks.at(-1);
		if (prev && peak.time - prev.time < separation) {
			if (peak.strength > prev.strength) peaks[peaks.length - 1] = peak;
		} else peaks.push(peak);
	}
	const ref = Math.max(
		floor,
		percentile(
			peaks.map((p) => p.strength).sort((a, b) => a - b),
			0.9,
		),
	);
	for (const peak of peaks)
		peak.strength = Math.min(1.5, Math.sqrt(peak.strength / ref));
	return peaks;
}

interface Candidate extends OnsetEvent {
	weak: boolean;
}

function pickOnsets(envelopes: EnvelopeResult): Candidate[] {
	const candidates = (["low", "mid", "high"] as const)
		.flatMap((b) => detectBandPeaks(envelopes[b], b))
		.sort((a, b) => a.time - b.time);
	const merged: Candidate[] = [];
	for (let i = 0; i < candidates.length; ) {
		const first = candidates[i];
		const bands = { low: 0, mid: 0, high: 0 };
		let weak = true;
		let weighted = 0,
			weight = 0;
		// 相对组首合并，避免相邻频段依次触发时把整段滚奏链成一个音。
		while (i < candidates.length && candidates[i].time - first.time < 0.031) {
			const peak = candidates[i++];
			weak &&= peak.weak;
			bands[peak.band] = Math.max(bands[peak.band], peak.strength);
			const w = peak.strength ** 2;
			weight += w;
			weighted += w * peak.time;
		}
		const total = bands.low + bands.mid + bands.high;
		const strongest = Math.max(bands.low, bands.mid, bands.high);
		const strength = 0.64 * strongest + 0.23 * total;
		if (strength < 0.13) continue;
		merged.push({
			weak: weak && total === strongest,
			time: weighted / weight,
			strength,
			low: bands.low / total,
			mid: bands.mid / total,
			high: bands.high / total,
		});
	}
	return merged;
}

interface TempoResult {
	bpm: number;
	beatOffset: number;
	beatLength: number;
}

// 在候选相位附近做加权直线拟合，减少长曲末尾的累计误差。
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
			const beatIndex = Math.round((onset.time - offset) / beatLength);
			if (beatIndex < 0) continue;
			const predicted = offset + beatIndex * beatLength;
			if (
				Math.abs(onset.time - predicted) > Math.min(0.045, beatLength * 0.12)
			) {
				continue;
			}
			const weight = onset.strength ** 2;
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
		const fittedOffset = (weightT - fittedLength * weightK) / weightSum;
		if (!Number.isFinite(fittedLength) || fittedLength <= 0) break;
		if (Math.abs(fittedLength - beatLength) > beatLength * 0.06) {
			break;
		}
		beatLength = fittedLength;
		offset = ((fittedOffset % beatLength) + beatLength) % beatLength;
	}

	const refinedBpm = 60 / beatLength;
	if (refinedBpm < 60 || refinedBpm > 220) {
		return { bpm, beatOffset, beatLength: 60 / bpm };
	}
	return { bpm: refinedBpm, beatOffset: offset, beatLength };
}

// 将所有起音折叠到一拍。频率步长随时长缩小，降低长曲的累积误差。
// 扣掉均匀分布的背景票，避免慢速候选仅凭更宽的时间窗胜出。
function detectTempo(onsets: OnsetEvent[], duration: number): TempoResult {
	if (onsets.length < 4)
		return {
			bpm: 120,
			beatLength: 0.5,
			beatOffset: (onsets[0]?.time ?? 0) % 0.5,
		};
	const bins = 64;
	const votes = new Float64Array(bins);
	const weights = onsets.map((o) => o.strength ** 2 * (1 + o.low * 0.6));
	const total = weights.reduce((a, b) => a + b, 0);
	let bestScore = -Infinity,
		bestBpm = 120,
		bestOffset = 0;
	const sweep = (from: number, to: number, step: number) => {
		for (let bpm = from; bpm <= to; bpm += step) {
			votes.fill(0);
			const scale = (bins * bpm) / 60;
			for (let i = 0; i < onsets.length; i++) {
				const phase = Math.round(onsets[i].time * scale) & 63;
				votes[phase] += weights[i];
			}
			const radius = Math.round(clamp(0.032 * scale, 3, 8));
			const prior = Math.exp(-0.5 * (Math.log(bpm / 132) / 0.66) ** 2);
			for (let phase = 0; phase < bins; phase++) {
				let sum = 0;
				for (let k = 1 - radius; k < radius; k++) {
					const bin = phase + k;
					sum +=
						(1 - Math.abs(k) / radius) *
						(votes[bin & 63] + 0.28 * votes[(bin + 32) & 63]);
				}
				const score =
					((sum - (total * radius * 1.28) / bins) * prior) / Math.sqrt(bpm);
				if (score > bestScore) {
					bestScore = score;
					bestBpm = bpm;
					bestOffset = phase / scale;
				}
			}
		}
	};
	const step = clamp(7.5 / duration, 0.0125, 0.5);
	sweep(60, 220, step);
	sweep(Math.max(60, bestBpm - step), Math.min(220, bestBpm + step), step / 12);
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

	const candidates = pickOnsets(envelopes);
	if (options.shouldAbort?.()) {
		throw new DOMException("Analysis aborted", "AbortError");
	}
	options.onProgress?.("正在锁定节拍", 0.94);
	await yieldToMain();

	const strong = candidates.filter((o) => !o.weak);
	const tempo = detectTempo(
		strong.length >= 8 ? strong : candidates,
		buffer.duration,
	);
	// 单频段短窗补检需要节奏证据。强起音不受全曲恒速假设限制。
	const onsets = candidates.filter((o) => {
		if (!o.weak) return true;
		const beat = (o.time - tempo.beatOffset) / tempo.beatLength;
		return [4, 3].some(
			(div) =>
				Math.abs(beat - Math.round(beat * div) / div) * tempo.beatLength <
				0.016,
		);
	});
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

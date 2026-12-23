/**
 * 延迟校准节拍器
 *
 * 用 120 BPM 的点击声作为参照，记录每次敲击相对最近拍点的偏差。
 * 取中位数可以避免偶发手滑把结果拉偏。校准结果就是“用户 + 设备”的
 * 整体延迟，写回判定偏移后会同时影响音符时机。
 */

interface CalibrationOptions {
	volume: number;
	onBeat: (accent: boolean) => void;
	onUpdate: (state: {
		taps: number;
		median: number | null;
		lastDelta: number | null;
	}) => void;
}

type AudioContextConstructor = typeof AudioContext;

function getAudioContextConstructor(): AudioContextConstructor | null {
	if (typeof AudioContext !== "undefined") {
		return AudioContext;
	}
	const scope = window as unknown as {
		webkitAudioContext?: AudioContextConstructor;
	};
	return scope.webkitAudioContext ?? null;
}

export class CalibrationSession {
	private readonly options: CalibrationOptions;
	private context: AudioContext | null = null;
	private master: GainNode | null = null;
	private scheduler: ReturnType<typeof setInterval> | null = null;
	private animationFrame = 0;
	private startTime = 0;
	private nextBeat = 0;
	private lastVisualBeat = -1;
	private readonly deltas: number[] = [];
	private closed = false;
	private readonly beatLength = 0.5;

	constructor(options: CalibrationOptions) {
		this.options = options;
	}

	get median(): number | null {
		if (this.deltas.length === 0) return null;
		const sorted = [...this.deltas].sort((a, b) => a - b);
		const middle = Math.floor(sorted.length / 2);
		if (sorted.length % 2 === 0) {
			return (sorted[middle - 1] + sorted[middle]) / 2;
		}
		return sorted[middle];
	}

	async start(): Promise<void> {
		const Constructor = getAudioContextConstructor();
		if (!Constructor) {
			throw new Error("当前浏览器不支持 Web Audio，无法校准。");
		}
		const context = new Constructor({ latencyHint: "interactive" });
		await context.resume();
		if (this.closed) {
			void context.close();
			return;
		}
		this.context = context;
		this.master = context.createGain();
		this.master.gain.value = Math.max(0.0001, (this.options.volume / 100) * 0.72);
		this.master.connect(context.destination);
		this.startTime = context.currentTime + 0.9;
		this.nextBeat = 0;
		this.schedule();
		this.scheduler = setInterval(() => this.schedule(), 120);
		this.visualLoop();
	}

	tap(): void {
		const context = this.context;
		if (!context || this.closed) return;
		const now = context.currentTime;
		if (now < this.startTime - 0.1) return;
		const beatIndex = Math.round((now - this.startTime) / this.beatLength);
		if (beatIndex < 0) return;
		const beatTime = this.startTime + beatIndex * this.beatLength;
		const delta = (now - beatTime) * 1000;
		if (Math.abs(delta) > 230) return;
		this.deltas.push(delta);
		if (this.deltas.length > 16) this.deltas.shift();
		this.options.onUpdate({
			taps: this.deltas.length,
			median: this.median,
			lastDelta: delta,
		});
	}

	close(): void {
		if (this.closed) return;
		this.closed = true;
		if (this.scheduler !== null) {
			clearInterval(this.scheduler);
			this.scheduler = null;
		}
		cancelAnimationFrame(this.animationFrame);
		this.master?.disconnect();
		this.master = null;
		const context = this.context;
		this.context = null;
		if (context) {
			void context.close().catch(() => {
				// 已经关闭
			});
		}
	}

	private schedule(): void {
		const context = this.context;
		const master = this.master;
		if (!context || !master || this.closed) return;
		const ahead = context.currentTime + 0.35;
		while (this.startTime + this.nextBeat * this.beatLength < ahead) {
			const beat = this.nextBeat;
			const time = this.startTime + beat * this.beatLength;
			this.scheduleClick(time, beat % 4 === 0, master);
			this.nextBeat += 1;
		}
	}

	private scheduleClick(time: number, accent: boolean, master: GainNode): void {
		const context = this.context;
		if (!context) return;
		const oscillator = context.createOscillator();
		const gain = context.createGain();
		oscillator.type = "sine";
		oscillator.frequency.setValueAtTime(accent ? 1320 : 990, time);
		gain.gain.setValueAtTime(0.0001, time);
		gain.gain.exponentialRampToValueAtTime(accent ? 0.26 : 0.16, time + 0.004);
		gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.065);
		oscillator.connect(gain);
		gain.connect(master);
		oscillator.start(time);
		oscillator.stop(time + 0.08);
	}

	private visualLoop = (): void => {
		if (this.closed || !this.context) return;
		const elapsed = this.context.currentTime - this.startTime;
		if (elapsed >= 0) {
			const beat = Math.floor(elapsed / this.beatLength);
			if (beat !== this.lastVisualBeat) {
				this.lastVisualBeat = beat;
				this.options.onBeat(beat % 4 === 0);
			}
		}
		this.animationFrame = requestAnimationFrame(this.visualLoop);
	};
}

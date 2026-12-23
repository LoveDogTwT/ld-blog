import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeAudioBuffer } from "../src/scripts/rhythm/analysis.ts";
import { buildChart } from "../src/scripts/rhythm/chart.ts";

// 离散单位脉冲只用作 DSP 输入，直接在内存中与已知时间戳比较。
function impulseBuffer(times, rate = 22050, opposite = false) {
	const data = new Float32Array(rate * 12);
	for (const [i, time] of times.entries())
		data[Math.round(time * rate)] = i % 4 === 0 ? 1 : 0.25;
	return {
		duration: 12,
		sampleRate: rate,
		numberOfChannels: opposite ? 2 : 1,
		getChannelData: (channel) => (channel === 0 ? data : data.map((v) => -v)),
	};
}

test("强拍之间的弱瞬态、反相声道和降采样均不漏检或重复", async () => {
	const times = Array.from({ length: 93 }, (_, i) => 0.237 + i / 8);
	for (const [rate, opposite] of [
		[22050, false],
		[44100, true],
		[48000, false],
	]) {
		const a = await analyzeAudioBuffer(impulseBuffer(times, rate, opposite));
		assert.ok(Math.abs(a.bpm - 120) < 0.05);
		assert.equal(a.onsets.length, times.length);
		a.onsets.forEach((o, i) => {
			assert.ok(Math.abs(o.time - times[i]) < 0.006);
			assert.ok(Math.abs(o.low + o.mid + o.high - 1) < 1e-6);
		});
	}
});

test("亚帧相位拟合保留小数 BPM，密集瞬态不连锁合并", async () => {
	const times = Array.from({ length: 27 }, (_, i) => 0.237 + (i * 60) / 137.5);
	const a = await analyzeAudioBuffer(impulseBuffer(times));
	assert.ok(Math.abs(a.bpm - 137.5) < 0.05);
	assert.ok(Math.abs(a.beatOffset - 0.237) < 0.006);
	const fast = Array.from({ length: 120 }, (_, i) => 0.25 + i / 16);
	const b = await analyzeAudioBuffer(impulseBuffer(fast));
	assert.equal(b.onsets.length, fast.length);
});

test("静音不填谱，取消分析返回 AbortError", async () => {
	const buffer = impulseBuffer([]);
	const a = await analyzeAudioBuffer(buffer);
	assert.deepEqual(a.onsets, []);
	for (const d of ["basic", "normal", "hard", "master"]) {
		const c = buildChart(a, d);
		assert.equal(c.notes.length, 0);
		assert.equal(c.peakNps, 0);
		assert.equal(c.rating, 1);
	}
	await assert.rejects(
		analyzeAudioBuffer(buffer, { shouldAbort: () => true }),
		{ name: "AbortError" },
	);
});

function fixture(bpm = 150, div = 4) {
	const beatLength = 60 / bpm;
	const duration = beatLength * 32 + 1;
	const rms = new Float32Array(Math.ceil(duration * 100)).fill(0.4);
	const onsets = Array.from({ length: 32 * div }, (_, i) => ({
		time: 0.1 + (i * beatLength) / div,
		strength: i % div ? 0.7 : 1.3,
		low: i % div ? 0.05 : 0.5,
		mid: i % div ? 0.25 : 0.2,
		high: i % div ? 0.7 : 0.3,
	}));
	return {
		bpm,
		duration,
		rms,
		frameRate: 100,
		beatLength,
		beatOffset: 0.1,
		onsets,
	};
}

function checkChart(c, limit, fingerGap) {
	let left = 0;
	let peak = 0;
	const last = [
		Number.NEGATIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
	];
	const counts = [0, 0, 0, 0];
	const groups = new Map();
	let holdingUntil = 0;
	for (const [i, n] of c.notes.entries()) {
		assert.equal(n.id, i);
		assert.ok(n.time >= (c.notes[i - 1]?.time ?? 0));
		assert.ok(n.time - last[n.lane] >= fingerGap - 1e-6);
		if (n.endTime !== undefined) {
			assert.ok(n.endTime <= c.duration && n.endTime - n.time >= 0.359);
			assert.ok(n.time >= holdingUntil);
			holdingUntil = n.endTime;
		}
		last[n.lane] = n.endTime ?? n.time;
		counts[n.lane]++;
		while (n.time - c.notes[left].time >= 1 - 1e-6) left++;
		peak = Math.max(peak, i - left + 1);
		const mask = groups.get(n.time) ?? 0;
		if (n.time < holdingUntil) assert.notEqual(c.notes[i - 2]?.time, n.time);
		assert.equal(mask & (1 << n.lane), 0);
		groups.set(n.time, mask | (1 << n.lane));
	}
	assert.equal(c.peakNps, peak);
	assert.ok(peak <= limit);
	assert.equal(c.holdCount, c.notes.filter((n) => n.endTime).length);
	assert.ok(Math.max(...counts) - Math.min(...counts) < 10);
	return [...groups.values()];
}

test("同曲四档实际物量递增，密集段保留跳流、三押和双押交替", () => {
	for (const bpm of [120, 156, 180, 200]) {
		const a = fixture(bpm);
		const charts = ["basic", "normal", "hard", "master"].map((d) =>
			buildChart(a, d),
		);
		for (let i = 1; i < 4; i++)
			assert.ok(charts[i].notes.length > charts[i - 1].notes.length);
		const [basic, normal, hard, master] = charts;
		assert.ok(
			checkChart(basic, 4, 0.16).every((m) => [1, 2, 4, 8].includes(m)),
		);
		checkChart(normal, 7, 0.16);
		checkChart(hard, 13, 0.145);
		const masks = checkChart(master, 22, 0.096);
		assert.ok(master.nps >= 11);
		assert.ok(!masks.includes(15));
		assert.ok(
			masks.some(
				(m, i) => (m | masks[i + 1]) === 15 && [3, 5, 6, 9, 10, 12].includes(m),
			),
		);
		if (bpm <= 180) assert.ok(masks.some((m) => [7, 11, 13, 14].includes(m)));
		assert.deepEqual(buildChart(a, "master"), master);
	}
});

test("三连音贴合原位，离网切分保留，长条不删除任何点击", () => {
	const a = fixture(120, 3);
	a.onsets[6].time += 0.034;
	a.onsets[7].time += 0.006;
	const c = buildChart(a, "master");
	assert.ok(c.notes.some((n) => Math.abs(n.time - a.onsets[6].time) < 1e-6));
	assert.ok(c.notes.some((n) => Math.abs(n.time - (0.1 + 7 / 6)) < 1e-6));
	const heads = (notes) => notes.map((n) => [n.lane, n.time]);
	assert.ok(c.holdCount > 0);
	// 同样的起音位置与强度，只在各起音之间插入短暂静音。
	const chopped = a.rms.slice().fill(0);
	for (const o of a.onsets)
		chopped.fill(
			0.4,
			Math.round(o.time * 100) - 2,
			Math.round(o.time * 100) + 2,
		);
	const dry = buildChart({ ...a, rms: chopped }, "master");
	assert.equal(dry.holdCount, 0);
	assert.deepEqual(heads(c.notes), heads(dry.notes));
});

test("稀疏段不凭空造音，也不强制给 Master 保底等级", () => {
	const a = fixture(120, 1);
	a.onsets = a.onsets.filter((_, i) => i % 4 === 0);
	const c = buildChart(a, "master");
	assert.ok(c.rating < 12);
	assert.ok(c.notes.every((n) => a.onsets.some((o) => o.time === n.time)));
});

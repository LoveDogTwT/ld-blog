import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import sharp from "sharp";

const assets = new URL("../public/games/sniper/", import.meta.url);
const script = readFileSync(new URL("drill.js", assets), "utf8");
let seed = 37;
const math = Object.create(Math);
math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);
const drill = runInNewContext(script + "\nDrill", { Math: math });

function* rounds() {
	for (const speed of [4.4, 5.8, 6.6]) {
		for (const i of drill.maps.keys()) {
			for (const action of Object.keys(drill.actions)) {
				for (let j = 0; j < 12; j++) yield [drill.plan(speed, i, action, true), speed];
			}
		}
	}
}

test("所有射距、掩体和身法都能过线，过线时准星能压住模型", async () => {
	const alpha = await sharp(readFileSync(new URL("operator.webp", assets)))
		.extractChannel("alpha").raw().toBuffer();
	for (const [p, speed] of rounds()) {
		const context = p.map.name + " " + p.action + " " + speed;
		for (const center of [p.cx, p.cy]) {
			assert.ok(center - p.size / 2 >= 2 && center + p.size / 2 <= 625, context);
		}
		let last = drill.pose(p, 0).x;
		let passes = 0;
		for (let ms = 1; ms <= p.duration * 1000; ms++) {
			const t = ms / 1000;
			const { x, frame, lift } = drill.pose(p, t);
			assert.ok(frame >= 0 && frame < 84, context);
			assert.ok(Math.abs(x - last) * Math.hypot(1, p.slope) <= speed / 1000 + 1e-9, context);
			if ((last < 0) !== (x < 0)) {
				passes++;
				const col = (frame % 10) * 320 + 160;
				const row = Math.floor(frame / 10) * 320 + Math.round((2.02 - p.aim + lift) * 320 / 2.08);
				assert.ok(alpha[row * 3200 + col] > 0, context);
				assert.equal(drill.judge(p, t).type, "hit");
				assert.equal(drill.judge(p, t).reaction, t * 1000);
			}
			last = x;
		}
		assert.equal(passes, p.action === "double" ? 2 : 1, context);
	}
});

test("跳探只露边缘，退回后仍有真过点", () => {
	for (const [p] of rounds()) {
		for (let i = 0; i <= 100; i++) {
			const pose = drill.feint(p, drill.peekTime * i / 100);
			assert.ok(pose.x < -p.gap);
			assert.ok(pose.frame >= 84 && pose.frame <= 99);
			if (i === 0 || i === 100) assert.ok(pose.x < -p.gap - 0.4);
			if (i === 50) assert.ok(pose.x > -p.gap - 0.1 && pose.lift > 0.5);
		}
		assert.ok(drill.pose(p, 0).x < -p.gap);
	}
});

test("±200 ms 是上限，准星只压在枪上仍算空枪，回拉按最近一次过线判断", () => {
	const p = drill.plan(5.8, 0, "run");
	assert.equal(drill.judge(p, -0.01).type, "prefire");
	assert.equal(drill.judge(p, p.duration + 0.001).type, "escape");
	assert.equal(drill.judge(p, p.crossings[0] - 0.13).type, "empty");
	const stop = drill.plan(5.8, 1, "stop");
	assert.equal(drill.judge(stop, stop.crossings[0] + 0.2).type, "hit");
	assert.equal(drill.judge(stop, stop.crossings[0] + 0.201).type, "late");
	const back = drill.plan(5.8, 3, "double");
	for (const t of back.crossings) {
		assert.equal(drill.judge(back, t).type, "hit");
		assert.equal(drill.judge(back, t).offset, 0);
		assert.ok(drill.windows(back, t).some(([a, b]) => a < 0 && b > 0));
	}
});

test("相同动作与开枪时刻，远点擦边打空也不改变反应计时", () => {
	const near = drill.plan(5.8, 2, "run");
	near.approach = 1.8;
	near.crossings = [near.approach / near.velocity];
	const far = { ...near, distance: 52, scale: 2.65 / 52 };
	const t = near.crossings[0] + 0.08 / near.velocity;
	const a = drill.judge(near, t);
	const b = drill.judge(far, t);
	assert.equal(a.type, "hit");
	assert.equal(b.type, "empty");
	assert.equal(a.reaction, b.reaction);
});

test("平均反应包含空枪、迟枪，排除抢跑、被骗和未开火", () => {
	const records = [{ type: "prefire" }, { type: "bait" }, { type: "escape" }];
	assert.equal(drill.stats(records).count, 0);
	records.push({ type: "empty", reaction: 150 }, { type: "late", reaction: 510 });
	assert.equal(drill.stats(records).avg, 330);
	records.push({ type: "hit", reaction: 240 });
	const result = drill.stats(records);
	assert.equal(result.hits, 1);
	assert.equal(result.count, 3);
	assert.equal(result.avg, 300);
	assert.equal(result.best, 150);
});


test("远点镜头比例、两侧遮挡和门缝过点时长", () => {
	for (const [p] of rounds()) {
		const height = 1.82 * p.scale;
		assert.ok(height < 0.23);
		if (p.mapIndex >= 4) continue;
		const width = (p.map.right.at(-1)[1] - p.map.left.at(-1)[1]) / p.size;
		const context = p.map.name + " " + p.distance + " m";
		if (p.mapIndex < 2) {
			assert.ok(height >= 0.085 && height < 0.13, context);
			assert.ok(width >= 0.08 && width < 0.11, context);
			if (p.action === "run") assert.ok(p.duration - p.crossings[0] < 0.4, context);
		} else {
			assert.ok(height > 0.13 && height < 0.18, context);
			assert.ok(width > 0.3 && width < 0.62, context);
		}
		assert.ok(p.cx > p.map.left.at(-1)[1] && p.cx < p.map.right.at(-1)[1], context);
	}
});

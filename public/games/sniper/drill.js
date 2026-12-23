// 距离用米，时间用秒。x 沿出掩体方向递增，x = 0 始终是瞄准线。
const Drill = (() => {
	const windowSeconds = 0.2;
	// 3D 角色各帧在瞄准高度的身体截面，成对存放左右边界（模型毫米）。
	// 来自去掉枪械和背包的渲染，包含抬腿和腾空高度。84–99 帧仅用于假探。
	const body = [
		[-150, 345, 358, 592], [-150, 605], [-143, 611], [-136, 605],
		[-136, 429, 449, 592], [-136, 605], [-143, 611], [-150, 605],
		[-150, 345, 358, 592], [-150, 605], [-143, 611], [-136, 605],
		[-136, 429, 449, 592], [-136, 605], [-143, 611], [-150, 605],
		[-221, 254, 325, 390], [-221, 254, 306, 403], [-312, 410], [-325, 410],
		[-331, 410], [-325, 410], [-312, 410], [-221, 254, 306, 403],
		[-221, 254, 325, 390], [-221, 254, 306, 403], [-312, 410], [-325, 410],
		[-331, 410], [-325, 410], [-312, 410], [-221, 254, 306, 403],
		[-156, 351, 364, 449], [-162, 488], [-182, 546], [-208, 533],
		[-234, 520], [-241, 319, 371, 488], [-279, 279, 332, 449], [-312, -241, -221, 254, 286, 403],
		[-325, -253, -227, 247, 254, 371], [-325, -253, -227, 247, 254, 371], [-325, -253, -227, 247, 254, 371], [-325, -253, -227, 247, 254, 371],
		[-234, 358, 436, 514], [-234, 364, 397, 520], [-227, 514], [-221, 494],
		[-227, 468], [-247, 455], [-253, 429], [-266, 397],
		[-266, 377], [-273, 351], [-260, 325], [-241, 247],
		[-188, 241], [-188, 215], [-188, 215], [-188, 215],
		[-169, 436], [-130, 332], [-150, 163], [-176, 202],
		[-156, 227], [-208, 247], [-169, 279], [-208, 312],
		[-286, 279], [-370, -117, -110, 208], [-396, -195, -143, 117], [-377, 65],
		[-358, 59], [-416, 72], [-416, 104], [-358, 241],
		[-318, 319], [-266, 351], [-253, 293], [-221, 267],
		[-182, 254], [-195, 169, 260, 267], [-130, 338], [-169, 436],
	];
	const actions = {
		run: "侧身干拉",
		strafe: "正身横拉",
		stop: "大拉急停",
		duck: "蹲拉",
		spin: "转身跳",
		double: "变向回拉",
	};
	// 每张图集四格，每格 627px。以 [高度, 横坐标] 标定遮挡轮廓。
	// floor 是过点时的地面，crop 控制取景宽度，range 是模拟射距（米）。
	const maps = [
		{
			name: "暗道架中门", short: "中门", range: [48, 54], floor: 406, crop: 466,
			left: [[0, 304], [414, 304]], right: [[0, 342], [414, 342]],
		},
		{
			name: "匪口架 A 门", short: "A 门", range: [39, 44], floor: 435, crop: 418,
			left: [[0, 299], [459, 299]], right: [[0, 342], [459, 342]],
		},
		{
			name: "B 包架 B 通", short: "B 通", range: [27, 32], floor: 401, crop: 542,
			left: [[178, 320], [200, 273], [232, 247], [267, 238], [302, 245], [320, 232], [410, 232]],
			right: [[178, 320], [200, 367], [232, 394], [267, 401], [302, 394], [320, 405], [410, 405]],
		},
		{
			name: "A 坡架 A 小", short: "A 小", range: [31, 36], floor: 382, crop: 500, dir: -1,
			left: [[198, 145], [282, 145], [287, 167], [378, 167]],
			right: [[198, 461], [231, 461], [231, 428], [255, 428], [255, 417], [378, 417]],
		},
		{
			name: "沙城双门", range: [27, 31], floor: 478,
			left: [[0, 222], [615, 222]], right: [[0, 513], [215, 514], [600, 518]],
		},
		{
			name: "拱廊 A 口", range: [24, 29], floor: 477,
			left: [[0, 199], [272, 199], [560, 197]],
		},
		{
			name: "蕉道沙袋", range: [22, 26], floor: 445,
			right: [[0, 431], [344, 431], [386, 425], [409, 419], [417, 432], [451, 430], [497, 408], [516, 429], [627, 395]],
		},
		{
			name: "外场红箱", range: [34, 39], floor: 468,
			left: [[0, 217], [80, 216], [537, 212]],
		},
	];
	// 在指定高度插值求可见边界，使用与 Canvas 前景裁切相同的折线。
	function edgeAt(points, y) {
		for (let i = 1; i < points.length; i++) {
			const [y0, x0] = points[i - 1];
			const [y1, x1] = points[i];
			if (y <= y1) return x0 + (x1 - x0) * (y - y0) / (y1 - y0);
		}
		return points.at(-1)[1];
	}

	const random = (min, max) => min + Math.random() * (max - min);
	const pick = (list) => list[Math.floor(Math.random() * list.length)];
	const clamp = x => Math.max(0, Math.min(1, x));

	function plan(speed, mapIndex, action = pick(Object.keys(actions)), bait = Math.random() < 0.36) {
		const map = maps[mapIndex];
		const distance = Math.round(random(...map.range));
		// A 小固定从右侧石墙出点，左侧低箱只作终点遮挡。
		const dir = map.dir ?? (map.left && map.right ? pick([-1, 1]) : map.left ? 1 : -1);
		// 同一开镜视角。站姿约 1.82 m，人物、身位间距和横移都按射距投影。
		const scale = 2.65 / distance;
		const aim = 1.14;
		const slope = random(-0.22, 0.22);
		const velocity = speed / Math.hypot(1, slope);
		const gap = map.crop ? random(0.93, 1.09) : random(0.94, 1.23);
		const side = dir === 1 ? map.left : map.right;
		const opposite = dir === 1 ? map.right : map.left;
		// 先限制上下取景，再将瞄准线移至出掩体一侧，避免宽口固定架正中。
		let size = Math.min(map.crop ?? 600,
			(map.floor - 3) / (0.5 + aim * scale),
			(624 - map.floor) / (0.5 - aim * scale));
		const edge = edgeAt(side, map.floor - aim * scale * size);
		const lead = gap * scale / (1 - gap * slope / distance);
		size = Math.min(size, (edge - 3) / (0.5 - dir * lead), (624 - edge) / (0.5 + dir * lead));
		const cx = edge + dir * lead * size;
		const cy = map.floor - aim * scale * size;
		const braking = action === "duck" || action === "stop";
		// 出场帧从角色最前缘开始露出，包含枪管。停步动作匀减速至准星后 6cm。
		const reach = { strafe: 0.45, double: 0.45, spin: 0.88 }[action] ?? 0.85;
		const approach = gap + reach - 0.075;
		const brake = braking ? (action === "duck" ? 0.64 : 0.38) : 0;
		const stopAt = (approach + 0.06 + brake) / velocity;
		// 反解匀减速段 x = 0 的时刻。回拉在返回途中有第二个独立窗口。
		const crossings = [braking ? stopAt - 2 * Math.sqrt(brake * 0.06) / velocity : approach / velocity];
		if (action === "double") crossings.push((approach + 2.2) / velocity);
		// 对侧门框或镜圈是视线尽头，反解投影求最后一只脚退入遮挡的位置。
		const opening = opposite ? Math.abs(edgeAt(opposite, cy) - cx) / size : 0.5;
		const limit = Math.min(0.5, opening);
		const exit = action === "double" ? 2.2 + gap + 0.8
			: (limit + 0.72 * scale) / (scale - limit * slope / distance);
		const duration = braking ? stopAt + 0.21 : (approach + exit) / velocity;
		return {
			map, mapIndex, dir, distance, gap, cx, cy, size, scale, aim, slope, velocity,
			action, approach, brake, stopAt, crossings, duration, bait,
			wait: random(0.9, 2.95), reset: random(0.28, 0.95),
		};
	}

	// 图集每格是 2.08 m 的正交投影。按移动距离走步，跳跃期间按腾空时间转身。
	function pose(round, time) {
		const { action, velocity, approach, brake, stopAt } = round;
		const travel = Math.max(0, time) * velocity;
		let x = travel - approach;
		let lift = 0;
		let frame = Math.floor(travel / 2.7 * 16) % 16;
		if (brake && x >= 0.06 - brake) {
			const remaining = clamp((stopAt - time) * velocity / (2 * brake));
			x = 0.06 - brake * remaining ** 2;
		}
		if (brake) {
			const turn = clamp(1 - Math.max(0, stopAt - time) * velocity / (action === "duck" ? 2.05 : 1.5));
			if (turn > 0) frame = action === "duck" ? 44 + Math.round(15 * turn) : 32 + Math.round(11 * turn);
		} else if (action === "spin") {
			const p = clamp((time - approach / velocity + 0.32) / 0.47);
			lift = 4 * 0.43 * p * (1 - p);
			if (p < 1) frame = 60 + Math.round(23 * p);
		} else if (action === "double" || action === "strafe") {
			// 先横拉穿线，再用有限加速度换向，二次经过准星。
			if (action === "double" && x > 0.68) {
				const d = x - 0.68;
				x = d < 0.84 ? 0.68 + d - d * d / 0.84 : 2.2 - x;
			}
			frame = 16 + (Math.floor((x + approach + 2.7) / 2.7 * 16) % 16);
		}
		return { x, lift, frame };
	}

	// 跳探在墙后起跳，顶点仅闪出约 22 cm，收回后重新随机等待。
	const peekTime = 0.48;
	function feint(round, time) {
		const p = clamp(time / peekTime);
		const arc = 4 * p * (1 - p);
		return { x: -round.gap - 0.50 + 0.49 * arc, lift: 0.56 * arc, frame: 84 + Math.round(p * 15) };
	}

	// 和绘制共用透视投影。准星中心两侧各 0.4% 镜宽需落在同一段身体上。
	// 相同的角宽在远点占据更大比例，擦过衣角、武器或背包不算命中。
	function projection(round, x) {
		return round.scale * round.distance / (round.distance + x * round.slope);
	}

	function onBody(round, time) {
		const { x, frame } = pose(round, time);
		const unit = projection(round, x);
		const spans = body[frame];
		for (let i = 0; i < spans.length; i += 2) {
			const left = (x + spans[i] / 1000) * unit;
			const right = (x + spans[i + 1] / 1000) * unit;
			if (left <= -0.004 && right >= 0.004) return true;
		}
		return false;
	}

	function judge(round, time) {
		if (time < 0) return { type: "prefire" };
		if (time > round.duration) return { type: "escape" };
		const crossing = round.crossings.reduce((a, b) => Math.abs(time - a) <= Math.abs(time - b) ? a : b);
		const offset = time - crossing;
		const type = !onBody(round, time) ? "empty" : Math.abs(offset) > windowSeconds + 1e-9 ? "late" : "hit";
		// 反应只依赖真过点露出后的开火时间。判定、距离和过线次数均不改变它。
		return { type, offset, reaction: time * 1000, crossing };
	}

	// 仅在结算时取样，显示该次过点真正可命中的区段（可能被肢体间隙分割）。
	function windows(round, crossing) {
		const intervals = [];
		let start = null;
		const limit = Math.round(windowSeconds * 1000);
		for (let ms = -limit; ms <= limit; ms++) {
			const t = crossing + ms / 1000;
			const valid = t >= 0 && t <= round.duration && onBody(round, t);
			if (valid && start == null) start = ms;
			if (start != null && (!valid || ms === limit)) {
				intervals.push([start, valid ? ms : ms - 1]);
				start = null;
			}
		}
		return intervals;
	}

	function stats(records) {
		const shots = records.filter(r => r.reaction != null);
		const hits = records.filter(r => r.type === "hit").length;
		const avg = shots.length ? shots.reduce((sum, r) => sum + r.reaction, 0) / shots.length : 0;
		const best = shots.length ? Math.min(...shots.map(r => r.reaction)) : 0;
		return { hits, avg, best, count: shots.length };
	}

	return { plan, pose, feint, projection, judge, windows, stats, maps, actions, windowSeconds, peekTime };
})();

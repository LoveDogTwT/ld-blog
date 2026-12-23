/* 反应力小游戏集 · 计时口径修正
 *
 * 1) frame()：估算显示器一帧的时长（相邻两次 rAF 时间戳之差）。
 *    rAF 回调拿到的时间戳是「这一帧开始绘制」的时刻，画面要再等一帧才真正显示到屏幕上，
 *    所以刺激（靶子 / 灯）出现的时刻 = rAF 时间戳 + 一帧。
 * 2) eventTime(e)：用事件自带的时间戳（输入设备产生事件的时刻），而不是回调执行的时刻，
 *    省掉事件派发排队的那几毫秒。
 *
 * 两者合起来，量到的才是「从画面上出现，到手指按下」的真实反应时间。
 */
window.GameTiming = (function () {
	"use strict";

	var est = 16.7; // 60Hz 起步，跑几帧后自动收敛到实际刷新率
	var last = 0;

	function tick(now) {
		if (last) {
			var dt = now - last;
			if (dt > 3 && dt < 60) est = est * 0.85 + dt * 0.15; // 切后台 / 卡顿的帧不参与
		}
		last = now;
		if (est < 6.5) est = 6.5;
		else if (est > 34) est = 34;
	}

	function frame() {
		return est;
	}

	function eventTime(e) {
		var now = performance.now();
		if (!e) return now;
		var ts = e.timeStamp;
		if (typeof ts !== "number" || !(ts > 0)) return now;
		// 合成事件、或时间基准不是 performance.now() 的浏览器：退回当前时刻
		if (ts > now + 2 || now - ts > 400) return now;
		return ts;
	}

	return { tick: tick, frame: frame, eventTime: eventTime };
})();

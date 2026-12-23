/* 三个小游戏共用的音效：全部用 WebAudio 现场合成，不加载任何音频文件 */
window.GameSfx = (function () {
	var ac = null;
	var muted = false;

	function ctx() {
		if (muted) return null;
		try {
			if (!ac) {
				var AC = window.AudioContext || window.webkitAudioContext;
				if (!AC) return null;
				try {
					// 交互式低延迟，声音和灯尽量同时到
					ac = new AC({ latencyHint: "interactive" });
				} catch (e) {
					ac = new AC();
				}
			}
			if (ac.state === "suspended") ac.resume();
			return ac;
		} catch (e) {
			return null;
		}
	}

	function tone(opt) {
		var c = ctx();
		if (!c) return;
		var t0 = c.currentTime + (opt.delay || 0);
		var osc = c.createOscillator();
		var g = c.createGain();
		osc.type = opt.type || "sine";
		osc.frequency.setValueAtTime(opt.freq, t0);
		if (opt.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opt.to), t0 + opt.dur);
		var peak = opt.gain == null ? 0.16 : opt.gain;
		g.gain.setValueAtTime(0.0001, t0);
		g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
		g.gain.exponentialRampToValueAtTime(0.0001, t0 + opt.dur);
		osc.connect(g).connect(c.destination);
		osc.start(t0);
		osc.stop(t0 + opt.dur + 0.03);
	}

	function noise(opt) {
		var c = ctx();
		if (!c) return;
		var t0 = c.currentTime + (opt.delay || 0);
		var len = Math.max(1, Math.floor(c.sampleRate * opt.dur));
		var buf = c.createBuffer(1, len, c.sampleRate);
		var d = buf.getChannelData(0);
		for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
		var src = c.createBufferSource();
		src.buffer = buf;
		var f = c.createBiquadFilter();
		f.type = opt.type || "bandpass";
		f.frequency.value = opt.freq || 1400;
		f.Q.value = opt.q || 1;
		var g = c.createGain();
		g.gain.value = opt.gain == null ? 0.12 : opt.gain;
		src.connect(f).connect(g).connect(c.destination);
		src.start(t0);
	}

	return {
		ready: function () {
			ctx();
		},
		setMuted: function (v) {
			muted = !!v;
		},
		isMuted: function () {
			return muted;
		},
		/** 目标出现 / 界面点击 */
		tick: function () {
			noise({ dur: 0.03, freq: 2200, gain: 0.06 });
		},
		/** 命中 */
		hit: function () {
			tone({ freq: 900, to: 1400, dur: 0.09, type: "triangle", gain: 0.13 });
			noise({ dur: 0.05, freq: 3200, gain: 0.05 });
		},
		/** 脱靶 */
		miss: function () {
			tone({ freq: 200, to: 120, dur: 0.14, type: "square", gain: 0.07 });
		},
		/** 信号来了 */
		go: function () {
			tone({ freq: 680, dur: 0.09, type: "square", gain: 0.09 });
		},
		/** 结算 */
		end: function () {
			tone({ freq: 520, dur: 0.12, type: "triangle", gain: 0.1 });
			tone({ freq: 780, dur: 0.18, type: "triangle", gain: 0.1, delay: 0.1 });
		},
		/** 失败 / 抢跑 */
		fail: function () {
			tone({ freq: 320, to: 150, dur: 0.22, type: "sawtooth", gain: 0.08 });
		},
	};
})();

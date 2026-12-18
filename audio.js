/* 江湖试剑 · 音效模块
 * 用 WebAudio 实时合成音效，不依赖任何外部音频文件。
 * 浏览器自动播放策略要求先有用户交互，因此 AudioContext 在首次交互时才创建。
 */
(function (root) {
  "use strict";

  const AudioEngine = {
    ctx: null,
    master: null,
    enabled: true,
    volume: 0.32,
  };

  function ensureContext() {
    if (!AudioEngine.enabled) return null;
    if (AudioEngine.ctx) {
      if (AudioEngine.ctx.state === "suspended") AudioEngine.ctx.resume().catch(() => {});
      return AudioEngine.ctx;
    }
    const Ctor = root.AudioContext || root.webkitAudioContext;
    if (!Ctor) return null;
    try {
      AudioEngine.ctx = new Ctor();
      AudioEngine.master = AudioEngine.ctx.createGain();
      AudioEngine.master.gain.value = AudioEngine.volume;
      AudioEngine.master.connect(AudioEngine.ctx.destination);
      return AudioEngine.ctx;
    } catch (error) {
      AudioEngine.enabled = false;
      return null;
    }
  }

  // 单个振荡器音
  function tone(freq, duration, options = {}) {
    const ctx = ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + (options.delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options.type || "square";
    osc.frequency.setValueAtTime(freq, now);
    if (options.slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.slideTo), now + duration);
    }
    const peak = options.gain ?? 0.3;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + Math.min(0.02, duration * 0.3));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(AudioEngine.master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  // 噪声，用于打击与破裂
  function noise(duration, options = {}) {
    const ctx = ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + (options.delay || 0);
    const frames = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = options.filter || "lowpass";
    filter.frequency.setValueAtTime(options.frequency || 1200, now);
    if (options.filterSweep) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, options.filterSweep), now + duration);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(options.gain ?? 0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(AudioEngine.master);
    source.start(now);
    source.stop(now + duration + 0.02);
  }

  const SFX = {
    // 移动：轻快的两声木屐
    move() {
      tone(520, 0.05, { type: "triangle", gain: 0.12 });
      tone(660, 0.06, { type: "triangle", gain: 0.09, delay: 0.05 });
    },
    // 普通攻击：金属短促交击
    slash() {
      noise(0.12, { frequency: 3200, filterSweep: 600, gain: 0.22 });
      tone(880, 0.07, { type: "square", slideTo: 320, gain: 0.14 });
    },
    // 重招：更沉更长的破空声
    heavy() {
      noise(0.26, { frequency: 1800, filterSweep: 220, gain: 0.32 });
      tone(180, 0.22, { type: "sawtooth", slideTo: 60, gain: 0.2 });
    },
    // 招式：清亮的破风
    skill() {
      tone(300, 0.2, { type: "sawtooth", slideTo: 1200, gain: 0.16 });
      noise(0.18, { frequency: 900, filterSweep: 4000, gain: 0.14 });
    },
    // 受击：闷响
    hit() {
      noise(0.16, { frequency: 900, filterSweep: 180, gain: 0.3 });
      tone(140, 0.12, { type: "square", slideTo: 70, gain: 0.18 });
    },
    // 暴击：更响的爆击
    critical() {
      noise(0.24, { frequency: 2400, filterSweep: 200, gain: 0.34 });
      tone(240, 0.2, { type: "sawtooth", slideTo: 80, gain: 0.24 });
    },
    // 防御：金属格挡
    guard() {
      tone(1200, 0.1, { type: "triangle", slideTo: 700, gain: 0.2 });
      noise(0.08, { frequency: 5000, filterSweep: 2000, gain: 0.16 });
    },
    // 拾取
    pickup() {
      tone(700, 0.06, { type: "triangle", gain: 0.14 });
      tone(1000, 0.08, { type: "triangle", gain: 0.12, delay: 0.06 });
    },
    // 倒地
    defeat() {
      tone(220, 0.34, { type: "sawtooth", slideTo: 55, gain: 0.24 });
      noise(0.3, { frequency: 600, filterSweep: 100, gain: 0.2 });
    },
    // 预警：低沉的警钟
    warning() {
      tone(150, 0.5, { type: "sawtooth", gain: 0.16 });
      tone(200, 0.45, { type: "sawtooth", gain: 0.12, delay: 0.08 });
    },
    // 狂化
    enrage() {
      tone(90, 0.6, { type: "sawtooth", slideTo: 220, gain: 0.28 });
      noise(0.5, { frequency: 400, filterSweep: 2200, gain: 0.2 });
    },
    // 胜利
    victory() {
      [523, 659, 784, 1047].forEach((freq, index) => {
        tone(freq, 0.22, { type: "triangle", gain: 0.16, delay: index * 0.11 });
      });
    },
    // 失败
    defeatAll() {
      [392, 330, 262].forEach((freq, index) => {
        tone(freq, 0.3, { type: "triangle", gain: 0.16, delay: index * 0.16 });
      });
    },
    // 选中
    select() {
      tone(880, 0.04, { type: "square", gain: 0.08 });
    },
  };

  // 首次交互时解锁音频上下文
  function unlock() {
    ensureContext();
  }

  if (root.document) {
    const handler = () => unlock();
    root.document.addEventListener("pointerdown", handler, { once: true });
    root.document.addEventListener("keydown", handler, { once: true });
  }

  root.JianghuAudio = {
    play: (name) => {
      const fn = SFX[name];
      if (!fn || !AudioEngine.enabled) return;
      try { fn(); } catch (error) { /* 音频失败不应影响游戏 */ }
    },
    unlock,
    setEnabled(value) {
      AudioEngine.enabled = !!value;
    },
    isEnabled: () => AudioEngine.enabled,
    sfx: SFX,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

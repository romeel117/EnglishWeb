/* ============ 音频系统：BGM（Web Audio 合成）/ 音效 / 单词发音 ============ */
/* 全部本地合成，不依赖外链音频文件；浏览器不支持时静默降级。 */
const AudioMgr = {
  ctx: null, master: null, musicBus: null, sfxBus: null,
  bgmOn: true, sfxOn: true, speakOn: true,
  mode: 'none', desired: 'none', seqTimer: null, startTimer: null,
  step: 0, nextTime: 0, pattern: null, bpm: 72,
  voice: null, loaded: false,

  /* ---------- 偏好 ---------- */
  loadPrefs() {
    try {
      if (localStorage.getItem('xt_bgm') === '0') this.bgmOn = false;
      if (localStorage.getItem('xt_sfx') === '0') this.sfxOn = false;
      if (localStorage.getItem('xt_speak') === '0') this.speakOn = false;
    } catch (e) { /* ignore */ }
    this.loaded = true;
  },
  savePrefs() {
    try {
      localStorage.setItem('xt_bgm', this.bgmOn ? '1' : '0');
      localStorage.setItem('xt_sfx', this.sfxOn ? '1' : '0');
      localStorage.setItem('xt_speak', this.speakOn ? '1' : '0');
    } catch (e) { /* ignore */ }
  },

  /* ---------- 音频上下文 ---------- */
  ensure() {
    if (typeof window === 'undefined') return false;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) { /* ignore */ } }
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0;
      this.musicBus.connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.8;
      this.sfxBus.connect(this.master);
      return true;
    } catch (e) {
      this.ctx = null;
      return false;
    }
  },

  /* ---------- 曲目数据（16 分音符步进） ---------- */
  tracks: {
    daily: {
      bpm: 66, volume: 0.16,
      pattern: [
        { f: 440, d: 0.9, w: 'triangle', v: 0.32 }, null, null, null,
        { f: 659.25, d: 0.7, w: 'triangle', v: 0.26 }, null, null, null,
        { f: 587.33, d: 0.8, w: 'triangle', v: 0.3 }, { f: 110, d: 2.4, w: 'sine', v: 0.5 }, null, null,
        { f: 523.25, d: 0.7, w: 'triangle', v: 0.26 }, null, null, null,
        { f: 440, d: 1.0, w: 'triangle', v: 0.3 }, null, null, null,
        { f: 392, d: 0.7, w: 'triangle', v: 0.26 }, null, null, null,
        { f: 329.63, d: 0.8, w: 'triangle', v: 0.28 }, { f: 164.81, d: 2.4, w: 'sine', v: 0.4 }, null, null,
        { f: 293.66, d: 0.7, w: 'triangle', v: 0.24 }, null, null, null,
      ],
    },
    battle: {
      bpm: 138, volume: 0.2,
      pattern: [
        { k: 1 }, { h: 1 }, { f: 110, d: 0.22, w: 'sawtooth', v: 0.28 }, { h: 1 },
        { k: 1 }, { h: 1 }, { f: 130.81, d: 0.22, w: 'sawtooth', v: 0.26 }, { h: 1 },
        { k: 1 }, { h: 1 }, { f: 164.81, d: 0.22, w: 'sawtooth', v: 0.28 }, { h: 1 },
        { k: 1 }, { h: 1 }, { f: 130.81, d: 0.22, w: 'sawtooth', v: 0.24 }, { h: 1 },
        { k: 1 }, { h: 1 }, { f: 659.25, d: 0.3, w: 'square', v: 0.12 }, { h: 1 },
        { k: 1 }, { h: 1 }, { f: 523.25, d: 0.3, w: 'square', v: 0.1 }, { h: 1 },
        { k: 1 }, { h: 1 }, { f: 440, d: 0.3, w: 'square', v: 0.11 }, { h: 1 },
        { k: 1 }, { h: 1 }, { f: 392, d: 0.4, w: 'square', v: 0.1 }, { h: 1 },
      ],
    },
  },

  /* ---------- 背景音乐播放与控制 ---------- */
  play(mode, fade) {
    if (mode) this.desired = mode;
    if (!this.bgmOn) { this.stop(0.3); return; }
    if (!this.ensure()) return;
    const fadeSec = fade == null ? 1.0 : fade;
    const now = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, now);
    // 提前淡出当前音乐，再切到新曲目
    this.musicBus.gain.linearRampToValueAtTime(0, now + fadeSec);
    this.stopSeq();
    clearTimeout(this.startTimer);
    this.mode = 'none';
    const target = mode || this.desired;
    if (!target || target === 'none') return;
    this.startTimer = setTimeout(() => this.startTrack(target), Math.max(120, fadeSec * 1000));
  },
  startTrack(mode) {
    const cfg = this.tracks[mode];
    if (!cfg || !this.ctx || !this.bgmOn) return;
    this.mode = mode;
    this.pattern = cfg.pattern;
    this.bpm = cfg.bpm;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
    const now = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(0, now);
    this.musicBus.gain.linearRampToValueAtTime(cfg.volume, now + 1.2); // 淡入
    this.seqTimer = setInterval(() => this.scheduler(), 80);
  },
  stop(fade) {
    if (!this.ctx) { this.mode = 'none'; return; }
    const fadeSec = fade == null ? 0.8 : fade;
    const now = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, now);
    this.musicBus.gain.linearRampToValueAtTime(0, now + fadeSec);
    this.stopSeq();
    clearTimeout(this.startTimer);
    this.mode = 'none';
  },
  stopSeq() {
    if (this.seqTimer) { clearInterval(this.seqTimer); this.seqTimer = null; }
  },
  scheduler() {
    if (!this.ctx || !this.pattern) return;
    const ahead = 0.4;
    while (this.nextTime < this.ctx.currentTime + ahead) {
      const beat = 60 / this.bpm / 2;
      this.playStep(this.pattern[this.step % this.pattern.length], this.nextTime);
      this.nextTime += beat;
      this.step++;
      if (this.step >= this.pattern.length) this.step = 0;
    }
  },
  playStep(step, t) {
    if (!step) return;
    try {
      if (step.k) { this.tone(120, t, 0.16, 'sine', 0.5, 45); return; }
      if (step.h) { this.noise(t, 0.05, 0.08, 6000); return; }
      if (step.f) this.tone(step.f, t, step.d || 0.4, step.w || 'triangle', step.v || 0.2);
    } catch (e) { /* ignore */ }
  },
  tone(freq, t, dur, type, vol, glide) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, glide), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol || 0.2, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + dur + 0.05);
  },
  noise(t, dur, vol, freq) {
    if (!this.ctx) return;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'highpass'; flt.frequency.value = freq || 4000;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol || 0.1, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(flt); flt.connect(g); g.connect(this.sfxBus);
    src.start(t);
  },

  /* ---------- 音效 ---------- */
  sfx(name) {
    if (!this.sfxOn || !this.ensure()) return;
    const t = this.ctx.currentTime;
    try {
      switch (name) {
        case 'click':
          this.tone(660, t, 0.06, 'sine', 0.12);
          break;
        case 'correct':
          this.tone(880, t, 0.12, 'sine', 0.28);
          this.tone(1318.5, t + 0.08, 0.18, 'sine', 0.24);
          break;
        case 'wrong':
          this.tone(180, t, 0.22, 'sawtooth', 0.16, 110);
          this.tone(140, t + 0.05, 0.2, 'square', 0.1, 90);
          break;
        case 'dodge': {
          const o = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          o.type = 'sine'; o.frequency.setValueAtTime(1500, t);
          o.frequency.exponentialRampToValueAtTime(300, t + 0.2);
          g.gain.setValueAtTime(0.14, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
          o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 0.25);
          break;
        }
        case 'hit':
          this.noise(t, 0.12, 0.22, 900);
          this.tone(90, t, 0.18, 'sine', 0.3, 45);
          break;
        case 'victory':
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
            this.tone(f, t + i * 0.12, 0.28, 'triangle', 0.24));
          break;
        case 'defeat':
          [392, 329.63, 261.63, 196].forEach((f, i) =>
            this.tone(f, t + i * 0.14, 0.3, 'sawtooth', 0.14));
          break;
        case 'loot':
          [1046.5, 1318.5, 1568].forEach((f, i) =>
            this.tone(f, t + i * 0.07, 0.16, 'sine', 0.2));
          break;
        case 'thunder':
          this.noise(t, 0.5, 0.3, 300);
          this.tone(55, t, 0.6, 'sine', 0.35, 30);
          this.noise(t + 0.18, 0.3, 0.18, 700);
          break;
        case 'battleStart':
          this.tone(220, t, 0.12, 'square', 0.16);
          this.tone(330, t + 0.1, 0.18, 'square', 0.16);
          break;
        default:
          this.tone(520, t, 0.08, 'sine', 0.12);
      }
    } catch (e) { /* ignore */ }
  },

  /* ---------- 单词标准读音（浏览器 TTS） ---------- */
  speak(word) {
    if (!this.speakOn || !word) return;
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(String(word));
      u.lang = 'en-US';
      u.rate = 0.82;
      u.pitch = 1;
      u.volume = 1;
      const voices = synth.getVoices ? synth.getVoices() : [];
      if (voices && voices.length) {
        const pick = voices.find(v => /^en[-_]US/i.test(v.lang)) ||
                     voices.find(v => /^en[-_]GB/i.test(v.lang)) ||
                     voices.find(v => /^en/i.test(v.lang));
        if (pick) u.voice = pick;
      }
      synth.speak(u);
    } catch (e) { /* ignore */ }
  },

  /* ---------- 开关 ---------- */
  setBgm(on) {
    this.bgmOn = !!on;
    this.savePrefs();
    if (!on) { this.stop(0.5); }
    else { this.play(this.desired || 'daily', 1.0); }
  },
  setSfx(on) { this.sfxOn = !!on; this.savePrefs(); },
  setSpeak(on) { this.speakOn = !!on; this.savePrefs(); if (!on && typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } } },
};

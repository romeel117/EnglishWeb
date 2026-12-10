/* ============ 音频系统：BGM（自定义文件 / Web Audio 合成）/ 音效 / 单词发音 ============ */
/* 说明：
   - 若 static/audio/manifest.json 配置了音频文件，优先播放文件（支持淡入淡出）
   - 否则使用内置合成音乐（我的世界风格氛围曲 / 战斗曲），不依赖任何版权音频
   - 浏览器不支持时静默降级 */
const AudioMgr = {
  ctx: null, master: null, musicBus: null, sfxBus: null, delay: null, wet: null,
  bgmOn: true, sfxOn: true, speakOn: true,
  mode: 'none', desired: 'none', seqTimer: null, startTimer: null, stopTimer: null,
  step: 0, nextTime: 0, pattern: null, bpm: 72,
  voice: null, loaded: false,
  bgmFiles: { daily: [], battle: [] }, manifestLoaded: false,
  currentAudio: null, audioUrl: null, fileIdx: 0,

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
      // 轻柔的空间混响（延迟反馈），让钢琴式音符有 MC 的旷野感
      this.delay = this.ctx.createDelay(1.5);
      this.delay.delayTime.value = 0.42;
      this.fb = this.ctx.createGain();
      this.fb.gain.value = 0.26;
      this.wet = this.ctx.createGain();
      this.wet.gain.value = 0.22;
      this.musicBus.connect(this.delay);
      this.delay.connect(this.fb);
      this.fb.connect(this.delay);
      this.delay.connect(this.wet);
      this.wet.connect(this.master);
      return true;
    } catch (e) {
      this.ctx = null;
      return false;
    }
  },

  /* ---------- BGM 文件清单 ---------- */
  async loadManifest() {
    if (this.manifestLoaded) return;
    this.manifestLoaded = true;
    let data = null;
    try {
      const r = await fetch('/static/audio/manifest.json', { cache: 'no-store' });
      if (r.ok) data = await r.json();
    } catch (e) { /* 没有清单则走默认文件名 */ }
    const manifestOk = !!(data && typeof data === 'object');
    if (manifestOk) {
      if (Array.isArray(data.daily)) this.bgmFiles.daily = data.daily.filter(Boolean);
      if (Array.isArray(data.battle)) this.bgmFiles.battle = data.battle.filter(Boolean);
    }
    // 没写清单时才用默认文件名（避免清单里空类别时产生 404）
    if (!manifestOk) {
      this.bgmFiles.daily = ['/static/audio/bgm_daily.mp3'];
      this.bgmFiles.battle = ['/static/audio/bgm_battle.mp3'];
    }
  },

  /* ---------- 曲目数据（合成器；我的世界风格：稀疏钢琴 + 长音铺底） ---------- */
  tracks: {
    daily: {
      bpm: 56, volume: 0.22,
      pattern: [
        { f: 220, d: 2.6, w: 'triangle', v: 0.3 }, null, null, null, null,
        { f: 261.63, d: 2.2, w: 'triangle', v: 0.24 }, null, null, null,
        { f: 329.63, d: 2.4, w: 'triangle', v: 0.26 }, null, null, null,
        { f: 392, d: 2.0, w: 'triangle', v: 0.22 }, null, null, null,
        { f: 440, d: 2.8, w: 'triangle', v: 0.28 }, { f: 110, d: 4.4, w: 'sine', v: 0.3 }, null, null,
        { f: 392, d: 2.2, w: 'triangle', v: 0.22 }, null, null, null,
        { f: 329.63, d: 2.2, w: 'triangle', v: 0.24 }, null, null, null,
        { f: 293.66, d: 2.4, w: 'triangle', v: 0.22 }, null, null, null,
        { f: 523.25, d: 1.6, w: 'sine', v: 0.14 }, null, { f: 82.41, d: 4.4, w: 'sine', v: 0.26 }, null,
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
    if (!this.manifestLoaded) this.loadManifest();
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
    if (!this.ctx || !this.bgmOn) return;
    clearTimeout(this.stopTimer);
    const decide = () => {
      const files = this.bgmFiles[mode] || [];
      // 1) 优先播放自定义音频文件
      if (files.length && typeof window !== 'undefined' && typeof window.Audio === 'function') {
        this.startFileTrack(mode, files);
        return;
      }
      // 2) 回退到合成音乐
      this.startSynthTrack(mode);
    };
    if (!this.manifestLoaded) {
      this.loadManifest().then(decide).catch(decide);
    } else {
      decide();
    }
  },
  startFileTrack(mode, files) {
    let tried = 0;
    const tryNext = () => {
      if (tried >= files.length || !this.ctx) {
        this.startSynthTrack(mode);
        return;
      }
      const url = files[tried];
      tried++;
      const audio = new window.Audio();
      audio.src = url;
      audio.preload = 'auto';
      audio.loop = files.length === 1;
      const cleanup = () => {
        audio.oncanplaythrough = null;
        audio.onerror = null;
      };
      audio.onerror = () => { cleanup(); audio.src = ''; tryNext(); };
      audio.oncanplaythrough = () => {
        cleanup();
        if (!this.bgmOn || this.desired !== mode) return;
        try {
          this.stopAudio();
          const src = this.ctx.createMediaElementSource(audio);
          src.connect(this.musicBus);
          this.audioSrcNode = src;
          this.currentAudio = audio;
          this.audioUrl = url;
          this.fileIdx = tried - 1;
          this.mode = mode;
          audio.onended = () => {
            if (files.length > 1) {
              this.fileIdx = (this.fileIdx + 1) % files.length;
              this.playFile(files[this.fileIdx], files.length);
            }
          };
          this.playFile(url, files.length);
        } catch (e) {
          tryNext();
        }
      };
    };
    tryNext();
  },
  playFile(url, total) {
    if (!this.currentAudio) return;
    const audio = this.currentAudio;
    audio.src = url;
    audio.loop = total === 1;
    const p = audio.play();
    if (p && p.catch) {
      p.catch(() => { /* 等待用户交互后再播 */ });
    }
    const now = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(0, now);
    this.musicBus.gain.linearRampToValueAtTime(0.8, now + 1.4);
  },
  stopAudio() {
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.src = '';
        if (this.audioSrcNode) { this.audioSrcNode.disconnect(); this.audioSrcNode = null; }
      } catch (e) { /* ignore */ }
      this.currentAudio = null;
    }
  },
  startSynthTrack(mode) {
    const cfg = this.tracks[mode];
    if (!cfg || !this.ctx || !this.bgmOn) return;
    this.stopAudio();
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
    clearTimeout(this.stopTimer);
    if (!this.ctx) { this.mode = 'none'; this.stopAudio(); return; }
    const fadeSec = fade == null ? 0.8 : fade;
    const now = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, now);
    this.musicBus.gain.linearRampToValueAtTime(0, now + fadeSec);
    this.stopSeq();
    clearTimeout(this.startTimer);
    this.mode = 'none';
    const audio = this.currentAudio;
    this.stopTimer = setTimeout(() => {
      if (audio) {
        try { audio.pause(); audio.src = ''; } catch (e) { /* ignore */ }
        if (this.audioSrcNode && this.audioSrcNode.disconnect) { this.audioSrcNode.disconnect(); }
        this.audioSrcNode = null;
        this.currentAudio = null;
      }
    }, fadeSec * 1000 + 120);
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
    // 钢琴式包络：快速起音 + 长衰减（柔和）
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol || 0.2, t + 0.06);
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

  /* ---------- 单词标准读音（TTS / 服务端音频） ---------- */
  ttsAvailable() {
    return typeof window !== 'undefined' && !!window.speechSynthesis &&
      !!(window.SpeechSynthesisUtterance || typeof SpeechSynthesisUtterance !== 'undefined');
  },

  /* 微信内置浏览器（X5/WKWebView）：Web Speech 支持差，改走服务端发音音频 */
  isWeChat() {
    return typeof navigator !== 'undefined' && /MicroMessenger/i.test(navigator.userAgent || '');
  },

  speakMode() {
    if (this.isWeChat()) return 'wechat-audio';
    if (this.ttsAvailable()) return 'tts';
    return 'audio';
  },

  /* 复用一个 <audio> 元素播放服务端发音 */
  getAudio() {
    if (typeof window === 'undefined' || typeof window.Audio !== 'function') return null;
    if (!this.audioEl) {
      this.audioEl = new window.Audio();
      this.audioEl.preload = 'auto';
    }
    return this.audioEl;
  },

  /* 在用户手势中静音播放一次，解锁移动端音频通道（微信/安卓必需） */
  unlockAudio() {
    const audio = this.getAudio();
    if (!audio) return false;
    try {
      audio.volume = 0;
      if (!audio.src) audio.src = '/api/tts?lang=en&w=hello';
      const done = () => {
        try { audio.pause(); audio.currentTime = 0; } catch (e) { /* ignore */ }
        audio.volume = 1;
      };
      const p = audio.play();
      if (p && p.then) { p.then(done).catch(() => { audio.volume = 1; }); }
      else { setTimeout(done, 400); }
      return true;
    } catch (e) {
      audio.volume = 1;
      return false;
    }
  },

  speakHttp(word, isJp) {
    const audio = this.getAudio();
    if (!audio) return false;
    try {
      const lang = isJp ? 'ja' : 'en';
      audio.volume = 1;
      audio.src = `/api/tts?lang=${lang}&w=${encodeURIComponent(String(word))}`;
      const p = audio.play();
      if (p && p.catch) {
        p.catch(() => {
          // 播放被策略拦截：能退回 TTS 就退回
          if (this.ttsAvailable()) this.speakTts(word, isJp);
        });
      }
      return true;
    } catch (e) {
      return false;
    }
  },

  speakTts(word, isJp) {
    if (typeof window === 'undefined' || !window.speechSynthesis) return false;
    const synth = window.speechSynthesis;
    const U = window.SpeechSynthesisUtterance ||
      (typeof SpeechSynthesisUtterance !== 'undefined' ? SpeechSynthesisUtterance : null);
    if (!U) { console.warn('[TTS] SpeechSynthesisUtterance 不可用'); return false; }
    const lang = isJp ? 'ja-JP' : 'en-US';
    const voiceKey = isJp ? 'ja' : 'en';
    try {
      if (synth.paused) synth.resume();
      synth.cancel();
      // 缓存对应语言的语音
      this.voices = this.voices || {};
      if (!this.voices[voiceKey] && synth.getVoices) {
        const voices = synth.getVoices() || [];
        this.voices[voiceKey] = isJp
          ? (voices.find(v => /^ja[-_]JP/i.test(v.lang)) ||
             voices.find(v => /^ja/i.test(v.lang)) || null)
          : (voices.find(v => /^en[-_]US/i.test(v.lang)) ||
             voices.find(v => /^en[-_]GB/i.test(v.lang)) ||
             voices.find(v => /^en/i.test(v.lang)) || null);
      }
      const u = new U(String(word));
      u.lang = lang;
      u.rate = 0.82;
      u.pitch = 1;
      u.volume = 1;
      if (this.voices[voiceKey]) u.voice = this.voices[voiceKey];
      u.onerror = (ev) => {
        console.warn('[TTS] 朗读失败:', ev && ev.error, ev && ev.message);
      };
      // 已知兼容问题：cancel 后立刻 speak 在 Chrome/iOS 上可能被吞掉 → 稍作延迟
      clearTimeout(this._speakTimer);
      this._speakTimer = setTimeout(() => {
        try {
          if (synth.paused) synth.resume();
          synth.speak(u);
        } catch (e) {
          console.warn('[TTS] speak 异常:', e);
        }
      }, 40);
      return true;
    } catch (e) {
      console.warn('[TTS] 初始化异常:', e);
      return false;
    }
  },

  /* 首次用户手势时"解锁"语音：iOS 需要静音发声，微信/安卓需要解锁音频通道 */
  unlockSpeech() {
    const audioOk = this.unlockAudio();
    if (typeof window === 'undefined' || !window.speechSynthesis) return audioOk;
    try {
      const synth = window.speechSynthesis;
      if (synth.getVoices) synth.getVoices(); // 预热语音列表
      if (synth.paused) synth.resume();
      const U = window.SpeechSynthesisUtterance ||
        (typeof SpeechSynthesisUtterance !== 'undefined' ? SpeechSynthesisUtterance : null);
      if (U && !this.isWeChat()) {
        const u = new U(' ');
        u.volume = 0;
        u.lang = 'en-US';
        try { synth.speak(u); } catch (e) { /* ignore */ }
      }
      return true;
    } catch (e) {
      return audioOk;
    }
  },

  /* 统一入口：微信/无 TTS 环境走服务端音频，其余用浏览器 TTS */
  speak(word) {
    if (!this.speakOn || !word) return false;
    const isJp = /[\u3040-\u30ff\u3400-\u9fff]/.test(String(word));
    if (this.isWeChat() || !this.ttsAvailable()) {
      if (this.speakHttp(word, isJp)) return true;
      return this.speakTts(word, isJp);
    }
    return this.speakTts(word, isJp);
  },

  /* ---------- 开关 ---------- */
  setBgm(on) {
    this.bgmOn = !!on;
    this.savePrefs();
    if (!on) { this.stop(0.5); }
    else { this.play(this.desired || 'daily', 1.0); }
  },
  setSfx(on) { this.sfxOn = !!on; this.savePrefs(); },
  setSpeak(on) {
    this.speakOn = !!on;
    this.savePrefs();
    if (!on && typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }
  },
};

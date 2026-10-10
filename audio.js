import { NARRATION_RECORDINGS } from './content/narration.js';

export class EnvironmentAudio {
  constructor() { this.enabled = false; this.context = null; this.master = null; this.waterGain = null; }
  create() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) throw new Error('这台设备暂不支持环境音');
    const context = new AudioContext(); this.context = context;
    this.master = context.createGain(); this.master.gain.value = 0; this.master.connect(context.destination);
    const buffer = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
    const data = buffer.getChannelData(0); let last = 0;
    for (let i = 0; i < data.length; i++) { const white = Math.random() * 2 - 1; last = (last + .025 * white) / 1.025; data[i] = last * 6; }
    const wind = context.createBufferSource(); wind.buffer = buffer; wind.loop = true;
    const windFilter = context.createBiquadFilter(); windFilter.type = 'lowpass'; windFilter.frequency.value = 440;
    const windGain = context.createGain(); windGain.gain.value = .16;
    wind.connect(windFilter).connect(windGain).connect(this.master); wind.start();
    const water = context.createBufferSource(); water.buffer = buffer; water.loop = true; water.playbackRate.value = 1.65;
    const waterFilter = context.createBiquadFilter(); waterFilter.type = 'bandpass'; waterFilter.frequency.value = 1050; waterFilter.Q.value = .35;
    this.waterGain = context.createGain(); this.waterGain.gain.value = .05;
    water.connect(waterFilter).connect(this.waterGain).connect(this.master); water.start(.12);
  }
  async toggle() {
    if (!this.context) this.create();
    await this.context.resume(); this.enabled = !this.enabled;
    this.master.gain.setTargetAtTime(this.enabled ? .75 : 0, this.context.currentTime, .4); return this.enabled;
  }
  setScene(distance) { if (this.waterGain) this.waterGain.gain.setTargetAtTime(.045 + Math.max(0, 1 - distance / 40) * .28, this.context.currentTime, .8); }
  duck(speaking) { if (this.master) this.master.gain.setTargetAtTime(this.enabled ? (speaking ? .2 : .75) : 0, this.context.currentTime, .3); }
  async setVisible(visible) { if (this.context) { if (visible && this.enabled) await this.context.resume().catch(() => {}); else await this.context.suspend().catch(() => {}); } }
}

export class PoemNarrator {
  constructor(callbacks = {}, { recordings = NARRATION_RECORDINGS, createAudio = () => new window.Audio() } = {}) {
    this.callbacks = callbacks; this.recordings = recordings; this.createAudio = createAudio;
    this.active = false; this.paused = false; this.token = 0; this.playAttempt = 0; this.index = -1; this.source = 'none';
    this.speech = window.speechSynthesis;
    this.supported = Boolean(this.speech && typeof window.SpeechSynthesisUtterance === 'function');
    this.refreshVoices();
    this.voiceListener = () => { this.refreshVoices(); this.callbacks.onVoices?.(); };
    if (this.supported) this.speech.addEventListener?.('voiceschanged', this.voiceListener);
  }
  refreshVoices() {
    const voices = this.supported ? this.speech.getVoices() : [];
    const chinese = voices.filter(voice => /^(?:zh|cmn)(?:[-_]|$)/i.test(voice.lang) && !/cantonese|粤语|廣東話/i.test(voice.name));
    const mandarin = chinese.filter(voice => /^(?:zh[-_](?:CN|SG|Hans)(?:[-_]|$)|cmn(?:[-_]|$))/i.test(voice.lang) || /mandarin|普通话|国语/i.test(voice.name));
    const quality = voice => (/natural|neural|premium|enhanced|自然|神经/i.test(voice.name) ? 100 : 0)
      + (/xiaoxiao|xiaoyi|yunxi|yunjian|yunyang|晓晓|晓伊|云希|云健/i.test(voice.name) ? 50 : 0)
      + (/^zh[-_]CN$/i.test(voice.lang) ? 10 : 0) + (voice.default ? 1 : 0);
    this.voice = (mandarin.length ? mandarin : chinese).reduce((best, voice) => !best || quality(voice) > quality(best) ? voice : best, undefined);
  }
  setSource(source) {
    if (this.source === source) return;
    this.source = source; this.callbacks.onSource?.(source);
  }
  setLine(index) {
    if (index === this.index) return;
    this.index = index; this.callbacks.onLine?.(index);
  }
  recordingFor(poemId, lines) {
    const entry = this.recordings?.[poemId];
    if (!entry || typeof entry.src !== 'string' || !entry.src || /^(?:[a-z]+:|[\\/])/i.test(entry.src) || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(entry.src)) return null;
    const base = new URL('./', import.meta.url), url = new URL(entry.src, base);
    if (!url.href.startsWith(base.href) || !Number.isFinite(entry.duration) || entry.duration <= 0 || !Array.isArray(entry.cues) || entry.cues.length !== lines.length) return null;
    let previousEnd = 0;
    for (const [index, cue] of entry.cues.entries()) {
      if (!cue || cue.line !== index || !Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.start < previousEnd || cue.end <= cue.start || cue.end > entry.duration) return null;
      previousEnd = cue.end;
    }
    return { ...entry, url: url.href, cues: entry.cues.map(cue => ({ ...cue })) };
  }
  releaseAudio(audio) {
    audio.pause();
    // Removing the source and calling load aborts a pending media request.
    audio.removeAttribute('src'); audio.load();
  }
  stop() {
    this.token++; this.playAttempt++; this.active = false; this.paused = false;
    if (this.audio) {
      for (const [type, listener] of this.audioListeners) this.audio.removeEventListener(type, listener);
      this.releaseAudio(this.audio); this.audio = null; this.audioListeners = [];
    }
    this.utterance = null;
    if (this.supported) this.speech.cancel();
    this.index = -1; this.callbacks.onLine?.(-1); this.setSource('none'); this.callbacks.onState?.(false, false);
  }
  toggle(lines, { poemId, title } = {}) {
    if (!Array.isArray(lines) || !lines.length || lines.some(line => typeof line?.text !== 'string' || !line.text.trim())) {
      this.stop(); this.callbacks.onUnavailable?.('这首诗暂无可朗读的正文'); return;
    }
    const key = JSON.stringify([poemId || null, lines.map(line => line.text)]);
    if (this.active && key === this.poemKey) {
      this.paused = !this.paused; this.playAttempt++;
      this.callbacks.onState?.(true, this.paused);
      if (this.source === 'recorded') {
        if (this.paused) this.audio.pause(); else this.playRecording(this.token);
      } else if (this.paused) this.speech.pause(); else this.speech.resume();
      return;
    }
    this.stop(); this.refreshVoices();
    const recording = this.recordingFor(poemId, lines);
    if (!recording && !this.voice) { this.callbacks.onUnavailable?.('当前设备暂无中文朗读语音，仍可完整赏读诗文'); return; }
    this.poemKey = key; this.poemId = poemId; this.title = title; this.lines = lines.map(line => ({ text: line.text }));
    this.active = true; this.setSource(recording ? 'recorded' : 'device'); this.callbacks.onState?.(true, false);
    if (recording) this.startRecording(recording, this.token);
    else { this.sessionVoice = this.voice; this.chunks = this.makeChunks(); this.chunkIndex = 0; this.speakNext(this.token); }
  }
  startRecording(recording, token) {
    let audio;
    try { audio = this.createAudio(); } catch { this.failRecording(token); return; }
    this.audio = audio; this.recording = recording; let playing = false;
    const valid = () => token === this.token && this.active && this.audio === audio;
    const updateLine = () => {
      if (!valid() || this.paused || !playing) return;
      const cue = recording.cues.find(cue => audio.currentTime >= cue.start && audio.currentTime < cue.end);
      this.setLine(cue ? cue.line : -1);
    };
    this.audioListeners = [
      ['playing', () => { if (!valid() || this.paused) audio.pause(); else { playing = true; updateLine(); } }],
      ['timeupdate', updateLine], ['seeked', updateLine],
      ['ended', () => { if (valid()) this.stop(); }],
      ['error', () => { if (valid()) this.failRecording(token); }]
    ];
    for (const [type, listener] of this.audioListeners) audio.addEventListener(type, listener);
    audio.preload = 'none'; audio.autoplay = false; audio.src = recording.url;
    this.playRecording(token);
  }
  playRecording(token) {
    const audio = this.audio, attempt = ++this.playAttempt;
    let playback;
    try { playback = audio.play(); } catch { this.failRecording(token); return; }
    Promise.resolve(playback).then(() => {
      // A late play() result must not revive a stopped poem or a paused clip.
      // A newer resume on the same clip remains valid and must not be paused.
      if (token !== this.token || this.audio !== audio || !this.active) this.releaseAudio(audio);
      else if (this.paused) audio.pause();
    }, () => {
      if (token === this.token && attempt === this.playAttempt && this.active && !this.paused) this.failRecording(token);
    });
  }
  failRecording(token) {
    if (token !== this.token) return;
    this.stop(); this.callbacks.onUnavailable?.('这段录制旁白暂时未能播放，请重试');
  }
  makeChunks() {
    const chunks = []; let chunk = { text: '', offsets: [] };
    const flush = () => { if (chunk.text) chunks.push(chunk); chunk = { text: '', offsets: [] }; };
    for (const [line, value] of this.lines.entries()) {
      if (chunk.text && (chunk.offsets.length >= 4 || chunk.text.length + value.text.length > 160)) flush();
      chunk.offsets.push({ line, start: chunk.text.length }); chunk.text += value.text;
      // Retain each poem's punctuation and read a whole couplet in one breath.
      if (chunk.offsets.length >= 2 && /[。！？!?][”’」』]?\s*$/.test(value.text)) flush();
    }
    flush(); return chunks;
  }
  speakNext(token) {
    if (!this.active || token !== this.token) return;
    if (this.chunkIndex >= this.chunks.length) { this.stop(); return; }
    const chunk = this.chunks[this.chunkIndex], utterance = new window.SpeechSynthesisUtterance(chunk.text);
    this.utterance = utterance;
    utterance.voice = this.sessionVoice; utterance.lang = this.sessionVoice.lang; utterance.rate = .9; utterance.pitch = 1;
    const valid = () => token === this.token && this.active && this.utterance === utterance;
    utterance.onstart = () => { if (valid() && !this.paused) this.setLine(chunk.offsets[0].line); };
    utterance.onboundary = event => {
      if (!valid() || this.paused || !Number.isInteger(event.charIndex) || event.charIndex < 0 || event.charIndex > chunk.text.length) return;
      let offset;
      for (let i = chunk.offsets.length - 1; i >= 0; i--) {
        if (chunk.offsets[i].start <= event.charIndex) {offset = chunk.offsets[i]; break;}
      }
      if (offset) this.setLine(offset.line);
    };
    utterance.onend = () => { if (valid()) { this.utterance = null; this.chunkIndex++; this.speakNext(token); } };
    utterance.onerror = event => {
      if (!valid() || event.error === 'canceled' || event.error === 'interrupted') return;
      this.stop(); this.callbacks.onUnavailable?.('这次设备朗读未能播放，可稍后重试');
    };
    try { this.speech.speak(utterance); } catch { if (valid()) { this.stop(); this.callbacks.onUnavailable?.('这次设备朗读未能播放，可稍后重试'); } }
    if (!valid()) return;
    // Some engines leave the global synthesizer paused after cancellation.
    if (this.paused) this.speech.pause(); else this.speech.resume();
  }
}

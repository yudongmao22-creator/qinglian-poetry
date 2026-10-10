import { DIALOGUE_RECORDINGS } from './content/dialogue-recordings.js';

// Local prerecorded dialogue: no visitor account, synthesis API or device voice.
export class LibaiVoice {
  constructor({onState = () => {}, onEnd = () => {}} = {}, {recordings = DIALOGUE_RECORDINGS, createAudio = () => new window.Audio(), enabled = true} = {}) {
    this.onState = onState; this.onEnd = onEnd; this.recordings = recordings; this.createAudio = createAudio;
    this.enabled = enabled; this.visible = false; this.text = ''; this.speaker = ''; this.status = 'idle';
    this.audio = null; this.listeners = []; this.token = 0; this.attempt = 0; this.destroyed = false; this.loadTimer = null;
  }
  get busy() { return this.enabled && ['loading','playing','paused','blocked'].includes(this.status); }
  emit() { this.onState({enabled:this.enabled,status:this.status,speaking:this.status === 'playing',hasLine:this.speaker === '李白',text:this.text}); }
  recording() {
    if (!Object.hasOwn(this.recordings, this.text)) return null;
    const item = this.recordings[this.text];
    if (!item || typeof item.src !== 'string' || !item.src.startsWith('./assets/dialogue/') || item.src.includes('..', 2) || !Number.isFinite(item.duration) || item.duration <= 0) return null;
    return {...item,url:new URL(item.src,import.meta.url).href};
  }
  stop() {
    this.token++; this.attempt++;
    clearTimeout(this.loadTimer); this.loadTimer = null;
    if (this.audio) {
      for (const [event, handler] of this.listeners) this.audio.removeEventListener(event, handler);
      this.audio.pause(); this.audio.removeAttribute('src'); this.audio.load();
    }
    this.audio = null; this.listeners = []; this.status = 'idle'; this.emit();
  }
  setLine(speaker, text) {
    if (this.destroyed) return;
    this.stop(); this.speaker = speaker; this.text = text || ''; this.emit();
    if (this.visible && this.enabled && speaker === '李白') this.play();
  }
  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) this.stop();
    else if (this.visible && this.speaker === '李白') this.play();
    else this.emit();
  }
  setVisible(value) {
    const wasVisible = this.visible; this.visible = Boolean(value);
    if (!this.visible && this.audio && ['playing','loading'].includes(this.status)) {
      clearTimeout(this.loadTimer); this.loadTimer = null;
      this.attempt++; this.audio.pause(); this.status = 'paused'; this.emit();
    } else if (this.visible && !wasVisible && this.status === 'paused' && this.enabled) this.resume();
  }
  play() {
    if (this.destroyed || !this.enabled || !this.visible || this.speaker !== '李白') return;
    const item = this.recording();
    this.stop();
    if (!item) { this.status = 'error'; this.emit(); return; }
    let audio;
    try { audio = this.createAudio(); } catch { this.status = 'error'; this.emit(); return; }
    const token = this.token;
    this.audio = audio; this.status = 'loading'; this.emit();
    const valid = () => !this.destroyed && token === this.token && this.audio === audio;
    this.listeners = [
      ['playing', () => { if (valid() && this.enabled && this.visible && ['loading','playing'].includes(this.status)) {clearTimeout(this.loadTimer);this.status = 'playing';this.emit();} else audio.pause(); }],
      ['ended', () => { if (valid() && this.status === 'playing') {clearTimeout(this.loadTimer);this.status = 'ended';this.emit();this.onEnd();} }],
      ['error', () => { if (valid()) {clearTimeout(this.loadTimer);this.status = 'error';this.emit();this.onEnd();} }]
    ];
    for (const [event, handler] of this.listeners) audio.addEventListener(event, handler);
    audio.preload = 'none'; audio.autoplay = false; audio.volume = .92; audio.src = item.url;
    this.resume();
  }
  resume() {
    const audio = this.audio, token = this.token, attempt = ++this.attempt;
    if (!audio || !this.enabled || !this.visible || this.destroyed) return;
    this.status = 'loading'; this.emit();
    clearTimeout(this.loadTimer);
    this.loadTimer = setTimeout(() => {
      if(token===this.token && attempt===this.attempt && this.audio===audio && this.status==='loading') {
        this.attempt++; this.status='error';audio.pause();this.emit();this.onEnd();
      }
    },15000);
    let playback;
    try { playback = audio.play(); } catch (error) { playback = Promise.reject(error); }
    Promise.resolve(playback).then(() => {
      if (token !== this.token || this.audio !== audio || this.destroyed || !this.visible || !this.enabled || ['paused','error'].includes(this.status)) audio.pause();
    }, error => {
      if (token !== this.token || attempt !== this.attempt || this.audio !== audio || !this.visible || !this.enabled) return;
      clearTimeout(this.loadTimer);
      this.status = error?.name === 'NotAllowedError' ? 'blocked' : 'error'; this.emit();
      if (this.status === 'error') this.onEnd();
    });
  }
  replay() { if (this.speaker === '李白') {this.enabled = true;this.play();} }
  destroy() { this.stop();this.destroyed = true;this.visible = false; }
}

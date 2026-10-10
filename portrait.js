// Original imagegen RGBA artwork remains intact. Only display-time SVG masks
// isolate painted head/hair/sleeves; the face and props are never redrawn.
const SVG = 'http://www.w3.org/2000/svg';
const ASSET_ROOT = new URL('./assets/libai/', import.meta.url);
let instanceId = 0;
const hairRight = 'M638 217 C710 227 814 255 870 319 Q949 390 942 547 L763 537 Q699 452 691 353 Z';
const sleeveRight = 'M773 629 Q841 690 875 789 L887 876 Q862 957 790 971 L748 919 Q793 835 755 746 Z';
const headFront = ['M383 63 Q415 20 490 32 Q557 35 581 111 L567 216 Q545 282 508 318 L455 322 Q405 296 383 247 Q353 163 383 63 Z', 493, 301];
const headSide = ['M491 46 Q530 11 584 28 Q626 27 643 89 L638 160 Q635 214 588 264 L551 284 L505 262 Q480 225 478 154 Z', 558, 266];
const POSES = {
  neutral: { label: '自然站立', offset: [0, 0], hair: [hairRight, 641, 229], sleeve: [sleeveRight, 757, 637] },
  sleeve: { label: '迎风拂袖', offset: [0, 0], hair: [hairRight, 642, 227], sleeve: ['M347 276 L285 255 L257 116 L164 106 L145 298 L23 421 L49 551 L77 735 L149 858 L305 904 L353 734 L296 533 L355 382 Z', 353, 320], gesture: true },
  toast: { label: '举杯吟诗', offset: [0, 0], hair: [hairRight, 641, 218], sleeve: ['M355 268 L294 255 L306 159 L235 153 L216 258 L174 376 L153 601 L153 762 L278 857 L327 710 L311 449 L369 343 Z', 354, 314], gesture: true },
  gaze: { label: '登高远眺', offset: [-100, 0], hair: ['M424 172 Q351 194 287 266 L164 338 Q105 426 158 526 L354 501 Q388 340 476 287 Z', 441, 200], sleeve: ['M276 516 Q181 602 129 776 L123 946 Q188 1066 281 1042 L315 930 L272 769 L315 611 Z', 325, 548] },
  frown: { label: '蹙眉感慨', offset: [0, 0], hair: [hairRight, 638, 226], sleeve: [sleeveRight, 757, 637] },
  laugh: { label: '开怀大笑', offset: [0, 0], hair: [hairRight, 642, 221], sleeve: ['M356 297 L225 378 L197 300 L118 287 L95 364 L149 460 L128 732 L152 924 L323 924 L364 739 L349 428 Z', 354, 350], gesture: true },
};

const STYLE = `
.libai-portrait{position:absolute;inset:0;pointer-events:none;isolation:isolate;contain:layout style;}
.libai-portrait .portrait-layer{position:absolute;inset:0;opacity:0;transition:opacity .28s ease;will-change:opacity;}
.libai-portrait .portrait-svg{display:block;width:100%;height:100%;overflow:visible;}
.libai-portrait .portrait-breath{transform-box:view-box;transform-origin:512px 1240px;animation:libai-breathe 5.4s ease-in-out infinite;}
.libai-portrait .portrait-head{transform-box:view-box;animation:libai-head-idle 7.6s ease-in-out infinite;}
.libai-portrait .portrait-hair{transform-box:view-box;animation:libai-hair-wind 6.7s ease-in-out infinite;}
.libai-portrait .portrait-sleeve{transform-box:view-box;animation:libai-sleeve-wind 6.1s ease-in-out infinite;}
.libai-portrait .portrait-gesture{animation:libai-cup-gesture 5.3s ease-in-out infinite;}
.libai-portrait.is-speaking .portrait-head{animation:libai-head-speech 2.15s ease-in-out infinite;}
.libai-portrait.is-speaking .portrait-gesture{animation:libai-speaking-gesture 3.6s ease-in-out infinite;}
.libai-portrait.is-reacting .portrait-head{animation:libai-response-nod 1s ease-in-out both;}
.libai-portrait.is-reduced .portrait-layer{transition:none!important;}
.libai-portrait.is-reduced .portrait-breath,.libai-portrait.is-reduced .portrait-head,.libai-portrait.is-reduced .portrait-hair,.libai-portrait.is-reduced .portrait-sleeve{animation:none!important;transform:none!important;}
.libai-portrait.is-suspended .portrait-breath,.libai-portrait.is-suspended .portrait-head,.libai-portrait.is-suspended .portrait-hair,.libai-portrait.is-suspended .portrait-sleeve{animation-play-state:paused!important;}
@keyframes libai-breathe{0%,100%{transform:translateY(0) scale(1)}48%{transform:translateY(-7px) scale(1.004,1.006)}}
@keyframes libai-head-idle{0%,100%{transform:rotate(-.45deg)}42%{transform:rotate(1.15deg)}76%{transform:rotate(.2deg)}}
@keyframes libai-head-speech{0%,100%{transform:rotate(-.6deg) translateY(0)}28%{transform:rotate(1.7deg) translateY(2px)}58%{transform:rotate(-1.2deg) translateY(-1px)}80%{transform:rotate(.5deg)}}
@keyframes libai-response-nod{0%,100%{transform:rotate(0)}44%{transform:rotate(3deg) translateY(3px)}72%{transform:rotate(-.8deg)}}
@keyframes libai-hair-wind{0%,100%{transform:rotate(-.8deg) translateX(0)}45%{transform:rotate(1.65deg) translateX(3px)}72%{transform:rotate(.2deg) translateX(1px)}}
@keyframes libai-sleeve-wind{0%,100%{transform:rotate(-.65deg)}50%{transform:rotate(2.2deg)}73%{transform:rotate(.4deg)}}
@keyframes libai-cup-gesture{0%,100%{transform:rotate(-.4deg)}35%{transform:rotate(3.8deg)}57%{transform:rotate(1.2deg)}78%{transform:rotate(.3deg)}}
@keyframes libai-speaking-gesture{0%,100%{transform:rotate(-.5deg)}32%{transform:rotate(5deg)}60%{transform:rotate(1.8deg)}82%{transform:rotate(3deg)}}
`;

/** Six actual illustrated poses with restrained local motion and crossfades.
 * Container controls the responsive placement and size of the full-body figure.
 * setPose returns Promise<boolean>; callers may ignore it. On failure the last
 * successful image stays visible and a bubbling `portraiterror` event is emitted.
 */
export function createPortrait(container, { reducedMotion = false } = {}) {
  if (!container?.ownerDocument) throw new TypeError('立绘容器需要是一个页面元素');
  const doc = container.ownerDocument, view = doc.defaultView;
  const unique = `libai-${++instanceId}`;
  const slot = doc.createElement('div'); slot.className = 'portrait-slot libai-portrait'; slot.setAttribute('aria-hidden', 'true');
  const style = doc.createElement('style'); style.textContent = STYLE; slot.append(style); container.append(slot);
  const loaded = new Map(), pendingImages = new Map(), timers = new Set(), frames = new Set();
  let reduced = Boolean(reducedMotion), destroyed = false, request = 0, layerId = 0, activeLayer = null, activePose = null, visible = true, reactionTimer = null;
  function element(name, attributes = {}) { const node = doc.createElementNS(SVG, name); for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value)); return node; }
  function image(href, attributes = {}) { return element('image', { href, width: 1024, height: 1536, class: 'portrait-image', ...attributes }); }
  function frame(callback) {
    const id = view.requestAnimationFrame(() => { frames.delete(id); if (!destroyed) callback(); }); frames.add(id); return id;
  }
  function delay(callback, ms) { const id = view.setTimeout(() => { timers.delete(id); if (!destroyed) callback(); }, ms); timers.add(id); return id; }
  function preload(pose) {
    if (loaded.has(pose)) return loaded.get(pose);
    const promise = new Promise((resolve, reject) => {
      const img = doc.createElement('img'); img.decoding = 'async';
      const done = callback => { img.onload = img.onerror = null; pendingImages.delete(img); callback(); };
      pendingImages.set(img, () => done(() => reject(new Error('立绘实例已释放'))));
      img.onload = () => done(resolve);
      img.onerror = () => done(() => reject(new Error(`李白${POSES[pose].label}立绘载入失败`)));
      img.src = new URL(`libai-${pose}.webp`, ASSET_ROOT).href;
      if (img.complete && img.naturalWidth > 0) done(resolve);
    });
    loaded.set(pose, promise); promise.catch(() => loaded.delete(pose)); return promise;
  }
  function makeLayer(pose) {
    const config = POSES[pose], prefix = `${unique}-${++layerId}`, href = new URL(`libai-${pose}.webp`, ASSET_ROOT).href;
    const layer = doc.createElement('div'); layer.className = 'portrait-layer'; layer.dataset.pose = pose;
    const svg = element('svg', { viewBox: '0 0 1024 1536', preserveAspectRatio: 'xMidYMax meet', class: 'portrait-svg', focusable: 'false' });
    const defs = element('defs'); svg.append(defs);
    const feather = element('filter', { id: `${prefix}-feather`, x: '-15%', y: '-15%', width: '130%', height: '130%' });
    feather.append(element('feGaussianBlur', { stdDeviation: 2.3 })); defs.append(feather);
    const baseMask = element('mask', { id: `${prefix}-base`, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 1024, height: 1536, style: 'mask-type:luminance' });
    baseMask.append(element('rect', { width: 1024, height: 1536, fill: 'white' })); defs.append(baseMask);
    const aligned = element('g', { transform: `translate(${config.offset[0]} ${config.offset[1]})` });
    const breathing = element('g', { class: 'portrait-breath' }); aligned.append(breathing); svg.append(aligned);
    breathing.append(image(href, { mask: `url(#${prefix}-base)` }));
    for (const [name, part] of [['hair', config.hair], ['sleeve', config.sleeve], ['head', pose === 'gaze' ? headSide : headFront]]) {
      const [shape, x, y] = part;
      // The mobile artwork keeps its original canvas. Twelve display pixels of
      // overlap cover the tiny rotation seam without altering original assets.
      baseMask.append(element('path', { d: shape, fill: 'black' }));
      const mask = element('mask', { id: `${prefix}-${name}`, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 1024, height: 1536, style: 'mask-type:luminance' });
      mask.append(element('path', { d: shape, fill: 'white', stroke: 'white', 'stroke-width': 16, filter: `url(#${prefix}-feather)` })); defs.append(mask);
      const moving = element('g', { class: `portrait-${name}${name === 'sleeve' && config.gesture ? ' portrait-gesture' : ''}`, style: `transform-origin:${x}px ${y}px;` });
      moving.append(image(href, { mask: `url(#${prefix}-${name})` })); breathing.append(moving);
    }
    layer.append(svg); return layer;
  }
  async function setPose(pose) {
    if (destroyed) return false;
    if (!Object.hasOwn(POSES, pose)) pose = 'neutral';
    const token = ++request; slot.dataset.requestedPose = pose;
    if (pose === activePose && activeLayer) return true;
    try {
      await preload(pose);
      if (destroyed || token !== request) return false;
      const next = makeLayer(pose), previous = activeLayer;
      activeLayer = next; activePose = pose; slot.dataset.pose = pose; delete slot.dataset.failedPose; slot.append(next);
      if (reduced || !previous) { next.style.opacity = '1'; previous?.remove(); }
      else {
        frame(() => { next.style.opacity = '1'; previous.style.opacity = '0'; });
        delay(() => previous.remove(), 320);
      }
      return true;
    } catch (error) {
      if (destroyed || token !== request) return false;
      slot.dataset.failedPose = pose;
      container.dispatchEvent(new view.CustomEvent('portraiterror', { bubbles: true, detail: { pose, message: error.message } }));
      if (!activeLayer && pose !== 'neutral') return setPose('neutral');
      return false;
    }
  }
  function setReducedMotion(value) {
    reduced = Boolean(value); slot.classList.toggle('is-reduced', reduced);
    if (reduced && activeLayer) {
      slot.classList.remove('is-reacting');reactionTimer = null;
      for (const id of frames) view.cancelAnimationFrame(id); frames.clear();
      for (const id of timers) view.clearTimeout(id); timers.clear();
      slot.querySelectorAll('.portrait-layer').forEach(layer => { if (layer !== activeLayer) layer.remove(); });
      activeLayer.style.opacity = '1';
    }
  }
  function setSpeaking(value) { slot.classList.toggle('is-speaking', Boolean(value));slot.dataset.activity = value ? 'speaking' : 'idle'; }
  function react() {
    if (destroyed || reduced) return;
    if (reactionTimer) {view.clearTimeout(reactionTimer);timers.delete(reactionTimer);}
    slot.classList.add('is-reacting');
    reactionTimer = delay(() => {slot.classList.remove('is-reacting');reactionTimer = null;}, 1050);
  }
  function visibility() { slot.classList.toggle('is-suspended', doc.hidden || !visible); }
  function setVisible(value) { visible = Boolean(value);visibility(); }
  function destroy() {
    if (destroyed) return; destroyed = true; request++;
    for (const id of frames) view.cancelAnimationFrame(id); for (const id of timers) view.clearTimeout(id);
    for (const [img, cancel] of pendingImages) { cancel(); img.removeAttribute('src'); }
    pendingImages.clear(); loaded.clear(); doc.removeEventListener('visibilitychange', visibility); slot.remove();
  }
  doc.addEventListener('visibilitychange', visibility); setReducedMotion(reduced); visibility(); void setPose('neutral');
  return { setPose, setReducedMotion, setSpeaking, react, setVisible, destroy };
}

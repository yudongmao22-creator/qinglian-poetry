import { POEMS } from './content/poems.js';
import { EnvironmentAudio, PoemNarrator } from './audio.js';
import { CHAPTERS } from './content/chapters.js';
import { createPoetryGame } from './game.js?v=libai-voice-v8';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const icon = name => `<svg aria-hidden="true"><use href="#icon-${name}"/></svg>`;
const number = index => String(index + 1).padStart(2, '0');
const SCENES = POEMS.map(poem => {
  const chapter = CHAPTERS.find(chapter => chapter.poemId === poem.id);
  return {file:`cg/${chapter.scene}.webp`,position:'67% 50%',alt:chapter.cgDescription};
});
const STORAGE_KEY = 'taibai-poetry-bookmarks-v1';
const collection = $('#collection-dialog');
const reducedMedia = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : {matches:false};
let current = -1, selectedLine = -1, activeTab = 'original', toastTimer;
let homeScroll = 0, returnFocus = null, collectionFocus = null;
let reduced = reducedMedia.matches, motionOverride = false, storageAvailable = true;
let ambienceBusy = false;
let game = null, readerOrigin = 'home';

function notify(message) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  $('#toast').classList.add('visible');
  toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 4200);
}

function validateBookmarks(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.filter(item => {
    const poem = POEMS.find(poem => poem.id === item?.poem);
    if (!poem || !Number.isInteger(item.line) || !poem.lines[item.line]) return false;
    const key = `${item.poem}:${item.line}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).map(item => ({poem:item.poem, line:item.line}));
}

function loadBookmarks() {
  try { return validateBookmarks(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')); }
  catch { storageAvailable = false; return []; }
}
let bookmarks = loadBookmarks();

const ambience = new EnvironmentAudio();
const narrator = new PoemNarrator({
  onLine(index) {
    $$('.poem-line-wrap').forEach((row, i) => row.classList.toggle('speaking', index === i));
    const row = $(`.poem-line-wrap[data-line="${index}"]`);
    if (row && !$('#reader-view').hidden && activeTab === 'original') {
      const rect = row.getBoundingClientRect();
      if (rect.top < 108 || rect.bottom > innerHeight - 48) row.scrollIntoView?.({block:'center', behavior:reduced ? 'instant' : 'smooth'});
    }
  },
  onState(active, paused) {
    $('#narrate-toggle').innerHTML = icon(active && !paused ? 'pause' : 'play') + `<span>${active ? (paused ? '继续朗读' : '暂停朗读') : '聆听原诗'}</span>`;
    $('#narrate-toggle').setAttribute('aria-pressed', String(active && !paused));
    $('#stop-narration').hidden = !active;
    ambience.duck(active && !paused);
  },
  onUnavailable:notify,
  onVoices() { $('#narrate-toggle').title = narrator.voice ? '使用设备提供的中文语音' : '当前设备暂无中文语音'; },
  onSource(source) {
    $('#narrate-toggle').dataset.narrationSource = source;
    $('#narrate-toggle').title = source === 'recorded' ? '聆听中文配音' : source === 'device' ? '连续朗读 · 设备中文语音' : '聆听原诗';
  }
});

function syncMotion() {
  document.body.classList.toggle('motion-reduced', reduced);
  document.body.classList.toggle('motion-enabled', !reduced);
  document.documentElement.classList.toggle('motion-reduced', reduced);
  document.documentElement.classList.toggle('motion-enabled', !reduced);
  $('#motion-toggle').setAttribute('aria-pressed', String(reduced));
  $('#motion-toggle').setAttribute('aria-label', reduced ? '恢复动态效果' : '减少动态效果');
  $('#motion-toggle').title = reduced ? '恢复动态效果' : '减少动态效果';
  if (reduced) document.getAnimations?.().forEach(animation => animation.cancel());
  game?.setReducedMotion(reduced, {explicit:motionOverride});
}

function renderGallery() {
  $('#poem-grid').innerHTML = POEMS.map((poem, index) => `<button class="poem-card" data-poem="${poem.id}" aria-label="阅读《${escape(poem.title)}${escape(poem.subtitle)}》"><span class="card-image"><img src="./assets/${SCENES[index].file}" alt="" width="1774" height="887" loading="lazy" style="object-position:${SCENES[index].position}"></span><span class="card-meta"><span class="card-number">${number(index)}</span><span class="card-theme">${escape(poem.theme)}</span></span><span class="card-title">${escape(poem.title)}${poem.subtitle ? `<small>· ${escape(poem.subtitle)}</small>` : ''}</span><span class="card-verse">${escape(poem.excerpt)}</span><span class="card-arrow" aria-hidden="true">${icon('arrow')}</span></button>`).join('');
  $('#chapter-dots').innerHTML = POEMS.map((poem, index) => `<button data-poem="${poem.id}" aria-label="阅读《${escape(poem.title)}》" title="${escape(poem.title)}">${number(index)}</button>`).join('');
}

function poemHash(index, line = -1) { return `#${POEMS[index].id}${line >= 0 ? `/line/${line + 1}` : ''}`; }
function updateHash(index, line = -1, replace = false) {
  const hash = poemHash(index, line);
  if (location.hash !== hash) history[replace ? 'replaceState' : 'pushState']({poem:POEMS[index].id}, '', hash);
}

function setTab(tab, {focus = false} = {}) {
  if (!['original','translation','analysis'].includes(tab)) return;
  if (tab !== 'original' && narrator.active) narrator.stop();
  activeTab = tab;
  for (const name of ['original','translation','analysis']) {
    const active = name === tab;
    $(`#tab-${name}`).setAttribute('aria-selected', String(active));
    $(`#tab-${name}`).tabIndex = active ? 0 : -1;
    $(`#panel-${name}`).hidden = !active;
  }
  if (focus) $(`#tab-${tab}`).focus();
}

function syncSaveButton() {
  const saved = current >= 0 && selectedLine >= 0 && bookmarks.some(item => item.poem === POEMS[current].id && item.line === selectedLine);
  $('#save-line').disabled = selectedLine < 0;
  $('#save-line').setAttribute('aria-pressed', String(saved));
  $('#save-line').innerHTML = icon('bookmark') + `<span>${saved ? '已藏诗签' : '收藏诗句'}</span>`;
  $('#share-poem').innerHTML = icon('share') + (selectedLine >= 0 ? '分享诗句' : '分享此诗');
}

function selectLine(index, {hash = true, scroll = false} = {}) {
  if (current < 0 || (index >= 0 && !POEMS[current].lines[index])) return;
  selectedLine = index;
  $$('.poem-line-wrap').forEach((row, i) => {
    const active = i === index;
    row.classList.toggle('selected', active);
    row.querySelector('button').setAttribute('aria-expanded', String(active));
    row.querySelector('.line-detail').hidden = !active;
  });
  syncSaveButton();
  if (hash) updateHash(current, index, true);
  if (scroll && index >= 0) $(`.poem-line-wrap[data-line="${index}"]`)?.scrollIntoView?.({block:'center', behavior:reduced ? 'instant' : 'smooth'});
}

function openPoem(index, {push = true, line = -1, focus = true, origin = readerOrigin} = {}) {
  const poem = POEMS[index];
  if (!poem) return;
  if (current < 0) { homeScroll = scrollY; returnFocus = document.activeElement; }
  narrator.stop();
  game?.hide(); readerOrigin = origin;
  $('#back-gallery').innerHTML = icon('back') + (readerOrigin === 'game' ? ' 返回诗旅' : ' 返回诗卷');
  current = index; selectedLine = -1;
  if (collection.open) closeCollection();
  $('#home-view').hidden = true; $('#reader-view').hidden = false;
  document.body.classList.add('reading');
  $('#reader-count').textContent = `${number(index)} / ${POEMS.length}`;
  $('#reader-index').textContent = `${number(index)} / ${poem.theme} · 唐 · 李白`;
  $('#poem-title').textContent = poem.title;
  $('#poem-subtitle').textContent = poem.subtitle;
  $('#poem-subtitle').hidden = !poem.subtitle;
  $('#poem-tagline').textContent = poem.tagline;
  $('#scene-theme').textContent = `第${number(index)}境 · ${poem.theme}`;
  $('#scene-place').textContent = poem.place;
  $('#scene-quote').innerHTML = escape(poem.excerpt).replace(/，/g, '，<br>');
  const image = $('#scene-image');
  image.hidden = false; image.src = `./assets/${SCENES[index].file}`; image.alt = SCENES[index].alt; image.style.objectPosition = SCENES[index].position;
  $('#reader-view').style.setProperty('--chapter', index);
  $('#poem-lines').innerHTML = poem.lines.map((line, i) => `<div class="poem-line-wrap" data-line="${i}"><button class="poem-line" data-line-toggle="${i}" aria-expanded="false" aria-controls="line-detail-${i}"><span class="line-number">${number(i)}</span><span class="line-text">${escape(line.text)}</span><span class="line-expand" aria-hidden="true">${icon('plus')}</span></button><div class="line-detail" id="line-detail-${i}" hidden><p class="line-translation"><strong>译文</strong>${escape(line.translation)}</p><p class="line-note"><strong>注释</strong>${escape(line.note)}</p><p class="line-insight"><strong>赏读</strong>${escape(line.insight)}</p></div></div>`).join('');
  $('#translation-content').innerHTML = poem.lines.map(line => `<div class="translation-line"><p class="translation-original">${escape(line.text)}</p><p>${escape(line.translation)}</p></div>`).join('');
  $('#analysis-content').innerHTML = `<p class="analysis-intro">${escape(poem.intro)}</p><h2>诗心与远方</h2><p>${escape(poem.analysis)}</p>`;
  $('#source-link').textContent = `${poem.sourceLabel} ↗`; $('#source-link').href = poem.sourceUrl;
  $('#previous-title').textContent = POEMS[(index + POEMS.length - 1) % POEMS.length].title;
  $('#next-title').textContent = POEMS[(index + 1) % POEMS.length].title;
  $$('#chapter-dots button').forEach((button, i) => { if (i === index) button.setAttribute('aria-current','page'); else button.removeAttribute('aria-current'); });
  const chapterNav = $('#chapter-dots'), selectedChapter = chapterNav.children[index];
  chapterNav.scrollLeft = selectedChapter.offsetLeft - chapterNav.offsetLeft - chapterNav.clientWidth / 2 + selectedChapter.clientWidth / 2;
  setTab('original');
  if (line >= 0 && poem.lines[line]) selectLine(line, {hash:false}); else syncSaveButton();
  if (push) updateHash(index, selectedLine);
  ambience.setScene(SCENES[index].file.includes('moonboat') || SCENES[index].file.includes('huanghe') ? 0 : 40);
  window.scrollTo({top:0, behavior:'instant'});
  if (!reduced) $('.reader-heading').animate?.([{opacity:.4, transform:'translateY(6px)'},{opacity:1, transform:'translateY(0)'}], {duration:420, easing:'ease-out'});
  if (focus) $('#poem-title').focus({preventScroll:true});
  if (selectedLine >= 0) requestAnimationFrame(() => selectLine(selectedLine, {hash:false, scroll:true}));
}

function showHome({anchor = '', restore = false} = {}) {
  const wasReading = current >= 0;
  narrator.stop(); current = -1; selectedLine = -1;
  game?.hide(); readerOrigin = 'home';
  if (collection.open) closeCollection();
  $('#reader-view').hidden = true; $('#home-view').hidden = false;
  document.body.classList.remove('reading'); ambience.setScene(40);
  if (anchor) $(`#${anchor}`)?.scrollIntoView?.({block:'start', behavior:reduced ? 'instant' : 'smooth'});
  else window.scrollTo({top:restore ? homeScroll : 0, behavior:'instant'});
  if (restore && wasReading) returnFocus?.focus?.({preventScroll:true});
}

function readHash({focus = true} = {}) {
  let hash;
  try { hash = decodeURIComponent(location.hash.slice(1)); } catch { hash = ''; }
  if (hash.startsWith('journey/') || hash === 'ending') {
    current = -1; selectedLine = -1;
    const chapter = CHAPTERS.findIndex(chapter => chapter.id === hash.slice(8));
    game.show({chapter: chapter >= 0 ? chapter : null});
    return;
  }
  const parts = hash.replace(/^poem\//, '').split('/');
  const index = POEMS.findIndex(poem => poem.id === parts[0]);
  if (index >= 0) {
    const line = parts[1] === 'line' && /^\d+$/.test(parts[2] || '') ? Number(parts[2]) - 1 : -1;
    if (index === current) { setTab('original'); selectLine(POEMS[index].lines[line] ? line : -1, {hash:false, scroll:line >= 0}); }
    else openPoem(index, {push:false, line, focus, origin:'home'});
  } else showHome({anchor:['poem-gallery','about'].includes(hash) ? hash : '', restore:!hash});
}

function persistBookmarks() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(bookmarks)); storageAvailable = true; return true; }
  catch { storageAvailable = false; return false; }
}

function renderBookmarks() {
  $('#collection-count').textContent = bookmarks.length; $('#collection-count').hidden = !bookmarks.length;
  $('#collection-dialog .collection-help').textContent = storageAvailable ? '诗签保存在这台设备的浏览器中。' : '浏览器未允许本地保存；诗签仅在本次浏览中保留。';
  $('#collection-list').innerHTML = bookmarks.length ? bookmarks.map((item, i) => {
    const poem = POEMS.find(poem => poem.id === item.poem);
    return `<div class="collection-item"><button class="collection-link" data-poem="${poem.id}" data-saved-line="${item.line}"><small>李白 · ${escape(poem.title)}</small><span>${escape(poem.lines[item.line].text)}</span></button><button class="collection-remove icon-button" data-remove-bookmark="${i}" aria-label="移除诗签：${escape(poem.lines[item.line].text)}">${icon('close')}</button></div>`;
  }).join('') : '<div class="collection-empty"><span aria-hidden="true">一</span><p>诗签尚空，诗意正长。</p><small>阅读时点开一句诗，再点击“收藏诗句”。</small></div>';
  syncSaveButton();
}

function saveSelectedLine() {
  if (current < 0 || selectedLine < 0) return;
  const item = {poem:POEMS[current].id, line:selectedLine};
  const found = bookmarks.findIndex(saved => saved.poem === item.poem && saved.line === item.line);
  if (found >= 0) bookmarks.splice(found, 1); else bookmarks.unshift(item);
  const stored = persistBookmarks(); renderBookmarks();
  notify(stored ? (found >= 0 ? '已移除这枚诗签' : '已藏入诗签，下次仍可在这里相逢') : '诗签已更新，仅在本次浏览中保留；浏览器未允许本地保存');
}

function openCollection() {
  narrator.stop(); renderBookmarks(); collectionFocus = document.activeElement;
  if (!collection.open) {
    if (typeof collection.showModal === 'function') collection.showModal();
    else { collection.setAttribute('open',''); collection.setAttribute('role','dialog'); collection.setAttribute('aria-modal','true'); }
  }
  document.body.classList.add('modal-open'); $('#close-collection').focus();
}
function closeCollection() {
  if (typeof collection.close === 'function') collection.close(); else collection.removeAttribute('open');
  document.body.classList.remove('modal-open'); collectionFocus?.focus?.({preventScroll:true});
}

async function sharePoem() {
  if (current < 0) return;
  const url = new URL(location.href); url.hash = poemHash(current, selectedLine);
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(url.href);
    notify(selectedLine >= 0 ? '诗句链接已复制，打开即可读到这一句' : '诗作链接已复制，可分享给老师和同学');
  } catch { notify('浏览器未能复制链接，请复制地址栏中的网址即可分享'); }
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.poem) {
    const index = POEMS.findIndex(poem => poem.id === button.dataset.poem);
    openPoem(index, {line:button.hasAttribute('data-saved-line') ? Number(button.dataset.savedLine) : -1,origin:'home'});
  } else if (button.hasAttribute('data-line-toggle')) {
    const index = Number(button.dataset.lineToggle); selectLine(selectedLine === index ? -1 : index);
  } else if (button.hasAttribute('data-previous')) openPoem((current + POEMS.length - 1) % POEMS.length);
  else if (button.hasAttribute('data-next')) openPoem((current + 1) % POEMS.length);
  else if (button.hasAttribute('data-remove-bookmark')) {
    bookmarks.splice(Number(button.dataset.removeBookmark), 1);
    const stored = persistBookmarks(); renderBookmarks();
    notify(stored ? '诗签已移除' : '诗签已移除；浏览器未允许本地保存');
    $('#close-collection').focus();
  }
});

$('#back-gallery').addEventListener('click', () => {
  if (readerOrigin === 'game') { narrator.stop();current=-1;selectedLine=-1;game.show();return; }
  history.pushState(null, '', '#poem-gallery');
  showHome({anchor:'poem-gallery'});
  $('#poem-grid button')?.focus({preventScroll:true});
});
$('#narrate-toggle').addEventListener('click', () => { if (current >= 0) { setTab('original'); narrator.toggle(POEMS[current].lines, {poemId:POEMS[current].id,title:POEMS[current].title}); } });
$('#stop-narration').addEventListener('click', () => narrator.stop());
$('#share-poem').addEventListener('click', sharePoem);
$('#save-line').addEventListener('click', saveSelectedLine);
$('#collection-toggle').addEventListener('click', openCollection);
$('#close-collection').addEventListener('click', closeCollection);
collection.addEventListener('cancel', event => { event.preventDefault(); closeCollection(); });
collection.addEventListener('click', event => { if (event.target === collection) closeCollection(); });
collection.addEventListener('keydown', event => {
  if (event.key === 'Escape') { event.preventDefault(); closeCollection(); }
  if (event.key === 'Tab') {
    const focusable = [...collection.querySelectorAll('button')].filter(button => !button.disabled);
    const first = focusable[0], last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
});

$('.reading-tabs').addEventListener('click', event => { const tab = event.target.closest('[role="tab"]'); if (tab) setTab(tab.id.slice(4)); });
$('.reading-tabs').addEventListener('keydown', event => {
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  event.preventDefault();
  const names = ['original','translation','analysis'];
  const i = names.indexOf(activeTab);
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (i + (event.key === 'ArrowRight' ? 1 : 2)) % 3;
  setTab(names[index], {focus:true});
});

$('#ambient-toggle').addEventListener('click', async () => {
  if (ambienceBusy) return;
  ambienceBusy = true;
  try {
    const enabled = await ambience.toggle();
    if (enabled && document.hidden) await ambience.setVisible(false);
    $('#ambient-toggle').setAttribute('aria-pressed', String(enabled));
    const label = enabled ? '关闭山水环境音' : '开启山水环境音';
    $('#ambient-toggle').setAttribute('aria-label', label); $('#ambient-toggle').title = label;
    $('#game-sound').setAttribute('aria-pressed', String(enabled));
    $('#game-sound').setAttribute('aria-label', label); $('#game-sound').title = label;
    $('#game-sound').textContent = enabled ? '静音' : '听风';
    notify(enabled ? '风声与流水已开启' : '环境音已关闭');
  } catch (error) { notify(error.message || '这台设备暂不支持环境音'); }
  finally { ambienceBusy = false; }
});
$('#motion-toggle').addEventListener('click', () => { motionOverride = true; reduced = !reduced; syncMotion(); notify(reduced ? '已减少动态效果' : '已恢复轻柔动态'); });
reducedMedia.addEventListener?.('change', event => { if (!motionOverride) { reduced = event.matches; syncMotion(); } });
window.addEventListener('hashchange', () => readHash());
window.addEventListener('popstate', () => readHash());
window.addEventListener('storage', event => { if (event.key === STORAGE_KEY) { bookmarks = loadBookmarks(); renderBookmarks(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) narrator.stop(); ambience.setVisible(!document.hidden); });
window.addEventListener('pagehide', () => { narrator.stop(); ambience.setVisible(false); });
document.addEventListener('error', event => { if (event.target instanceof HTMLImageElement) { event.target.hidden = true; event.target.parentElement.classList.add('image-unavailable'); } }, true);
$('#scene-image').addEventListener('load', event => { if (!reduced && current >= 0) event.target.animate?.([{opacity:.35},{opacity:1}], {duration:650, easing:'ease-out'}); });

game = createPoetryGame({
  reducedMotion:reduced, onNotify:notify, onStopNarration:()=>narrator.stop(),
  onRead:index=>openPoem(index,{origin:'game'}),
  onHome:()=>{history.pushState(null,'',location.pathname+location.search);showHome();},
  onToggleMotion:()=>$('#motion-toggle').click(), onToggleSound:()=>$('#ambient-toggle').click(),
  onDialogueSpeech:speaking=>ambience.duck(speaking)
});
renderGallery(); renderBookmarks(); syncMotion();
readHash({focus:false});

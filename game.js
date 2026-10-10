import { CHAPTERS } from './content/chapters.js';
import { POEMS } from './content/poems.js';
import { createPortrait } from './portrait.js?v=libai-voice-v8';
import { createCGPlayer } from './cg-player.js';
import { LibaiVoice } from './libai-voice.js';
import { libaiReadLine } from './content/libai-lines.js';
import { SAVE_KEY, RULES, ENDINGS, freshState, restoreState, currentStep, stepsFor, knowledge, completedCount, unlockedIndex, chooseBranch, answerQuiz, advance, finishChapter, visitChapter, endingFor, collectionFor } from './game-state.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const escape = value => String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const pad = value => String(value).padStart(2,'0');
const POSE_NAMES = {neutral:'青衫静立',sleeve:'迎风拂袖',toast:'举杯吟诗',gaze:'登高远眺',frown:'蹙眉感慨',laugh:'开怀大笑'};
const QUESTION_NAMES = {fill:'诗句填空',clue:'线索猜诗',judgement:'文学常识判断'};

export function createPoetryGame({onRead,onHome,onNotify,onStopNarration,onToggleMotion,onToggleSound,onDialogueSpeech,reducedMotion=false}={}) {
  let saved = null, storageOK = true, warnedStorage = false;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY)||'null'); } catch { storageOK = false; }
  let state = restoreState(CHAPTERS,saved), reduced = reducedMotion, visible = false;
  let typing = false, fullText = '', characterTimer = null, autoTimer = null, auto = false;
  let codexTab = 'poems', priorFocus = null, modal = null;
  let cgSource = 'stage', pageSuspended = false;
  const restoreCGMotion=()=>{
    if(reduced)onToggleMotion?.();
    else {stageCG.setReducedMotion(false,{explicit:true});previewCG.setReducedMotion(false,{explicit:true});}
  };
  const stageCG=createCGPlayer({video:$('#game-cg-video'),poster:$('#game-cg'),frame:$('.game-stage'),button:$('#game-cg-toggle'),status:$('#game-cg-status'),reducedMotion:reduced,onRestoreMotion:restoreCGMotion,compact:true});
  const previewCG=createCGPlayer({video:$('#cg-preview-video'),poster:$('#cg-preview-image'),frame:$('#cg-preview-film'),button:$('#cg-preview-toggle'),replayButton:$('#cg-preview-replay'),status:$('#cg-preview-status'),reducedMotion:reduced,onRestoreMotion:restoreCGMotion});
  const portrait = createPortrait($('#portrait-stage'),{reducedMotion:reduced});
  portrait.setVisible(false);
  let voiceEnabled = true;
  try { voiceEnabled = localStorage.getItem('qinglian-libai-voice-v1') !== 'false'; } catch {}
  const voice = new LibaiVoice({onState:syncVoice,onEnd:scheduleAuto},{enabled:voiceEnabled});
  $('#portrait-stage').addEventListener('portraiterror',event=>notify(`${event.detail.message}，诗旅与读诗仍可继续。`));

  function notify(text) { onNotify?.(text); }
  function syncVoice({enabled,status,speaking,hasLine}) {
    portrait.setSpeaking(speaking); onDialogueSpeech?.(speaking);
    $('#game-voice').setAttribute('aria-pressed',String(enabled));
    $('#game-voice').textContent=enabled?'李白配音 · 开':'李白配音 · 关';
    $('#replay-dialogue').hidden=!hasLine||!enabled;
    $('#replay-dialogue').textContent=['blocked','error'].includes(status)?'听李白':'重听';
    $('#dialogue-box').dataset.voice=status;
    $('#dialogue-voice-status').textContent=!enabled?'已静音':({loading:'正在载入声音…',playing:'李白正在说话',paused:'已暂停',blocked:'点“听李白”播放',error:'声音暂未载入，可重试'})[status]||'';
    scheduleAuto();
  }
  function syncCG() {
    const active=!document.hidden&&!pageSuspended;
    stageCG.setVisible(active&&visible&&!state.ended&&!modal);
    previewCG.setVisible(active&&modal===$('#cg-preview'));
    portrait.setVisible(active&&visible&&!state.ended&&!modal);
    voice.setVisible(active&&visible&&!state.ended&&!modal);
  }
  function save() {
    try { localStorage.setItem(SAVE_KEY,JSON.stringify(state)); storageOK = true; }
    catch { storageOK = false; if(!warnedStorage){warnedStorage=true;notify('浏览器未允许存档，当前旅程仍可继续；进度仅在本次浏览中保留');} }
    syncSummary();
  }
  function syncSummary() {
    const complete = completedCount(state), value = knowledge(state,CHAPTERS);
    $('#knowledge-value').textContent=value;
    $('#game-progress').textContent=`${complete} / ${CHAPTERS.length} 卷`;
    $('#game-save-status').textContent=storageOK?'进度已存于本机':'本次旅程有效';
    $('#start-journey').innerHTML = `${state.ended?'再阅结局':state.step||state.chapter||complete?'继续诗旅':'开启诗旅'} <svg aria-hidden="true"><use href="#icon-arrow"/></svg>`;
    $('#journey-summary').textContent=complete?`已读 ${complete} / ${CHAPTERS.length} 卷 · 知己值 ${value}`:'十一首诗，一场与李白同行的旅程。';
  }
  function cancelTimers() { clearInterval(characterTimer); clearTimeout(autoTimer); characterTimer=null; autoTimer=null; typing=false; }
  function completeTyping() {
    clearInterval(characterTimer); characterTimer=null; typing=false;
    $('#dialogue-text').textContent=fullText;
    $('#dialogue-text').dataset.typing='false';
    scheduleAuto();
  }
  function scheduleAuto() {
    clearTimeout(autoTimer);
    const step = currentStep(state,CHAPTERS);
    if (auto && visible && !modal && !document.hidden && ['dialogue','response'].includes(step.kind) && !typing && !voice.busy) {
      autoTimer=setTimeout(next, Math.max(2800,Math.min(7200,fullText.length*75)));
    }
  }
  function setLine(speaker,text,pose) {
    fullText=text;
    $('#speaker-name').textContent=speaker;
    $('#pose-label').textContent=speaker==='李白'?POSE_NAMES[pose]||POSE_NAMES.neutral:speaker==='你'?'现代 · 汉语言学生':'诗境叙事';
    $('#dialogue-text').setAttribute('aria-label',text);
    portrait.setPose(pose||'neutral');
    if(reduced){$('#dialogue-text').textContent=text;typing=false;$('#dialogue-text').dataset.typing='false';voice.setLine(speaker,text);scheduleAuto();return;}
    let index=0;typing=true;$('#dialogue-text').textContent='';$('#dialogue-text').dataset.typing='true';
    voice.setLine(speaker,text);
    characterTimer=setInterval(()=>{
      index=Math.min(text.length,index+2);
      $('#dialogue-text').textContent=text.slice(0,index);
      if(index===text.length) completeTyping();
    },28);
  }
  function routeHash() {
    const hash=state.ended?'#ending':`#journey/${CHAPTERS[state.chapter].id}`;
    if(location.hash!==hash)history.replaceState({journey:true},'',hash);
  }
  function render() {
    cancelTimers();
    voice.setLine('','');
    syncSummary();
    if(state.ended){renderEnding();return;}
    const chapter=CHAPTERS[state.chapter], record=state.records[state.chapter], step=currentStep(state,CHAPTERS);
    const poem=POEMS.find(poem=>poem.id===chapter.poemId);
    $('#ending-view').hidden=true;$('#game-view').hidden=false;
    $('#game-chapter-label').textContent=`${pad(state.chapter+1)} · ${chapter.title}`;
    $('#game-scene-title').textContent=chapter.cgTitle;
    $('.game-stage').dataset.scene=chapter.scene;
    $('.game-stage').dataset.phase=step.kind;
    stageCG.setScene({id:chapter.scene,title:chapter.cgTitle,description:chapter.cgDescription});
    syncCG();
    $('#game-read-current').textContent='读诗';
    $('#game-read-current').title=`展卷品读《${poem.title}》完整原文与译注`;
    for(const selector of ['#dialogue-box','#choices','#challenge','#chapter-finish'])$(selector).hidden=true;
    $('#next-dialogue').hidden=false;$('#next-dialogue').textContent='继续';
    $('#auto-dialogue').setAttribute('aria-pressed',String(auto));$('#auto-dialogue').textContent=auto?'暂停自动':'自动对话';
    $('#dialogue-hint').textContent=record.completed?'重温已读章节 · 本轮得分保持原样':'点击继续 · 空格也可推进';
    if(step.kind==='dialogue') {
      $('#dialogue-box').hidden=false;
      setLine(step.line.speaker,step.line.text,step.line.pose);
    } else if(step.kind==='branch') {
      $('#dialogue-box').hidden=false;$('#choices').hidden=false;
      $('#next-dialogue').hidden=record.choice===null;
      setLine('你',chapter.branch.prompt,'neutral');completeTyping();
      $('#choices').innerHTML=chapter.branch.options.map((option,index)=>`<button class="choice-button ${record.choice===index?'chosen':''}" data-branch="${index}" ${record.choice!==null?'disabled':''}><span>${escape(option.text)}</span>${record.choice===index?'<small>本轮选择</small>':''}</button>`).join('');
      $('#dialogue-hint').textContent=record.choice===null?'选择你对诗人心境的理解。':'这一选择已记入本轮旅程，继续可重温回应。';
    } else if(step.kind==='response') {
      $('#dialogue-box').hidden=false;
      const option=chapter.branch.options[record.choice];
      setLine('李白',option.reply,option.pose);
      portrait.react();
      $('#dialogue-hint').textContent=`${option.delta>0?'+':''}${option.delta} 知己值 · ${option.insight}`;
    } else if(step.kind==='read') {
      $('#dialogue-box').hidden=false;$('#next-dialogue').textContent='开始诗歌挑战';
      setLine('李白',libaiReadLine(chapter),'toast');
      $('#dialogue-hint').textContent='右上方“读诗”可看完整原文、译注与赏析；返回后仍停在此处。';
    } else if(step.kind==='quiz') {
      $('#challenge').hidden=false;
      portrait.setPose(record.answers[step.index]===null?'gaze':record.answers[step.index]===step.question.answer?'laugh':'frown');
      $('#challenge-kind').textContent=`${QUESTION_NAMES[step.question.type]} · ${step.index+1} / ${chapter.quiz.length}`;
      $('#challenge-prompt').textContent=step.question.prompt;
      const answered=record.answers[step.index]!==null;
      $('#quiz-input-form').hidden=step.question.type!=='fill';
      $('#quiz-input').value=record.typed[step.index]||'';$('#quiz-input').disabled=answered;$('#quiz-submit').disabled=answered;
      $('#quiz-options').innerHTML=step.question.options.map((option,index)=>`<button class="quiz-option ${answered&&record.answers[step.index]===index?'chosen':''} ${answered&&index===step.question.answer?'correct':''}" data-answer="${index}" ${answered?'disabled':''}>${escape(option)}</button>`).join('');
      $('#quiz-feedback').hidden=!answered;$('#quiz-next').hidden=!answered;
      if(answered) {
        portrait.react();
        const correct=record.answers[step.index]===step.question.answer;
        $('#quiz-feedback').classList.toggle('correct',correct);
        $('#quiz-feedback').textContent=`${correct?'答对了 · 知己值 +3':'暂未答对 · 本题不扣分'}。正确答案：${step.question.options[step.question.answer]}。${step.question.explanation}`;
      }
    } else if(step.kind==='finish') {
      $('#chapter-finish').hidden=false;portrait.setPose('sleeve');
      $('#finish-title').textContent=`第${pad(state.chapter+1)}卷 · ${chapter.title}`;
      const points=chapter.branch.options[record.choice].delta+record.answers.reduce((sum,answer,q)=>sum+(answer===chapter.quiz[q].answer?RULES.quiz:0),0);
      $('#chapter-feedback').textContent=`本卷回答合计 ${points>0?'+':''}${points} 知己值，当前 ${knowledge(state,CHAPTERS)}。${record.completed?'诗作、诗境与语录已经收在你的图鉴中。':'继续后解锁本卷诗作卡片、诗境CG与李白诗句语录。'}`;
      $('#finish-quote').textContent=chapter.quote.text;
      $('#finish-next').textContent=completedCount(state)>=CHAPTERS.length-1&&!record.completed||state.records.every(record=>record.completed)?'收卷 · 查看结局':'收卷 · 继续同行';
    }
    routeHash();
  }
  function next() {
    if(!visible||modal||state.ended)return;
    if(typing){completeTyping();return;}
    if(advance(state,CHAPTERS)){save();render();}
  }
  function show({chapter=null}={}) {
    onStopNarration?.();
    if(Number.isInteger(chapter) && (chapter!==state.chapter || state.ended)) {
      if(!visitChapter(state,CHAPTERS,chapter))notify('这一卷尚未开启，先继续当前诗旅。');
    }
    visible=true;
    $('#home-view').hidden=true;$('#reader-view').hidden=true;
    document.body.classList.remove('reading');document.body.classList.add('game-active');
    portrait.setReducedMotion(reduced);
    window.scrollTo({top:0,behavior:'instant'});
    save();render();
  }
  function hide() {
    visible=false;cancelTimers();closeModal({renderCurrent:false});syncCG();
    voice.setLine('','');portrait.setVisible(false);
    $('#game-view').hidden=true;$('#ending-view').hidden=true;
    document.body.classList.remove('game-active');
  }
  function readCurrent() {
    const index=POEMS.findIndex(poem=>poem.id===CHAPTERS[state.chapter].poemId);
    hide();onRead?.(index);
  }
  function openModal(dialog) {
    if(typing)completeTyping();
    cancelTimers();onStopNarration?.();priorFocus=document.activeElement;modal=dialog;syncCG();
    if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
    document.body.classList.add('modal-open');dialog.querySelector('button')?.focus();
  }
  function closeModal({renderCurrent=true,resumeMedia=true}={}) {
    if(!modal)return;
    const dialog=modal;modal=null;
    if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');
    document.body.classList.remove('modal-open');priorFocus?.focus?.({preventScroll:true});
    if(renderCurrent&&visible&&!state.ended){syncCG();scheduleAuto();}
    else if(resumeMedia)syncCG();
  }
  function openCG(item,source='stage') {
    cgSource=source;
    closeModal({renderCurrent:false,resumeMedia:false});
    previewCG.setScene(item);
    $('#cg-preview-title').textContent=item.title;
    $('#cg-preview-description').textContent=item.description;
    $('#close-cg').textContent=source==='codex'?'返回藏卷 ×':'返回诗旅 ×';
    $('#close-cg').setAttribute('aria-label',source==='codex'?'关闭诗境并返回藏卷':'关闭诗境并返回剧情');
    openModal($('#cg-preview'));
  }
  function closeCG() {
    previewCG.setVisible(false);
    if(cgSource==='stage')stageCG.pause({manual:true});
    closeModal({renderCurrent:false,resumeMedia:false});
    if(cgSource==='codex')openCodex('cgs');else {syncCG();scheduleAuto();}
  }
  function openChapters() {
    $('#chapter-list').innerHTML=CHAPTERS.map((chapter,index)=>`<button class="chapter-item ${index>unlockedIndex(state)?'locked':''} ${state.records[index].completed?'done':''} ${index===state.chapter?'current':''}" data-chapter="${index}" ${index>unlockedIndex(state)?'disabled':''}><span>${pad(index+1)}</span><strong>${escape(chapter.title)}</strong><small>《${escape(POEMS.find(poem=>poem.id===chapter.poemId).title)}》</small><em>${state.records[index].completed?'已读':index<=unlockedIndex(state)?'可入':'未启'}</em></button>`).join('');
    openModal($('#chapter-dialog'));
  }
  function renderCodex() {
    const items=collectionFor(state,CHAPTERS), isEmpty=items[codexTab].length===0;
    for(const tab of ['poems','cgs','quotes']) {
      $(`#codex-${tab}`).setAttribute('aria-selected',String(tab===codexTab));
      $(`#codex-${tab}`).tabIndex=tab===codexTab?0:-1;
    }
    $('#codex-count').textContent=`诗作 ${items.poems.length}/${CHAPTERS.length} · 诗境 ${items.cgs.length}/${new Set(CHAPTERS.map(c=>c.scene)).size} · 语录 ${items.quotes.length}/${CHAPTERS.length}`;
    $('#codex-items').setAttribute('aria-labelledby',`codex-${codexTab}`);
    if(isEmpty){$('#codex-items').innerHTML='<p class="codex-empty">读完一卷，便能将诗作、诗境与语录收入图鉴。</p>';return;}
    if(codexTab==='poems') $('#codex-items').innerHTML=items.poems.map(id=>{
      const poem=POEMS.find(poem=>poem.id===id),chapter=CHAPTERS.find(chapter=>chapter.poemId===id);
      return `<article class="codex-card"><img src="./assets/cg/${chapter.scene}.webp" alt="" loading="lazy"><small>诗作卡片</small><h3>${escape(poem.title)}${poem.subtitle?`·${escape(poem.subtitle)}`:''}</h3><p>${escape(poem.excerpt)}</p><button data-codex-read="${escape(id)}">展卷读诗 ↗</button></article>`;
    }).join('');
    else if(codexTab==='cgs') $('#codex-items').innerHTML=items.cgs.map(scene=>`<article class="codex-card"><img src="./assets/cg/${scene.id}.webp" alt="${escape(scene.description)}" loading="lazy"><small>诗境CG</small><h3>${escape(scene.title)}</h3><p>${escape(scene.description)}</p><button data-cg-view="${scene.id}">展开山水 ↗</button></article>`).join('');
    else $('#codex-items').innerHTML=items.quotes.map(quote=>`<article class="codex-card quote-card"><small>李白 · 诗句语录</small><blockquote>${escape(quote.text)}</blockquote><p>出自《${escape(quote.source)}》</p><button data-codex-read="${quote.id}">回到原诗 ↗</button></article>`).join('');
  }
  function openCodex(tab='poems'){codexTab=tab;renderCodex();openModal($('#game-codex'));}
  function renderEnding() {
    cancelTimers();$('#game-view').hidden=true;$('#ending-view').hidden=false;
    syncCG();
    portrait.setVisible(false);voice.setLine('','');
    const key=endingFor(state,CHAPTERS),ending=ENDINGS[key];
    $('#ending-title').textContent=ending.title;$('#ending-subtitle').textContent=ending.subtitle;
    $('#ending-text').textContent=ending.text;$('#ending-score').textContent=`知己值 ${knowledge(state,CHAPTERS)} / 100 · 十一卷已收`;
    $('#ending-view').dataset.ending=key;routeHash();
  }
  function restart() {
    hide();state=freshState(CHAPTERS);auto=false;save();show();notify('新一轮诗旅已开启，本轮分支与挑战可重新选择');
  }
  const listeners=[];
  function listen(element,type,handler){element.addEventListener(type,handler);listeners.push(()=>element.removeEventListener(type,handler));}
  listen($('#start-journey'),'click',()=>show());
  listen($('#game-home'),'click',()=>{hide();onHome?.();});
  listen($('#next-dialogue'),'click',next);
  listen($('#dialogue-text'),'click',()=>{if(typing)completeTyping();});
  listen($('#auto-dialogue'),'click',()=>{auto=!auto;$('#auto-dialogue').setAttribute('aria-pressed',String(auto));$('#auto-dialogue').textContent=auto?'暂停自动':'自动对话';scheduleAuto();});
  listen($('#game-voice'),'click',()=>{voice.setEnabled(!voice.enabled);try{localStorage.setItem('qinglian-libai-voice-v1',String(voice.enabled));}catch{}scheduleAuto();});
  listen($('#replay-dialogue'),'click',()=>voice.replay());
  listen($('#choices'),'click',event=>{
    const button=event.target.closest('[data-branch]');if(!button)return;
    if(chooseBranch(state,CHAPTERS,Number(button.dataset.branch))){save();render();}
  });
  listen($('#quiz-options'),'click',event=>{const button=event.target.closest('[data-answer]');if(button&&answerQuiz(state,CHAPTERS,Number(button.dataset.answer))){save();render();}});
  listen($('#quiz-input-form'),'submit',event=>{event.preventDefault();const result=answerQuiz(state,CHAPTERS,$('#quiz-input').value);if(result){save();render();}else notify('先填入你想到的诗句，再提交。');});
  listen($('#quiz-next'),'click',next);
  listen($('#finish-next'),'click',()=>{if(finishChapter(state,CHAPTERS)){save();render();}});
  listen($('#finish-read'),'click',readCurrent);listen($('#game-read-current'),'click',readCurrent);
  listen($('#watch-scene'),'click',()=>{const chapter=CHAPTERS[state.chapter];openCG({id:chapter.scene,title:chapter.cgTitle,description:chapter.cgDescription},'stage');});
  listen($('#game-library'),'click',openChapters);listen($('#game-collection'),'click',()=>openCodex());
  listen($('#game-settings'),'click',()=>onToggleMotion?.());listen($('#game-sound'),'click',()=>onToggleSound?.());
  listen($('#close-codex'),'click',closeModal);listen($('#close-chapters'),'click',closeModal);
  listen($('#chapter-list'),'click',event=>{const button=event.target.closest('[data-chapter]');if(button&&visitChapter(state,CHAPTERS,Number(button.dataset.chapter))){closeModal({renderCurrent:false,resumeMedia:false});save();render();}});
  listen($('.codex-tabs'),'click',event=>{const button=event.target.closest('[data-codex-tab]');if(button){codexTab=button.dataset.codexTab;renderCodex();}});
  listen($('.codex-tabs'),'keydown',event=>{
    const tabs=['poems','cgs','quotes'];if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();const i=tabs.indexOf(codexTab);codexTab=tabs[event.key==='Home'?0:event.key==='End'?2:(i+(event.key==='ArrowRight'?1:2))%3];renderCodex();$(`#codex-${codexTab}`).focus();
  });
  listen($('#codex-items'),'click',event=>{
    const read=event.target.closest('[data-codex-read]'),cg=event.target.closest('[data-cg-view]');
    if(read){closeModal();const index=POEMS.findIndex(poem=>poem.id===read.dataset.codexRead);hide();onRead?.(index);}
    if(cg){const item=collectionFor(state,CHAPTERS).cgs.find(item=>item.id===cg.dataset.cgView);if(item)openCG(item,'codex');}
  });
  listen($('#close-cg'),'click',closeCG);
  listen($('#cg-preview-fullscreen'),'click',()=>{
    const film=$('#cg-preview-film');
    if(typeof film.requestFullscreen!=='function'){$('#cg-preview-status').hidden=false;$('#cg-preview-status').textContent='此设备可在当前画面完整观景。';return;}
    try{Promise.resolve(film.requestFullscreen()).catch(()=>{$('#cg-preview-status').hidden=false;$('#cg-preview-status').textContent='未能进入全屏，可继续在当前画面观景。';});}
    catch{$('#cg-preview-status').hidden=false;$('#cg-preview-status').textContent='未能进入全屏，可继续在当前画面观景。';}
  });
  listen($('#ending-replay'),'click',restart);listen($('#ending-collection'),'click',()=>openCodex());listen($('#ending-home'),'click',()=>{hide();onHome?.();});
  for(const dialog of [$('#game-codex'),$('#chapter-dialog'),$('#cg-preview')]) {
    const dismiss=()=>{if(dialog===$('#cg-preview'))closeCG();else closeModal();};
    listen(dialog,'cancel',event=>{event.preventDefault();dismiss();});
    listen(dialog,'click',event=>{if(event.target===dialog)dismiss();});
    listen(dialog,'keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();dismiss();}
      if(event.key==='Tab'){
        const nodes=[...dialog.querySelectorAll('button,a[href],input')].filter(node=>!node.disabled&&!node.hidden),first=nodes[0],last=nodes.at(-1);
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
    });
  }
  listen(document,'keydown',event=>{
    if(!visible||modal||event.code!=='Space'||event.repeat||event.target.closest('button,input,textarea,[role="tab"]'))return;
    event.preventDefault();next();
  });
  listen(document,'visibilitychange',()=>{if(document.hidden){if(typing)completeTyping();cancelTimers();}syncCG();if(!document.hidden)scheduleAuto();});
  listen(window,'pagehide',()=>{pageSuspended=true;if(typing)completeTyping();cancelTimers();syncCG();});
  listen(window,'pageshow',()=>{pageSuspended=false;syncCG();scheduleAuto();});
  syncSummary();
  return {
    show, hide, openCodex, isVisible:()=>visible,
    setReducedMotion(value,{explicit=false}={}){reduced=Boolean(value);stageCG.setReducedMotion(reduced,{explicit});previewCG.setReducedMotion(reduced,{explicit});portrait.setReducedMotion(reduced);$('#game-settings').setAttribute('aria-pressed',String(reduced));$('#game-settings').textContent=reduced?'恢复动效':'减少动效';$('#game-settings').title=reduced?'恢复动态效果':'减少动态效果';if(typing&&reduced)completeTyping();},
    getState(){return structuredClone(state);},
    destroy(){hide();listeners.forEach(remove=>remove());voice.destroy();portrait.destroy();stageCG.destroy();previewCG.destroy();}
  };
}

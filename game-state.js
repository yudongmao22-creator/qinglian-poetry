export const SAVE_KEY = 'qinglian-journey-v1';
export const RULES = Object.freeze({minimum:0, maximum:100, branch:[4,2,-2], quiz:3, soulmate:55, ideal:85});
export const ENDINGS = Object.freeze({
  observer:{title:'过客观览结局',subtitle:'看见山河，仍可再读诗心',text:'你记住了月色、孤帆与山路，也发现诗句背后还有尚未读透的心事。李白把一页诗卷递给你：“山河可以再游，诗也可以再读。不必急着答我，先把疑问留在心中。”回到课堂，你在书页空白处写下：下一次，要多问一句为什么。'},
  soulmate:{title:'诗中知己结局',subtitle:'懂他的旷达，也懂他的不平',text:'你已能在举杯的洒脱之外，听见李白的迟疑、失意与牵挂。桃花潭边，他收起酒杯，指向远处的江水：“诗中有山河，也有人的心。你读到了心事，便不只是在看风景。”你带着完整诗卷回到课堂，把送别、理想与人间疾苦串成了一场新的讨论。'},
  ideal:{title:'理想共鸣结局',subtitle:'从诗中走出，把清醒带回人间',text:'仙境、蜀道、权贵与纤夫的歌声，终于在你的理解里连成一条线：自由不只是远游，也包括守住尊严，照见他人的处境。李白迎风拂袖：“愿你既能望见高山，也能听见山下的人声。”你回到现代，将诗中获得的清醒写进自己的文章。诗卷合上了，文人知己对理想与责任的回应，仍在你的心里延续。'}
});

export function stepsFor(chapter) {
  return [
    ...chapter.dialogue.map(line => ({kind:'dialogue', line})),
    {kind:'branch'}, {kind:'response'},
    ...chapter.afterBranch.map(line => ({kind:'dialogue', line})),
    {kind:'read'},
    ...chapter.quiz.map((question,index) => ({kind:'quiz', question, index})),
    {kind:'finish'}
  ];
}
const integer = (value,minimum,maximum) => Number.isInteger(value) && value >= minimum && value <= maximum;
const emptyRecord = chapter => ({choice:null, answers:chapter.quiz.map(()=>null), typed:chapter.quiz.map(()=>''), completed:false});
export function freshState(chapters) {
  return {version:1, chapter:0, step:0, records:chapters.map(emptyRecord), ended:false};
}

export function restoreState(chapters, candidate) {
  const state = freshState(chapters);
  if (!candidate || candidate.version !== 1 || !Array.isArray(candidate.records)) return state;
  let priorComplete = true;
  chapters.forEach((chapter,index) => {
    const incoming = candidate.records[index], record = state.records[index];
    if (!incoming || !priorComplete) { priorComplete = false; return; }
    if (integer(incoming.choice,0,chapter.branch.options.length-1)) record.choice = incoming.choice;
    chapter.quiz.forEach((question,q) => {
      const value = incoming.answers?.[q];
      if (integer(value, question.type === 'fill' ? -1 : 0, question.options.length-1)) record.answers[q] = value;
      if (typeof incoming.typed?.[q] === 'string') record.typed[q] = incoming.typed[q].slice(0,120);
    });
    record.completed = incoming.completed === true && record.choice !== null && record.answers.every(answer=>answer!==null);
    priorComplete = record.completed;
  });
  const open = unlockedIndex(state);
  state.chapter = integer(candidate.chapter,0,open) ? candidate.chapter : open;
  const chapter = chapters[state.chapter], steps = stepsFor(chapter), record = state.records[state.chapter];
  state.step = integer(candidate.step,0,steps.length-1) ? candidate.step : 0;
  const branchStep = steps.findIndex(step=>step.kind==='branch');
  if (record.choice === null && state.step > branchStep) state.step = branchStep;
  for (let q=0;q<chapter.quiz.length;q++) {
    const questionStep = steps.findIndex(step=>step.kind==='quiz'&&step.index===q);
    if (record.answers[q] === null && state.step > questionStep) state.step = questionStep;
  }
  state.ended = candidate.ended === true && state.records.every(record=>record.completed);
  return state;
}
export function unlockedIndex(state) {
  const index = state.records.findIndex(record=>!record.completed);
  return index < 0 ? state.records.length-1 : index;
}
export function completedCount(state) { return state.records.filter(record=>record.completed).length; }
export function knowledge(state, chapters) {
  const raw = state.records.reduce((total,record,index)=> {
    const chapter = chapters[index];
    if (!chapter) return total;
    let points = record.choice === null ? 0 : (chapter.branch.options[record.choice]?.delta||0);
    record.answers.forEach((answer,q)=>{ if(answer!==null && answer === chapter.quiz[q]?.answer) points += RULES.quiz; });
    return total+points;
  },0);
  return Math.max(RULES.minimum,Math.min(RULES.maximum,raw));
}
export function endingFor(state,chapters) {
  if (!state.records.every(record=>record.completed)) return null;
  const score = knowledge(state,chapters);
  return score >= RULES.ideal ? 'ideal' : score >= RULES.soulmate ? 'soulmate' : 'observer';
}
export function currentStep(state,chapters) { return stepsFor(chapters[state.chapter])[state.step]; }
export function chooseBranch(state,chapters,index) {
  const chapter = chapters[state.chapter], record = state.records[state.chapter];
  if (currentStep(state,chapters).kind!=='branch' || record.choice!==null || record.completed || !integer(index,0,chapter.branch.options.length-1)) return false;
  record.choice = index;
  state.step++;
  return true;
}
export function normalizeVerse(value) { return String(value).normalize('NFKC').replace(/[\s，。！？、；：,.!?;:“”‘’「」『』（）()《》—]/g,''); }
export function answerQuiz(state,chapters,value) {
  const step = currentStep(state,chapters), record = state.records[state.chapter];
  if (step.kind!=='quiz' || record.completed || record.answers[step.index]!==null) return null;
  const question = step.question;
  let answer;
  if (question.type==='fill' && typeof value==='string') {
    const input = value.trim().slice(0,120);
    if (!input) return null;
    record.typed[step.index] = input;
    answer = normalizeVerse(input) === normalizeVerse(question.options[question.answer]) ? question.answer : -1;
  } else {
    if (!integer(value,0,question.options.length-1)) return null;
    answer = value;
  }
  record.answers[step.index] = answer;
  return {correct:answer===question.answer, delta:answer===question.answer?RULES.quiz:0};
}
export function advance(state,chapters) {
  const step = currentStep(state,chapters), record = state.records[state.chapter];
  if (step.kind==='branch' && record.choice===null) return false;
  if (step.kind==='quiz' && record.answers[step.index]===null) return false;
  if (step.kind==='finish') return false;
  state.step++;
  return true;
}
export function finishChapter(state,chapters) {
  const record = state.records[state.chapter];
  if (currentStep(state,chapters).kind!=='finish' || record.choice===null || record.answers.some(answer=>answer===null)) return false;
  record.completed = true;
  if (state.records.every(record=>record.completed)) state.ended = true;
  else { state.chapter = unlockedIndex(state); state.step = 0; }
  return true;
}
export function visitChapter(state,chapters,index) {
  if (!integer(index,0,unlockedIndex(state))) return false;
  state.chapter = index; state.step = 0; state.ended = false;
  return true;
}
export function collectionFor(state,chapters) {
  const complete = chapters.filter((chapter,index)=>state.records[index].completed);
  const scenes = [...new Map(complete.map(chapter=>[chapter.scene,{id:chapter.scene,title:chapter.cgTitle,description:chapter.cgDescription}])).values()];
  return {poems:complete.map(chapter=>chapter.poemId),cgs:scenes,quotes:complete.map(chapter=>({id:chapter.id,...chapter.quote}))};
}

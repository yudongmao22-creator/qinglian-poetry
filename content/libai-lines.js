import { CHAPTERS } from './chapters.js';
import { POEMS } from './poems.js';

export function libaiReadLine(chapter) {
  const poem = POEMS.find(poem => poem.id === chapter.poemId);
  return `这一卷是《${poem.title}${poem.subtitle ? '·' + poem.subtitle : ''}》。${poem.excerpt} 先展卷读诗，再试着说说你从诗中读到的意思。`;
}

// One inventory feeds the shipping dialogue and its prerecorded voice assets.
export function libaiDialogueLines() {
  return CHAPTERS.flatMap(chapter => [
    ...[...chapter.dialogue, ...chapter.afterBranch].flatMap((line, index) => line.speaker === '李白' ? [{id:`${chapter.id}-line-${index}`,text:line.text}] : []),
    ...chapter.branch.options.map((option, index) => ({id:`${chapter.id}-reply-${index}`,text:option.reply})),
    {id:`${chapter.id}-read`,text:libaiReadLine(chapter)}
  ]);
}

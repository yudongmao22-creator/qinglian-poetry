#!/usr/bin/env node
// 青莲诗旅单文件版打包脚本。
//
// 生成一个可以直接双击、离线打开的 HTML：脚本合并成一段内联模块，样式和标题字体内联；
// 图片、立绘、李白配音、诗歌朗读、诗境影片、纯文字版、完整剧情页与剧情稿都以 base64 内嵌，
// 页面运行时按需转成 blob 地址，打开后不再依赖网络。
// 仓库里的源码不改。PATCHES 里的替换只作用于打包时的副本；源码一变，对不上的替换会让打包直接失败，
// 不会悄悄生成坏文件。
//
// 用法：在装有 esbuild 的目录里运行（先在该目录执行 npm install esbuild）：
//   node <仓库>/tools/build-single-html.mjs [输出文件]
// 默认输出 <仓库>/dist/青莲诗旅.html。这个文件也提交在仓库里，方便直接下载；网站内容改动后请重新生成并提交它。

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'dist', '青莲诗旅.html'));
const ONLINE = 'https://yudongmao22-creator.github.io/qinglian-poetry/';
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const MIME = {
  '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.txt': 'text/plain;charset=utf-8', '.html': 'text/html;charset=utf-8',
};
const DOCS = ['read.html', 'design.html'];
const DOWNLOAD = 'game-design.txt';

function fail(message) { console.error(`打包失败：${message}`); process.exit(1); }
const file = rel => path.join(ROOT, rel);
const read = rel => fs.readFileSync(file(rel), 'utf8');
const mime = rel => MIME[path.extname(rel).toLowerCase()] || fail(`不认识的文件类型：${rel}`);
const base64 = rel => fs.readFileSync(file(rel)).toString('base64');
const dataUri = rel => `data:${mime(rel)};base64,${base64(rel)}`;

function replaceExactly(text, find, replacement, count, where) {
  const parts = text.split(find);
  if (parts.length - 1 !== count) {
    fail(`${where}：「${find.slice(0, 70)}」应出现 ${count} 次，实际 ${parts.length - 1} 次。源码改过了，请同步更新本脚本。`);
  }
  return parts.join(replacement);
}

function loadEsbuild() {
  for (const from of [path.join(process.cwd(), 'noop.js'), fileURLToPath(import.meta.url)]) {
    try { return createRequire(from)('esbuild'); } catch {}
  }
  return fail('找不到 esbuild。请先在当前目录运行 npm install esbuild，再在这个目录里执行本脚本。');
}

// ---------- 需要内嵌的资源 ----------
const wanted = new Set();
function want(rel) {
  rel = rel.replace(/^\.\//, '');
  if (!/^[A-Za-z0-9._/-]+$/.test(rel) || rel.includes('..')) fail(`资源路径不合规：${rel}`);
  if (!fs.existsSync(file(rel))) fail(`缺少资源文件：${rel}`);
  mime(rel);
  wanted.add(rel);
}
const load = rel => import(pathToFileURL(file(rel)).href);
const { CHAPTERS } = await load('content/chapters.js');
const { NARRATION_RECORDINGS } = await load('content/narration.js');
const { DIALOGUE_RECORDINGS } = await load('content/dialogue-recordings.js');
for (const chapter of CHAPTERS) { want(`assets/cg/${chapter.scene}.webp`); want(`assets/cg-motion/${chapter.scene}.mp4`); }
for (const entry of Object.values(NARRATION_RECORDINGS)) want(entry.src);
for (const entry of Object.values(DIALOGUE_RECORDINGS)) want(entry.src);
const poses = [...read('portrait.js').matchAll(/^ {2}(\w+): \{ label:/gm)].map(match => match[1]);
if (poses.length !== 6) fail(`portrait.js 里应有 6 个立绘姿态，实际读到 ${poses.length} 个`);
for (const pose of poses) want(`assets/libai/libai-${pose}.webp`);
for (const doc of DOCS) for (const match of read(doc).matchAll(/\s(?:src|href)="\.\/(assets\/[^"#?]+)"/g)) want(match[1]);
want(DOWNLOAD);

// ---------- 脚本：打包并把资源地址改成运行时的 blob 地址 ----------
const ASSET = 'globalThis.__qlAsset';
const PATCHES = {
  'audio.js': [
    ["const base = new URL('./', import.meta.url), url = new URL(entry.src, base);", `const url = { href: ${ASSET}(entry.src) };`, 1],
    ['if (!url.href.startsWith(base.href) || !Number.isFinite(entry.duration)', 'if (!Number.isFinite(entry.duration)', 1],
  ],
  'libai-voice.js': [
    ['url:new URL(item.src,import.meta.url).href', `url:${ASSET}(item.src)`, 1],
  ],
  'portrait.js': [
    ["const ASSET_ROOT = new URL('./assets/libai/', import.meta.url);", "const ASSET_ROOT = 'assets/libai/';", 1],
    ['new URL(`libai-${pose}.webp`, ASSET_ROOT).href', `${ASSET}(ASSET_ROOT + \`libai-\${pose}.webp\`)`, 2],
  ],
  'cg-player.js': [
    ['const movieFor = id => `./assets/cg-motion/${id}.mp4`;', `const movieFor = id => ${ASSET}(\`assets/cg-motion/\${id}.mp4\`);`, 1],
    ['const posterFor = id => `./assets/cg/${id}.webp`;', `const posterFor = id => ${ASSET}(\`assets/cg/\${id}.webp\`);`, 1],
  ],
  'app.js': [
    ['<img src="./assets/${SCENES[index].file}"', `<img src="\${${ASSET}(\`assets/\${SCENES[index].file}\`)}"`, 1],
    ['image.src = `./assets/${SCENES[index].file}`;', `image.src = ${ASSET}(\`assets/\${SCENES[index].file}\`);`, 1],
    // 本地文件的地址分享出去没有用，改为分享线上地址（仍带上诗作与诗句的位置）。
    ['const url = new URL(location.href); url.hash', `const url = new URL(/^https?:$/.test(location.protocol) ? location.href : '${ONLINE}'); url.hash`, 1],
  ],
  'game.js': [
    ['<img src="./assets/cg/${chapter.scene}.webp"', `<img src="\${${ASSET}(\`assets/cg/\${chapter.scene}.webp\`)}"`, 1],
    ['<img src="./assets/cg/${scene.id}.webp"', `<img src="\${${ASSET}(\`assets/cg/\${scene.id}.webp\`)}"`, 1],
  ],
};
const patched = new Set();
const esbuild = loadEsbuild();
const bundle = await esbuild.build({
  absWorkingDir: ROOT, entryPoints: ['app.js'], bundle: true, format: 'esm', platform: 'browser', target: 'esnext',
  charset: 'utf8', legalComments: 'none', write: false, logLevel: 'silent',
  plugins: [{
    name: 'qinglian-single-file',
    setup(build) {
      // 源码用 ?v=... 做缓存版本号，打包时去掉，指向同一个文件。
      build.onResolve({ filter: /\?/ }, args => ({ path: path.resolve(args.resolveDir, args.path.replace(/\?.*$/, '')) }));
      build.onLoad({ filter: /\.js$/ }, args => {
        const rel = path.relative(ROOT, args.path).split(path.sep).join('/');
        let contents = fs.readFileSync(args.path, 'utf8');
        for (const [find, replacement, count] of PATCHES[rel] || []) contents = replaceExactly(contents, find, replacement, count, rel);
        patched.add(rel);
        return { contents, loader: 'js' };
      });
    },
  }],
}).catch(error => fail(error.message));
const js = bundle.outputFiles[0].text;
for (const rel of Object.keys(PATCHES)) if (!patched.has(rel)) fail(`${rel} 没有被打包进来，替换未生效`);
// 剩下的 ./assets/ 只能是李白配音清单里的数据和它的路径校验，其余都应已换成 __qlAsset。
const leftover = js
  .replace(/\bsrc["']?\s*:\s*["']\.\/assets\/dialogue\/[^"']+["']/g, '')
  .replace(/startsWith\(["']\.\/assets\/dialogue\/["']\)/g, '');
if (leftover.includes('./assets/')) fail('打包后的脚本里还有没换掉的 ./assets/ 路径');
if (js.includes('import.meta')) fail('打包后的脚本里还有 import.meta');

// ---------- 样式：字体内联 ----------
function inlineCss(rel) {
  const css = read(rel).replace(/url\((['"]?)\.\/(assets\/[^'")]+)\1\)/g, (match, quote, asset) => `url("${dataUri(asset)}")`);
  if (/url\((['"]?)\.\//.test(css)) fail(`${rel} 里还有没内联的相对 url()`);
  return css;
}

// ---------- 页面内的启动脚本（原样序列化进页面，不能引用外部变量） ----------
function bootstrap() {
  'use strict';
  const nodes = new Map(), urls = new Map();
  for (const node of document.querySelectorAll('script[data-ql-asset]')) nodes.set(node.getAttribute('data-ql-asset'), node);
  const keyOf = value => String(value).replace(/^\.\//, '').replace(/[?#].*$/, '');
  function bytesOf(text) {
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(text);
    const binary = atob(text), bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  // 资源第一次用到时才解码成 blob 地址，之后复用同一个地址；解码后删掉文本节点，省内存。
  function asset(value) {
    const key = keyOf(value);
    if (urls.has(key)) return urls.get(key);
    const node = nodes.get(key);
    if (!node) return value;
    const url = URL.createObjectURL(new Blob([bytesOf(node.textContent)], { type: node.getAttribute('data-type') }));
    urls.set(key, url); nodes.delete(key); node.remove();
    return url;
  }
  window.__qlAsset = asset;
  for (const image of document.querySelectorAll('img[data-ql-src]')) image.src = asset(image.getAttribute('data-ql-src'));

  // 纯文字版与完整剧情页：在页内浮层里打开，页面里的音频、图片同样取自内嵌资源。
  const LABELS = { 'read.html': '纯文字版', 'design.html': '完整设定与剧情' };
  const texts = new Map();
  let overlay = null, frame = null, title = null, closeButton = null, returnFocus = null;
  const decode = value => { try { return decodeURIComponent(value); } catch { return value; } };
  function docText(name) {
    if (!texts.has(name)) {
      const node = document.querySelector(`script[data-ql-doc="${name}"]`);
      texts.set(name, node ? new TextDecoder().decode(bytesOf(node.textContent)) : '');
    }
    return texts.get(name);
  }
  // 注入浮层文档里的小脚本：处理返回、互相跳转、下载与外链。
  function frameHelper(anchor) {
    const send = message => parent.postMessage(Object.assign({ qinglianDoc: true }, message), '*');
    const go = id => { const target = id && document.getElementById(id); if (target) target.scrollIntoView(); };
    if (anchor) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => go(anchor)); else go(anchor); }
    document.addEventListener('click', event => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!link) return;
      const href = link.getAttribute('href') || '';
      let page;
      if (href.startsWith('#')) { event.preventDefault(); let id = href.slice(1); try { id = decodeURIComponent(id); } catch {} go(id); }
      else if (href === './' || href === './index.html') { event.preventDefault(); send({ action: 'close' }); }
      else if ((page = href.match(/^\.\/(read|design)\.html(?:#(.*))?$/))) { event.preventDefault(); send({ action: 'open', name: `${page[1]}.html`, anchor: page[2] || '' }); }
      else if (href === './game-design.txt') { event.preventDefault(); send({ action: 'download' }); }
      else if (/^(?:https?|blob):/i.test(href)) { event.preventDefault(); window.open(href, '_blank', 'noopener'); }
    });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') send({ action: 'close' }); });
  }
  function docHtml(name, anchor) {
    let html = docText(name).replace(/(\s(?:src|href))="\.\/(assets\/[^"#?]+)"/g, (match, attribute, rel) => `${attribute}="${asset(rel)}"`);
    const helper = `<script>(${frameHelper.toString()})(${JSON.stringify(anchor || '').replace(/</g, '\\u003c')});<\/script>`;
    return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${helper}</body>`) : html + helper;
  }
  function ensureOverlay() {
    if (overlay) return;
    const style = document.createElement('style');
    style.textContent = '.ql-doc{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:#f8f5ed}'
      + '.ql-doc[hidden]{display:none}'
      + '.ql-doc-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px max(14px,env(safe-area-inset-right)) 8px max(14px,env(safe-area-inset-left));border-bottom:1px solid #d9d1bf;background:#f4f0e7;color:#414a3b;font:14px/1.5 system-ui,sans-serif}'
      + '.ql-doc-bar strong{font-weight:600;letter-spacing:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
      + '.ql-doc-close{flex:none;min-height:36px;padding:6px 14px;border:1px solid #c8b993;border-radius:999px;background:#fffdf8;color:#7c603d;font:inherit;cursor:pointer}'
      + '.ql-doc-close:hover,.ql-doc-close:focus-visible{background:#f1e8d6}'
      + '.ql-doc-frame{flex:1;width:100%;border:0;background:#f8f5ed}';
    overlay = document.createElement('div'); overlay.className = 'ql-doc'; overlay.hidden = true;
    overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true');
    const bar = document.createElement('div'); bar.className = 'ql-doc-bar';
    title = document.createElement('strong');
    closeButton = document.createElement('button'); closeButton.type = 'button'; closeButton.className = 'ql-doc-close'; closeButton.textContent = '返回诗旅 ×';
    closeButton.addEventListener('click', closeDoc);
    frame = document.createElement('iframe'); frame.className = 'ql-doc-frame'; frame.title = '青莲诗旅文档';
    bar.append(title, closeButton); overlay.append(bar, frame);
    document.head.append(style); document.body.append(overlay);
  }
  function openDoc(name, anchor) {
    if (!Object.hasOwn(LABELS, name)) return;
    ensureOverlay();
    if (overlay.hidden) returnFocus = document.activeElement;
    title.textContent = `青莲诗旅 · ${LABELS[name]}`; overlay.setAttribute('aria-label', LABELS[name]);
    frame.srcdoc = docHtml(name, anchor);
    overlay.hidden = false; document.documentElement.style.overflow = 'hidden';
    closeButton.focus({ preventScroll: true });
  }
  function closeDoc() {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true; frame.removeAttribute('srcdoc'); frame.src = 'about:blank';
    document.documentElement.style.overflow = '';
    returnFocus?.focus?.({ preventScroll: true }); returnFocus = null;
  }
  function download() {
    const link = document.createElement('a');
    link.href = asset('game-design.txt'); link.download = '青莲诗旅-完整剧情稿.txt'; link.hidden = true;
    document.body.append(link); link.click(); link.remove();
  }
  function intercept(event) {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!link) return;
    const href = link.getAttribute('href') || '';
    const page = href.match(/^\.\/(read|design)\.html(?:#(.*))?$/);
    if (page) { event.preventDefault(); event.stopPropagation(); openDoc(`${page[1]}.html`, page[2] ? decode(page[2]) : ''); }
    else if (href === './game-design.txt') { event.preventDefault(); event.stopPropagation(); download(); }
  }
  document.addEventListener('click', intercept, true);
  document.addEventListener('auxclick', intercept, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && overlay && !overlay.hidden) { event.preventDefault(); event.stopPropagation(); closeDoc(); } }, true);
  window.addEventListener('message', event => {
    if (!frame || event.source !== frame.contentWindow || !event.data || event.data.qinglianDoc !== true) return;
    if (event.data.action === 'close') closeDoc();
    else if (event.data.action === 'open') openDoc(String(event.data.name), decode(String(event.data.anchor || '')));
    else if (event.data.action === 'download') download();
  });
}
const bootstrapCode = `(${bootstrap.toString()})();`;

// ---------- 组装页面 ----------
let html = read('index.html');
const where = 'index.html';
html = replaceExactly(html, '  <link rel="preload" as="image" href="./assets/poetic-landscape.webp">\n', '', 1, where);
html = replaceExactly(html, 'href="./assets/seal.svg"', `href="${dataUri('assets/seal.svg')}"`, 1, where);
html = replaceExactly(html, '<link rel="stylesheet" href="./styles.css">', `<style>\n${inlineCss('styles.css')}\n</style>`, 1, where);
html = replaceExactly(html, '<link rel="stylesheet" href="./game.css?v=libai-voice-v8">', `<style>\n${inlineCss('game.css')}\n</style>`, 1, where);
// 首屏大图直接内联，打开即显示；阅读页的场景图在打开诗作时才设置，这里放透明占位。
html = replaceExactly(html, '<img class="hero-art" src="./assets/poetic-landscape.webp"', `<img class="hero-art" src="${dataUri('assets/poetic-landscape.webp')}"`, 1, where);
html = replaceExactly(html, '<img id="scene-image" src="./assets/poetic-landscape.webp"', `<img id="scene-image" src="${PIXEL}"`, 1, where);
html = html.replace(/<img([^>]*?) src="\.\/(assets\/[^"]+)"/g, (match, before, rel) => { want(rel); return `<img${before} src="${PIXEL}" data-ql-src="${rel}"`; });
const SCRIPTS = '<!--QL-SCRIPTS-->';
html = replaceExactly(html, '<script type="module" src="./app.js?v=libai-voice-v8"></script>', SCRIPTS, 1, where);
// 剩下的本地链接只允许是纯文字版、完整剧情页和剧情稿，它们由启动脚本接管。
if (/\s(?:src|poster)="\.\//.test(html) || /href="\.\/(?!read\.html|design\.html|game-design\.txt)/.test(html)) fail('index.html 里还有没处理的本地文件引用');

const assetNodes = [...wanted].sort().map(rel => `<script type="application/octet-stream" data-ql-asset="${rel}" data-type="${mime(rel)}">${base64(rel)}</script>`);
const docNodes = DOCS.map(rel => `<script type="application/octet-stream" data-ql-doc="${rel}">${base64(rel)}</script>`);
for (const [name, code] of [['启动脚本', bootstrapCode], ['打包脚本', js]]) {
  if (/<\/script|<!--/i.test(code)) fail(`${name}里含有 </script 或 <!--，会提前结束内联脚本`);
}
html = replaceExactly(html, SCRIPTS,
  `${assetNodes.join('\n')}\n${docNodes.join('\n')}\n<script>\n${bootstrapCode}\n</script>\n<script type="module">\n${js}\n</script>`, 1, where);

let revision = '';
try { revision = execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch {}
html = html.replace(/^<!doctype html>\n/i, match => `${match}<!-- 青莲诗旅单文件版：由 tools/build-single-html.mjs 生成${revision ? `（源码提交 ${revision}）` : ''}，图片、配音、朗读与诗境影片均已内嵌，可离线打开。 -->\n`);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
const embedded = [...wanted].reduce((sum, rel) => sum + fs.statSync(file(rel)).size, 0);
console.log(JSON.stringify({
  output: OUT, megabytes: +(Buffer.byteLength(html) / 1024 ** 2).toFixed(1),
  embeddedFiles: wanted.size, embeddedMegabytes: +(embedded / 1024 ** 2).toFixed(1),
  scriptKilobytes: +(Buffer.byteLength(js) / 1024).toFixed(0), revision,
}, null, 1));

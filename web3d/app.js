// 3D 版（試作）の画面と操作（メインスレッド）。web/app.js を元に、地図の画面を r3d.js の一人称表示に置き換えた。
// 2D の地図は右上の小さな地図として残す。セーブは 2D 版と分ける（rogue3d-files）
//
// 以下は web/app.js の説明:
// ゲーム本体は worker.js（Pyodide）で動く。ここでは
//   - Worker から届く 80×24 の画面を canvas に描く（縦持ちでは自分の周りだけを表示して付いていく）
//   - ゲームが待っている入力の種類（term.input_hint）に合わせてボタンを出し分け、押されたキーを Worker へ渡す
//   - セーブ・スコア・言語設定のファイルを端末内（localStorage）に保存する
// を受け持つ。

import * as r3d from './r3d.js?v=3d-2.18';   // ?v= は下の VERSION と揃える。付けないと、ブラウザが古い r3d.js を 10 分ほど使い続け、版番号だけ新しくなることがあった（2026-10-26）

import * as snd from './sound.js?v=3d-1.80';   // 音（?v= は VERSION と揃える）

const VERSION = '3d-2.18';   // 画面右上に出す版番号。iPhone に新しい版が届いたか確かめる用。公開のたびに上げる
const W = 80, H = 24, KEYQ = 64;

// URL の末尾に #debug を付けて開くと、操作の出来事を画面の下に出す（実機で原因を調べる用）
const DEBUG = location.hash === '#debug';
// 作者の端末は数えない（2026-11-23 ユーザー指定）。URL の末尾に #nocount を付けて開く／版番号を 5 回続けてタップすると、
// このブラウザからはアクセス数・遊びの記録を送らない（版番号の横に off と出る）。#count か、もう一度 5 回タップで元に戻す。
// web と web3d は同じ保存場所なので両方に効く。ホーム画面のアプリは Safari と保存場所が別なので、それぞれで一度ずつ
const GC_SKIP = 'gcSkip';
// itch.io に置いた版（tools/build_itch.py が index.html に window.ROGUE_ITCH を入れる。2026-12-08）。
// itch.io の枠の中で動くので coi-serviceworker は無く、読み込み直しを待たない。記録は itch/ を頭に付けて GitHub Pages の分と分ける
const ITCH = !!window.ROGUE_ITCH;
const gcHost = () => ITCH || /\.github\.io$/.test(location.hostname);
let GC_OFF = (() => { try {
  if (location.hash === '#nocount') localStorage.setItem(GC_SKIP, '1');
  else if (location.hash === '#count') localStorage.removeItem(GC_SKIP);
  return localStorage.getItem(GC_SKIP) === '1';
} catch (e) { return false; } })();

const debugLines = [];
function debug(s) {
  if (!DEBUG) return;
  debugLines.push(`${(performance.now() / 1000).toFixed(2)} ${s}`);
  if (debugLines.length > 8) debugLines.shift();
  document.getElementById('debug').textContent = debugLines.join('\n');
}
const KEY = { DOWN: 0x102, UP: 0x103, LEFT: 0x104, RIGHT: 0x105, NPAGE: 0x152, PPAGE: 0x153 };
const PALETTE = ['#0b0d0f', '#ff6a5c', '#7fd17a', '#f0c652', '#6f9df2', '#d58cf0', '#6cc6d6', '#c8ccd1'];
const DEFAULT_FG = '#c8ccd1', DEFAULT_BG = '#0b0d0f';
const LIST_ROW = 30;                  // 選ぶ一覧の 1 行の高さ（px）の下限
const RATIO = 2.05;                  // セルの縦横比
const STORE = 'rogue3d-files';

const $ = id => document.getElementById(id);
const app = $('app'), cv = $('cv'), ctx = cv.getContext('2d'), box = $('screenBox');

// ---------------------------------------------------------------------------
// 表示文言（ゲームの表示言語に合わせる）
// ---------------------------------------------------------------------------
const L = {
  ja: {
    follow: '追従', full: '全体', small: '小', mid: '中', large: '大',
    acts: [['i', '持ち物'], ['e', '食べる'], ['q', '飲む'], ['r', '読む'], ['t', '投げる'], ['z', '杖を振る'], ['s', '探す'], ['>', '降りる'], ['more', 'その他']],
    more: [['w', '武器を持つ'], ['W', '鎧を着る'], ['T', '鎧を脱ぐ'], ['P', '指輪をはめる'], ['R', '指輪を外す'], ['d', '置く'], ['f', '戦う'], ['<', '昇る'], ['Z', '回復するまで休む'],
           ['^', '罠を調べる'], ['/', '記号を調べる'], ['@', '状態'], ['D', '分かった品'], ['^P', '前の文'], ['o', '言語'], ['?', 'ヘルプ'], ['sound', '音'], ['manual', '説明書'], ['S', '保存して終了'], ['Q', 'あきらめる'], ['export', 'セーブを書き出す'], ['import', 'セーブを読み込む']],
    noSave: '書き出せるセーブがありません。先に「保存して終了」で保存してください', badSave: 'セーブのファイルではありません',
    askImport: '今のセーブ（と記録）は、読み込んだセーブで置き換わります。よろしいですか？',
    moreTitle: 'その他のコマンド（小さな字は元のキー）', close: '閉じる', rest: '休む',
    next: '次へ', tapAnywhere: 'タップして次へ進む', cancel: 'やめる', ok: '決定', lang: 'English',
    dir: '方向を選んでください', list: '一覧の行をタップして選びます', listMore: '（↓ で続き）', name: '冒険者', text: '文字を入力',
    char: { y: 'はい', n: 'いいえ', l: '左', r: '右', e: 'English', j: '日本語', b: 'English＋日本語' },
    loading: '読み込み中…', loadPy: '迷宮を準備しています…\n少し待つのは最初の1回だけです', loadGame: 'ゲームを準備中…',
    over: 'ゲームが終わりました', again: 'もう一度遊ぶ', saved: '保存しました。\n続きはいつでも遊べます', resume: '続きを遊ぶ',
    noGL: 'このブラウザでは 3D の画面を出せませんでした（WebGL が使えません）。\n同じゲームを 2D の画面で遊べます。', open2d: '2D 版を開く',
    crash: 'エラーで止まりました', reload: '読み込み直す',
  },
  en: {
    follow: 'Follow', full: 'Whole', small: 'S', mid: 'M', large: 'L',
    acts: [['i', 'Pack'], ['e', 'Eat'], ['q', 'Quaff'], ['r', 'Read'], ['t', 'Throw'], ['z', 'Zap'], ['s', 'Search'], ['>', 'Down'], ['more', 'More']],
    more: [['w', 'Wield'], ['W', 'Wear'], ['T', 'Take off'], ['P', 'Put on'], ['R', 'Remove'], ['d', 'Drop'], ['f', 'Fight'], ['<', 'Up'], ['Z', 'Rest to heal'],
           ['^', 'Trap'], ['/', 'Symbol'], ['@', 'Status'], ['D', 'Discoveries'], ['^P', 'Last msg'], ['o', 'Language'], ['?', 'Help'], ['sound', 'Sound'], ['manual', 'Manual'], ['S', 'Save & quit'], ['Q', 'Quit'], ['export', 'Export save'], ['import', 'Import save']],
    noSave: 'There is no save to export. Use “Save & quit” first', badSave: 'This is not a save file',
    askImport: 'Your current save (and scores) will be replaced by the imported one. Continue?',
    moreTitle: 'More commands (small text = original key)', close: 'Close', rest: 'Rest',
    next: 'Next', tapAnywhere: 'Tap to continue', cancel: 'Cancel', ok: 'OK', lang: '日本語',
    dir: 'Choose a direction', list: 'Tap a line to choose', listMore: ' (↓ for more)', name: 'Adventurer', text: 'Type here',
    char: { y: 'Yes', n: 'No', l: 'Left', r: 'Right', e: 'English', j: '日本語', b: 'English＋日本語' },
    loading: 'Loading…', loadPy: 'Preparing the dungeon…\nOnly the first visit takes a moment', loadGame: 'Preparing the game…',
    over: 'The game is over', again: 'Play again', saved: 'Game saved.\nYou can continue any time', resume: 'Continue',
    noGL: 'This browser cannot show the 3D view (WebGL is not available).\nThe same game can be played in 2D.', open2d: 'Open the 2D version',
    crash: 'Stopped by an error', reload: 'Reload',
  },
};
let lang = 'ja';
// ゲームの言語（rogue.cfg の lang）: en / ja / enja（英語で遊び、メッセージの下に日本語訳を併記）。画面のボタンは enja でも日本語
let gameLang = 'ja';
const jaMap = new Map();   // 英語のメッセージ → 日本語訳（ゲームが msgja で知らせる）
const msgJa = document.createElement('div'); msgJa.className = 'ja';
const nextLangLabel = () => gameLang === 'en' ? '日本語' : gameLang === 'ja' ? 'English＋日本語' : 'English';
// いま出ているメッセージの日本語訳（--More-- などの続きの印は外して引く）
const jaFor = text => gameLang === 'enja' ? jaMap.get(text.replace(/\s*--More--\s*$/, '').trim()) || '' : '';
const t = () => L[lang];

// ---------------------------------------------------------------------------
// 端末内のファイル（セーブ・スコア・言語設定）
// ---------------------------------------------------------------------------
function loadFiles() {
  try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; }
}
function saveFile(name, data) {
  const files = loadFiles();
  if (data === null) delete files[name];
  else { let s = ''; for (const b of data) s += String.fromCharCode(b); files[name] = btoa(s); }
  try { localStorage.setItem(STORE, JSON.stringify(files)); } catch (e) { console.warn(e); }
  if (name === 'rogue.cfg') readLang(files);
}
const decode = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
function readLang(files) {
  try { gameLang = JSON.parse(new TextDecoder().decode(decode(files['rogue.cfg']))).lang; lang = gameLang === 'en' ? 'en' : 'ja'; }
  catch { lang = (navigator.language || '').startsWith('ja') ? 'ja' : 'en'; }
  document.documentElement.lang = lang;   // 英語のときに日本語の書体で組まれないように
  buildButtons();
}

// ---------------------------------------------------------------------------
// 画面（Worker から届いた行を貯める。全角は 2 セルで右半分は null）
// 文字幅は term.py の判定（スタイルの 4096）に従う。罫線など曖昧幅の字は 1 マス
// ---------------------------------------------------------------------------
const blankRow = () => Array.from({ length: W }, () => [' ', 0]);
const grid = Array.from({ length: H }, blankRow);
function putRow(y, chars, styles) {
  const row = []; let i = 0;
  for (const c of chars) {
    if (row.length >= W) break;
    const s = styles[i++];
    row.push([c, s]);
    if (s & 4096) row.push(null);
  }
  while (row.length < W) row.push([' ', 0]);
  grid[y] = row.slice(0, W);
}
const rowText = y => grid[y].filter(Boolean).map(c => c[0]).join('');
const isMap = () => grid[H - 1].some(c => c && (c[1] & 2048 || ((c[1] >> 4) & 15) === 8));   // 状態行（白地）があれば地図の画面
function findPlayer() {
  for (let y = 1; y < H - 1; y++)
    for (let x = 0; x < W; x++) { const c = grid[y][x]; if (c && c[0] === '@' && (c[1] & 15) === 4) return [y, x]; }
  return null;
}

let lastEntryHint = '';   // 入力欄を最後に作ったときの hint
let view = 'follow', viewCols = 40, mode = 'map';
let rowMap = [];   // 文字だけの画面で、描く行 → ゲーム画面の行
// vx, vy は追従表示の視点。持ち物などほかの画面を開いても保つ（戻ったときに地図がずれないように）。
// ox は今描いている画面の左端の列
let cw = 8, ch = 16, cols = 40, rows = 22, vx = 0, vy = 1, ox = 0, py = 12, px = 40;
// 3D 版は小さな地図だけなので、表示の切り替え（追従・全体・大きさ）は使わない
const saveView = () => { try { localStorage.setItem('rogue-view', JSON.stringify({ view, cols: viewCols })); } catch {} };

let drawQueued = false;
function requestDraw() { if (!drawQueued) { drawQueued = true; requestAnimationFrame(() => { drawQueued = false; render(); }); } }

// 日本語フォントは字ごとの小分けで届くが、キャンバスに描くだけでは取り寄せられない。
// 画面に新しい字が出たら取り寄せ、届いたら描き直す（それまでは別のフォントで描かれる）
const fontChars = new Set();
function ensureGlyphs() {
  if (!document.fonts) return;
  let fresh = '';
  for (const row of grid) for (const c of row) if (c && c[0] > '~' && !fontChars.has(c[0])) { fontChars.add(c[0]); fresh += c[0]; }
  if (fresh) Promise.all([400, 700].map(w => document.fonts.load(`${w} 16px "BIZ UDGothic"`, fresh))).then(requestDraw, () => {});
}

// メッセージを端末に打ち込むように一字ずつ出す（1 フレームに 3 字）。末尾のカーソルは入力待ちの間点滅する
let typeRaf = 0;
function typeMsg(text, from) {
  const msg = $('msg');
  cancelAnimationFrame(typeRaf);
  let n = from;
  const put = () => {
    const cur = document.createElement('span'); cur.className = 'cur'; cur.textContent = '▌';
    if (n < text.length) cur.classList.add('typing');
    msg.replaceChildren(text.slice(0, n), ...(text ? [cur] : []), ...(msgJa.textContent ? [msgJa] : []));
  };
  const step = () => { n = Math.min(text.length, n + 3); put(); if (n < text.length) typeRaf = requestAnimationFrame(step); };
  put();
  if (n < text.length) typeRaf = requestAnimationFrame(step);
}

// 名前入力: 入力欄に打った名前を、画面の「Enter your name:」の後ろに映し、末尾でカーソル ▌ を点滅させる（端末に打ち込んでいるように）。
// 映した字は印（8192）を付けて画面の升に書き、ゲームが書いた字と区別する
let typedName = '', caretOn = true;
setInterval(() => { if (hint === 'name') { caretOn = !caretOn; requestDraw(); } }, 530);
// タイトル（名前入力）を開いたときは、上の行から一行ずつ出す（昔の遅い端末のように）。言語の切り替えで描き直すときはそのまま出す
const REVEAL_MS = 70;
let revealT0 = 0, prevTextHint = '';
function revealRows(rm) {
  if (hint !== 'name') return rm;
  if (prevTextHint !== 'name') revealT0 = performance.now();
  const n = Math.floor((performance.now() - revealT0) / REVEAL_MS) + 1;
  if (n >= rm.length) return rm;
  setTimeout(requestDraw, REVEAL_MS);
  return rm.slice(0, n);
}
function applyTyped() {
  let y = -1;
  for (let r = 0; r < H; r++) if (/Enter your name:|名前を入力/.test(rowText(r))) { y = r; break; }
  if (y < 0) return;
  const row = grid[y];
  let end = 0;
  for (let x = 0; x < W; x++) { const c = row[x]; if (c && !(c[1] & 8192) && c[0] !== ' ') end = x + (c[1] & 4096 ? 2 : 1); }
  const start = end + 1;
  for (let x = start; x < W; x++) if (!row[x] || row[x][1] & 8192 || row[x][0] === ' ') row[x] = [' ', 0];
  let x = start;
  for (const ch of typedName) {
    const wide = ch.codePointAt(0) >= 0x1100;
    if (x + (wide ? 2 : 1) > W - 1) break;
    row[x] = [ch, 8192 | (wide ? 4096 : 0)];
    if (wide) row[x + 1] = null;
    x += wide ? 2 : 1;
  }
  if (caretOn && x < W) row[x] = ['▌', 8192];
}

// スマホのキーボードが出ている間は、見えている範囲（visualViewport）に画面を合わせる。
// 合わせないと、iPhone はページを上へずらして入力欄を見せるので、タイトルの画面が見える範囲の外へ出て真っ黒に見えた（2026-10-26）
let kbOpen = false;
function fitViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const open = vv.height < innerHeight * 0.8;
  app.style.height = open ? vv.height + 'px' : '';
  app.style.transform = open ? `translateY(${vv.offsetTop}px)` : '';
  if (open !== kbOpen) { kbOpen = open; app.classList.toggle('kb', open); }
  requestDraw();
}
if (window.visualViewport) { visualViewport.addEventListener('resize', fitViewport); visualViewport.addEventListener('scroll', fitViewport); }

function render() {
  ensureGlyphs();
  mode = isMap() ? 'map' : 'text';
  const land = innerWidth > innerHeight;
  app.className = `${land ? 'landscape' : 'portrait'} ${mode === 'text' ? 'text' : view}${fullMap ? ' fullmap' : ''}${kbOpen ? ' kb' : ''}`;
  box.classList.toggle('text', mode === 'text');
  box.classList.toggle('list', mode === 'text' && hint === 'list');
  if (mode === 'text' && hint === 'list') box.scrollLeft = 0;
  $('zoomSeg').style.visibility = view === 'follow' ? '' : 'hidden';

  if (mode === 'map') {
    const msg = $('msg'), text = rowText(0).trim(), ja = text ? jaFor(text) : '';
    if (msg.dataset.text !== text || msg.dataset.ja !== ja) {
      const prev = msg.dataset.text || '', same = msg.dataset.text === text;
      msg.dataset.text = text; msg.dataset.ja = ja; msgJa.textContent = ja;
      msg.replaceChildren(text + (text ? '▌' : ''), ...(ja ? [msgJa] : [])); msg.style.fontSize = '';
      // 収まったかは、はみ出しが 1 行の半分を超えるかで見る。iPhone では英語・日本語・▌ で書体が混ざると行が数 px 高くなり、
      // 2 行で足りる短い文（You feel hungry. と訳）まで「収まらない」とされて、いつも画面に重なっていた（2026-11-04）
      const mbox = $('msgBox'), fs0 = parseFloat(getComputedStyle(msg).fontSize);
      const over = () => msg.offsetHeight > mbox.clientHeight + parseFloat(getComputedStyle(msg).lineHeight) * 0.5;
      for (let fs = fs0; over() && fs > fs0 - 1; fs -= 1)   // 字は 1px までしか縮めない（小さいと読みにくい）
        msg.style.fontSize = fs - 1 + 'px';
      msg.classList.toggle('over', over());
      $('tapHint').style.marginBottom = msg.classList.contains('over') ? msg.offsetHeight - mbox.clientHeight + 6 + 'px' : '';   // 重なったメッセージの上に出す
      if (typeof debug === 'function') debug(`msg h=${msg.offsetHeight} box=${mbox.clientHeight} lh=${getComputedStyle(msg).lineHeight} over=${msg.classList.contains('over')}`);   // それでも収まらなければ、上へ伸ばして画面に重ねる
      typeMsg(text, same ? text.length : text.startsWith(prev) ? prev.length : 0);   // 続きが足されたときは足された所だけ打つ。訳だけ届いたときは打ち直さない
    }
    const st = $('status'), stText = rowText(H - 1).trim();
    if (st.dataset.text !== stText) {
      st.dataset.text = stText; st.textContent = ''; st.style.fontSize = ''; st.style.gap = '';
      for (const s of stText.split(/\s{2,}/)) { const e = document.createElement('span'); e.textContent = s; st.append(e); }
      let fs = parseFloat(getComputedStyle(st).fontSize), gap = 14;
      while (st.scrollWidth > st.clientWidth + 1 && fs > 9) {   // 1 行に収まるまで間隔、次に字を詰める
        if (gap > 6) gap -= 2; else fs -= 0.5;
        st.style.gap = gap + 'px'; st.style.fontSize = fs + 'px';
      }
    }
  }

  const bw = box.clientWidth, bh = box.clientHeight;
  let y0 = 0;
  if (mode === 'text') {
    // 続く空行は 1 行に詰める（持ち物一覧の下の大きな空きなど）。rowMap[画面の行] = ゲーム画面の行
    let used = 20, blank = 0;
    rowMap = [];
    for (let y = 0; y < H; y++) {
      // 「── ↑↓ でスクロール … ──」のようなキーボード向けの案内行は出さない（下のボタン欄が同じ役目）
      if (/^\s*── .*\S.* ──\s*$/.test(rowText(y))) continue;
      let end = 0;
      grid[y].forEach((c, x) => { if (c && c[0] !== ' ') end = x + (c[1] & 4096 ? 2 : 1); });
      used = Math.max(used, end + 1);
      if (end) blank = 0; else if (++blank > 1) continue;
      rowMap.push(y);
    }
    while (rowMap.length && !rowText(rowMap[rowMap.length - 1]).trim()) rowMap.pop();
    if (hint === 'name' && kbOpen) {   // キーボードが出ている間は、名前の行から言語の案内までだけ（狭い所でも読める大きさで）
      const at = rowMap.findIndex(y => /Enter your name:|名前を入力/.test(rowText(y)));
      if (at >= 0) rowMap = rowMap.slice(at, at + 5);
    }
    cols = Math.min(W, used); rows = Math.max(1, rowMap.length);
    if (hint === 'name') cols = Math.max(cols, 48);   // 名前入力（タイトル）は幅を決めておく。言語で案内の行の長さが変わると字の大きさが変わった
    // 幅と高さの両方に収める。ただし字が小さくなりすぎるとき（1 マス 6px 未満）は収めずにスクロールさせる。
    // 短い画面で字が大きくなりすぎないよう、地図の「大」（32 桁）より大きくはしない
    // 選ぶ一覧（どれを飲む？など）は高さに収めず、字を小さくしない（行が多いと縦にスクロールする。指で選びやすく）
    // 一覧から選んだ直後の方向待ち（投げる・杖を振る）も一覧が残っているので、同じ字の大きさのままにする
    const listLike = hint === 'list' || hint === 'direction';
    cw = listLike ? Math.min(bw / cols, bw / 32) : Math.min(bw / cols, bh / (rows * RATIO), bw / 32);
    cw = Math.max(cw, 6); ox = 0;
  } else {
    const p = findPlayer(); if (p) [py, px] = p;
    if (fullMap) {
      // 全体の地図（地図をタップで切り替え）: 階全体（1〜22 行目）を 3D の画面の上に収める
      cols = W; rows = H - 2; cw = Math.min(bw / W, bh / (rows * RATIO));
      vx = 0; vy = 1;
    } else {
      // 右上の小さな地図: 自分を真ん中にして周りだけ
      cols = MINI_COLS; cw = Math.min(bw * 0.42 / cols, 190 / cols, bh * 0.45 / (MINI_ROWS * RATIO)) * 0.7;   // 横持ちでは高さで抑える。3D の画面を邪魔しないよう 7 割に（ユーザー指定）
      rows = MINI_ROWS;
      vx = Math.max(0, Math.min(W - cols, px - (cols >> 1)));
      vy = Math.max(1, Math.min(H - 1 - rows, py - (rows >> 1)));
    }
    y0 = vy; ox = vx;
    r3d.update(grid, p);
    snd.update();   // 足音・聞く位置と向き・場所の響き
  }
  ch = cw * RATIO;
  if (mode === 'text' && (hint === 'list' || hint === 'direction')) ch = Math.max(ch, LIST_ROW);   // 一覧の行は指で押せる高さに（字の大きさは変えず行の間を空ける）
  const dpr = devicePixelRatio || 1;
  const wpx = Math.floor(cols * cw), hpx = Math.floor(rows * ch);
  if (cv.width !== Math.floor(wpx * dpr) || cv.height !== Math.floor(hpx * dpr)) {
    cv.style.width = wpx + 'px'; cv.style.height = hpx + 'px';
    cv.width = Math.floor(wpx * dpr); cv.height = Math.floor(hpx * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (mode === 'text' && hint === 'name') applyTyped();
  drawCells(mode === 'text' ? revealRows(rowMap) : Array.from({ length: rows }, (_, r) => y0 + r));
  prevTextHint = mode === 'text' ? hint : '';
  if (mode === 'map') drawFacing();
  updateMoreHints();
}

const MINI_COLS = 23, MINI_ROWS = 11;
// 小さな地図に出さない字: モンスター（大文字）とアイテム。3D の画面で前を見ないと分からない（全体の地図には出す）
const HIDE_ON_MINI = /^[A-Z!?)\]=\/:*,]$/;
let fullMap = false;   // 地図をタップすると、階全体の地図と小さな地図を切り替える
// 小さな地図の @ に、向いている方向の印を付ける
function drawFacing() {
  const p = findPlayer(); if (!p) return;
  const [dy, dx] = [[-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1]][r3d.getFacing()];
  const cx = (p[1] - ox + 0.5) * cw, cy = (p[0] - vy + 0.5) * ch;
  const len = Math.max(cw, ch * 0.5) * 1.1, ang = Math.atan2(dy * ch / ch, dx);
  ctx.save(); ctx.translate(cx + dx * len, cy + dy * len); ctx.rotate(ang);
  ctx.fillStyle = '#f0c652';
  const a = cw * 0.9;
  ctx.beginPath(); ctx.moveTo(a, 0); ctx.lineTo(-a * 0.6, a * 0.7); ctx.lineTo(-a * 0.6, -a * 0.7); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function turnView(d) { r3d.turn(d); snd.update(); requestDraw(); }

// 文字だけの画面が収まらず、まだ見ていない続きがあるとき、その側に印を出す
function updateMoreHints() {
  const text = mode === 'text';
  $('moreRight').hidden = !(text && box.scrollLeft + box.clientWidth < box.scrollWidth - 2);
  // 一覧に次のページがある間（「(↓ 続き)」が出ている）も、下端まで来たあと出したままにする
  $('moreDown').hidden = !(text && (box.scrollTop + box.clientHeight < box.scrollHeight - 2 || hint === 'list' && /↓/.test(rowText(21))));
}
box.addEventListener('scroll', updateMoreHints, { passive: true });
tap($('moreDown'), () => { if (hint === 'list') pageList(1); else { box.scrollTop += box.clientHeight * 0.8; updateMoreHints(); } });
tap($('moreRight'), () => { box.scrollLeft += box.clientWidth * 0.8; updateMoreHints(); });

// @ が表示の端から 1/4 以内に来たら視点をずらす（地図は 1〜22 行目）
function follow() {
  const mx = Math.floor(cols / 4), my = Math.floor(rows / 4);
  if (px < vx + mx) vx = px - mx;
  if (px >= vx + cols - mx) vx = px - cols + mx + 1;
  if (py < vy + my) vy = py - my;
  if (py >= vy + rows - my) vy = py - rows + my + 1;
  vx = Math.max(0, Math.min(W - cols, vx));
  vy = Math.max(1, Math.min(H - 1 - rows, vy));
}

function drawCells(lines) {   // lines[画面の行] = ゲーム画面の行
  // 地図は 3D の画面に重ねるので地を塗らず透かす（背景は CSS の半透明の色だけ）。文字の画面は塗りつぶす
  if (mode === 'text') { ctx.fillStyle = DEFAULT_BG; ctx.fillRect(0, 0, cols * cw, rows * ch); }
  else ctx.clearRect(0, 0, cols * cw, rows * ch);
  ctx.textBaseline = 'middle';
  const size = Math.round(cw * 1.9);
  const family = getComputedStyle(document.documentElement).getPropertyValue('--font-term');
  for (let r = 0; r < rows; r++) {
    const row = grid[lines[r]]; if (!row) continue;
    for (let c = 0; c < cols; c++) {
      const cell = row[ox + c]; if (!cell) continue;
      let [g, s] = cell; const w = s & 4096 ? 2 : 1;
      if (mode === 'map' && g !== '@' && !(s & 2048) && lines[r] >= 1 && lines[r] <= 22 && !r3d.isSeen(lines[r], ox + c)) continue;   // 3D の画面に映った所だけ
      if (mode === 'map' && !fullMap && !(s & 2048) && HIDE_ON_MINI.test(g)) {   // 探知で出た字（反転）は小さな地図にも出す   // 小さな地図には地形だけ。物の下は周りから床か通路かを決める
        const ns = [lines[r] - 1, lines[r] + 1].map(y => (grid[y] && grid[y][ox + c] || [' '])[0]).concat([row[ox + c - 1], row[ox + c + 1]].map(n => (n || [' '])[0]));
        g = ns.includes('#') && !ns.includes('.') ? '#' : '.'; s = 0;
      }
      let fg = (s & 15) ? PALETTE[(s & 15) - 1] : null, bg = ((s >> 4) & 15) ? PALETTE[((s >> 4) & 15) - 1] : null;
      if (s & 2048) [fg, bg] = [bg || DEFAULT_BG, fg || DEFAULT_FG];
      if (bg) { ctx.fillStyle = bg; ctx.fillRect(c * cw, r * ch, cw * w + 0.5, ch + 0.5); }
      if (s & 16384) {   // 英語＋日本語の添え書き（小さな字）: 続く字をまとめて、字間を詰めて描く（升ごとだと字と字の間が空いた）
        let txt = '', e = c;
        for (; e < cols; e++) { const q = row[ox + e]; if (q === null) continue; if (!q || !(q[1] & 16384)) break; txt += q[0]; }
        ctx.font = `400 ${Math.round(size * 0.8)}px ${family}`;
        ctx.fillStyle = fg || DEFAULT_FG; ctx.globalAlpha = s & 512 ? 0.6 : 1;
        ctx.fillText(txt, c * cw, r * ch + ch / 2 + cw * 0.08);
        c = e - 1; continue;
      }
      if (g === ' ') continue;
      ctx.font = `${s & 256 ? 700 : 400} ${s & 16384 ? Math.round(size * 0.8) : size}px ${family}`;   // 16384: 英語＋日本語の添え書きは一回り小さく
      ctx.fillStyle = fg || DEFAULT_FG;
      ctx.globalAlpha = s & 512 ? 0.6 : 1;
      // 罫線やブロック（█ ═ ┌ など）は Python では半角 1 マスだが、フォントでは全角幅のことがある。マスの幅に縮めて描く
      const mw = ctx.measureText(g).width, cellW = w * cw, ty = r * ch + ch / 2 + cw * 0.08;
      if (mw > cellW * 1.05) {
        ctx.save(); ctx.translate(c * cw, 0); ctx.scale(cellW / mw, 1); ctx.fillText(g, 0, ty); ctx.restore();
      } else {
        ctx.fillText(g, c * cw + (cellW - mw) / 2, ty);
      }
      if (s & 1024) ctx.fillRect(c * cw, r * ch + ch - 2, cw * w, 1);
      ctx.globalAlpha = 1;
    }
  }
}

// ---------------------------------------------------------------------------
// キー（postMessage で Worker に渡す）
// ---------------------------------------------------------------------------
// 2026-11-24 から postMessage で渡す（SharedArrayBuffer はアプリの中のブラウザで使えないため）。
// queued = 送ったがゲームがまだ受け取っていない数（Worker が受け取るたびに 'took' で知らせる）
let keys = null;   // Worker（ゲームが動き出したら入る）
let queued = 0;
let waiting = false;   // ゲームが入力を待っていて、まだ何も送っていない
function send(...codes) {
  if (!keys) return;
  waiting = false;
  for (const k of codes) {
    const code = typeof k === 'number' ? k : k.codePointAt(0);
    if (queued >= KEYQ) return;
    queued++;
    keys.postMessage({ type: 'key', code });
  }
}
const keyCode = k => k === '^P' ? 16 : k;
// ボタンの答えは、ゲームが今の質問で待っているときだけ送る。素早い二度押しで、次の質問の答えや
// コマンドとして使われないように（「飲む」直後の「食べる」の e が「どれを飲む？」の答えになる、など）
function answer(...codes) { if (waiting) send(...codes); }

// ---------------------------------------------------------------------------
// ボタン
// ---------------------------------------------------------------------------
// 十字キーは向きに対して: 斜め前・前・斜め前 / 左を向く・休む・右を向く / 左へ・後ろへ・右へ。
// 数字は向いている方向から右回りに数えた 8 方向（0 = 前）。turn は向きを変えるだけでターンを使わない
const DPAD = [[7, '↖'], [0, '↑'], [1, '↗'], ['turnL', '↶'], ['.', ''], ['turnR', '↷'], [6, '←'], [4, '↓'], [2, '→']];
const dirKey = k => typeof k === 'number' ? r3d.keyFor(k) : k;
let hint = 'any', valid = '';

// iOS Safari は長押しで拡大鏡を出すので、画面以外の touchstart を止める（下の preventTouch）。
// そうすると click が来なくなるため、ボタンは「押して、ボタンの上で離した」ときに動かす。
function tap(el, fn) {
  let down = false;
  el.addEventListener('pointerdown', () => { down = true; });
  el.addEventListener('pointerleave', () => { down = false; });
  el.addEventListener('pointercancel', () => { down = false; });
  el.addEventListener('pointerup', e => { if (down) { down = false; fn(e); } });
  el.addEventListener('click', e => { if (e.detail === 0) fn(e); });   // キーボードで押したとき
}

function makeKey(label, sub, parent, cls) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'key' + (cls ? ' ' + cls : '');
  const bl = document.createElement('b'); bl.textContent = label; b.append(bl);
  if ([...label].length >= 7 && /[^ -]/.test(label)) bl.className = 'long';   // 「回復するまで休む」など長い名前は字を詰めて収める
  if (sub) { const i = document.createElement('i'); i.textContent = sub; b.append(i); }
  parent.append(b); return b;
}

// セーブの書き出し・読み込み。iPhone のホーム画面のアプリは Safari と別の保存場所を持ち、アイコンを消すとセーブも消えるので、
// 外に持ち出せるようにする。書き出すのは端末に保存してあるもの（最後に「保存して終了」した所）と記録・設定
const SAVE_HEAD = 'ROGUE3D-SAVE 1';
async function exportSave() {
  const files = loadFiles();
  if (!files['rogue.sav']) { alert(t().noSave); return; }
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  const name = `rogue3d-save-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
  const file = new File([SAVE_HEAD + '\n' + btoa(JSON.stringify(files)) + '\n'], name, { type: 'text/plain' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {   // iPhone: 共有の画面（「ファイル」に保存・メモに送る など）
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function importSave() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.txt,text/plain';
  inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    let files = null;
    try {
      const [head, body] = (await f.text()).split(/\r?\n/);
      if (head.trim() === SAVE_HEAD) files = JSON.parse(atob(body.trim()));
    } catch { files = null; }
    if (!files || typeof files !== 'object' || !files['rogue.sav']) { alert(t().badSave); return; }
    if (!confirm(t().askImport)) return;
    try { localStorage.setItem(STORE, JSON.stringify(files)); } catch (e) { alert(String(e)); return; }
    location.reload();   // 読み込み直すと、ゲームはこのセーブから始まる
  });
  inp.click();
}

function buildButtons() {
  const T = t();
  $('vFollow').textContent = T.follow; $('vFull').textContent = T.full;
  [...$('zoomSeg').children].forEach((b, i) => { b.textContent = [T.small, T.mid, T.large][i]; });

  const dp = $('dpad'); dp.textContent = '';
  for (const [k, arrow] of DPAD) {
    const rest = k === '.';
    const biR = gameLang === 'enja';   // 英語＋日本語: 休むも英語を大きく、日本語を小さく
    const b = makeKey(rest ? (biR ? L.en.rest : T.rest) : arrow, rest ? (biR ? L.ja.rest : '.') : '', dp, rest ? 'rest' : (typeof k === 'string' ? 'turn' : ''));
    if (rest) restKey = b;
    b.setAttribute('aria-label', rest ? T.rest : k);
    let timer = 0;
    // 長押し: 押している間 1 歩ずつ歩き続ける（休むも同じ）。前の 1 歩をゲームが受け取ってから次を送るので、
    // 離せばすぐ止まる。メッセージの「次へ」待ちなどになったら止まる
    const repeat = () => {
      debug(`repeat ${k} hint=${hint} queued=${queued}`);
      if (hint === 'command' && queued === 0) send(dirKey(k));
      timer = setTimeout(repeat, 110);
    };
    const press = () => {
      b.classList.add('on'); clearTimeout(timer);
      if (k === 'turnL' || k === 'turnR') { turnView(k === 'turnL' ? -1 : 1); return; }
      if (hint === 'direction') { answer(rest ? 27 : dirKey(k)); return; }
      if (hint !== 'command') return;
      send(dirKey(k));
      timer = setTimeout(repeat, 300);
    };
    const release = () => { b.classList.remove('on'); clearTimeout(timer); };
    // 指はタッチイベントで扱う（iOS ではこれがいちばん確実）。マウス・ペンはポインターイベント
    b.addEventListener('touchstart', e => { e.preventDefault(); debug(`touchstart ${k} hint=${hint}`); press(); }, { passive: false });
    b.addEventListener('touchend', e => { e.preventDefault(); debug(`touchend ${k}`); release(); }, { passive: false });
    b.addEventListener('touchcancel', () => { debug(`touchcancel ${k}`); release(); });
    b.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch {}   // 少しずれても離すまで押したまま
      press();
    });
    b.addEventListener('pointerup', e => { if (e.pointerType !== 'touch') release(); });
    b.addEventListener('pointercancel', e => { debug(`pointercancel ${e.pointerType} ${k}`); if (e.pointerType !== 'touch') release(); });
    b.addEventListener('contextmenu', e => e.preventDefault());
  }

  const acts = $('acts'); acts.textContent = '';
  // 英語＋日本語のときは、ボタンの大きな字を英語に、小さな字（ふだんは元のキー）を日本語にする（英語の勉強用）
  const bi = gameLang === 'enja', jaOf = (list, k) => (L.ja[list].find(a => a[0] === k) || [])[1] || '';
  for (const [k, label] of bi ? L.en.acts : T.acts) {
    const b = makeKey(label, bi ? jaOf('acts', k) : k === 'more' ? '…' : k, acts);
    tap(b, () => { if (k === 'more') $('more').hidden = false; else if (hint === 'command') answer(k); });
  }
  const mg = $('moreGrid'); mg.textContent = '';
  for (const [k, label] of bi ? L.en.more : T.more) {
    const lab = k === 'sound' ? `${label} ${snd.isOn() ? 'ON' : 'OFF'}` : label;   // 音: 今の状態を添える
    const b = makeKey(lab, bi ? jaOf('more', k) : ['manual', 'export', 'import', 'sound'].includes(k) ? '' : k, mg);
    tap(b, () => {
      $('more').hidden = true;
      if (k === 'manual') openManual();
      else if (k === 'sound') { snd.setOn(!snd.isOn()); b.querySelector('b').textContent = `${label} ${snd.isOn() ? 'ON' : 'OFF'}`; }
      else if (k === 'export') exportSave();
      else if (k === 'import') importSave();
      else if (hint === 'command') answer(keyCode(k));
    });
  }
  $('moreTitle').textContent = T.moreTitle; $('moreClose').textContent = T.close;
  updateControls();
}

// ゲームが待っている入力に合わせて右側（横持ちでは右列）を切り替える
let restKey = null;
function updateControls() {
  const T = t(), c = $('ctx');
  const th = $('tapHint'); th.textContent = T.tapAnywhere; th.classList.toggle('on', hint === 'more' || hint === 'any');
  if (restKey) {   // 十字キーの真ん中: ふだんは「休む」、方向を聞かれている間は「やめる」
    const dir = hint === 'direction';
    const bi = gameLang === 'enja';   // 英語＋日本語: 大きな字を英語、小さな字を日本語に
    restKey.querySelector('b').textContent = dir ? (bi ? L.en.cancel : T.cancel) : (bi ? L.en.rest : T.rest);
    restKey.querySelector('i').textContent = dir ? (bi ? L.ja.cancel : 'ESC') : (bi ? L.ja.rest : '.');
  }
  const cmd = hint === 'command';
  $('acts').hidden = !cmd;
  c.hidden = cmd;
  $('dpad').classList.toggle('off', !(cmd || hint === 'direction'));
  if (!cmd) $('more').hidden = true;
  if (cmd) { lastEntryHint = ''; return; }

  // 言語の切り替えで作り直しても入力を残す。ただし別の問い（名前→好きな果物）に移ったら空にする
  const keep = (hint === 'name' || hint === 'text') && hint === lastEntryHint ? ($('txt')?.value || '') : '';
  lastEntryHint = hint;
  c.textContent = '';
  const note = s => { const p = document.createElement('div'); p.className = 'hint'; p.textContent = s; c.append(p); };
  const row = () => { const r = document.createElement('div'); r.className = 'row'; c.append(r); return r; };
  const btn = (label, sub, parent, fn, cls) => { const b = makeKey(label, sub, parent, cls); tap(b, fn); return b; };

  if (hint === 'direction') {
    note(T.dir);
    btn(T.cancel, 'ESC', row(), () => answer(27));
  } else if (hint === 'char' && valid) {
    const r = row();
    for (const k of valid) btn(T.char[k] || k, k, r, () => answer(k));
    btn(T.cancel, 'ESC', row(), () => answer(27));
  } else if (hint === 'list') {
    // 持ち物が多くて 1 画面に収まらないときは ↑↓ で前後のページを出す
    note(T.list + (/↓/.test(rowText(21)) ? T.listMore : ''));
    const r = row();
    btn('↑', '', r, () => pageList(-1)); btn('↓', '', r, () => pageList(1));
    btn(T.cancel, 'ESC', row(), () => answer(27));
  } else if (hint === 'text' || hint === 'name' || hint === 'char') {
    textEntry(c, T, keep);
  } else {
    // ボタンは置かない（画面のどこをタップしても進む。案内は画面の右下の #tapHint）
  }
}

// 一覧の ↑↓: 行が高いので一覧は画面の中でスクロールする。まず画面の中を送り、端まで来ていたらゲームに前後のページを頼む
// （新しいページは、↓ なら末尾・↑ なら先頭が見えるように合わせる）
let pageEnd = 0;
function pageList(dir) {
  // 端かどうかは実際に動いたかで見る（iPhone では scrollHeight からの計算が端でもぴったりにならない）
  const before = box.scrollTop;
  box.scrollTop = before + dir * Math.max(60, box.clientHeight * 0.8);
  updateMoreHints();
  if (Math.abs(box.scrollTop - before) >= 2) return;
  if (!waiting) return;
  pageEnd = dir;
  answer(dir > 0 ? KEY.NPAGE : KEY.PPAGE);
}

function textEntry(c, T, keep) {
  const name = hint === 'name';
  const f = document.createElement('form'); f.className = 'ctx';
  const inp = document.createElement('input');
  inp.id = 'txt'; inp.autocomplete = 'off'; inp.autocapitalize = 'off'; inp.spellcheck = false;
  inp.enterKeyHint = 'done';
  inp.placeholder = name ? T.name : T.text;
  if (name) inp.maxLength = 23;
  if (hint === 'char') inp.maxLength = 1;
  inp.value = keep;
  // iOS はキーボードを閉じた後、ページが上にずれたまま残ることがあるので戻す
  inp.addEventListener('blur', () => setTimeout(() => window.scrollTo(0, 0), 50));
  if (name) { typedName = keep; inp.addEventListener('input', () => { typedName = inp.value; caretOn = true; requestDraw(); }); }
  f.append(inp);
  const r = document.createElement('div'); r.className = 'row'; f.append(r);
  const ok = makeKey(T.ok, '↵', r);   // submit にすると tap と既定の送信で 2 回送られる。Enter キーは入力欄 1 つのフォームなので送信される
  tap(ok, () => f.requestSubmit());
  if (name) tap(makeKey(nextLangLabel(), 'Tab', r), () => answer(9));
  else tap(makeKey(T.cancel, 'ESC', r), () => answer(27));
  f.addEventListener('submit', e => {
    e.preventDefault();
    let s = inp.value;
    if (name) s = [...s].filter(ch => ch >= ' ' && ch !== '\x7f').join('').slice(0, 23);
    if (!waiting) return;
    if (hint === 'char') { if (s) send(s[0]); return; }
    send(...s, 13);
    inp.blur();
  });
  c.append(f);
}

tap(cv, () => {
  if (mode !== 'map') return;
  fullMap = !fullMap; app.classList.toggle('fullmap', fullMap); requestDraw();
});

// 画面のタップ: 「次へ」待ちなら進める、一覧なら行の記号を選ぶ
cv.addEventListener('click', e => {
  if (hint !== 'list') return;
  const y = rowMap[Math.floor(e.offsetY / ch)];
  if (y === undefined) return;
  // 「(↑ 続き)」「(↓ 続き)」の字を押したら、そのページへ送る（両方あるときは押した所に近いほう）
  const line = rowText(y), up = line.indexOf('↑'), down = line.indexOf('↓');
  if (up >= 0 || down >= 0) {
    const col = Math.floor(e.offsetX / cw);
    pageList(down < 0 || up >= 0 && Math.abs(col - up) < Math.abs(col - down) ? -1 : 1);
    return;
  }
  let m = line.match(/^\s*(\S)\)/), r = Math.floor(e.offsetY / ch), n = 1;
  // 英語＋日本語の一覧では、品の訳が次の行にある。訳の行を押したら上の品を選ぶ
  if (!m && line.trim() && r > 0 && (m = rowText(rowMap[r - 1]).match(/^\s*(\S)\)/))) { r--; n = 2; }
  if (!m || !valid.includes(m[1]) || !waiting) return;
  // 押した行を一瞬光らせてから答える（どれを選んだか目で分かるように）
  ctx.fillStyle = 'rgba(240,198,82,0.28)'; ctx.fillRect(0, r * ch, cols * cw, ch * n);
  waiting = false;
  setTimeout(() => send(m[1]), 110);
});
// 3D の画面を左右にスワイプして向きを変える（90 度）。景色を指でつかんで回す向き: 左へ払うと右を向く。
// 地図（#cv）の上から始めたときは地図のタップなので回さない
let swipe = null;
box.addEventListener('pointerdown', e => {
  swipe = mode === 'map' && !e.target.closest('#cv') ? { x: e.clientX, y: e.clientY } : null;
});
box.addEventListener('pointerup', e => {
  if (!swipe) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y; swipe = null;
  if (Math.abs(dx) < 30 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  if (hint === 'command' || hint === 'direction') turnView(dx < 0 ? 2 : -2);
});
box.addEventListener('pointercancel', () => { swipe = null; });
// 「次へ」待ちの間は、画面のどこをタップしても次へ進む（十字キーや行動ボタンの上でも）。
// 読み飛ばしを防ぐため、待ちになってから 0.3 秒以内に指を置いたタップは数えない
// （歩くつもりの連打や、長押しで歩いていて離した指では進まない）。上の設定ボタンは除く
let moreSince = 0, downAt = 0;
const advancing = () => hint === 'more' || hint === 'any';
document.addEventListener('pointerdown', () => { downAt = performance.now(); }, true);
document.addEventListener('pointerup', e => {
  if (!advancing() || e.target.closest('.bar, #ver')) return;
  if (downAt - moreSince < 300) return;
  answer(32);
}, true);
cv.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('touchstart', e => {   // preventTouch: 入力欄と画面（スクロールする）以外
  if (!e.target.closest('#txt, #screenBox, #manualBody')) e.preventDefault();
}, { passive: false });

// パソコンのキーボードでも遊べるように
addEventListener('keydown', e => {
  if (document.activeElement && document.activeElement.id === 'txt') return;
  if (!$('manual').hidden) { if (e.key === 'Escape') $('manual').hidden = true; return; }   // 説明書を開いている間はゲームに送らない
  const named = { Enter: 13, Escape: 27, Backspace: 8, Tab: 9, ArrowUp: KEY.UP, ArrowDown: KEY.DOWN, ArrowLeft: KEY.LEFT, ArrowRight: KEY.RIGHT, PageUp: KEY.PPAGE, PageDown: KEY.NPAGE };
  if ((hint === 'command' || hint === 'direction') && e.key.startsWith('Arrow')) {   // 矢印: ←→ で向きを変え、↑↓ で前後へ
    e.preventDefault();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turnView(e.key === 'ArrowLeft' ? -1 : 1);
    else if (hint === 'command') send(r3d.keyFor(e.key === 'ArrowUp' ? 0 : 4));
    else answer(r3d.keyFor(e.key === 'ArrowUp' ? 0 : 4));
    return;
  }
  let code = named[e.key];
  if (code === undefined && e.ctrlKey && e.key.length === 1) code = e.key.toUpperCase().charCodeAt(0) - 64;
  else if (code === undefined && e.key.length === 1 && !e.metaKey) code = e.key;
  if (code === undefined) return;
  e.preventDefault(); send(code);
});

function setView(v) {
  view = v; saveView();
  $('vFollow').setAttribute('aria-pressed', v === 'follow'); $('vFull').setAttribute('aria-pressed', v === 'full');
  render();
}
tap($('vFollow'), () => setView('follow'));
tap($('vFull'), () => setView('full'));
[...$('zoomSeg').children].forEach(b => tap(b, () => {
  viewCols = +b.dataset.cols; saveView();
  [...$('zoomSeg').children].forEach(o => o.setAttribute('aria-pressed', o === b));
  render();
}));
[...$('zoomSeg').children].forEach(o => o.setAttribute('aria-pressed', +o.dataset.cols === viewCols));
setView(view);
const verText = () => 'v' + VERSION + (GC_OFF ? ' · off' : '');
$('ver').textContent = verText();

// 落ちた跡を残す。iPhone の Safari はタブが落ちると黙って読み込み直すので、画面を見ている間に止まったら、次に開いたとき前回の様子を上に出す
const ALIVE = 'rogue3d-alive';
const lastRun = (() => { try { const o = JSON.parse(localStorage.getItem(ALIVE) || 'null'); return o && !o.clean ? o : null; } catch { return null; } })();
const alive = { v: VERSION, t0: Date.now(), beat: Date.now(), err: '', clean: false, last: [] };   // last: 止まる直前の出来事（演出の種類など）
const saveAlive = () => { try { localStorage.setItem(ALIVE, JSON.stringify(alive)); } catch {} };
saveAlive();
setInterval(() => { alive.beat = Date.now(); saveAlive(); }, 5000);
addEventListener('pagehide', () => { alive.clean = true; saveAlive(); });
document.addEventListener('visibilitychange', () => { alive.clean = document.hidden; alive.beat = Date.now(); saveAlive(); });   // 裏に回っている間に閉じられたのは落ちたのではない
addEventListener('error', e => { alive.err = String(e.message).slice(0, 120); saveAlive(); });
addEventListener('unhandledrejection', e => { alive.err = String(e.reason).slice(0, 120); saveAlive(); });
if (lastRun) {
  const min = Math.round((lastRun.beat - lastRun.t0) / 60000), el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:99;padding:8px 10px;background:#2a1c14;color:#f0d0b0;border:1px solid #6a4a30;border-radius:6px;font:13px/1.5 sans-serif';
  el.textContent = (lang === 'ja' ? `前回は画面が途中で止まりました（v${lastRun.v}・開いてから約${min}分）` : `The page stopped last time (v${lastRun.v}, about ${min} min after opening)`) + (lastRun.err ? '\n' + lastRun.err : '') + (lastRun.last && lastRun.last.length ? '\n' + (lang === 'ja' ? '直前: ' : 'Last: ') + lastRun.last.join(' ') : '') + (lastRun.mem ? `\nPython: ${lastRun.mem0}MB → ${lastRun.mem}MB` : '');
  el.style.whiteSpace = 'pre-wrap';
  document.body.appendChild(el);
  tap(el, () => el.remove());
  setTimeout(() => el.remove(), 20000);
}

// 新しい版が出ていたら版番号の所に知らせる（iPhone はページを開いたまま保つので、自分では読み込み直さない）。
// 遊んでいる途中で勝手に読み込み直すと保存していない冒険が消えるので、押されたときだけ読み込み直す
async function checkUpdate() {
  try {
    const src = await (await fetch('app.js', { cache: 'no-store' })).text();
    const m = src.match(/const VERSION = '([^']+)'/);
    if (!m || m[1] === VERSION) return;
    const v = $('ver');
    v.textContent = lang === 'ja' ? '新しい版があります ↻' : 'Update available ↻';
    v.classList.add('update');
  } catch {}
}
let verTaps = [];   // 版番号を 3 秒以内に 5 回タップで「数えない」を切り替える（上の GC_OFF）
tap($('ver'), () => {
  if ($('ver').classList.contains('update')) { location.reload(); return; }
  const now = Date.now(); verTaps = verTaps.filter(x => now - x < 3000); verTaps.push(now);
  if (verTaps.length < 5) return;
  verTaps = []; GC_OFF = !GC_OFF;
  try { GC_OFF ? localStorage.setItem(GC_SKIP, '1') : localStorage.removeItem(GC_SKIP); } catch (e) {}
  $('ver').textContent = verText();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
setInterval(checkUpdate, 10 * 60 * 1000);
tap($('moreClose'), () => { $('more').hidden = true; });

// ---------------------------------------------------------------------------
// 説明書（exe 版と同じ manual.txt を読み込んで、スマホの幅で読めるように組む）
// ---------------------------------------------------------------------------
let manualLoaded = '';   // 読み込んだ説明書の言語（英語のときは manual_en.txt。2026-11-23）
async function openManual() {
  $('manual').hidden = false;
  $('manualClose').textContent = t().close;
  $('manual').querySelector('header span').textContent = lang === 'ja' ? '説明書' : 'Manual';
  $('manualTop').textContent = lang === 'ja' ? '↑ 目次へ' : '↑ Contents';
  if (manualLoaded === lang) return;
  const body = $('manualBody');
  body.textContent = t().loading;
  try {
    const r = await fetch(lang === 'en' ? '../manual_en.txt' : '../manual.txt', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    buildManual(body, await r.text());
    manualLoaded = lang;
  } catch (e) { body.textContent = String(e); }
}
// 見た目の桁数（全角 = 2）
const textCols = s => [...s].reduce((n, c) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(c) ? 2 : 1), 0);
function buildManual(body, text) {
  body.textContent = '';
  const add = (tag, cls, s) => { const el = document.createElement(tag); if (cls) el.className = cls; if (s != null) el.textContent = s; body.append(el); return el; };
  const lines = text.replace(/\r/g, '').split('\n');
  const isRule = l => /^\s*[=─-]{8,}\s*$/.test(l);
  const isBox = l => /^\s*[┌│└]/.test(l);
  // 4 列以上ある行か、深く字下げした続きの行（表の右端の列）
  const isTable = l => (l.trim().match(/\S {2,}(?=\S)/g) || []).length >= 3 || (l.trim() && l.match(/^ */)[0].length >= 30);
  const join = /^\s*ROGUE\s+–\s+Player's Manual/m.test(text);   // 英語版（manual_en.txt）だけ。日本語は行の切れ目に意味があるので触らない
  let last = null;   // 直前の地の文の行 { el, cont: 続きの行の字下げ }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    // ===== で挟まれた 1〜3 行は見出し
    if (/^=+$/.test(l.trim())) {
      let j = i + 1;
      while (j < lines.length && j - i <= 4 && !/^=+$/.test(lines[j].trim())) j++;
      if (j < lines.length && j - i <= 4 && j > i + 1) {
        add('h2', '', lines.slice(i + 1, j).map(s => s.trim()).filter(Boolean).join('\n'));
        last = null;
        i = j;
      }
      continue;
    }
    // 段落の頭で、図や列の多い表（モンスター図鑑など）なら段落ごと崩さずに出し、横にスクロールして見る。
    // 狭い幅で折り返すと、右の列が数文字ずつの縦読みになるため
    const prev = i ? lines[i - 1].trim() : '';
    if (l.trim() && (!prev || /^=+$/.test(prev))) {
      let j = i;
      while (j < lines.length && lines[j].trim() && !/^=+$/.test(lines[j].trim())) j++;
      const para = lines.slice(i, j);
      if (para.some(s => isBox(s) || isTable(s))) {
        const n = Math.min(...para.map(s => s.match(/^ */)[0].length));
        add('pre', 'wide', para.map(s => s.slice(n)).join('\n'));
        last = null;
        i = j - 1;
        continue;
      }
    }
    if (isRule(l)) { add('hr'); last = null; continue; }
    if (!l.trim()) { add('div', 'gap'); last = null; continue; }
    const ind = l.match(/^ */)[0].length;
    // 折り返した行の字下げ（半角 2 文字 = 1em）。「名前    説明」の表の行は、説明の列に揃えて折り返す
    const m = l.slice(ind).match(/^(\S.*?\S|\S) {2,}(?=\S)/);
    const hang = m && textCols(m[0]) <= 40 ? textCols(m[0]) : 0;
    if (join && last && ind === last.cont && !hang && !/^([-*•]\s|\d+\.\s|\[)/.test(l.slice(ind))) {
      last.el.textContent += ' ' + l.slice(ind);
      continue;
    }
    const d = add('div', 'ln', l.slice(ind));
    const bullet = l.slice(ind).match(/^([-*•]|\d+\.)\s+/);
    last = { el: d, cont: hang ? ind + hang : bullet ? ind + bullet[0].length : ind };
    // 深い字下げは画面の半分までに抑える（はみ出すとスクロールのたびに左右にぶれる）
    const pad = `min(${(ind + hang) / 2}em, 45vw)`;
    d.style.paddingLeft = pad;
    if (hang) d.style.textIndent = `max(${-hang / 2}em, calc(${ind / 2}em - ${pad}))`;
  }
  // 目次の「1. はじめに」などをタップすると、その章の見出しへ飛ぶ
  const heads = [...body.querySelectorAll('h2')];
  for (const d of body.querySelectorAll('.ln')) {
    if (heads[1] && !(d.compareDocumentPosition(heads[1]) & Node.DOCUMENT_POSITION_FOLLOWING)) break;   // 目次は最初の章より前だけ
    const m = d.textContent.match(/^(\d+)\.\s/);
    const h = m && heads.find(h => h.textContent.startsWith(m[1] + '.'));
    if (!h) continue;
    d.classList.add('toc');
    d.addEventListener('click', () => body.scrollTo({ top: h.offsetTop - body.offsetTop - 8, behavior: 'smooth' }));
  }
}
$('manualBody').addEventListener('scroll', e => { $('manualTop').hidden = e.target.scrollTop < 400; }, { passive: true });
tap($('manualTop'), () => $('manualBody').scrollTo({ top: 0, behavior: 'smooth' }));
tap($('manualClose'), () => { $('manual').hidden = true; });
addEventListener('resize', () => { $('status').dataset.text = ''; $('msg').dataset.text = ' '; requestDraw(); });   // 幅が変わったら詰め直す

// ---------------------------------------------------------------------------
// 起動
// ---------------------------------------------------------------------------
// ゲーム本体のソース（この世界を作っているコード）。読み込み画面・階の生成・死んだときの表示で、端末の出力のように見せる
const SOURCE_FILES = ['main.py', 'game.py', 'dungeon.py', 'monsters.py', 'player.py', 'items.py', 'combat.py', 'ui.py', 'term.py'];
const sources = {};   // ファイル名 → 行の配列
(async () => {
  for (const f of SOURCE_FILES) {
    try { sources[f] = (await (await fetch('../' + f)).text()).split('\n'); } catch { /* 読めなくてもゲームは続ける */ }
  }
})();
// 演出に出すのは英数字だけ（ユーザー指定）。日本語のコメントは削り、それでも日本語が残る行（説明文など）は null で飛ばす
function asciiLine(l) {
  if (!/[^\x00-\x7f]/.test(l)) return l;
  const cm = l.indexOf('#');
  if (cm >= 0 && !/[^\x00-\x7f]/.test(l.slice(0, cm)) && /\w/.test(l.slice(0, cm))) return l.slice(0, cm).replace(/\s+$/, '');   // 削って記号だけ残る行も飛ばす
  return null;
}
const CODE_KW = /\b(def|class|return|if|elif|else|for|while|in|not|and|or|import|from|self|None|True|False|try|except|with|lambda|yield|break|continue|pass)\b/g;
const CODE_FONT = 'ui-monospace, Menlo, Consolas, monospace';

// コードの 1 行を色分けして描く（命令の言葉は琥珀、コメントは灰色、ほかは白）。a は濃さ
function paintCode(ctx, line, x, y, a) {
  const t = line.replace(/\t/g, '    ');
  const cm = t.indexOf('#'), body = cm >= 0 && !/['"]/.test(t.slice(0, cm)) ? t.slice(0, cm) : t;
  ctx.fillStyle = `rgba(200,204,209,${a})`; ctx.fillText(body, x, y);
  ctx.fillStyle = `rgba(240,198,82,${a})`;
  for (const m of body.matchAll(CODE_KW)) ctx.fillText(m[0], x + ctx.measureText(body.slice(0, m.index)).width, y);
  if (body !== t) { ctx.fillStyle = `rgba(125,134,144,${a * 0.8})`; ctx.fillText(t.slice(cm), x + ctx.measureText(body).width, y); }
}

// 読み込みの間、立体の敵が字で打ち出されながら動く（2026-12-29 ユーザー発案。前はソースコードを流していた。
// 知らない人には故障や怪しい画面に見えかねないため）。動きは前もって記録した字のコマ（cover/<字><場面>.json）を再生するだけ。
// 3D を描くと、起動中のスマホで Python の読み込みと取り合いになるので計算しない。コマは Desktop/rogue-snake/cap78.mjs で作る。
// 場面は 0 = 奥から駆け寄って襲う、1 = 目の前で襲う（ドラゴンは炎）、2 = 斬られて崩れる。読み込みは速いと 3 秒ほどなので、
// 打ち終わりを待たずに動かす。敵は 26 種を一巡するまで同じものを出さない（いつもドラゴンだと単調だった）
const PAL_CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+,-./:;<=>?@[]^_{|}';   // cover.json の色の字（cap.mjs の CH と同じ）
const coverMon = (() => {
  const cv = $('coverMon'), ctx = cv.getContext('2d'), TYPE = 700, GONE = 260, KEY = 'rogue3d-cover';   // 打ち出す間・消す間
  let cur = null, next = null, t0 = 0, raf = 0, bar = 0, goal = 0, barAt = 0;
  function pick() {   // 混ぜた 26 種の列から 1 つ取り、残りを覚えておく（次に開いたときは続きから）
    let bag = ''; try { bag = (localStorage.getItem(KEY) || '').replace(/[^A-Z]/g, ''); } catch { /* 覚えられなくても進む */ }
    if (!bag) bag = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c => [Math.random(), c]).sort((a, b) => a[0] - b[0]).map(q => q[1]).join('');
    try { localStorage.setItem(KEY, bag.slice(1)); } catch { /* 同上 */ }
    return bag[0];
  }
  async function load() {
    try {
      const clip = Math.random() < 0.5 ? 0 : Math.random() < 0.6 ? 1 : 2, m = await (await fetch(`cover/${pick()}${clip}.json?v=${VERSION}`)).json();
      let prev = null; const n = m.w * m.h;   // コマを升の並びにほどく（~ は前のコマと同じ、数字は続く数）
      m.f = m.f.map(([s, ...e]) => {
        const a = new Array(n); let i = 0;
        for (const [, k, c] of s.matchAll(/(\d*)([^\d])/g)) for (let q = +k || 1; q--; i++) a[i] = c === '~' ? prev[i] : c;
        prev = a; return { a, e };
      });
      m.col = {}; m.pal.forEach((p, i) => { m.col[PAL_CH[i]] = [`rgb(${[1, 3, 5].map(q => Math.min(255, Math.round(parseInt(p.slice(q, q + 2), 16) * 1.4)))})`, p[0] === '2' ? '*' : p[0] === '1' ? m.ch.toLowerCase() : m.ch]; });
      return m;
    } catch (e) { console.warn(e); return null; }   // 読めなくても題字と棒だけで進む
  }
  function step(now) {
    raf = requestAnimationFrame(step);
    if (now - barAt > 100) {   // 進み具合: 届いた分まで進め、次の節目までは少しずつ近づける
      barAt = now; bar += (goal - bar) * 0.035;
      const n = Math.round(bar * 20); $('coverBar').textContent = '[' + '#'.repeat(n) + '-'.repeat(20 - n) + ']';
    }
    if (!cur) { if (!next) return; cur = next; next = null; t0 = now; load().then(m => { next = m; }); }
    const play = cur.f.length / cur.fps * 1000, t = now - t0;
    if (t > play + GONE) { if (next) cur = null; return; }
    draw(cur, t, play);
  }
  function draw(m, t, play) {
    const dpr = Math.min(devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const ch = Math.min((h - 26) / m.h, w / m.w * 2), cw = ch / 2, x0 = (w - m.w * cw) / 2, y0 = h - 26 - m.h * ch;
    const i = Math.max(0, Math.min(m.f.length - 1, Math.floor(t / 1000 * m.fps))), { a, e } = m.f[i];
    const k = Math.min(1, t / TYPE), g = Math.max(0, (t - play) / GONE);   // k: 打ち出し、g: 消していく
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${ch * 0.98}px ${CODE_FONT}`;
    const pen = [];
    for (let y = 0; y < m.h; y++) {
      const j = (y * 0.618 + (y * y % 7) * 0.31) % 1;   // 行ごとに、打ち始めと速さをばらつかせる
      const x1 = Math.floor(Math.max(0, Math.min(1, (k - y / m.h * 0.5 - j * 0.14) / (0.22 + (1 - j) * 0.12))) * m.w), from = Math.floor(Math.max(0, Math.min(1, g * 1.5 - j * 0.5)) * m.w);
      for (let x = from; x < x1; x++) { const c = a[y * m.w + x]; if (c === ' ') continue; const q = m.col[c]; ctx.fillStyle = q[0]; ctx.fillText(q[1], x0 + (x + 0.5) * cw, y0 + (y + 0.54) * ch); }
      if (x1 > 0 && x1 < m.w) pen.push([x1, y]);
      if (g > 0 && from < m.w) pen.push([from, y]);
    }
    if (k > 0.6 && !g) { ctx.font = `700 ${ch * 2.4}px ${CODE_FONT}`; ctx.fillStyle = '#ffe08a'; for (let q = 0; q < e.length; q += 3) ctx.fillText(e[q + 2], x0 + (e[q] + 0.5) * cw, y0 + (e[q + 1] + 0.7) * ch); }
    ctx.fillStyle = 'rgba(240,198,82,.8)'; for (const [x, y] of pen) ctx.fillRect(x0 + x * cw, y0 + y * ch, cw, ch);
    ctx.font = `700 13px ${CODE_FONT}`; ctx.fillStyle = '#c8ccd1';   // 名前も打つ
    const s = `${m.ch}  ${m.name[lang === 'ja' ? 0 : 1]}`; ctx.fillText(g ? '' : s.slice(0, Math.floor(Math.max(0, t - 150) / 35)), w / 2, h - 10);
  }
  return {
    start() { if (!raf) { load().then(m => { next = m; }); cv.hidden = $('coverBar').hidden = false; raf = requestAnimationFrame(step); } },
    progress(v) { goal = Math.max(goal, v); },
    stop() { cancelAnimationFrame(raf); raf = 0; cv.hidden = $('coverBar').hidden = true; cv.width = cv.height = 0; cur = next = null; },   // 大きなキャンバスは手放す（iPhone はメモリが厳しい）
  };
})();

// 画面の上に重ねる端末の出力（新しい階を作るとき・死んだとき）。
// 行は { t: 文字, at: 出る時刻 ms, kind: 'cmd' | 'code' | 'out' | 'ok' | 'err', type: 1 なら一字ずつ打つ }。
// ms たったら薄れて消え、下のゲーム画面が現れる
const termFx = (() => {
  const cv = $('termFx'), ctx = cv.getContext('2d');
  let lines = [], t0 = 0, until = 0, raf = 0, fading = 0;
  const COL = { cmd: '240,198,82', out: '200,204,209', dim: '130,136,143', ok: '127,209,122', err: '255,106,92' };
  let done = null;   // 終わったら、薄れさせずにすぐ次（景色の打ち出し）へ渡す
  function show(list, ms, then = null) {
    done = then;
    const r = box.getBoundingClientRect();
    Object.assign(cv.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', transition: 'none', opacity: 1 });
    cv.hidden = false; clearTimeout(fading);
    lines = list; t0 = performance.now(); until = t0 + ms;
    if (!raf) raf = requestAnimationFrame(step);
  }
  function step(now) {
    draw(now - t0, now);
    if (now < until) { raf = requestAnimationFrame(step); return; }
    raf = 0;
    if (done) { const f = done; done = null; f(); cv.hidden = true; cv.width = cv.height = 0; return; }
    cv.style.transition = 'opacity .35s'; cv.style.opacity = 0;
    fading = setTimeout(() => { cv.hidden = true; cv.width = cv.height = 0; }, 400);
  }
  function draw(el, now) {
    const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0b0d0f'; ctx.fillRect(0, 0, w, h);
    const size = w < 360 ? 10 : 11, lh = Math.round(size * 1.35), x0 = 8;
    ctx.font = `${size}px ${CODE_FONT}`; ctx.textBaseline = 'top';
    const vis = lines.filter(l => l.at <= el);
    const rows = Math.floor((h - 8) / lh), from = Math.max(0, vis.length - rows);
    let cx = x0, cy = 4;
    for (let i = from; i < vis.length; i++) {
      const l = vis[i], y = 4 + (i - from) * lh;
      const t = l.type ? l.t.slice(0, Math.floor((el - l.at) / 18)) : l.t;   // 一字ずつ打つ行は 1 字 18ms
      if (l.kind === 'code') paintCode(ctx, t, x0, y, 0.55);
      else { ctx.fillStyle = `rgba(${COL[l.kind] || COL.out},0.95)`; ctx.fillText(t, x0, y); }
      cx = x0 + ctx.measureText(t).width; cy = y;
    }
    if (Math.floor(now / 400) % 2 === 0) { ctx.fillStyle = 'rgba(240,198,82,0.9)'; ctx.fillRect(cx + 1, cy, size * 0.6, size * 1.1); }   // カーソル
  }

  // ソースの中で needle を含む行を探し、Python のエラー表示の 1 段（File "…", line N, in 関数）にする
  function frame(file, needle, after) {
    const src = sources[file]; if (!src) return [];
    const start = after ? Math.max(0, src.findIndex(l => l.includes(after))) : 0;
    const i = src.findIndex((l, k) => k >= start && l.includes(needle)); if (i < 0) return [];
    const ind = src[i].search(/\S/);
    let fn = '<module>';
    for (let k = i - 1; k >= 0; k--) {
      const m = src[k].match(/^(\s*)def (\w+)/);
      if (m && m[1].length < ind) { fn = m[2]; break; }
    }
    return [`  File "${file}", line ${i + 1}, in ${fn}`, '    ' + (asciiLine(src[i]) || '').trim()];
  }

  return {
    // 新しい階: 命令を 1 行打ってから、着いた所の景色を字で打ち出す（r3d.typeIn）
    level(d, ms) {
      // 新しく始めた最初の階: 5.4 の起動の挨拶を先に一字ずつ打つ（英語＋日本語なら最後の行は灰色の日本語）
      const list = [];
      let at = 0;
      const hello = d.hello || [];
      hello.forEach((t, i) => {
        const ja = d.hello_ja && i === hello.length - 1;
        list.push({ t, at, kind: ja ? 'dim' : 'out', type: ja ? 0 : 1 });
        at += ja ? 0 : t.length * 18 + 60;
      });
      if (hello.length) { list.push({ t: '', at, kind: 'out' }); at += 420; }
      list.push({ t: `>>> dungeon.new_level(${d.depth})`, at, kind: 'cmd', type: 1 });
      at = Math.min(ms - 900, at + 24 * 18 + 40);
      show(list, at, () => r3d.typeIn(ms - at));
    },
    // 死んだとき: その死に方に至った呼び出しを Python のエラー表示のように出す
    died(d, ms) {
      const cause = String(d.cause || 'unknown cause');
      let frames;
      if (cause === 'quit') frames = [frame('game.py', 'if ui.confirm_quit():')];
      else if (cause.startsWith('starved')) frames = [frame('game.py', 'msgs = self.player.tick()'), frame('player.py', 'self.hp = 0')];
      else if (cause.startsWith('killed by')) frames = [
        frame('game.py', 'if _run_monsters():', 'def _end_turn'), frame('game.py', 'msgs = m.do_turn('),
        frame('monsters.py', 'monster_attacks_player('), frame('combat.py', 'player.take_damage(', 'def monster_attacks_player'),
        frame('player.py', 'self.hp = max(0, self.hp - amount)'),
      ];
      else frames = [frame('game.py', 'self._end_turn(ui)')];
      const list = [{ t: 'Traceback (most recent call last):', at: 0, kind: 'out' }];
      let at = 260;
      for (const f of frames) for (const [j, t] of f.entries()) { list.push({ t, at, kind: j ? 'code' : 'out' }); at += j ? 200 : 70; }
      const err = cause === 'quit' ? 'SystemExit: quit' : `PlayerDied: ${cause} (floor ${d.floor})`;
      list.push({ t: err, at: at + 150, kind: 'err', type: 1 });
      show(list, ms);
    },
  };
})();
// 読み込み画面のロゴ（タイトル画面と同じ ROGUE と、その右下に水色の 3D）。罫線やブロックの字はフォントで幅が変わるので升目に縮めて描く
function drawCoverLogo() {
  const ROGUE = [
    '██████╗  ██████╗  ██████╗ ██╗   ██╗███████╗',
    '██╔══██╗██╔═══██╗██╔════╝ ██║   ██║██╔════╝',
    '██████╔╝██║   ██║██║  ███╗██║   ██║█████╗  ',
    '██╔══██╗██║   ██║██║   ██║██║   ██║██╔══╝  ',
    '██║  ██║╚██████╔╝╚██████╔╝╚██████╔╝███████╗',
    '╚═╝  ╚═╝ ╚═════╝  ╚═════╝  ╚═════╝ ╚══════╝',
  ];
  const D3 = ['██████╗ ██████╗ ', '╚════██╗██╔══██╗', ' █████╔╝██║  ██║', ' ╚═══██╗██║  ██║', '██████╔╝██████╔╝', '╚═════╝ ╚═════╝ '];
  const cols = 44, rows = 12, cv = $('coverLogo'), dpr = devicePixelRatio || 1;
  const cw = 3.4, ch = cw * 2;   // 横幅は以前の題字（ROGUE の文字）と同じくらい
  cv.style.width = cols * cw + 'px'; cv.style.height = rows * ch + 'px';
  cv.width = Math.round(cols * cw * dpr); cv.height = Math.round(rows * ch * dpr);
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = `bold ${ch * 0.95}px ui-monospace, Menlo, Consolas, monospace`; ctx.textBaseline = 'middle';
  const put = (lines, y0, x0, color) => {
    ctx.fillStyle = color;
    lines.forEach((line, y) => [...line].forEach((c, x) => {
      if (c === ' ') return;
      const px = (x0 + x) * cw, py = (y0 + y) * ch;
      if (c === '█') ctx.fillRect(px, py + ch * 0.06, cw + 0.3, ch * 0.88);
      else ctx.fillText(c, px, py + ch / 2, cw);
    }));
  };
  put(ROGUE, 0, 0, PALETTE[3]);
  put(D3, 6, 28, PALETTE[6]);
}
drawCoverLogo();
addEventListener('resize', drawCoverLogo);
let coverFn = null;
tap($('coverBtn'), () => coverFn && coverFn());
function cover(text, btnLabel, fn) {
  $('cover').hidden = false; $('coverText').textContent = text;
  const b = $('coverBtn'); b.hidden = !btnLabel;
  if (btnLabel) { b.textContent = btnLabel; coverFn = fn; }
}

// アプリの中のブラウザ（X・スレッズ・LINE など）は Service Worker が無く、crossOriginIsolated にならない。以前はそのため遊べなかった（2026-11-24 X の iPhone アプリで判明）。
// 2026-11-24 から SharedArrayBuffer を使わないので、そのまま遊べる（noServiceWorker は数える・読み込み直しを待たない判断に使う）。
function noServiceWorker() { return !window.crossOriginIsolated && !('serviceWorker' in navigator); }

function start() {
  const files = loadFiles();
  readLang(files);
  if (!files['rogue.sav']) { localStorage.removeItem(GC_DEEP); localStorage.removeItem(GC_FIRST); }   // 新しいゲーム: 着いた階を数え直す（遊びの記録）
  if (!files['rogue.sav']) r3d.forgetRock();
  if (!files['rogue.cfg']) {   // 初回は端末の言語で始める（名前入力画面の Tab で切り替えられる）
    const cfg = new TextEncoder().encode(JSON.stringify({ lang }));
    saveFile('rogue.cfg', cfg); files['rogue.cfg'] = loadFiles()['rogue.cfg'];
  }
  cover(t().loading); coverMon.start();
  // ふつうのブラウザでは coi-serviceworker が初回に一度読み込み直す（同じサイトのファイルを毎回取り直させるため）。その間は始めない。
  // Service Worker の無いアプリの中のブラウザ（X・スレッズなど）では、そのまま始める（2026-11-24 から SharedArrayBuffer なしで動く）
  if (!ITCH && !window.crossOriginIsolated && !noServiceWorker() && !sessionStorage.getItem('coiTried')) {
    sessionStorage.setItem('coiTried', '1');
    setTimeout(() => location.reload(), 6000);   // 読み込み直されなかったら、自分で一度だけ読み込み直す
    return;
  }
  const worker = new Worker('worker.js', { type: 'module' });
  keys = worker; queued = 0;
  const bin = {}; for (const [k, v] of Object.entries(files)) bin[k] = decode(v);
  worker.postMessage({ type: 'start', files: bin });
  worker.onmessage = e => {
    const d = e.data;
    if (d.type === 'took') { queued = Math.max(0, queued - (d.n || 1)); return; }
    if (d.type === 'progress') { if (d.v) coverMon.progress(d.v); if (d.text) cover(d.text === 'python' ? t().loadPy : t().loadGame); }
    else if (d.type === 'draw') { for (const [y, chars, styles] of JSON.parse(d.rows)) putRow(y, chars, styles); requestDraw(); }
    else if (d.type === 'wait') {
      if (pageEnd) { const dir = pageEnd; pageEnd = 0; requestAnimationFrame(() => requestAnimationFrame(() => { box.scrollTop = dir > 0 ? box.scrollHeight : 0; updateMoreHints(); })); }
      if (!$('cover').hidden) gcTitle();
      $('cover').hidden = true; coverMon.stop();
      const changed = hint !== d.kind || valid !== d.valid;
      if (d.kind === 'more' || d.kind === 'any') moreSince = performance.now();   // メッセージが続くときも 1 つごとに数え直す
      try { gcLook(); } catch (e) { console.warn(e); }   // 数えられなくてもゲームは止めない
      hint = d.kind; valid = d.valid; waiting = true;
      if (changed) { debug(`wait ${d.kind}`); updateControls(); }
      requestDraw();
    }
    else if (d.type === 'file') saveFile(d.name, d.data);
    else if (d.type === 'mem') { alive.mem = Math.round(d.wasm / 1048576); if (!alive.mem0) alive.mem0 = alive.mem; }
    else if (d.type === 'missile') { alive.last.push('missile'); if (alive.last.length > 8) alive.last.shift(); r3d.missile(d.data); try { snd.missile(d.data); } catch (e) { console.warn(e); } }
    if (d.type === 'effect') gcPlay(d.data);   // 遊びの記録（何階まで行ったか）
    if (d.type === 'effect' && d.data.type === 'msgja') {   // 英語＋日本語: メッセージの日本語訳
      if (jaMap.size > 300) jaMap.clear();
      jaMap.set(d.data.en.trim(), d.data.ja); requestDraw();
    }
    else if (d.type === 'effect') {
      alive.last.push(d.data.type); if (alive.last.length > 8) alive.last.shift();
      try { snd.effect(d.data); } catch (e) { console.warn(e); }   // 音は鳴らなくてもゲームは止めない
      if (d.data.type === 'newlevel') termFx.level(d.data, d.data.dur);
      else if (d.data.type === 'died') termFx.died(d.data, d.data.dur);
      else r3d.effect(d.data);
    }
    else if (d.type === 'flash') { const f = $('flash'); f.style.opacity = .35; setTimeout(() => { f.style.opacity = 0; }, 90); }
    else if (d.type === 'exit') {
      snd.stop();   // 保存して終了した後の画面では音を鳴らさない
      coverMon.stop();
      const saved = 'rogue.sav' in loadFiles();
      cover(saved ? t().saved : t().over, saved ? t().resume : t().again, () => location.reload());
    }
    else if (d.type === 'error') { coverMon.stop(); snd.stop(); console.error(d.text); cover(t().crash + '\n' + d.text.split('\n').slice(-3).join('\n'), t().reload, () => location.reload()); }
  };
}
// 遊びの記録（GoatCounter のイベント。2026-11-23 ユーザー指定「何階まで行ったかも記録したい」）
//   3d/floor/NN … その回のゲームで初めて NN 階に着いた（1 階＝遊び始めた。並べると何階で止まる人が多いか分かる）
//   3d/died/NN  … NN 階で死んだ　　3d/quit/NN … NN 階でやめた　　3d/won … 魔除けを持って地上に戻った
//   3d/cause/<死因> … 死因（kestrel・starved・arrow など。2026-11-23 ユーザー指定）
//   3d/score/<幅> … 終わったときのスコアの幅。正確な値は題名に入れる（Export の CSV で 1 件ずつ見られる。2026-11-23 ユーザー指定）
// 名前・持ち物・メッセージは送らない。公開先でだけ送る
const GC_FIRST = 'gcFirst3d';   // その回のゲームで数え終えた「初めて」
const GC_DEEP = 'gcDeep3d';   // その回のゲームで着いた一番深い階（2D と 3D は同じ保存場所なので名前を分ける）
function gcEvent(path, title) {
  try {
    if (!gcHost() || GC_OFF) return;
    const q = new URLSearchParams({ p: (ITCH ? 'itch/' : '') + path, t: title, e: 'true', s: screen.width, b: navigator.webdriver ? 153 : 0, rnd: Math.random().toString(36).slice(2) });
    const url = 'https://kensashitsu-rogue.goatcounter.com/count?' + q;
    if (!(navigator.sendBeacon && navigator.sendBeacon(url))) fetch(url, { mode: 'no-cors', keepalive: true }).catch(() => {});
  } catch (e) { console.warn(e); }
}
// 読み込みを待ちきった人の数（2026-12-29）: 3d/title … 題名画面まで来た、3d/resume … セーブの続きから。開いた数・3d/floor/01 と並べると、どこでやめたか分かる
let titled = false;
function gcTitle() { if (titled) return; titled = true; if (loadFiles()['rogue.sav']) gcEvent('3d/resume', '3D: resumed a save'); else gcEvent('3d/title', '3D: reached the title screen'); }
// 1 階でやめる人が何をしていたか（2026-12-29）: その回のゲームで初めて 3d/first/step … 歩いた、/kill … 敵を倒した、/stairs … 1 階の階段が見えた。人数だけ
let firstPos = null;
function gcFirst(what) {
  const done = (localStorage.getItem(GC_FIRST) || '').split(','); if (done.includes(what)) return;
  localStorage.setItem(GC_FIRST, [...done, what].filter(Boolean).join(','));
  gcEvent('3d/first/' + what, '3D: first ' + what);
}
function gcLook() {   // 画面が変わるたびに見る。階が 1 のときだけ
  if (!/(?:階|Level):\s*1(?!\d)/.test(rowText(23))) return;
  const p = findPlayer(); if (!p) return;
  const k = p[0] + ',' + p[1]; if (firstPos && firstPos !== k) gcFirst('step'); firstPos = k;
  for (let y = 1; y < 22; y++) if (rowText(y).includes('%')) { gcFirst('stairs'); break; }
}
function gcPlay(d) {
  if (d.type === 'newlevel') firstPos = null;   // 新しい階に着いた所は「歩いた」に入れない
  if (d.type === 'hit' && d.killed) gcFirst('kill');
  const nn = n => String(n).padStart(2, '0');
  if (d.type === 'newlevel' && d.depth > (+localStorage.getItem(GC_DEEP) || 0)) {
    localStorage.setItem(GC_DEEP, d.depth);
    gcEvent('3d/floor/' + nn(d.depth), '3D: reached floor ' + d.depth);
  } else if (d.type === 'died') {
    const sc = d.score != null ? ', score ' + d.score : '';
    if (d.cause === 'quit') gcEvent('3d/quit/' + nn(d.floor), '3D: quit on floor ' + d.floor + sc);
    else {
      gcEvent('3d/died/' + nn(d.floor), '3D: died on floor ' + d.floor + sc);
      const c = String(d.cause || 'unknown').replace(/^killed by an? /, '').replace(/ to death$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      gcEvent('3d/cause/' + c, '3D: ' + (d.cause || 'unknown cause'));
    }
    gcScore(d.score, '3D: ' + (d.cause === 'quit' ? 'quit' : d.cause || 'died') + ' on floor ' + d.floor);
  } else if (d.type === 'won') {
    gcEvent('3d/won', '3D: won, score ' + d.score);
    gcScore(d.score, '3D: won');
  }
}
// スコアは値がばらばらで並べても読めないので幅でまとめ、正確な値は題名に入れる
function gcScore(score, what) {
  if (score == null) return;
  const edges = [0, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
  let i = edges.length - 1; while (i > 0 && score < edges[i]) i--;
  const lo = edges[i], hi = edges[i + 1];
  const band = hi ? String(lo).padStart(5, '0') + '-' + String(hi - 1).padStart(5, '0') : String(lo).padStart(5, '0') + '-up';
  gcEvent('3d/score/' + band, what + ', score ' + score);
}

// アクセス数（GoatCounter・Cookie なし。集計は https://kensashitsu-rogue.goatcounter.com 。2026-11-23）
// 公開先でだけ、開いたときに 1 回送る。初めて開いたときは coi-serviceworker が読み込み直すので、読み込み直した後（crossOriginIsolated）だけ数える。
// COEP の下では count.js を読めないので、送るだけの sendBeacon にする（答えは受け取らない）
(function countVisit() {
  try {
    if (!gcHost() || GC_OFF) return;
    // 読み込み直すと来た元（Reddit など）が自分のページに変わるので、直す前に覚えておく
    // アプリの中のブラウザは読み込み直しも起きないので、ここで数え、開けなかった印のイベントも送る
    if (ITCH) { /* itch.io: 読み込み直しは無い。来た元は itch.io のページ */ }
    else if (noServiceWorker()) { gcEvent('3d/inapp', 'in-app browser: ' + navigator.userAgent.slice(0, 200)); }
    else if (!window.crossOriginIsolated && !sessionStorage.getItem('coiTried')) { if (sessionStorage.getItem('gcRef') === null) sessionStorage.setItem('gcRef', document.referrer || ''); return; }
    let ref = sessionStorage.getItem('gcRef'); sessionStorage.removeItem('gcRef');
    if (ref === null) ref = document.referrer || '';
    if (ref.split('?')[0] === location.href.split('?')[0]) ref = '';   // 自分のページは来た元にしない
    const q = new URLSearchParams({ p: ITCH ? '/itch/web3d' : location.pathname, t: document.title + (ITCH ? ' (itch.io)' : ''), r: ref,
      // 項目は公式の count.js（gc.zgo.at/count.js）と同じにする。b（ロボットか）が無い・s が横幅だけでないと数えられなかった（2026-11-23）
      s: screen.width, b: navigator.webdriver ? 153 : 0, q: location.search, rnd: Math.random().toString(36).slice(2) });
    const url = 'https://kensashitsu-rogue.goatcounter.com/count?' + q;
    if (!(navigator.sendBeacon && navigator.sendBeacon(url))) fetch(url, { mode: 'no-cors', keepalive: true }).catch(() => {});
  } catch (e) { console.warn(e); }
})();

// WebGL が使えないと r3d.init が投げる。そのままだと「読み込み中」で止まるので、2D 版へ案内する（2026-11-23）
let glOk = true;
try { r3d.init($('v3')); } catch (e) { glOk = false; console.error(e); }
if (glOk) {
  snd.init(r3d.soundScene);
  window.__rogue = { rowText, findPlayer, r3d, grid, termFx, snd };   // 試験用（自動で歩かせて撮る）
  new ResizeObserver(() => { r3d.resize(); }).observe(box);
  start();
} else {
  readLang(loadFiles()); coverMon.stop();
  cover(t().noGL, t().open2d, () => { location.href = '../web/'; });
}
document.fonts && document.fonts.ready.then(requestDraw);

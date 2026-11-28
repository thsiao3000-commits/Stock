// 暖沙主題視覺規則：字型、圓角、按鈕／標題／導覽不含 emoji 與 ①–⑤ 編號
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let pass = 0, fail = 0;
function check(name, cond) { cond ? (pass++, console.log('  ✓', name)) : (fail++, console.log('  ✗ FAIL:', name)); }

const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{26FF}\u{2460}-\u{2473}\u{2B50}\u{FE0F}]/u;
// 靜態 HTML 與 JS 樣板裡的按鈕、標題、summary、導覽連結
const tags = [...html.matchAll(/<(button|h1|h2|summary|title)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(m => m[2]);
const bad = tags.filter(t => EMOJI.test(t));
check('按鈕／標題／summary 不含 emoji 與 ①–⑤' + (bad.length ? '：' + bad[0].slice(0, 40) : ''), tags.length > 40 && bad.length === 0);
const flash = [...html.matchAll(/flashBtn\('[^']+',\s*'([^']+)'/g)].map(m => m[1]);
check('複製按鈕還原文字不含 emoji', flash.length >= 3 && flash.every(t => !EMOJI.test(t)));
check('使用者可見文字不再用 ①–⑤ 指稱區塊', !/[①②③④⑤]/.test(html.replace(/^\s*\/\/.*$/gm, '')));
check('載入兩套 Google Fonts（霞鶩文楷＋Noto Sans TC）', /fonts\.googleapis\.com\/css2\?[^"]*LXGW\+WenKai\+TC[^"]*Noto\+Sans\+TC/.test(html));
check('不再載入或引用 IBM Plex Mono／Noto Serif TC 網路字型', !/IBM[ +]Plex[ +]Mono/.test(html) && !/Noto\+Serif\+TC/.test(html));
check('字型變數都有系統字型後備', /--font-sans:[^;]*sans-serif;/.test(css) && /--font-head:[^;]*LXGW WenKai TC[^;]*serif;/.test(css) && /--font-num:[^;]*sans-serif;/.test(css));
check('標題用文楷、數字儲存格用內文字型＋tabular-nums', /h1, h2 \{ font-family: var\(--font-head\)/.test(css) && /\btd,[^{]*\{ font-family: var\(--font-num\); font-variant-numeric: tabular-nums/.test(css));
check('<canvas> 座標軸字型走 CHART_FONT', (html.match(/ctx\.font = CHART_FONT/g) || []).length === 2 && !/ctx\.font = '/.test(html));
check('section 與明細面板圓角 18px', /section, details\.box \{[^}]*border-radius: 18px/.test(css) && /\.expandPanel \{[^}]*border-radius: 18px/.test(css));
const radii = [...html.matchAll(/border-radius:\s*(\d+)px/g)].map(m => +m[1]);
check('圓角只用規定的級距（0／2／6／9／11／12／18，膠囊形 99px）', radii.length > 30 && radii.every(r => [0, 2, 6, 9, 11, 12, 18, 99].includes(r)));
check('輸入框／按鈕 12px、分段按鈕內層 9px', /input, select, button, textarea \{[^}]*border-radius: 12px/.test(css) && /\.seg button \{[^}]*border-radius: 9px/.test(css));
check('追問標題與引用來源標記保留（已存報告的解析依賴它）', html.includes('## 💬 追問') && html.includes('📎 引用來源'));

console.log(`\nstyle: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

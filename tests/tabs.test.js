// 分頁架構與響應式導覽：結構檢查（既有元素不遺失、各在正確分頁）與 normTab
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let pass = 0, fail = 0;
function check(name, cond) { cond ? (pass++, console.log('  ✓', name)) : (fail++, console.log('  ✗ FAIL:', name)); }

const i = html.indexOf("const TAB_IDS = [");
const j = html.indexOf('let curTab', i);
const { normTab, TAB_IDS } = new Function(html.slice(i, j) + 'return { normTab, TAB_IDS };')();
check('六個分頁：總覽／持倉／AI 分析／觀察清單／績效／設定', JSON.stringify(TAB_IDS) === JSON.stringify(['home', 'holdings', 'ai', 'watch', 'perf', 'settings']));
check('normTab：不認得或空值回總覽', normTab('zzz') === 'home' && normTab(null) === 'home' && normTab('perf') === 'perf');

const body = html.slice(html.indexOf('<body>'), html.indexOf('<script>\n\'use strict\''));
// 依 <div class="tab" data-tab="x"> 切出各分頁內容
const starts = [...body.matchAll(/<div class="tab" data-tab="(\w+)">/g)].map(m => ({ id: m[1], at: m.index }));
check('每個分頁各有一個容器、順序正確', JSON.stringify(starts.map(s => s.id)) === JSON.stringify(TAB_IDS));
const tabHtml = {};
starts.forEach((s, n) => { tabHtml[s.id] = body.slice(s.at, n + 1 < starts.length ? starts[n + 1].at : body.indexOf('</main>')); });
const where = id => Object.keys(tabHtml).filter(t => tabHtml[t].includes(`id="${id}"`));
const expect = {
  home: ['demoBar', 'onboardBox', 'sec1', 'sumCards', 'quoteBtn', 'homeSide', 'cashBox', 'cashSaveBtn', 'cashAiChk'],
  holdings: ['sec2', 'addBox', 'posTable', 'posCards', 'posExpand', 'holdLayout'],
  ai: ['sec3', 'aiTarget', 'chart', 'aiBtn', 'pfBtn', 'aiOutput', 'histSel', 'fuBox', 'aiReportBox'],
  watch: ['sec4', 'wlBody', 'wsOutput', 'kolBox', 'kolOutput'],
  perf: ['sec5', 'perfCards', 'perfChart', 'curveBtn', 'perfSide', 'rebUseCash'],
  settings: ['setupBox', 'apiKey', 'anthropicKey', 'modelSel', 'themeSel', 'exportBtn', 'importBtn', 'costBox', 'costTable', 'helpBox', 'helpQ0'],
};
for (const [tab, ids] of Object.entries(expect)) {
  const bad = ids.filter(id => JSON.stringify(where(id)) !== JSON.stringify([tab]));
  check(`「${tab}」分頁包含：${ids.join('、')}` + (bad.length ? `（不符：${bad.join('、')}）` : ''), bad.length === 0);
}
const ids = [...body.matchAll(/\sid="([\w-]+)"/g)].map(m => m[1]);
const dup = ids.filter((x, n) => ids.indexOf(x) !== n);
check('靜態 HTML 沒有重複的 id' + (dup.length ? '：' + dup.join('、') : ''), dup.length === 0);

const nav = body.match(/<nav id="tabNav"[\s\S]*?<\/nav>/)[0], bar = body.match(/<nav id="tabBar"[\s\S]*?<\/nav>/)[0];
const tabsOf = s => [...s.matchAll(/data-tab="(\w+)"/g)].map(m => m[1]);
check('頂部分頁列六項', JSON.stringify(tabsOf(nav)) === JSON.stringify(TAB_IDS));
check('底部 Tab Bar 五項（設定在頂列按鈕）', JSON.stringify(tabsOf(bar)) === JSON.stringify(TAB_IDS.slice(0, 5)) && /id="settingsBtn" data-tab="settings"/.test(body));
check('舊的頁首大標與錨點導覽已移除', !/id="topNav"/.test(html) && !/<h1>/.test(body) && !/href="#sec\d"/.test(body));
check('設定、AI 花費統計、KOL 雷達不再是摺疊區', /<section id="setupBox">/.test(body) && /<section id="costBox">/.test(body) && /<section id="kolBox">/.test(body));

const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
check('斷點：手機 <600、平板 600–1023、桌面 ≥1024', /@media \(max-width: 599px\)/.test(css) && /@media \(min-width: 600px\) and \(max-width: 1023px\)/.test(css) && /@media \(min-width: 1024px\)/.test(css));
check('桌面雙欄 1.45fr 1fr、gap 20px', /\.cols\.wide \{ grid-template-columns: minmax\(0, 1\.45fr\) minmax\(0, 1fr\); \}/.test(css) && /\.cols \{[^}]*column-gap: 20px/.test(css));
// Tab Bar 改矮（使用者覺得外螢幕的 Tab Bar 下方留白太多）：v2.14.6 56 → 50px、安全區四成；v2.14.7 再降為 44px、兩成
check('Tab Bar 高＝分頁列 44px（觸控最小高度）＋兩成底部安全區', /:root \{ --tab-h: 44px; --tab-safe: calc\(env\(safe-area-inset-bottom\) \* \.2\); \}/.test(css) && /#tabBar \{[^}]*height: calc\(var\(--tab-h\) \+ var\(--tab-safe\)\);\s*padding-bottom: var\(--tab-safe\);/.test(css) && /viewport-fit=cover/.test(html));
// v2.14.1：手機斷點的 main／footer 底部留白寫在基本規則之前，沒有 !important 會被後面的 padding 簡寫蓋掉
check('手機：main 與頁尾的底部留白不被後面的規則蓋掉（避開 Tab Bar）', /@media \(max-width: 599px\) \{[^@]*main \{ padding-bottom: calc\(var\(--tab-h\) \+ 40px \+ var\(--tab-safe\)\) !important; \}[^@]*footer \{ padding-bottom: calc\(var\(--tab-h\) \+ 20px \+ var\(--tab-safe\)\) !important; \}/.test(css));
// v2.14.2：關掉 iPhone Safari 橫向／摺疊機內螢幕的文字自動放大（設 100% 而非 none，保留手動縮放）
check('關閉 Safari 文字自動放大（text-size-adjust: 100%）', /html \{ -webkit-text-size-adjust: 100%; text-size-adjust: 100%; \}/.test(css) && !/text-size-adjust: none/.test(css));
check('觸控裝置最小高度 44px', /@media \(pointer: coarse\) \{[^}]*min-height: 44px/.test(css));
check('摺疊機：偵測 horizontal-viewport-segments 並左右各一欄', /horizontal-viewport-segments: 2/.test(html) && /:root\.fold \.cols, :root\.fold #holdLayout \{ grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\); \}/.test(css));
// v2.14.4：v2.14.3 曾依「觸控＋畫面尺寸」讓 iPhone Duo 展開後套用摺疊版面，使用者不喜歡而撤回——摺疊版面只認視窗區段，Duo 內螢幕維持平板版面
check('摺疊機版面只認視窗區段，不依畫面尺寸猜測', !/FOLD_MQ/.test(html) && /const foldMq = window\.matchMedia \? matchMedia\('\(horizontal-viewport-segments: 2\)'\) : null;/.test(html) && /classList\.toggle\('fold', !!\(foldMq && foldMq\.matches\)\)/.test(html));
// v2.14.5：觸控裝置改用 App 外殼版面——頂列／#scroller（提示條＋main＋頁尾）／Tab Bar，不靠 position: sticky／fixed
// （iPhone Duo 由內螢幕摺回外螢幕後，iOS 不再更新固定元素的位置，頂列與 Tab Bar 會被捲走）
const iHead = body.indexOf('</header>'), iScr = body.indexOf('<div id="scroller">'), iUpd = body.indexOf('<div id="updBar"'), iMain = body.indexOf('<main>'),
  iFoot = body.indexOf('<footer>'), iFootEnd = body.indexOf('</footer>'), iBar = body.indexOf('<nav id="tabBar"');
check('外殼骨架：頂列 → #scroller（提示條、main、頁尾）→ Tab Bar', iHead < iScr && iScr < iUpd && iUpd < iMain && iMain < iFoot && /^<\/footer>\n<\/div>\n<nav id="tabBar"/.test(body.slice(iFootEnd)) && iFootEnd < iBar);
const iShell = css.indexOf('html, body { height: 100%; overflow: hidden;'), iShellAt = css.lastIndexOf('@media (pointer: coarse) {', iShell);   // 前面還有一個 44px 觸控規則的同名區塊，要抓包住外殼規則的那一個
const shell = iShell > 0 && iShellAt >= 0 && !css.slice(iShellAt, iShell).includes('}') ? css.slice(iShellAt, css.indexOf('\n  }', iShell)) : '';
check('外殼版面只在觸控裝置啟用：文件不捲動、#scroller 捲動', /html, body \{ height: 100%; overflow: hidden;/.test(shell) && /body \{ display: flex; flex-direction: column; \}/.test(shell) && /#scroller \{ flex: 1 1 auto; min-height: 0; overflow-y: auto;/.test(shell));
check('外殼版面下頂列與 Tab Bar 不用 sticky／fixed', /#appBar \{ position: relative; flex: none; \}/.test(shell) && /#tabBar \{ position: static; flex: none; \}/.test(shell));
check('外殼版面：頁尾只留 20px（Tab Bar 不再蓋在上面），且寫在手機斷點規則之後', css.indexOf('@media (pointer: coarse) and (max-width: 599px) { footer { padding-bottom: 20px !important; } }') > css.indexOf('footer { padding-bottom: calc(var(--tab-h) + 20px + var(--tab-safe)) !important; }'));
check('列印時還原外殼版面', /@media print \{[\s\S]*html, body \{ height: auto; overflow: visible; \}[\s\S]*#scroller \{ overflow: visible; \}/.test(css));
check('切分頁回頂端：整頁與 #scroller 都歸零', /if \(!\(opts && opts\.keepScroll\)\) \{ scrollTo\(0, 0\); \$\('scroller'\)\.scrollTop = 0; \}/.test(html));
check('手機：明細取代列表、按鈕為「‹ 返回列表」', /#holdLayout\.hasDetail #sec2 \{ display: none; \}/.test(css) && html.includes('‹ 返回列表'));
check('列印時隱藏導覽', /@media print[\s\S]*#appBar, #tabBar/.test(css));

console.log(`\ntabs: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

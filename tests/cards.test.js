// 報告卡片化測試（v2.12.0；v2.13.0 快篩／雷達面板也有「全部收合」）：reportCards 把報告 Markdown 切成抬頭／章節卡／追問卡／引用來源卡／註記，mdToCards 轉成卡片 HTML
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function extract(startMarker, endMarker) {
  const i = html.indexOf(startMarker), j = html.indexOf(endMarker, i);
  if (i < 0 || j < 0) throw new Error('extract failed: ' + startMarker);
  return html.slice(i, j);
}
eval(extract('const FU_RE', 'let fuFiles'));   // followupSection：產生真實的追問段落
eval(extract('\nfunction citeBlock', '/* ════════════════ Anthropic Claude'));   // citeBlock：產生真實的引用來源段落
eval(extract('function mdToHtml', '/* ════════════════ 設定綁定'));
eval(extract('function demoReport()', 'function loadDemo()'));

let pass = 0, fail = 0;
function check(name, cond) { cond ? (pass++, console.log('  ✓', name)) : (fail++, console.log('  ✗ FAIL:', name)); }
const kinds = bs => bs.map(b => b.type === 'card' ? b.kind : b.type).join(',');
const count = (s, re) => (s.match(re) || []).length;

const HEAD = '# 台股個股分析 — 2330 台積電\n\n**產生時間：** 2026-12-07 21:00　｜　**AI 模型：** gpt-6.2-sol　｜　**用量：** tokens 輸入 12,000／輸出 800　·　約 US$0.03　｜　**工具：** 我的投資組合 v2.12.0\n\n---\n\n';
const BODY = '⚠️ 本次 AI 未啟用網路搜尋\n\n## 上次建議檢討\n\n上次看對了。\n\n---\n\n## 1. 趨勢研判\n\n### 短期\n\n多頭排列。\n\n### 中長期\n\n週線向上。\n\n---\n\n## 2. 支撐與壓力位\n\n- 支撐 1,000\n\n## 9. 操作計畫表\n\n| 動作 | 價位 |\n|---|---|\n| 續抱 | 1,050 |\n\n## 10. **結論（最重要）**\n\n續抱。\n\n---\n本分析僅供參考，不構成投資建議。\n';

// ── 1. 抬頭 ──
let bs = reportCards(HEAD + BODY);
check('抬頭：標題與四個資訊欄', bs[0].type === 'head' && bs[0].title === '台股個股分析 — 2330 台積電' && bs[0].meta.length === 4 && bs[0].meta[1] === '**AI 模型：** gpt-6.2-sol');
check('用量欄內的「·」不被切開', bs[0].meta[2] === '**用量：** tokens 輸入 12,000／輸出 800　·　約 US$0.03');
check('沒有「產生時間」列就不當抬頭（一般 h1）', reportCards('# 標題\n\n內文\n\n## 一節\n\nx')[0].type !== 'head');

// ── 2. 章節卡 ──
check('區塊順序：抬頭、前言、五章、免責註記', kinds(bs) === 'head,plain,sec,sec,sec,key,key,note');
check('前言（第一章之前）保留為無標題卡', bs[1].body === '⚠️ 本次 AI 未啟用網路搜尋');
check('無編號的章節沒有徽章', bs[2].title === '上次建議檢討' && bs[2].no === '');
check('章節編號抽成徽章、標題去掉編號', bs[3].no === '1' && bs[3].title === '趨勢研判' && bs[5].no === '9' && bs[6].no === '10');
check('標題的粗體記號去掉', bs[6].title === '結論（最重要）');
check('章節內的小標留在卡片裡', bs[3].body.includes('### 短期') && bs[3].body.includes('### 中長期'));
check('章節之間的分隔線不留在卡片裡', !bs[2].body.includes('---') && !bs[3].body.includes('---'));
check('操作計畫與結論為重點卡', bs[5].kind === 'key' && bs[6].kind === 'key' && bs[4].kind === 'sec');
check('免責聲明移出結論卡成為註記', bs[6].body === '續抱。' && bs[7].type === 'note' && bs[7].body === '本分析僅供參考，不構成投資建議。');
check('「幣別與市場風險」「期間分段總結」不是重點卡', reportCards('## 1. 幣別與市場風險\n\na\n\n## 3. 期間分段總結\n\nb').every(b => b.kind === 'sec'));
check('行動清單、主持人總結是重點卡', reportCards('## 6. 結論與行動清單\n\na\n\n## 10. 主持人總結\n\nb').every(b => b.kind === 'key'));
check('中文編號與「第 N 章」', (() => { const r = reportCards('## 一、趨勢\n\na\n\n## 第二章 支撐\n\nb'); return r[0].no === '一' && r[0].title === '趨勢' && r[1].no === '二' && r[1].title === '支撐'; })());
check('「1.5 倍 ATR」不誤判為編號', reportCards('## 1.5 倍 ATR 停損\n\na\n\n## 2. b\n\nc')[0].no === '');

// ── 3. 章節層級自動判斷 ──
bs = reportCards(HEAD + '# 台積電個股分析報告\n\n## 1. 趨勢\n\na\n\n## 2. 支撐\n\nb\n');
check('AI 重複寫的一行報告標題不另成卡片', kinds(bs) === 'head,sec,sec');
bs = reportCards('### 1. 趨勢\n\na\n\n### 2. 支撐\n\n#### 細項\n\nb\n');
check('章節用三級標題也切得開', kinds(bs) === 'sec,sec' && bs[1].body.includes('#### 細項'));
bs = reportCards('## 1. 趨勢\n\n```\n## 這是程式碼\n---\n```\n\n## 2. 支撐\n\nb');
check('程式碼區塊裡的 ## 與 --- 不切卡', bs.length === 2 && bs[0].body.includes('## 這是程式碼') && bs[0].body.includes('---'));

// ── 4. 分隔線 ──
bs = reportCards('## 9. 三師會診\n\n### 技術派\n\n看多。\n\n---\n\n### 價值派\n\n嫌貴。\n\n## 10. 主持人總結\n\n續抱。\n\n---\n\n**最該盯的觸發點：** 跌破 1,000。\n');
check('章節內分隔不同小節的分隔線留在卡片裡', bs.length === 2 && bs[0].body.includes('---') && bs[0].body.includes('### 價值派'));
check('分隔線後不是免責聲明 → 留在卡片裡', bs[1].body.includes('最該盯的觸發點'));

// ── 5. 追問與引用來源 ──
const cite = citeBlock([{ url: 'https://a.b/1', title: '新聞一' }, { url: 'https://a.b/2', title: '新聞二' }]);
const fu1 = followupSection(1, '支撐在哪？', '## 小標\n\n支撐 1,000。\n\n### 再細分\n\n- a', 'gpt-6.2-sol', '2026-12-07 21:10', 'u');
const fu2 = followupSection(2, '壓力呢？', '壓力 1,100。' + cite, 'gpt-6.2-sol', '2026-12-07 21:15', '');
bs = reportCards(HEAD + BODY.trimEnd() + cite + fu1 + fu2);
check('引用來源獨立成卡、算出筆數', bs.filter(b => b.kind === 'cite').length === 2 && bs.find(b => b.kind === 'cite').count === 2 && bs.find(b => b.kind === 'cite').title === '引用來源（web search）');
const fus = bs.filter(b => b.kind === 'fu');
check('每則追問一張卡、帶編號', fus.length === 2 && fus[0].fu === 1 && fus[1].fu === 2 && fus[0].title === '追問 1：支撐在哪？');
check('追問回答裡的標題不再切卡', fus[0].body.includes('## 小標') && fus[0].body.includes('### 再細分') && fus[0].body.includes('🕒 2026-12-07 21:10'));
check('追問不影響正文的章節層級判斷', bs.filter(b => b.kind === 'sec' || b.kind === 'key').length === 5);
check('區塊順序：…結論、註記、引用、追問 1、追問 2、引用', kinds(bs).endsWith('key,key,note,cite,fu,fu,cite'));

// ── 6. 沒有標題的報告 ──
check('完全沒有章節 → 不切卡（mdToCards 等於 mdToHtml）', mdToCards('一段話。\n\n- a\n- b') === mdToHtml('一段話。\n\n- a\n- b') && !mdToCards('一段話。').includes('rcards'));
bs = reportCards('資料來源：@x\n\n**1. 主要點名清單表**\n\n| 代號 |\n|---|\n| NVDA |\n\n**2. 另類提及**\n\n1. **AVGO**\n2. **TSM**\n\n**3. 雷達摘要**\n\n偏多。');
check('沒有標題時，依序編號的粗體行當章節', kinds(bs) === 'plain,sec,sec,sec' && bs[1].no === '1' && bs[3].title === '雷達摘要');
check('章節內重新編號的粗體清單不被切成卡', bs[2].body.includes('1. **AVGO**') && bs[2].body.includes('2. **TSM**'));
bs = reportCards('1. **排序表**\n\n| a |\n|---|\n| 1 |\n\n2. **前 2 名簡評**\n\n- x');
check('「1. **章名**」寫法也接受', kinds(bs) === 'sec,sec' && bs[0].title === '排序表' && bs[1].no === '2');
check('只有一行編號粗體不算章節', !mdToCards('**1. 重點**\n\n內文').includes('rcards'));

// ── 7. mdToCards 的 HTML ──
let out = mdToCards(HEAD + BODY.trimEnd() + cite + fu1);
check('外層為 .rcards、抬頭含 h1 與資訊膠囊', out.startsWith('<div class="rcards"><header class="rcTitle"><h1>台股個股分析 — 2330 台積電</h1><p class="rcMeta"><span><b>產生時間：</b> 2026-12-07 21:00</span>'));
check('章節卡預設展開、帶編號徽章', out.includes('<details class="rcard sec" open><summary><span class="rcNo">1</span><h2>趨勢研判</h2></summary><div class="rcBody">'));
check('重點卡帶 key class', out.includes('<details class="rcard key" open><summary><span class="rcNo">10</span><h2>結論（最重要）</h2></summary>'));
check('引用來源預設收合、顯示筆數', out.includes('<details class="rcard cite"><summary><h2>引用來源（web search）</h2><span class="rcCount">2 筆</span></summary>'));
check('追問卡帶 data-fu 供「複製回答」對應', out.includes('<details class="rcard fu" open data-fu="1"><summary><span class="rcNo">問</span><h2>追問 1：支撐在哪？</h2></summary>'));
check('前言為不可收合的卡、註記在卡片外', out.includes('<div class="rcard plain"><div class="rcBody"><p>⚠️ 本次 AI 未啟用網路搜尋</p></div></div>') && out.includes('<div class="rcNote"><p>本分析僅供參考，不構成投資建議。</p></div>'));
check('卡片數＝章節 5＋引用 1＋追問 1', count(out, /<details class="rcard /g) === 7 && count(out, /<\/details>/g) === 7);
check('表格、清單照常渲染在卡片內', out.includes('<table><tr><th>動作</th><th>價位</th></tr>') && out.includes('<li>支撐 1,000</li>'));
out = mdToCards('## 1. <img src=x onerror=alert(1)>\n\n<script>alert(1)</script>\n\n## 2. b\n\nc');
check('標題與內文的 HTML 一律跳脫', !out.includes('<img') && !out.includes('<script>') && out.includes('&lt;img src=x onerror=alert(1)&gt;'));
out = mdToCards('## 1. 趨勢研判\n\n日線收');
check('串流途中（只有半章）也能渲染成卡片', out.includes('<h2>趨勢研判</h2>') && out.includes('<p>日線收</p>'));
out = mdToCards('## 1. 趨勢研判');
check('剛出現標題、還沒有內文也不炸', out.includes('<h2>趨勢研判</h2></summary><div class="rcBody"></div>'));
check('空字串／undefined 不炸', mdToCards('') === '' && mdToCards(undefined) === '');

// ── 8. 內建範例報告 ──
bs = reportCards(demoReport().fullText);
check('範例報告：抬頭＋說明＋七章＋註記', kinds(bs) === 'head,plain,sec,sec,sec,sec,sec,key,key,note' && bs[9].body.includes('範例報告'));

// ── 9. 接線與樣式（純文字檢查）──
const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
check('四個輸出點都走 paintReport', count(html, /paintReport\(out, txt, true\);/g) === 2 && html.includes("paintReport($('aiOutput'), r.fullText, r.id === lastShownId);") && html.includes("paintReport($(prefix + 'Output'), entry.fullText);"));
check('追問的即時回答區不切卡（非 .aiReport）', html.includes("el.classList.contains('aiReport') ? mdToCards(md) : mdToHtml(md)") && html.includes('<div id="fuOutput"></div>'));
check('三個報告面板（AI 分析／快篩／雷達）都有「全部收合」按鈕', ['ai', 'ws', 'kol'].every(p => html.includes(`id="${p}FoldBtn" class="ghost" style="display:none"`) && html.includes(`id="${p}Output" class="aiReport"`)));
check('按鈕跟著卡片狀態更新：畫完同步、點擊切換、接住每張卡的 toggle', html.includes('syncFoldBtn(el);') && html.includes("for (const pfx of ['ai', 'ws', 'kol']) {") && html.includes("out.addEventListener('toggle', () => syncFoldBtn(out), true);"));
check('沒有對應按鈕的輸出區（追問即時回答）不處理', html.includes("const b = $(out.id.replace('Output', 'FoldBtn'));\n  if (!b) return;"));
check('快篩／雷達資訊列可換行（手機三顆按鈕）', ['ws', 'kol'].every(p => new RegExp(`id="${p}Meta" style="[^"]*flex-wrap:wrap;"`).test(html)));
check('「複製回答」按鈕掛在追問卡標頭、不連帶收合', html.includes("querySelectorAll('details.rcard[data-fu]')") && html.includes('e.preventDefault();   // 按鈕在卡片標頭'));
check('卡片化時外框退場', /\.aiReport:has\(> \.rcards\) \{[^}]*background: none; border: none; padding: 0/.test(css));
check('卡片與重點卡樣式', /\.rcard \{[^}]*border-radius: 12px/.test(css) && /\.rcard\.key \{ border-color: var\(--gold\)/.test(css));
check('列印時卡片白底、不印箭頭', /@media print \{[\s\S]*\.rcard > summary::after \{ display: none; \}/.test(css));
check('五份報告 Prompt 都要求以二級標題分節', count(html, /\$\{cardFmt\('/g) === 5 && html.includes('每一節請以 Markdown 二級標題獨立一行開頭'));

console.log(fail === 0 ? `ALL ${pass} TESTS PASSED` : `${fail} TEST(S) FAILED`);
process.exit(fail === 0 ? 0 : 1);

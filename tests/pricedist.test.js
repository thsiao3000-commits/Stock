// 價格機率分布（v2.15.0，美股第 11 章）：歷史波動率、Prompt 區塊與章節文字、把第 11 章排除在到價提醒與上次建議檢討之外、卡片切分
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function extract(startMarker, endMarker) {
  const i = html.indexOf(startMarker), j = html.indexOf(endMarker, i);
  if (i < 0 || j < 0) throw new Error('extract failed: ' + startMarker);
  return html.slice(i, j);
}
const fmtPct = eval(html.match(/^const fmtPct = (.*);$/m)[1]);   // eval 裡的 const 不會外露，所以只取箭頭函式本體
eval(extract('function calcHistVol', 'function volumeZones'));
eval(extract('function dropProbChapter', '// ── 再平衡試算'));
eval(extract('function reportTail', 'const fnum'));
eval(extract('function histVolBlock', 'function buildStockPrompt'));
eval(extract('function mdToHtml', '/* ════════════════ 設定綁定'));

let pass = 0, fail = 0;
function check(name, cond) { cond ? (pass++, console.log('  ✓', name)) : (fail++, console.log('  ✗ FAIL:', name)); }
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// ── 1. 歷史波動率 ──
{
  // 日對數報酬 +a、−a 交替：平均 0，樣本標準差 = a·√(n/(n−1))
  const a = 0.02, alt = n => { const c = [100]; for (let i = 0; i < n; i++) c.push(c[c.length - 1] * Math.exp(i % 2 ? -a : a)); return c; };
  check('20 日：+2%／−2% 交替 → a·√(20/19·252)', near(calcHistVol(alt(20), 20), a * Math.sqrt(20 / 19 * 252) * 100));
  check('省略 n ＝用全部報酬', near(calcHistVol(alt(40)), a * Math.sqrt(40 / 39 * 252) * 100));
  check('每天漲幅相同 → 波動率 0', near(calcHistVol(Array.from({ length: 30 }, (_, i) => 100 * 1.01 ** i), 20), 0));
  check('報酬筆數不足 n → null', calcHistVol(alt(19), 20) === null && calcHistVol(alt(59), 60) === null);
  check('省略 n 時不足 20 筆 → null', calcHistVol(alt(19)) === null && calcHistVol([]) === null);
  // 前 40 日平靜、最近 20 日劇烈：近 20 日只看最近的資料
  const calm = alt(40).map((v, i) => 100 + (v - 100) * 0.1), wild = [calm[calm.length - 1]];
  for (let i = 0; i < 20; i++) wild.push(wild[wild.length - 1] * Math.exp(i % 2 ? -0.05 : 0.05));
  const mix = calm.concat(wild.slice(1));
  check('視窗取最近 n 筆', near(calcHistVol(mix, 20), 0.05 * Math.sqrt(20 / 19 * 252) * 100) && calcHistVol(mix) < calcHistVol(mix, 20));
  check('非正數收盤的那一筆報酬略過', calcHistVol([100, 0, ...alt(25)], 20) > 0);
}

// ── 2. 最大單日漲跌 ──
{
  const days = [['2026-01-02', 100], ['2026-01-05', 110], ['2026-01-06', 99], ['2026-01-07', 100]].map(([date, close]) => ({ date, close }));
  const ex = dayMoveExtremes(days);
  check('最大漲幅與日期', near(ex.up.pct, 10) && ex.up.date === '2026-01-05');
  check('最大跌幅與日期', near(ex.down.pct, -10) && ex.down.date === '2026-01-06');
  check('不足兩日 → null', dayMoveExtremes([{ date: 'x', close: 1 }]) === null && dayMoveExtremes([]) === null);
}

// ── 3. Prompt 區塊 ──
{
  const mk = n => Array.from({ length: n }, (_, i) => ({ date: '2026-01-' + String(i + 1).padStart(2, '0'), close: 100 * Math.exp((i % 2 ? -0.02 : 0.02) + i * 0.0005) }));
  const full = histVolBlock(mk(260));
  check('四個視窗都有數字', /近 20 日 \d+\.\d%、近 60 日 \d+\.\d%、近 120 日 \d+\.\d%、全區間（259 日）\d+\.\d%/.test(full));
  check('標明由程式計算與年化算法', full.includes('【歷史波動率（由程式計算；日收盤對數報酬的標準差 × √252，年化）】'));
  check('附最大單日漲跌幅', /最大單日漲幅 \+\d+\.\d\d%（2026-01-\d\d）、最大單日跌幅 -\d+\.\d\d%（2026-01-\d\d）/.test(full));
  const short = histVolBlock(mk(40));
  check('資料不足的視窗寫 N/A', short.includes('近 20 日 ') && short.includes('近 60 日 N/A、近 120 日 N/A') && /全區間（39 日）\d/.test(short));
  check('區塊前後各自成段（開頭空行、結尾換行）', full.startsWith('\n【') && full.endsWith('\n'));
}

// ── 4. 第 11 章的指示 ──
{
  const ch = probChapter(123.62, '2026-12-14', false), rd = probChapter(123.62, '2026-12-14', true);
  check('章名標明 AI 估算', ch.includes('\n\n11. 價格機率分布（AI 估算）：'));
  check('帶入最新收盤、幣別與日期', ch.includes('以最新收盤 123.62 美元（2026-12-14）為起點'));
  check('3 個月與 1 年、現價上下都要', ch.includes('**3 個月**與 **1 年**') && ch.includes('**現價上方與下方都要**'));
  check('指定算法與公式', ch.includes('首次觸及機率') && ch.includes('ν＝μ−σ²/2') && ch.includes('e^(2νb/σ²)'));
  check('年報酬的紀律', ch.includes('原則上落在 0%～15%') && ch.includes('不可直接拿過去一年的漲跌幅當年報酬') && ch.includes('須包含年報酬 0% 的中性情境'));
  check('表格欄位：機率在前、說明在最後（窄螢幕先看到機率）', ch.includes('欄位依序為｜價位｜距現價｜3 個月｜1 年｜1 年範圍｜說明｜') && ch.includes('價位欄只寫數字') && ch.includes('中間插一列現價當分界'));
  check('一般模式：關鍵價位取自第 9 章', ch.includes('第 9 章操作計畫表的關鍵價位') && ch.includes('機率由你估算'));
  check('三師會診：關鍵價位取自第 10 章、由主持人估算', rd.includes('第 10 章主持人裁決的操作計畫的關鍵價位') && rd.includes('機率由主持人以中性角度估算') && !rd.includes('第 9 章'));
  check('只在美股加入（台股 Prompt 不變）', html.includes("const volBlock = market === 'us' ? histVolBlock(days) : '';") && html.includes("const probCh = market === 'us' ? probChapter(last.close, last.date, pKey === 'round') : '';"));
  check('第 11 章接在第 10 章之後、免責聲明之前', html.includes('${chTail}${probCh}\n\n最後請註明：'));
}

// ── 5. 把第 11 章排除在操作計畫之外 ──
const REPORT = [
  '## 1. 趨勢研判', '', '多頭。', '',
  '## 9. 操作計畫表', '', '| 動作 | 觸發條件與具體價位 | 依據 |', '|---|---|---|', '| 停利 | 漲到 140 | 壓力 |', '| 停損 | 跌破 108.9 | 2 倍 ATR |', '',
  '## 10. 結論', '', '續抱；跌破 108.9 停損。', '',
  '## 11. 價格機率分布（AI 估算）', '', '**未來一年高點中心值約 168。**', '',
  '| 價位 | 距現價 | 3 個月 | 1 年 | 1 年範圍 | 說明 |', '|---|---|---|---|---|---|',
  '| 160 | +29% | 27% | 57% | 51%～61% | |', '| 140 | +13% | 59% | 78% | 74%～81% | 停利 |', '| 123.62 | — | — | — | — | 現價 |', '| 108.90 | -12% | 61% | 81% | 78%～84% | 停損 |', '',
  '換個排法（動作在前）也不能被當成操作計畫：', '', '| 停利 | 160 | 57% |', '',
  '### 假設', '', '- σ 48%、μ 8%', '', '---', '本分析僅供參考，不構成投資建議。',
].join('\n');
{
  const cut = dropProbChapter(REPORT);
  check('拿掉第 11 章（含表格與小標）', !cut.includes('價格機率') && !cut.includes('168') && !cut.includes('### 假設') && !cut.includes('σ 48%'));
  check('其他章節原樣保留', cut.includes('## 9. 操作計畫表') && cut.includes('| 停損 | 跌破 108.9 | 2 倍 ATR |') && cut.includes('續抱；跌破 108.9 停損。'));
  check('沒有第 11 章 → 原文不變', dropProbChapter('## 1. a\n\nb\n\n## 2. c') === '## 1. a\n\nb\n\n## 2. c' && dropProbChapter(null) === '');
  const fu = REPORT + '\n\n## 💬 追問 1：停損要不要放寬？\n\n| 停損 | 跌破 100 | 放寬 |\n';
  check('之後的追問不受影響', dropProbChapter(fu).includes('## 💬 追問 1') && dropProbChapter(fu).includes('| 停損 | 跌破 100 | 放寬 |'));
  check('章節用三級標題：到下一個同級標題為止', dropProbChapter('### 10. 結論\n\na\n\n### 11. 價格機率分布\n\n#### 假設\n\nx\n\n### 12. 其他\n\ny') === '### 10. 結論\n\na\n\n### 12. 其他\n\ny');
  check('粗體編號當章名的寫法', dropProbChapter('**10. 結論**\n\na\n\n**11. 價格機率分布（AI 估算）**\n\n| 160 | 57% |\n\n**12. 其他**\n\ny') === '**10. 結論**\n\na\n\n**12. 其他**\n\ny');

  const lv = extractPlanLevels(REPORT, 123.62).map(l => `${l.dir}:${l.price}:${l.action}`).join(' ');
  check('到價提醒只取操作計畫表的價位' + `（${lv}）`, lv === 'above:140:停利 below:108.9:停損');
  const tail = reportTail(REPORT);
  check('上次建議檢討的摘錄不含機率表', tail.startsWith('## 9. 操作計畫表') && tail.includes('續抱；跌破 108.9 停損。') && !tail.includes('價格機率') && !tail.includes('57%'));
}

// ── 6. 卡片 ──
{
  const bs = reportCards(REPORT);
  const kinds = bs.map(b => b.type === 'card' ? b.kind : b.type).join(',');
  check('第 11 章自成一張一般卡，操作計畫與結論仍是重點卡', kinds === 'sec,key,key,sec,note');
  check('徽章 11、標題保留「AI 估算」', bs[3].no === '11' && bs[3].title === '價格機率分布（AI 估算）');
  check('表格與小標留在卡片裡', bs[3].body.includes('| 108.90 | -12% | 61% | 81% | 78%～84% | 停損 |') && bs[3].body.includes('### 假設'));
  check('免責聲明移出成註記', bs[4].type === 'note' && bs[4].body === '本分析僅供參考，不構成投資建議。' && !bs[3].body.includes('僅供參考'));
  const h = mdToCards(REPORT);
  check('機率表轉成表格', (h.match(/<table/g) || []).length === 3 && h.includes('<th>1 年範圍</th>') && h.includes('<th>說明</th>'));
}

console.log(`\npricedist: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

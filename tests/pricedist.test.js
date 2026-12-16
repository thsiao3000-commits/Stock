// 價格機率分布（個股第 11 章；美股 v2.15.0、台股 v2.16.0）：歷史波動率（台股先補回除權息缺口）、Prompt 區塊與章節文字、
// 把第 11 章排除在到價提醒與上次建議檢討之外、卡片切分
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function extract(startMarker, endMarker) {
  const i = html.indexOf(startMarker), j = html.indexOf(endMarker, i);
  if (i < 0 || j < 0) throw new Error('extract failed: ' + startMarker);
  return html.slice(i, j);
}
const fmtPct = eval(html.match(/^const fmtPct = (.*);$/m)[1]);   // eval 裡的 const 不會外露，所以只取箭頭函式本體
eval(extract('function calcHistVol', 'function volumeZones'));   // 含 dayMoveExtremes、exAdjustDays
eval(extract('function splitRatio', '// 截至某日的持有股數'));   // splitRatio、splitFactorAfter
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

// ── 2b. 台股：補回除權息缺口（只供歷史波動率用）──
{
  const D = (i) => '2026-03-' + String(i + 1).padStart(2, '0');
  const flat = (n, c) => Array.from({ length: n }, (_, i) => ({ date: D(i), close: c, high: c + 1, low: c - 1 }));
  const div = (o) => ({ year: '115年', cash: 0, stock: 0, exDate: '', payDate: '', cashExDate: '', stockExDate: '', stockAll: 0, ...o });
  const rets = ds => ds.slice(1).map((d, i) => Math.log(d.close / ds[i].close));
  // 現金股利：100 → 除息日收 96（配 4 元）＝完全沒漲跌
  const cashDays = flat(30, 100).map((d, i) => i >= 20 ? { ...d, close: 96 } : d);
  const a = exAdjustDays(cashDays, [div({ cash: 4, cashExDate: D(20) })]);
  check('現金除息缺口補回後，當日報酬為 0', a.n === 1 && rets(a.days).every(r => near(r, 0)));
  check('除息日之前的收盤同乘 96/100，之後不動', near(a.days[0].close, 96) && near(a.days[19].close, 96) && a.days[20].close === 96 && a.days[29].close === 96);
  check('只調整收盤、不改原陣列', a.days[0].high === 101 && cashDays[0].close === 100);
  check('未補回時波動率被灌水；補回後為 0', calcHistVol(cashDays.map(d => d.close), 20) > 10 && near(calcHistVol(a.days.map(d => d.close), 20), 0));
  // 股票股利 1 元（面額 10 元＝配 10%）：110 → 參考價 100
  const stkDays = flat(30, 110).map((d, i) => i >= 10 ? { ...d, close: 100 } : d);
  const b = exAdjustDays(stkDays, [div({ stockAll: 1, stockExDate: D(10) })]);
  check('除權缺口補回', b.n === 1 && rets(b.days).every(r => near(r, 0)));
  // 同一天除權又除息：參考價＝(110 − 5) ÷ 1.05 ＝ 100
  const both = exAdjustDays(stkDays, [div({ cash: 5, stockAll: 0.5, cashExDate: D(10), stockExDate: D(10) })]);
  check('同日除權息合併成一次', both.n === 1 && rets(both.days).every(r => near(r, 0)));
  // 現金、股票不同天
  const two = flat(30, 110).map((d, i) => i >= 20 ? { ...d, close: 96 } : i >= 10 ? { ...d, close: 100 } : d);
  const c = exAdjustDays(two, [div({ cash: 4, stockAll: 1, cashExDate: D(20), stockExDate: D(10) })]);
  check('現金與股票不同天除權息 → 各補一次', c.n === 2 && rets(c.days).every(r => near(r, 0)));
  // 除息日當天真的有漲跌：補回後只剩真實漲跌
  const move = flat(30, 100).map((d, i) => i >= 20 ? { ...d, close: 97.92 } : d);   // 參考價 96、當天 +2%
  check('除息日當天的真實漲跌保留', near(rets(exAdjustDays(move, [div({ cash: 4, cashExDate: D(20) })]).days)[19], Math.log(1.02)));
  // 不在區間內、落在第一天（沒有前一日收盤）、非交易日、金額為 0 → 不處理，原樣回傳
  const none = exAdjustDays(cashDays, [div({ cash: 4, cashExDate: '2025-01-02' }), div({ cash: 4, cashExDate: D(0) }), div({ cash: 0, cashExDate: D(5) })]);
  check('區間外、第一天、金額 0 → 不補', none.n === 0 && none.days.every((d, i) => d === cashDays[i]));
  check('沒有配息資料 → 原樣回傳', exAdjustDays(cashDays, undefined).n === 0 && exAdjustDays(cashDays, []).days[3] === cashDays[3]);
  // 日線已依登錄的分割還原（1 拆 4，分割日在除息之後）：分割前的現金股利 4 元要當成 1 元
  const splitDays = flat(30, 25).map((d, i) => i >= 20 ? { ...d, close: 24 } : d);
  const txs = [{ type: 'split', date: D(25), from: 1, to: 4 }];
  check('分割前的配息金額同除分割比例', rets(exAdjustDays(splitDays, [div({ cash: 4, cashExDate: D(20) })], txs).days).every(r => near(r, 0)));
  check('分割在除息之前 → 配息金額不動', near(rets(exAdjustDays(splitDays, [div({ cash: 1, cashExDate: D(20) })], [{ type: 'split', date: D(5), from: 1, to: 4 }]).days)[19], 0));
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
  check('美股：不提除權息與漲跌幅限制', !full.includes('除權息') && !full.includes('漲跌幅上限') && full.includes('可作財報或消息跳空幅度的參考'));

  // 台股：季配 2 元的高股息標的（每天 ±0.5% 交替），區間內 4 次除息
  const dts = Array.from({ length: 245 }, (_, i) => { const d = new Date(Date.UTC(2026, 0, 1 + i)); return d.toISOString().slice(0, 10); });
  const exI = [35, 97, 160, 222], twDays = []; let c = 100;
  for (let i = 0; i < 245; i++) { if (exI.includes(i)) c -= 2; c *= Math.exp(i % 2 ? -0.005 : 0.005); twDays.push({ date: dts[i], close: c }); }
  const divs = exI.map(i => ({ cash: 2, stock: 0, exDate: dts[i], cashExDate: dts[i], stockExDate: '', stockAll: 0 }));
  const twB = histVolBlock(twDays, { divs, txs: null }), raw = histVolBlock(twDays, { divs: [] });
  const fullVol = b => +b.match(/全區間（244 日）(\d+\.\d)%/)[1];
  check('台股：標明已補回的除權息次數', twB.includes('年化；已先補回區間內 4 次除權息的缺口，不算成波動）】'));
  check('台股：波動率不含除息缺口' + `（補回 ${fullVol(twB).toFixed(1)}% vs 未補 ${fullVol(raw).toFixed(1)}%）`, near(fullVol(twB), 0.005 * Math.sqrt(244 / 243 * 252) * 100, 0.06) && fullVol(raw) > fullVol(twB) + 0.8);
  check('台股：最大單日跌幅不是除息日', /最大單日跌幅 -0\.50%/.test(twB) && /最大單日跌幅 -2\.\d\d%/.test(raw));
  check('台股：提醒 10% 漲跌幅限制，沒有超限就不警告', twB.includes('；台股單日漲跌幅上限 10%，重大消息常以連續漲跌停反映\n') && !twB.includes('⚠️'));
  check('台股：沒有配息資料 → 標題不提除權息', raw.includes('年化）】') && !raw.includes('已先補回'));
  // 未登錄的分割（1 拆 4）：單日 −75%，超過漲跌幅限制 → 警告
  const brk = twDays.map((d, i) => i >= 120 ? { ...d, close: d.close / 4 } : d);
  const brkB = histVolBlock(brk, { divs });
  check('台股：補回除權息後仍超過 10% → 警告可能是價格斷層', /⚠️ 有 1 個交易日的漲跌超過 10% 漲跌幅限制（2026-05-01 -7\d\.\d\d%）：若是分割、減資造成的價格斷層/.test(brkB) && brkB.endsWith('則是正常波動\n'));
  check('美股：同樣的斷層不加警告（不適用漲跌幅限制）', !histVolBlock(brk).includes('⚠️'));
}

// ── 4. 第 11 章的指示 ──
{
  const ch = probChapter(123.62, '2026-12-14', false), rd = probChapter(123.62, '2026-12-14', true);
  check('章名標明 AI 估算', ch.includes('\n\n11. 價格機率分布（AI 估算）：'));
  check('帶入最新收盤、幣別與日期', ch.includes('以最新收盤 123.62 美元（2026-12-14）為起點'));
  check('3 個月與 1 年、現價上下都要', ch.includes('**3 個月**與 **1 年**') && ch.includes('**現價上方與下方都要**'));
  check('指定算法與公式', ch.includes('首次觸及機率') && ch.includes('ν＝μ−σ²/2') && ch.includes('e^(2νb/σ²)'));
  check('年報酬的紀律', ch.includes('原則上落在 0%～15%') && ch.includes('不可直接拿過去一年的漲跌幅當年報酬') && ch.includes('須包含年報酬 0% 的中性情境'));
  check('表格欄位：機率在前、說明在最後（窄螢幕先看到機率）', ch.includes('欄位依序為｜價位｜距現價｜3 個月｜1 年｜1 年範圍｜說明｜') && ch.includes('價位欄只寫數字') && ch.includes('中間插一列現價當分界（價位欄寫現價的數字，說明欄寫「現價」，其餘各欄寫「—」）'));
  check('一般模式：關鍵價位取自第 9 章', ch.includes('第 9 章操作計畫表的關鍵價位') && ch.includes('機率由你估算'));
  check('三師會診：關鍵價位取自第 10 章、由主持人估算', rd.includes('第 10 章主持人裁決的操作計畫的關鍵價位') && rd.includes('機率由主持人以中性角度估算') && !rd.includes('第 9 章'));
  // 台股版：幣別、年報酬扣殖利率、除權息與漲跌停
  const tw = probChapter(1123.5, '2026-12-14', false, true), twR = probChapter(1123.5, '2026-12-14', true, true);
  check('台股：幣別為元', tw.includes('以最新收盤 1123.5 元（2026-12-14）為起點') && !tw.includes('美元'));
  check('台股：年報酬＝預期總報酬 − 現金殖利率', tw.includes('μ＝年報酬（只算股價漲跌，不含配息）') && tw.includes('μ＝預期總報酬−現金殖利率') && tw.includes('μ 要寫出預期總報酬與扣掉的現金殖利率'));
  check('台股：年報酬的紀律相同', tw.includes('原則上落在 0%～15%') && tw.includes('不可直接拿過去一年的漲跌幅當年報酬') && tw.includes('須包含年報酬 0% 的中性情境'));
  check('台股：模型沒算進去的事含除權息與漲跌停', tw.includes('下方價位因此被觸及不代表虧損') && tw.includes('連續跌停時停損價可能賣不掉') && tw.includes('財報或消息造成的跳空、支撐壓力、肥尾等'));
  check('台股：算法、表格與自我檢查和美股相同', ['首次觸及機率', 'e^(2νb/σ²)', '欄位依序為｜價位｜距現價｜3 個月｜1 年｜1 年範圍｜說明｜', '中間插一列現價當分界', '寫完自我檢查'].every(k => tw.includes(k)));
  check('台股三師會診：關鍵價位取自第 10 章', twR.includes('第 10 章主持人裁決的操作計畫的關鍵價位') && twR.includes('機率由主持人以中性角度估算') && twR.includes('1123.5 元'));
  check('美股版不含台股的說明', !ch.includes('現金殖利率') && !ch.includes('除權息') && !ch.includes('漲跌停') && !rd.includes('現金殖利率'));
  check('台股、美股都加入；台股帶配息明細與交易紀錄去補除權息', html.includes("const volBlock = histVolBlock(days, isTW ? { divs: aiData.divs, txs: aiData.pos && aiData.pos.txs } : null);") && html.includes("const probCh = probChapter(last.close, last.date, pKey === 'round', isTW);"));
  check('配息明細留在 aiData，並保留現金／股票各自的除權息日', /aiData = \{[^}]*\bdivs, divStats\b/.test(html) && html.includes("cashExDate: r.CashExDividendTradingDate || '', stockExDate: r.StockExDividendTradingDate || ''") && html.includes("stockAll: (r.StockEarningsDistribution || 0) + (r.StockStatutorySurplus || 0)"));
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

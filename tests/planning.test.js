// 規劃工具純函式：資產配置（之後的股息行事曆、再平衡、稅務試算也加在這裡）
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const i = html.indexOf('/* ════════════════ 規劃工具（純函式');
const j = html.indexOf('/* ════════════════ 規劃工具結束', i);
if (i < 0 || j < 0) throw new Error('extract failed: planning tools');
const src = html.slice(i, j);
const names = [...src.matchAll(/^(?:function|const) (\w+)/gm)].map(m => m[1]);
const T = new Function(src + `return { ${names.join(', ')} };`)();
module.exports = T;

let pass = 0, fail = 0;
function check(name, cond) { cond ? (pass++, console.log('  ✓', name)) : (fail++, console.log('  ✗ FAIL:', name)); }
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// ── 資產配置 ──
{
  const { allocStats, donutArcs, fmtCompact, CONC_PCT } = T;
  const a = allocStats([
    { market: 'tw', symbol: '2330', mv: 2170000 }, { market: 'us', symbol: 'AAPL', mv: 201929 }, { market: 'bond', symbol: 'Apple 4.3%', mv: 322400 },
  ]);
  check('總市值加總', a.total === 2694329);
  check('各市場占比（台股 80.5%／美股 7.5%／債券 12.0%）', a.byMkt.map(g => g.pct.toFixed(1)).join() === '80.5,7.5,12.0');
  check('占比合計 100%', near(a.byMkt.reduce((s, g) => s + g.pct, 0), 100));
  check('最大單一持股 2330、超過 40% → 警示', a.top.symbol === '2330' && a.top.pct > 80 && a.warn === true && CONC_PCT === 40);
  const b = allocStats([{ market: 'tw', symbol: 'A', mv: 40 }, { market: 'tw', symbol: 'B', mv: 30 }, { market: 'us', symbol: 'C', mv: 30 }]);
  check('同市場合併、剛好 40% 不警示', b.byMkt.length === 2 && near(b.byMkt[0].pct, 70) && b.warn === false);
  check('市場順序固定：台股、美股、債券', allocStats([{ market: 'bond', symbol: 'x', mv: 1 }, { market: 'tw', symbol: 'y', mv: 1 }]).byMkt.map(g => g.market).join() === 'tw,bond');
  const e = allocStats([]);
  check('無持倉 → total 0、不警示', e.total === 0 && e.byMkt.length === 0 && e.top === null && e.warn === false);
  check('市值為 0 或負的項目不計', allocStats([{ market: 'tw', symbol: 'A', mv: 0 }, { market: 'us', symbol: 'B', mv: 5 }]).byMkt.length === 1);
  const arcs = donutArcs(a.byMkt);
  check('環圈各段首尾相接、總長 100', arcs[0].offset === 0 && near(arcs[1].offset, arcs[0].len) && near(arcs[2].offset + arcs[2].len, 100));
  check('fmtCompact', fmtCompact(2694329) === 'NT$2.69M' && fmtCompact(325186) === 'NT$325K' && fmtCompact(980) === 'NT$980' && fmtCompact(0) === 'NT$0');
}

// ── 股息行事曆與提醒 ──
{
  const { calendarEvents, checkAlerts, alertMet, extractPlanLevels, isoDayDiff, isoAddDays, BOND_STALE_DAYS } = T;
  check('日期工具', isoDayDiff('2026-07-01', '2026-07-31') === 30 && isoAddDays('2026-12-31', 1) === '2027-01-01');
  const today = '2026-07-07';
  const base = {
    stocks: [{ market: 'tw', symbol: '2330', qty: 2000, lastPrice: 1085 }, { market: 'us', symbol: 'AAPL', qty: 20, lastPrice: 310 }],
    bonds: [{ symbol: 'Apple 4.3% 2032', ccy: 'USD', couponAmt: 215, face: 10000, rate: 4.3, freq: 2,
      dates: ['2026-05-10', '2026-11-10', '2027-05-10', '2027-11-10'], lastMark: '2026-06-01', matured: false }],
    divCache: { 2330: { events: [{ exDate: '2026-09-17', payDate: '2026-10-15', cash: 5 }, { exDate: '2026-06-12', payDate: '2026-07-16', cash: 4.5 }] } },
    alerts: [{ id: 'a1', market: 'tw', symbol: '2330', dir: 'below', price: 1000, note: '減碼條件', hit: null }],
    today,
  };
  const rows = calendarEvents(base);
  const kinds = rows.map(r => r.kind).join();
  check('列的順序：有日期的事件（由近到遠）→ 到價 → 系統提醒', kinds === 'pay,div,coupon,coupon,alert,sys');
  const div = rows.find(r => r.kind === 'div');
  check('除息列：日期、金額＝股數 × 每股現金股利', div.date === '2026-09-17' && div.label === '09-17' && div.amount === 10000 && div.ccy === 'TWD' && /2,000 股 × NT\$5/.test(div.desc) && /10-15 發放/.test(div.desc));
  const pay = rows.find(r => r.kind === 'pay');
  check('已除息但尚未發放 → 以發放日列出', pay.date === '2026-07-16' && pay.amount === 9000 && pay.title === '2330 股息發放');
  const cps = rows.filter(r => r.kind === 'coupon');
  check('債券配息：只列未來、每檔最多 2 次', cps.map(r => r.date).join() === '2026-11-10,2027-05-10' && cps[0].amount === 215 && cps[0].ccy === 'USD');
  const al = rows.find(r => r.kind === 'alert');
  check('到價列：標題與現價', al.title === '2330 跌破 1,000' && al.last === 1085 && al.label === '到價' && al.id === 'a1');
  const sys = rows.find(r => r.kind === 'sys');
  check(`債券市價超過 ${BOND_STALE_DAYS} 天未更新 → 提醒`, /超過 30 天未更新/.test(sys.title) && /2026-06-01/.test(sys.desc));
  check('30 天內更新過 → 不提醒', !calendarEvents({ ...base, bonds: [{ ...base.bonds[0], lastMark: '2026-06-20' }] }).some(r => r.kind === 'sys'));
  const estB = { ...base.bonds[0], estimated: true };   // 現價為殖利率曲線估算（v2.7.0）：放寬到 90 天才提醒校準
  check('估算中的債券：手動報價 90 天內 → 不提醒', !calendarEvents({ ...base, bonds: [estB] }).some(r => r.kind === 'sys'));
  check('估算中的債券：手動報價超過 90 天 → 提醒校準', calendarEvents({ ...base, bonds: [{ ...estB, lastMark: '2026-03-01' }] }).some(r => r.kind === 'sys' && /超過 90 天未用對帳單報價校準/.test(r.title)));
  check('從未更新市價 → 提醒', calendarEvents({ ...base, bonds: [{ ...base.bonds[0], lastMark: null }] }).some(r => r.kind === 'sys'));
  check('已到期債券不列配息與提醒', !calendarEvents({ ...base, bonds: [{ ...base.bonds[0], matured: true }] }).some(r => r.kind === 'coupon' || r.kind === 'sys'));
  check('已出清（股數 0）不列除息', !calendarEvents({ ...base, stocks: [{ market: 'tw', symbol: '2330', qty: 0, lastPrice: 1085 }] }).some(r => r.kind === 'div'));
  check('空資料 → 空清單', calendarEvents({ stocks: [], bonds: [], divCache: {}, alerts: [], today }).length === 0);
  const hitRows = calendarEvents({ ...base, alerts: [{ ...base.alerts[0], hit: '2026-07-06' }] });
  check('已觸發的提醒排最前面並標示', hitRows[0].kind === 'alert' && hitRows[0].label === '已到價' && /2026-07-06 觸發/.test(hitRows[0].desc));

  check('alertMet：跌破／漲破含等於；無報價不觸發', alertMet({ dir: 'below', price: 1000 }, 1000) && !alertMet({ dir: 'below', price: 1000 }, 1001) &&
    alertMet({ dir: 'above', price: 50 }, 50.5) && !alertMet({ dir: 'above', price: 50 }, null));
  const alerts = [{ id: 'x', market: 'tw', symbol: '2330', dir: 'below', price: 1000, hit: null }, { id: 'y', market: 'us', symbol: 'AAPL', dir: 'above', price: 300, hit: null },
    { id: 'z', market: 'us', symbol: 'NVDA', dir: 'above', price: 1, hit: null }];
  const priceOf = (m, s2) => ({ 2330: 1085, AAPL: 310 })[s2] ?? null;
  const fresh = checkAlerts(alerts, priceOf, today);
  check('checkAlerts：只觸發條件成立者並記下日期', fresh.length === 1 && fresh[0].id === 'y' && alerts[1].hit === today && alerts[0].hit === null && alerts[2].hit === null);
  check('checkAlerts：已觸發的不重複回報', checkAlerts(alerts, priceOf, '2026-07-08').length === 0 && alerts[1].hit === today);

  const md = `## 9. 操作計畫表
| 動作 | 觸發條件與具體價位 | 依據 |
|---|---|---|
| **續抱** | 1,050 之上 | 趨勢未破壞 |
| 加碼 | 回測 1,000～1,020 有守 | 分批、勿一次到位 |
| 減碼 | 跌破 1,000（MA60） | 先減 1/3 控風險 |
| 停損 | 收盤跌破 950，或 3 日內未站回 | 約 -8% |
| 停利 | 突破 1,150 後分批 | 52 週高 |

## 10. 結論
股價 1,085，RSI 61。`;
  const lv = extractPlanLevels(md, 1085);
  const sig = lv.map(l => `${l.dir}:${l.price}:${l.action}`).join(' ');
  check('extractPlanLevels：抓出各列價位與方向' + `（${sig}）`, sig === 'below:1050:續抱 below:1000:加碼 below:1020:加碼 below:950:停損 above:1150:停利');
  check('MA60、百分比、「3 日」「1/3」不被當成價位', !lv.some(l => [60, 3, 8, 1].includes(l.price)));
  check('表格外的數字（1,085、RSI 61）不被抓', !lv.some(l => l.price === 1085 || l.price === 61));
  check('沒有現價時以文字與動作判斷方向', extractPlanLevels('| 停利 | 突破 1,150 | x |\n| 減碼 | 980 | y |', null).map(l => l.dir).join() === 'above,below');
  check('沒有表格 → 空陣列', extractPlanLevels('只有文字 1,000', 100).length === 0 && extractPlanLevels(null).length === 0);

  // v2.16.1：條件欄裡不是價位的數字、同一格多個條件各自的方向
  const lvOf = (rows, px) => extractPlanLevels(rows.map(r => `| ${r[0]} | ${r[1]} | 依據 |`).join('\n'), px).map(l => `${l.dir}:${l.price}:${l.action}`).join(' ');
  check('量比不是價位', lvOf([['加碼', '帶量（量比大於 1）收盤站上 1330（突破 52 週高 1328.74），加 500 股；下跌中不加碼']], 1123.5) === 'above:1330:加碼 above:1328.74:加碼');
  check('試算的損益金額不是價位', lvOf([['停損', '收盤跌破 1000，剩餘全數出場（每股仍獲利約 101 元，合計約 NT$202,400）']], 1123.5) === 'below:1000:停損');
  check('帶正負號的金額不是價位', lvOf([['減碼', '反彈至 120 減 15 股並鎖定 +US$150']], 111.29) === 'above:120:減碼');
  check('指標讀數不是價位（股價和指標同一個量級時）', lvOf([['停損', 'RSI 跌破 40 且收盤跌破 42'], ['加碼', 'KD 低於 20、回測 43.5 有守'], ['停利', 'RSI(14) > 70 後站上 50']], 45) === 'below:42:停損 below:43.5:加碼 above:50:停利');
  check('千分位的股數整個去掉（不留下「2」）', lvOf([['續抱', '維持 2,000 股，跌破 1,040 才減碼']], 1123.5) === 'below:1040:續抱');
  check('日期與季度不是價位', lvOf([['減碼', '2027-01-14 除息前跌破 1,080'], ['加碼', 'Q4 財報後站上 1,200'], ['觀望', '2027 年 Q1 前守住 1,050']], 1123.5) === 'below:1080:減碼 above:1200:加碼 below:1050:觀望');
  check('「約」「接近」後面的價位保留完整（不會只剩 50）', lvOf([['加碼', '回檔至約 1,050 分批買'], ['減碼', '接近 1,230 壓力先減']], 1123.5) === 'below:1050:加碼 above:1230:減碼');
  check('同一格兩個條件：方向各看各的子句', lvOf([['減碼', '① 反彈至 1200～1230 遇壓（長上影或量縮），賣 500 股；② 收盤跌破 1040，再賣 500 股']], 1123.5) === 'above:1200:減碼 above:1230:減碼 below:1040:減碼');
  check('「突破 X 或跌破 Y」各自成方向', lvOf([['觀望', '突破 1,200 或跌破 1,000 再決定']], 1123.5) === 'above:1200:觀望 below:1000:觀望');
  check('別的子句出現「停損」不影響區間上緣的方向', lvOf([['續抱', '收盤在 35.00～36.68 之間，未觸發加碼、減碼、停損者維持不動']], 35.34) === 'below:35:續抱 above:36.68:續抱');
  check('補充說明的子句不取（股數變化、試算價、新均價）', lvOf([['加碼', '收盤回落至 102.50～104.00 且量比低於 0.7 止穩時，加 10 股（持股 50→60，以 103.25 試算，新均價約 91.40）']], 111.29) === 'below:102.5:加碼 below:104:加碼');
  check('帶觸發字眼的後續子句照取', lvOf([['減碼', '第一段：反彈至 119.70～125.00 減 20 股（約 40%，以 122 試算實現約 US$659）；第二段：觸及 129.30～136.45 再減 10 股']], 111.29) === 'above:119.7:減碼 above:125:減碼 above:129.3:減碼 above:136.45:減碼');
  check('區間列裡附帶的停損價也抓到', lvOf([['進場區間', '分兩到三批在 102.5～105 承接；收盤跌破 97.4 即停損出場（距 102.5 約 5.1 元，約 0.9 ATR）']], 111.29) === 'below:102.5:進場 below:105:進場 below:97.4:進場');
  check('離現價太遠的數字排除（現價的 1/3～3 倍之外）', lvOf([['停利', '站上 1,300、3,400、370、4,000 分批']], 1123.5) === 'above:1300:停利' && lvOf([['停利', '站上 3,300 與 380']], 1123.5) === 'above:3300:停利 above:380:停利');
  check('沒有現價時，以候選價位的中位數判斷合理範圍', lvOf([['停利', '突破 1,150'], ['減碼', '980'], ['停損', '跌破 950、帳上 190000']], null) === 'above:1150:停利 below:980:減碼 below:950:停損');
  check('一格最多 4 個價位', lvOf([['減碼', '站上 120～121；站上 122～123；站上 124～125']], 111.29) === 'above:120:減碼 above:121:減碼 above:122:減碼 above:123:減碼');
  check('季線、月線前的價位：季線保留', lvOf([['停損', '跌破 1,050 季線']], 1123.5) === 'below:1050:停損');
}

// ── 再平衡試算 ──
{
  const { rebalance, normTargets, REB_DEFAULT } = T;
  const cur = { tw: 2170000, us: 201929, bond: 322400 }, total = 2694329;
  let r = rebalance(cur, { tw: 60, us: 25, bond: 15 }, false);
  const d = Object.fromEntries(r.rows.map(x => [x.market, Math.round(x.delta)]));
  check('一般再平衡：台股賣 553,403、美股買 471,653、債券買 81,749', r.ok && d.tw === -553403 && d.us === 471653 && d.bond === 81749);
  check('買賣金額相抵為 0、不需新資金', Math.abs(r.rows.reduce((s, x) => s + x.delta, 0)) < 1e-6 && r.newCash === 0);
  check('目前占比', r.rows.map(x => x.curPct.toFixed(1)).join() === '80.5,7.5,12.0');
  r = rebalance(cur, { tw: 60, us: 25, bond: 15 }, true);
  const need = 2170000 / 0.6 - total;
  check('只用新資金：需投入＝最超配市場回到目標所需', r.ok && near(r.newCash, need) && near(r.rows[0].delta, 0));
  check('只用新資金：沒有任何賣出、買進合計＝新資金', r.rows.every(x => x.delta >= 0) && near(r.rows.reduce((s, x) => s + x.delta, 0), need, 1e-3));
  check('只用新資金：調整後比例符合目標', r.rows.every(x => near((x.cur + x.delta) / (total + r.newCash) * 100, x.tgtPct, 1e-6)));
  r = rebalance(cur, { tw: 50, us: 30, bond: 30 }, false);
  check('目標合計不是 100% → 不試算並回報合計', !r.ok && r.reason === 'sum' && r.sumT === 110 && r.rows[0].delta === null);
  r = rebalance(cur, { tw: 100, us: 0, bond: 0 }, true);
  check('不賣出但目標 0% 的市場有部位 → 無法達成', !r.ok && r.reason === 'nosell' && r.market === 'us');
  r = rebalance({ tw: 0, us: 0, bond: 0 }, REB_DEFAULT, false);
  check('無持倉 → empty', !r.ok && r.reason === 'empty');
  r = rebalance({ tw: 100, us: 0, bond: 0 }, { tw: 50, us: 50, bond: 0 }, false);
  check('目前沒有的市場也能設目標（買進）', r.ok && r.rows[1].delta === 50 && r.rows[0].delta === -50 && r.rows[2].delta === 0);
  r = rebalance({ tw: 60, us: 25, bond: 15 }, REB_DEFAULT, true);
  check('已符合目標 → 全部不需調整', r.ok && r.newCash === 0 && r.rows.every(x => x.delta === 0));
  check('normTargets：缺值／負值／非數字用預設', JSON.stringify(normTargets({ tw: 70, us: -5, bond: 'x' })) === JSON.stringify({ tw: 70, us: 25, bond: 15 }) && JSON.stringify(normTargets(undefined)) === JSON.stringify(REB_DEFAULT));
}

// ── 再平衡試算：納入可運用資金 ──
{
  const { rebalance } = T;
  const cur = { tw: 2170000, us: 201929, bond: 322400 }, total = 2694329, tg = { tw: 60, us: 25, bond: 15 };
  const sum = r => r.rows.reduce((s, x) => s + x.delta, 0);
  let r = rebalance(cur, tg, false, 300000);
  check('可買可賣＋資金：買進合計比賣出多出這筆資金', r.ok && near(sum(r), 300000, 1e-3) && r.cash === 300000 && !r.partial);
  check('可買可賣＋資金：調整後比例符合目標', r.rows.every(x => near((x.cur + x.delta) / (total + 300000) * 100, x.tgtPct, 1e-6)));
  const need = 2170000 / 0.6 - total;
  r = rebalance(cur, tg, true, 1500000);
  check('只買不賣＋資金足夠：全數投入、沒有賣出、比例達標', r.ok && !r.partial && r.short === 0 && r.rows.every(x => x.delta >= 0) &&
    near(sum(r), 1500000, 1e-3) && r.rows.every(x => near((x.cur + x.delta) / (total + 1500000) * 100, x.tgtPct, 1e-6)));
  r = rebalance(cur, tg, true, 300000);
  check('只買不賣＋資金不足：標示 partial 與缺口', r.ok && r.partial && near(r.newCash, need) && near(r.short, need - 300000));
  check('資金不足：只買進、合計剛好用完資金、超配的市場不動', r.rows.every(x => x.delta >= 0) && near(sum(r), 300000, 1e-3) && r.rows[0].delta === 0);
  check('資金不足：缺口較大的市場買得較多', r.rows[1].delta > r.rows[2].delta && r.rows[2].delta > 0);
  const a = rebalance(cur, tg, true), b = rebalance(cur, tg, true, 0), c = rebalance(cur, tg, false, -5);
  check('資金為 0／負數／未給 → 與原本行為相同', JSON.stringify(a.rows) === JSON.stringify(b.rows) && b.cash === 0 && c.cash === 0 && near(sum(c), 0, 1e-6));
}

// ── 可運用資金（現金帳） ──
{
  const { normCash, idTime, cashCounts, cashLedger, cashMaxShares, CASH_CCYS } = T;
  check('餘額欄位留空或填 0（含 0.0、空白）＝不提供；正數才算有填', ['', '  ', '0', '0.0', ' 0 ', null, undefined].every(T.cashBlank) && !T.cashBlank('1') && !T.cashBlank('0.5') && !T.cashBlank('350000'));
  check('幣別：台幣、美元', CASH_CCYS.join() === 'TWD,USD');
  let c = normCash(undefined);
  check('未設定：兩個幣別 amt 皆為 null、預設提供給 AI', c.TWD.amt === null && c.USD.amt === null && c.ai === true && c.TWD.reserve === 0);
  c = normCash({ ai: false, TWD: { amt: 0, date: '2026-11-01', ts: 5, reserve: '20000' }, USD: { amt: '', date: '2026-11-01' } });
  check('基準為 0 仍是有效設定（併入現金流後可能出現）；空字串＝未設定', c.TWD.amt === 0 && c.TWD.date === '2026-11-01' && c.TWD.ts === 5 && c.TWD.reserve === 20000 && c.USD.amt === null && c.ai === false);
  check('沒有日期或金額不是數字 → 視為未設定', normCash({ TWD: { amt: 100 } }).TWD.amt === null && normCash({ TWD: { amt: 'x', date: '2026-11-01' } }).TWD.amt === null);
  check('保留金額負數／非數字 → 0', normCash({ TWD: { amt: 1, date: '2026-11-01', reserve: -3 } }).TWD.reserve === 0);

  const t0 = Date.parse('2026-11-01T04:00:00Z'), mkId = ms => ms.toString(36) + 'abcde';
  check('idTime：由交易 id 還原登錄時間', idTime(mkId(t0)) === t0);
  check('idTime：範例資料等其他格式回 0', idTime('demo_t1') === 0 && idTime('') === 0 && idTime(undefined) === 0);

  const base = { amt: 500000, date: '2026-11-01', ts: t0, reserve: 50000 };
  check('基準日之前不算、之後才算', !cashCounts({ date: '2026-10-31', created: t0 + 9e9 }, base) && cashCounts({ date: '2026-11-02', created: 0 }, base));
  check('基準日當天：設定餘額之後才登錄的才算', cashCounts({ date: '2026-11-01', created: t0 + 1 }, base) && !cashCounts({ date: '2026-11-01', created: t0 - 1 }, base) && !cashCounts({ date: '2026-11-01' }, base));

  const flows = [
    { date: '2025-11-14', kind: 'buy', amount: -1021454, label: '舊買進（補登）' },
    { date: '2026-11-10', kind: 'buy', amount: -100143, label: '買進' },
    { date: '2026-11-20', kind: 'div', amount: 4500, label: '股息' },
    { date: '2026-11-25', kind: 'sell', amount: 60000, label: '賣出' },
    { date: '2026-12-31', kind: 'buy', amount: -999, label: '未來日期' },
    { date: '2026-11-12', kind: 'buy', amount: 0, label: '零金額' },
  ];
  let L = cashLedger(base, flows, '2026-11-27');
  check('餘額＝基準＋基準日後的現金流（舊交易、未來日期不計）', L.set && L.balance === 500000 - 100143 + 4500 + 60000 && L.items.length === 3);
  check('可運用資金＝餘額−保留金額', L.avail === L.balance - 50000 && L.reserve === 50000);
  check('買進／賣出／收入分項與淨額', L.buy === -100143 && L.sell === 60000 && L.income === 4500 && L.net === -35643);
  check('明細由新到舊', L.items.map(f => f.date).join() === '2026-11-25,2026-11-20,2026-11-10');
  check('刪掉一筆交易 → 餘額自動回復（推導而非逐筆扣款）', cashLedger(base, flows.filter(f => f.label !== '買進'), '2026-11-27').balance === 564500);
  L = cashLedger({ amt: 50000, date: '2026-11-01', ts: t0, reserve: 0 }, flows, '2026-11-27');
  check('買進超過現金 → 餘額為負、標示 negative、可運用資金為 0', L.balance === 14357 && !L.negative && cashLedger({ amt: 20000, date: '2026-11-01', ts: t0, reserve: 0 }, flows, '2026-11-27').negative &&
    cashLedger({ amt: 20000, date: '2026-11-01', ts: t0, reserve: 0 }, flows, '2026-11-27').avail === 0);
  check('保留金額大於餘額 → 可運用資金為 0（不為負）', cashLedger({ amt: 30000, date: '2026-11-26', ts: t0, reserve: 50000 }, [], '2026-11-27').avail === 0);
  L = cashLedger({ amt: 0, date: '2026-11-01', ts: t0, reserve: 0 }, [], '2026-11-27');
  check('餘額 0：有設定、可運用資金 0', L.set && L.balance === 0 && L.avail === 0);
  L = cashLedger(normCash(undefined).TWD, flows, '2026-11-27');
  check('未設定 → set 為 false、餘額為 null', L.set === false && L.balance === null && L.avail === null && L.items.length === 0);
  check('美元保留到小數兩位', cashLedger({ amt: 1000.1, date: '2026-11-01', ts: 0, reserve: 0 }, [{ date: '2026-11-05', kind: 'buy', amount: -235.107 }], '2026-11-27').balance === 764.99);

  check('可買股數：台股含買進手續費', cashMaxShares(364313, 1085, 0.1425) === 335 && 335 * 1085 * 1.001425 <= 364313 && 336 * 1085 * 1.001425 > 364313);
  check('可買股數：美股無條件捨去；資金或價格為 0 → 0', cashMaxShares(5000, 310.66, 0) === 16 && cashMaxShares(0, 100, 0) === 0 && cashMaxShares(1000, 0, 0) === 0);
}

// ── 稅務／二代健保試算 ──
{
  const { taxEstimate, normTax, TAX_DEFAULT, TAX_LABELS } = T;
  check('預設參數：2.11%／2 萬／1,000 萬／8.5%／8 萬／28%／100 萬／750 萬／20%', JSON.stringify(TAX_DEFAULT) ===
    JSON.stringify({ nhiRate: 2.11, nhiMin: 20000, nhiMax: 10000000, creditRate: 8.5, creditCap: 80000, sepRate: 28, osThreshold: 1000000, amtExempt: 7500000, amtRate: 20 }));
  check('每個參數都有中文標籤', Object.keys(TAX_DEFAULT).every(k => TAX_LABELS[k]));
  let r = taxEstimate({ twDivs: [4500], osDiv: 0, osInterest: 6175, osGain: 0, marginalRate: null });
  check('單筆未達 2 萬 → 補充保費 0', r.twDivTotal === 4500 && r.nhi === 0 && r.nhiCount === 0);
  check('合併抵減 8.5% ＝ 382.5、分開 28% ＝ 1,260', near(r.credit, 382.5) && near(r.sepTax, 1260));
  check('未填綜所稅率 → 不下結論', r.combineTax === null && r.better === null);
  check('海外所得未達 100 萬 → 免計入', r.osTotal === 6175 && r.osReport === false);
  r = taxEstimate({ twDivs: [20000, 19999, 100000], marginalRate: 12 });
  check('補充保費逐筆計：只有達 2 萬的兩筆（422 + 2,110）', r.nhi === 422 + 2110 && r.nhiCount === 2 && r.twDivCount === 3);
  check('稅率 12%：合併 = 股利 × 12% − 抵減，較有利', near(r.combineTax, 139999 * 0.12 - 139999 * 0.085) && r.better === 'combine');
  r = taxEstimate({ twDivs: [2000000], marginalRate: 40 });
  check('抵減上限 8 萬', r.credit === 80000);
  check('高稅率大額股利 → 分開計稅較有利', near(r.combineTax, 800000 - 80000) && near(r.sepTax, 560000) && r.better === 'separate');
  r = taxEstimate({ twDivs: [50000], marginalRate: 5 });
  check('低稅率：抵減大於稅額 → 合併計稅為負（退稅）', r.combineTax < 0 && r.better === 'combine');
  r = taxEstimate({ twDivs: [20000000] });
  check('補充保費單次上限 1,000 萬', r.nhi === Math.round(10000000 * 0.0211));
  r = taxEstimate({ osDiv: 300000, osInterest: 200000, osGain: 600000 });
  check('海外所得合計達 100 萬 → 需計入', r.osTotal === 1100000 && r.osReport === true && r.osOverExempt === false);
  r = taxEstimate({ osDiv: 300000, osInterest: 200000, osGain: -900000 });
  check('海外交易損失不抵股息與債息', r.osGain === 0 && r.osTotal === 500000 && r.osReport === false);
  r = taxEstimate({ twDivs: [30000], params: { nhiRate: 3, nhiMin: 50000, creditRate: 10 } });
  check('參數可調：費率、門檻、抵減率', r.nhi === 0 && near(r.credit, 3000));
  check('normTax：缺值／負值／空字串用預設', normTax({ nhiRate: -1, sepRate: '', creditCap: 90000 }).nhiRate === 2.11 && normTax({ sepRate: '' }).sepRate === 28 && normTax({ creditCap: 90000 }).creditCap === 90000);
  check('沒有任何資料 → 全為 0', (() => { const z = taxEstimate({}); return z.twDivTotal === 0 && z.nhi === 0 && z.osTotal === 0 && z.better === null; })());
}

console.log(`\nplanning: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

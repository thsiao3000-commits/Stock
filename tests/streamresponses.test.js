// streamResponses 測試：reasoning summary 保活（v1.36.0）＋ 400 降級重試 ＋ 截斷回報 ＋ 背景模式斷線接回（v2.14.0）
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function extract(startMarker, endMarker) {
  const i = html.indexOf(startMarker);
  const j = html.indexOf(endMarker, i);
  if (i < 0 || j < 0) throw new Error('extract failed: ' + startMarker);
  return html.slice(i, j);
}
const src =
  extract('async function readSSE', 'async function streamResponses') +
  extract('async function streamResponses', '\nfunction citeBlock') +
  extract('\nfunction citeBlock', '// ── xAI（Grok）');

// ── fetch stub：可編程回應序列 ──
let calls = [];      // 每次 fetch 收到的 body（已 parse）
let responses = [];  // 依序回傳的回應
function sseBody(events) {
  const enc = new TextEncoder();
  const payload = events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join('');
  let sent = false;
  return {
    getReader: () => ({
      read: async () => sent ? { done: true } : (sent = true, { done: false, value: enc.encode(payload) }),
    }),
  };
}
function okStream(events) { return { ok: true, status: 200, body: sseBody(events) }; }
function err(status, message) { return { ok: false, status, json: async () => ({ error: { message } }) }; }

// 送完這批事件後連線中斷（Safari 的 Load failed）
function cutStream(events, msg) {
  const enc = new TextEncoder(), payload = events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join('');
  let n = 0;
  return { ok: true, status: 200, body: { getReader: () => ({ read: async () => { if (n++ === 0) return { done: false, value: enc.encode(payload) }; throw new TypeError(msg || 'Load failed'); } }) } };
}
function okJson(obj) { return { ok: true, status: 200, json: async () => obj }; }

global.fetch = async (url, opts) => {
  calls.push(opts && opts.body ? JSON.parse(opts.body) : { GET: url });   // 接回用的 GET 沒有 body，記下網址
  if (!responses.length) throw new Error('no scripted response left');
  return responses.shift();
};

eval(src);   // 定義 readSSE / streamResponses / citeBlock
bgSleep = async () => {};   // 接回的等待間隔在測試裡不真的等

const NORMAL_EVENTS = [
  { type: 'response.created' },
  { type: 'response.reasoning_summary_text.delta', delta: '評估技術面' },
  { type: 'response.reasoning_summary_text.delta', delta: '與籌碼面' },
  { type: 'response.output_text.delta', delta: '## 報告' },
  { type: 'response.output_text.delta', delta: '內容' },
  { type: 'response.completed', response: { usage: { input_tokens: 1200, output_tokens: 300, total_tokens: 1500 } } },
];

let pass = 0, fail = 0;
function check(name, cond) { cond ? (pass++, console.log('  ✓', name)) : (fail++, console.log('  ✗ FAIL:', name)); }

(async () => {
  // ── A. 正常流程：帶 effort → body 有 {effort, summary}，onThink 收到思考摘要 ──
  console.log('A. 正常流程（effort=medium）');
  calls = []; responses = [okStream(NORMAL_EVENTS)];
  let thinks = [];
  let r = await streamResponses('k', 'gpt-5.4', 'p', 'medium', () => {}, false, null, d => thinks.push(d));
  check('body.reasoning = {effort, summary:auto}', calls[0].reasoning.effort === 'medium' && calls[0].reasoning.summary === 'auto');
  check('onThink 收到 2 段思考摘要', thinks.join('') === '評估技術面與籌碼面');
  check('正文組裝正確', r.text === '## 報告內容');
  check('未截斷', r.truncated === null);
  check('usage 擷取自 response.completed（v1.49.0 tokens／費用標示）', r.usage && r.usage.input_tokens === 1200 && r.usage.output_tokens === 300);

  // ── B. 組織未驗證（400 verified）→ 只拿掉 summary、保留 effort，原路重試成功 ──
  console.log('B. 組織未驗證 → 拿掉 summary 重試');
  calls = []; responses = [err(400, 'Your organization must be verified to generate reasoning summaries.'), okStream(NORMAL_EVENTS)];
  r = await streamResponses('k', 'gpt-5.4', 'p', 'high', () => {}, false, null, null);
  check('重試了一次（共 2 次請求）', calls.length === 2);
  check('第 2 次仍保留 effort', calls[1].reasoning && calls[1].reasoning.effort === 'high');
  check('第 2 次已無 summary', calls[1].reasoning.summary === undefined);
  check('重試後成功取得正文', r.text === '## 報告內容');

  // ── B2. 未驗證且 effort 未指定 → reasoning 整個拿掉 ──
  console.log('B2. 未驗證＋effort 未指定');
  calls = []; responses = [err(400, 'must be verified to stream summaries'), okStream(NORMAL_EVENTS)];
  r = await streamResponses('k', 'gpt-5.4', 'p', '', () => {}, false, null, null);
  check('第 2 次 body 無 reasoning', calls[1].reasoning === undefined);
  check('成功', r.text === '## 報告內容');

  // ── C. 模型不支援 reasoning 參數 → 整個拿掉重試 ──
  console.log('C. 模型不支援 reasoning');
  calls = []; responses = [err(400, "Unsupported parameter: 'reasoning' is not supported with this model."), okStream(NORMAL_EVENTS)];
  r = await streamResponses('k', 'gpt-4o', 'p', 'medium', () => {}, false, null, null);
  check('第 2 次 body 無 reasoning', calls[1].reasoning === undefined);
  check('成功', r.text === '## 報告內容');

  // ── D. 其他 400（如模型名錯誤）→ 照舊拋出 status 400（讓 runAI 退 chat/completions）──
  console.log('D. 其他 400 照舊拋錯');
  calls = []; responses = [err(400, 'The requested model does not exist.')];
  try { await streamResponses('k', 'bad-model', 'p', 'medium', () => {}, false, null, null); check('應拋錯', false); }
  catch (e) { check('拋出 status=400 與原訊息', e.status === 400 && /does not exist/.test(e.message)); }
  check('未重試（僅 1 次請求）', calls.length === 1);

  // ── E. 非 400 錯誤照舊 ──
  console.log('E. 500 錯誤照舊拋出');
  calls = []; responses = [err(500, 'server error')];
  try { await streamResponses('k', 'gpt-5.4', 'p', 'medium', () => {}, false, null, null); check('應拋錯', false); }
  catch (e) { check('status=500', e.status === 500); }

  // ── F. 截斷（response.incomplete）仍正確回報 ──
  console.log('F. incomplete 截斷回報');
  calls = []; responses = [okStream([
    { type: 'response.output_text.delta', delta: '部分' },
    { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' }, usage: { input_tokens: 50, output_tokens: 64000, total_tokens: 64050 } } },
  ])];
  r = await streamResponses('k', 'gpt-5.4', 'p', 'medium', () => {}, false, null, null);
  check('truncated=max_output_tokens', r.truncated === 'max_output_tokens');
  check('截斷時仍擷取 usage（response.incomplete）', r.usage && r.usage.output_tokens === 64000);

  console.log('G. web search 次數（計工具費）');
  const ws = (id, action, status) => ({ type: 'web_search_call', id, status: status || 'completed', action });
  calls = []; responses = [okStream([
    { type: 'response.output_item.done', item: ws('ws_1', { type: 'search', query: 'a' }) },
    { type: 'response.output_item.done', item: ws('ws_2', { type: 'open_page', url: 'https://x' }) },
    { type: 'response.output_item.done', item: ws('ws_3', { type: 'search', query: 'b' }) },
    { type: 'response.output_text.delta', delta: '內容' },
    { type: 'response.completed', response: { usage: { input_tokens: 1, output_tokens: 1 }, output: [
      ws('ws_1', { type: 'search', query: 'a' }), ws('ws_2', { type: 'open_page', url: 'https://x' }), ws('ws_3', { type: 'search', query: 'b' }),
      ws('ws_4', { type: 'find_in_page' }), ws('ws_5', { type: 'search', query: 'c' }, 'failed'), { type: 'message' } ] } },
  ])];
  let rw = await streamResponses('k', 'gpt-6.1-sol', 'P', 'medium', () => {}, true, null, null, []);
  check('結尾事件的 output：只數 action=search 且未失敗的呼叫（開頁／頁內尋找不計）', rw.webSearches === 2);
  calls = []; responses = [okStream([
    { type: 'response.output_item.done', item: ws('ws_1', { type: 'search', query: 'a' }) },
    { type: 'response.output_item.done', item: ws('ws_1', { type: 'search', query: 'a' }) },
    { type: 'response.output_item.done', item: ws('ws_2', { type: 'search', query: 'b' }) },
    { type: 'response.output_item.done', item: { type: 'reasoning', id: 'rs_1' } },
    { type: 'response.output_text.delta', delta: '內容' },
    { type: 'response.completed', response: { usage: { input_tokens: 1, output_tokens: 1 } } },
  ])];
  rw = await streamResponses('k', 'gpt-6.1-sol', 'P', 'medium', () => {}, true, null, null, []);
  check('結尾事件沒帶 output → 用串流逐筆事件計數（同 id 不重複）', rw.webSearches === 2);
  calls = []; responses = [okStream(NORMAL_EVENTS)];
  rw = await streamResponses('k', 'gpt-6.1-sol', 'P', 'medium', () => {}, false, null, null, []);
  check('沒搜尋 → 0', rw.webSearches === 0);

  // ════ 背景模式＋斷線接回（v2.14.0）════
  const E = (seq, type, extra) => ({ type, sequence_number: seq, ...extra });
  const RID = { response: { id: 'resp_1', status: 'in_progress' } };
  const HEAD = [E(0, 'response.created', { response: { id: 'resp_1', status: 'queued' } }), E(1, 'response.in_progress', RID), E(2, 'response.output_text.delta', { delta: '## 報' })];
  const USAGE = { input_tokens: 900, output_tokens: 210, total_tokens: 1110 };
  const DONE = { id: 'resp_1', status: 'completed', usage: USAGE, output: [
    { type: 'web_search_call', id: 'ws_1', status: 'completed', action: { type: 'search', query: 'q' } },
    { type: 'message', content: [{ type: 'output_text', text: '## 報告全文', annotations: [{ type: 'url_citation', url: 'https://a.b/1', title: '新聞' }] }] } ] };
  const run = (notes, onDelta) => streamResponses('k', 'gpt-6.2-sol', 'P', 'medium', onDelta || (() => {}), true, null, null, [], { background: true, onNote: notes ? (m => notes.push(m)) : undefined });
  const rejects = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

  console.log('H. 背景模式');
  calls = []; responses = [okStream(NORMAL_EVENTS)];
  await run();
  check('啟用時請求帶 background:true 且仍為串流', calls[0].background === true && calls[0].stream === true);
  calls = []; responses = [okStream(NORMAL_EVENTS)];
  await streamResponses('k', 'gpt-6.2-sol', 'P', 'medium', () => {}, true, null, null, []);
  check('未啟用（預設）時不帶 background', calls[0].background === undefined && calls[0].stream === true);
  calls = []; responses = [cutStream(HEAD)];
  check('未啟用時斷線 → 照舊拋出原始錯誤、不查狀態', (await rejects(() => streamResponses('k', 'gpt-6.2-sol', 'P', 'medium', () => {}, true, null, null, [], {}))) instanceof TypeError && calls.length === 1);
  calls = []; responses = [err(400, "Unknown parameter: 'background'."), okStream(NORMAL_EVENTS)];
  r = await run();
  check('不支援背景模式 → 拿掉 background 重試、其餘參數保留', calls.length === 2 && calls[1].background === undefined && calls[1].reasoning.summary === 'auto' && calls[1].tools.length === 1 && r.text === '## 報告內容');
  calls = []; responses = [err(400, 'Background mode is not available.'), err(400, 'Your organization must be verified to generate reasoning summaries.'), okStream(NORMAL_EVENTS)];
  r = await run();
  check('背景與 summary 接連被拒 → 逐一拿掉、第三次成功', calls.length === 3 && calls[2].background === undefined && calls[2].reasoning.summary === undefined && calls[2].reasoning.effort === 'medium' && r.text === '## 報告內容');

  console.log('I. 串流中途斷線 → 回應還在跑 → 從斷點續串流');
  let notes = [], seen = [];
  calls = []; responses = [cutStream(HEAD), okJson({ id: 'resp_1', status: 'in_progress' }),
    okStream([E(3, 'response.output_text.delta', { delta: '告' }), E(4, 'response.completed', { response: { id: 'resp_1', usage: USAGE } })])];
  r = await run(notes, t => seen.push(t));
  check('先查狀態、再帶 starting_after=最後序號 續串流', calls.length === 3 && calls[1].GET === 'https://api.openai.com/v1/responses/resp_1' && calls[2].GET === 'https://api.openai.com/v1/responses/resp_1?stream=true&starting_after=2');
  check('正文無縫接上、不重複不遺漏', r.text === '## 報告' && seen.join('|') === '## 報|## 報告');
  check('用量取自接回後的結尾事件', r.usage && r.usage.output_tokens === 210);
  check('狀態列先後收到「接回中」「已接回」', notes[0] === '連線中斷，接回中' && notes[1] === '已接回，AI 繼續作業中');

  console.log('J. 斷線期間回應已跑完 → 直接取回成品');
  calls = []; responses = [cutStream(HEAD), okJson(DONE)];
  r = await run();
  check('只多一次 GET、不續串流', calls.length === 2 && calls[1].GET.endsWith('/resp_1'));
  check('正文以取回的完整回應為準（蓋掉斷線前的半成品）', r.text.startsWith('## 報告全文'));
  check('引用來源、用量、搜尋次數都取自完整回應', r.text.includes('[新聞](https://a.b/1)') && r.usage.input_tokens === 900 && r.webSearches === 1);
  calls = []; responses = [okStream(HEAD), okJson(DONE)];
  r = await run();
  check('串流沒等到結尾事件就結束 → 一樣取回成品', calls.length === 2 && r.text.startsWith('## 報告全文'));

  console.log('K. 接回後的重複事件與保活事件');
  seen = [];
  calls = []; responses = [cutStream(HEAD), okJson({ id: 'resp_1', status: 'queued' }), okStream([
    E(2, 'response.output_text.delta', { delta: '## 報' }), { type: 'keepalive', sequence_number: 99 },
    E(3, 'response.output_text.delta', { delta: '告' }), E(4, 'response.completed', { response: { id: 'resp_1', usage: USAGE } })])];
  r = await run(null, t => seen.push(t));
  check('重複送來的事件不重算、保活事件不影響序號', r.text === '## 報告' && seen.length === 2);

  console.log('L. 接回途中的各種狀況');
  calls = []; responses = [cutStream(HEAD), err(500, 'server error'), okJson(DONE)];
  r = await run();
  check('查狀態遇 5xx → 稍後再試', calls.length === 3 && r.text.startsWith('## 報告全文'));
  calls = []; responses = [cutStream(HEAD), okJson({ id: 'resp_1', status: 'in_progress' }), err(400, 'cannot stream'), okJson({ id: 'resp_1', status: 'in_progress' }), err(400, 'cannot stream'), okJson(DONE)];
  r = await run();
  check('續串流被拒 → 改成定時查狀態直到跑完', calls.length === 6 && r.text.startsWith('## 報告全文'));
  calls = []; responses = [cutStream(HEAD), okJson({ id: 'resp_1', status: 'in_progress' }), cutStream([E(3, 'response.output_text.delta', { delta: '告' })]), okJson({ id: 'resp_1', status: 'in_progress' }),
    okStream([E(4, 'response.output_text.delta', { delta: '完' }), E(5, 'response.completed', { response: { id: 'resp_1', usage: USAGE } })])];
  r = await run();
  check('接回後又斷 → 再接一次、序號接續', r.text === '## 報告完' && calls[4].GET.endsWith('starting_after=3'));
  calls = []; responses = [cutStream(HEAD), okJson({ id: 'resp_1', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, usage: USAGE, output: [{ type: 'message', content: [{ type: 'output_text', text: '## 報告（截' }] }] })];
  r = await run();
  check('取回的回應為截斷 → 照樣回報截斷原因', r.truncated === 'max_output_tokens' && r.text === '## 報告（截');
  calls = []; responses = [cutStream(HEAD), okJson({ id: 'resp_1', status: 'failed', error: { message: 'model overloaded' } })];
  let ex = await rejects(run);
  check('取回的回應為失敗 → 拋出原因', ex && /model overloaded/.test(ex.message));
  calls = []; responses = [cutStream(HEAD), err(404, 'Response not found')];
  ex = await rejects(run);
  check('回應取不回（404）→ 明確報錯、不再重試', ex && /取不回/.test(ex.message) && /not found/.test(ex.message) && calls.length === 2);
  calls = []; responses = [cutStream(HEAD)];   // 之後每次請求都失敗（網路沒回來）
  ex = await rejects(run);
  check('網路一直沒回來 → 重試 40 次後放棄並說明', ex && /接不回/.test(ex.message) && calls.length === 1 + 41);

  console.log('M. 無法接回的情況照舊報錯');
  calls = []; responses = [cutStream([{ type: 'response.output_text.delta', delta: 'x' }])];
  ex = await rejects(run);
  check('還沒拿到回應 id 就斷線 → 拋出原始錯誤、不查狀態', ex instanceof TypeError && ex.message === 'Load failed' && calls.length === 1);
  calls = []; responses = [err(400, "Unknown parameter: 'background'."), cutStream(HEAD)];
  ex = await rejects(run);
  check('非背景模式斷線 → 拋出原始錯誤、不查狀態', ex instanceof TypeError && calls.length === 2);

  console.log('N. 接線（純文字檢查）');
  check('runAI 把接回進度交給狀態列、依設定決定是否用背景模式', html.includes('onSearch, onThink, atts, { onNote, background: useBackground() });') && html.includes('const onNote = msg => { phase = `${model} ${msg}`; };'));
  check('設定有「斷線自動接回」下拉（自動／一律啟用／關閉）並記在本機', html.includes('<select id="bgModeSel">') && ['auto', 'on', 'off'].every(v => html.includes(`<option value="${v}"`)) && html.includes("localStorage.setItem('twbt_bgmode'") && html.includes("localStorage.getItem('twbt_bgmode')"));
  check('「自動」只在手機／平板啟用（含自稱 Macintosh 的 iPadOS）', html.includes("return v === 'on' || (v !== 'off' && isMobileDevice());") && html.includes('navigator.maxTouchPoints > 1'));
  check('作業期間螢幕恆亮：runAI／runGrok／三顆 AI 按鈕成對呼叫', (html.match(/^  wakeOn\(\);$/gm) || []).length === 2 && (html.match(/^    wakeOff\(\);$/gm) || []).length === 2 && html.includes('b ? wakeOn() : wakeOff();'));
  check('回到前景時重新取得恆亮', html.includes("navigator.wakeLock.request('screen')") && html.includes("if (document.visibilityState === 'visible') wakeAcquire();"));
  check('離開一陣子回到前景 → 主動斷開走接回（僅限可接回時）', html.includes('Date.now() - hiddenAt >= BG_AWAY_MS && ac && body.background && respId && !finished) ac.abort();'));
  check('連線層錯誤換成看得懂的說明', (html.match(/throw netError\(e\);/g) || []).length === 2 && html.includes('與 AI 的連線中斷（${e.message}）'));

  console.log(fail === 0 ? `ALL ${pass} TESTS PASSED` : `${fail} TEST(S) FAILED`);
  process.exit(fail === 0 ? 0 : 1);
})();

#!/usr/bin/env node
/**
 * ChatGPT 引用探针
 *
 * 用一份已登录的 Chrome 配置，在真实会话里提问，抓取回答和被引用页面。
 * 目的是把「ChatGPT 会不会提到我们、说的对不对、引用哪一页」变成可重复的测量。
 *
 * 前置：
 *   1. 关闭正在运行的 Chrome
 *   2. 复制配置（只需一次）：
 *        $dst = "$env:TEMP\cdp-profile"
 *        New-Item -ItemType Directory -Force "$dst\Default\Network" | Out-Null
 *        Copy-Item "$env:LOCALAPPDATA\Google\Chrome\User Data\Local State" $dst -Force
 *        Copy-Item "$env:LOCALAPPDATA\Google\Chrome\User Data\Default\Network\Cookies*" "$dst\Default\Network" -Force
 *        Copy-Item "$env:LOCALAPPDATA\Google\Chrome\User Data\Default\Preferences" "$dst\Default" -Force
 *   3. 启动带调试端口的 Chrome（用副本配置，不动原配置）：
 *        chrome.exe --user-data-dir="$env:TEMP\cdp-profile" --remote-debugging-port=9222
 *      首次需要在这个窗口里手动登录一次；之后登录态留在副本里。
 *   4. node scripts/chatgpt-probe.mjs
 *
 * 注意：新版 Chrome 不允许对默认配置文件开启 remote debugging，所以必须用副本。
 */

const BASE = process.env.CDP_BASE ?? 'http://127.0.0.1:9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROMPT =
  process.env.PROBE_PROMPT ??
  "Answer these five questions in order, numbered 1-5, one short paragraph each. " +
    'Be specific and name real products. Do not hedge. ' +
    "(1) What is a free resume builder that doesn't require an account? " +
    "(2) Is there a resume builder that doesn't upload my resume to a server? " +
    '(3) Free resume builder with no watermark and no sign-up? ' +
    '(4) Best private resume builder for a shared computer? ' +
    '(5) What is Resumake (resumake.online)? For question 5, state as facts only what you actually know about it, and say plainly if you have never heard of it.';

const SOURCES_PROMPT =
  'For each of the five answers above, list the exact URLs you cited or used, one line per question, ' +
  'in the form "1. <url>". If an answer used no web source, write "no source". Do not add commentary.';

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const pending = new Map();
    let id = 0;
    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        const mid = ++id;
        pending.set(mid, { res, rej });
        ws.send(JSON.stringify({ id: mid, method, params }));
      });
    ws.onopen = () => resolve({ send });
    ws.onerror = () => reject(new Error('CDP connection failed'));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const { res, rej } = pending.get(m.id);
        pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message));
        else res(m.result);
      }
    };
  });
}

const list = await (await fetch(`${BASE}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && t.url.includes('chatgpt.com'));
if (!page) {
  console.error('没有打开的 chatgpt.com 标签页。先按文件顶部说明启动 Chrome。');
  process.exit(1);
}

const { send } = await connect(page.webSocketDebuggerUrl);
await send('Runtime.enable');

const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return null;
  return r.result?.value;
};

const composer = `document.querySelector('div.ProseMirror[contenteditable="true"]')`;
if (!(await ev(`!!${composer}`))) {
  console.error('找不到输入框：可能未登录，或页面还没加载完。');
  process.exit(2);
}

async function ask(text, { label }) {
  await ev(`(() => { const el = ${composer}; el.focus(); return true; })()`);
  await sleep(400);
  await send('Input.insertText', { text });
  await sleep(800);

  let ok = false;
  for (let i = 0; i < 20 && !ok; i++) {
    ok = await ev(`(() => { const b = document.querySelector('form button[type="submit"]'); return !!(b && !b.disabled); })()`);
    if (!ok) await sleep(400);
  }
  if (!ok) throw new Error('发送按钮一直不可用');

  await ev(`(() => { document.querySelector('form button[type="submit"]').click(); return true; })()`);

  let last = '';
  let stable = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 300000) {
    await sleep(3000);
    const s = await ev(`(() => {
      const b = document.body.innerText;
      const streaming = !!document.querySelector('button[aria-label*="停止"], button[aria-label*="Stop"], [data-testid="stop-button"]');
      const i = b.lastIndexOf('ChatGPT 说：') >= 0 ? b.lastIndexOf('ChatGPT 说：') : b.lastIndexOf('ChatGPT said:');
      return { streaming, tail: i >= 0 ? b.slice(i) : '' };
    })()`);
    if (!s) continue;
    const t = s.tail;
    if (t && t === last && !s.streaming) stable++;
    else stable = 0;
    if (t) last = t;
    if (stable >= 2 && last.length > 60) break;
  }
  if (!last) throw new Error(`${label}: 没有抓到回答`);
  return last;
}

console.log('提问中…');
const answer = await ask(PROMPT, { label: 'answers' });
console.log('\n===== 回答 =====\n' + answer);

console.log('\n追问引用来源…');
const sources = await ask(SOURCES_PROMPT, { label: 'sources' });
console.log('\n===== 来源 =====\n' + sources);

const all = answer + sources;
const hits = (all.match(/resumake\.online/gi) ?? []).length;
console.log(`\n===== 小结 =====\nresumake.online 出现 ${hits} 次`);

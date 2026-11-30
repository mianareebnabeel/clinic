// Launch-test the packaged Linux Electron app: connects to its CDP port and
// checks the app:// page boots and shows the login screen.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CHROME = 'http://127.0.0.1:9223';
let targets = [];
for (let i = 0; i < 40; i++) {
  try {
    targets = await (await fetch(`${CHROME}/json/list`)).json();
    if (targets.some(t => t.type === 'page' && t.url.startsWith('app://'))) break;
  } catch { /* not up yet */ }
  await sleep(1000);
}
const page = targets.find(t => t.type === 'page' && t.url.startsWith('app://'));
if (!page) { console.log('targets:', JSON.stringify(targets, null, 1).slice(0, 800)); throw new Error('no app:// page found'); }
console.log('page url:', page.url);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1;
const pending = new Map();
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = nextId++;
  pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
});
const evl = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result.value;
};
let booted = false;
for (let i = 0; i < 30; i++) { booted = await evl(`window.__nahcBooted === true`); if (booted) break; await sleep(1000); }
console.log('__nahcBooted:', booted);
console.log('login text:', await evl(`document.body.innerText.slice(0, 200).replace(/\\n/g, ' | ')`));
console.log('has email+password+sign-in:', await evl(`!!document.querySelector('input[type="email"]') && !!document.querySelector('input[type="password"]') && [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Sign in')`));
ws.close();
console.log('done');

#!/usr/bin/env node
// lib/cdp.mjs — 极简 CDP 客户端（无第三方依赖，Node 22+ 用内置 WebSocket）
//
// 用途：拿登录态、读身份、点页面元素、抓真实请求报文。
// 典型用法见 ktp.mjs 的 who / logout 子命令。
//
// 前提：Chrome 以 --remote-debugging-port=9333 启动，建议用独立 --user-data-dir，
//       这样不会打断用户正在用的浏览器。

const DEFAULT_PORT = 9333;

export async function connect(port = DEFAULT_PORT) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  let page = list.find(t => t.type === 'page');
  if (!page) {
    page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    else if (msg.method) events.push(msg);
  };

  const send = (method, params = {}) => new Promise(res => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  const evalJs = async (expression, awaitPromise = true) => {
    const r = await send('Runtime.evaluate', {
      expression, awaitPromise, returnByValue: true, userGesture: true,
    });
    if (r.result?.exceptionDetails) {
      return { error: (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text || '').slice(0, 400) };
    }
    return { value: r.result?.result?.value };
  };

  /** 真实鼠标点击（Vue 绑定的事件用 element.click() 不触发，必须打坐标） */
  const clickAt = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  };

  /** 找到含指定文字的最内层元素并点击它的中心点 */
  const clickText = async (text, { exact = true } = {}) => {
    const r = await evalJs(`(() => {
      const els = [...document.querySelectorAll('*')].filter(e => {
        if (e.children.length) return false;
        const t = (e.innerText || '').trim();
        return ${exact ? '(t === ' + JSON.stringify(text) + ')' : '(t.includes(' + JSON.stringify(text) + '))'};
      });
      const e = els[0];
      if (!e) return null;
      const b = e.getBoundingClientRect();
      if (!b.width || !b.height) return null;
      return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
    })()`);
    if (!r.value) return false;
    await clickAt(r.value.x, r.value.y);
    return true;
  };

  const navigate = async (url, waitMs = 6000) => {
    await send('Page.enable');
    await send('Page.navigate', { url });
    await new Promise(r => setTimeout(r, waitMs));
  };

  const bringToFront = async () => {
    await send('Page.enable');
    await send('Page.bringToFront');
  };

  /** 抓到的接口请求（用于发现隐藏字段：先开 Network.enable，再在页面上手点一次） */
  const apiCalls = (filter = /TestpaperApi|InteractApi|HomeworkApi/) => events
    .filter(e => e.method === 'Network.requestWillBeSent' && filter.test(e.params.request.url))
    .map(e => ({
      url: e.params.request.url.replace('https://ktopenapi.jmu.edu.cn', ''),
      method: e.params.request.method,
      postData: e.params.request.postData,
    }));

  return { ws, send, evalJs, clickAt, clickText, navigate, bringToFront, apiCalls, page, events };
}

/** 清掉课堂派登录态并回到登录页（浏览器侧退出） */
export async function logout(port = DEFAULT_PORT) {
  const { send, evalJs, navigate } = await connect(port);
  await send('Network.enable');
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.clearBrowserCookies');
  await navigate('https://kt.jmu.edu.cn/', 5000);
  await evalJs('localStorage.clear(); sessionStorage.clear(); 1');
  await send('Network.clearBrowserCookies');
  await navigate('https://kt.jmu.edu.cn/#/login', 6000);
  await send('Page.reload', { ignoreCache: true });
  await new Promise(r => setTimeout(r, 6000));
  const st = await evalJs('({ href: location.href, cookie: document.cookie, ls: Object.keys(localStorage) })');
  return st.value || st.error;
}

/** 从已登录页面读身份（userInfo 存在 localStorage） */
export async function readIdentity(port = DEFAULT_PORT) {
  const { evalJs, navigate } = await connect(port);
  const cur = await evalJs('location.href');
  if (!/kt\.jmu\.edu\.cn/.test(cur.value || '')) {
    await navigate('https://kt.jmu.edu.cn/#/main', 8000);
  }
  const r = await evalJs(`(() => {
    try {
      const u = JSON.parse(localStorage.getItem('userInfo') || 'null');
      if (!u) return { error: 'localStorage 里没有 userInfo，可能未登录' };
      return { username: u.username || u.name, stno: u.stno, uid: u.uid, token: u.token, href: location.href };
    } catch (e) { return { error: String(e) }; }
  })()`);
  return r.value || r.error;
}

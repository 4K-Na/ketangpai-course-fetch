#!/usr/bin/env node
// lib/cdp.mjs — 极简 Chrome DevTools Protocol 客户端（Node 22+ 内置 WebSocket，无第三方依赖）
//
// 用途：读取页面登录态、模拟真实点击与文本输入、抓取实际请求报文、清理登录态。
// 前提：Chrome 以 --remote-debugging-port=<port> 启动；建议使用独立的 --user-data-dir，
//       避免影响用户日常浏览器实例。
//
// 基础地址可用环境变量 KT_WEB_BASE 覆盖（不同学校部署不同）。

const DEFAULT_PORT = 9333;
const WEB = (process.env.KT_WEB_BASE || 'https://kt.jmu.edu.cn').replace(/\/+$/, '');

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
      const d = r.result.exceptionDetails;
      return { error: (d.exception?.description || d.text || '').slice(0, 400) };
    }
    return { value: r.result?.result?.value };
  };

  /** 派发真实鼠标点击（部分前端框架的按钮不响应该元素上的 click() 方法） */
  const clickAt = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  };

  /** 定位含指定文字的最内层可见元素并点击其中心 */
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

  /** 向当前聚焦的可编辑区域输入文本（支持中文；先点击定位焦点再调用） */
  const insertText = async (text) => {
    await send('Input.insertText', { text: String(text) });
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

  /** 已捕获的接口请求。需先 Network.enable，再手动触发一次页面操作。 */
  const apiCalls = (filter = /TestpaperApi|InteractApi|HomeworkApi|FutureV2/) => events
    .filter(e => e.method === 'Network.requestWillBeSent' && filter.test(e.params.request.url))
    .map(e => ({
      url: e.params.request.url.replace(/^https?:\/\/[^/]+/, ''),
      method: e.params.request.method,
      postData: e.params.request.postData,
    }));

  return { ws, send, evalJs, clickAt, clickText, insertText, navigate, bringToFront, apiCalls, page, events };
}

/** 清除平台登录态并回到登录页 */
export async function logout(port = DEFAULT_PORT) {
  const { send, evalJs, navigate } = await connect(port);
  await send('Network.enable');
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.clearBrowserCookies');
  await navigate(WEB + '/', 5000);
  await evalJs('localStorage.clear(); sessionStorage.clear(); 1');
  await send('Network.clearBrowserCookies');
  await navigate(WEB + '/#/login', 6000);
  await send('Page.reload', { ignoreCache: true });
  await new Promise(r => setTimeout(r, 6000));
  const st = await evalJs('({ href: location.href, cookie: document.cookie, ls: Object.keys(localStorage) })');
  return st.value || st.error;
}

/** 从已登录页面的 localStorage 读取账号信息（字段随部署可能不同，取常见键） */
export async function readIdentity(port = DEFAULT_PORT) {
  const { evalJs, navigate } = await connect(port);
  const cur = await evalJs('location.href');
  if (!String(cur.value || '').startsWith(WEB)) {
    await navigate(WEB + '/#/main', 8000);
  }
  const r = await evalJs(`(() => {
    try {
      const u = JSON.parse(localStorage.getItem('userInfo') || 'null');
      if (!u) return { error: 'localStorage 中没有 userInfo，可能未登录' };
      return { username: u.username || u.name, stno: u.stno, uid: u.uid, token: u.token, href: location.href };
    } catch (e) { return { error: String(e) }; }
  })()`);
  return r.value || r.error;
}

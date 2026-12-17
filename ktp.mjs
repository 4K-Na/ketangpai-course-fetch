#!/usr/bin/env node
// ktp.mjs — 课堂派课程资料与试卷工具  v3
//
//  课程资料：courses / list / pull / zip
//  账号：    token / who / users / use / logout
//  试卷：    tests / fetch / answer / verify / handup
//
// 接口约束（实现须遵守）：
//   - 写接口返回 code:10000 仅表示请求被受理，需回读 doSubjectList.myanswer 确认。
//   - 答案以 subjectid 为唯一标识；题序随机(isrand=1)时 lists 下标不稳定。
//   - saveAnswer 需要当前时间戳 reqtimestamp。
//   - 交卷不可逆，仅在显式 --yes 时执行。

import fs from 'node:fs';
import path from 'node:path';
import {
  CT_NAME, DEFAULT_CT, findToken, makeClient, normAtt, normDir, stripHtml,
} from './lib/api.mjs';
import * as users from './lib/users.mjs';
import { logout, readIdentity } from './lib/cdp.mjs';
import { zipDirectory } from './lib/zip.mjs';

const ROOT = process.cwd();

// 延迟取 token：`node ktp.mjs`（看帮助）、`zip` 这类命令不需要 token，
// 不能因为在模块顶层调 findToken 而在无 token 时直接抛错。
let _api = null;
function apiClient() {
  if (!_api) _api = makeClient(findToken(ROOT));
  return _api;
}
const api = new Proxy({}, { get: (_, key) => apiClient()[key] });

const log = (...a) => console.log(...a);
const num = v => (v === undefined || v === null || v === '' ? NaN : Number(v));

// ───────────────────────── 课程资料 ─────────────────────────

async function cmdCourses() {
  const seen = new Map();
  for (const p of ['/TestpaperApi/importlist', '/CourseApi/semesterCourseList', '/LetterApi/getCourseList']) {
    let j;
    try { j = await api.getJson(p, { courserole: 0 }); } catch { continue; }
    const d = j?.data;
    const arr = d?.lists || (Array.isArray(d) ? d : d?.list) || [];
    for (const c of arr) {
      const id = c.id || c.courseid;
      const name = c.coursename || c.name || c.title;
      if (id && name && !seen.has(id)) {
        seen.set(id, { id, name, cls: c.classname || c.class || '', sem: c.semester || '' });
      }
    }
  }
  const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  log(`课程 ${list.length} 门：`);
  for (const c of list) log(`  ${c.id} | ${c.name} | ${c.cls} ${c.sem}`);
}

async function cmdList(courseid, cts) {
  if (!courseid) throw new Error('用法: node ktp.mjs list <courseid> [ct...]');
  for (const ct of cts) {
    const d = await api.courseContent(courseid, ct);
    const L = d.list || [];
    if (!L.length) { log(`ct=${ct} (${CT_NAME[ct] || '-'}) 空`); continue; }
    const atts = L.flatMap(x => normAtt(x.attachment));
    log(`\nct=${ct} (${CT_NAME[ct] || '-'}) total=${d.total} 条目=${L.length} 附件=${atts.length}`);
    for (const x of L) {
      const a = normAtt(x.attachment);
      const dir = normDir(x.dirid);
      const noDown = x.task && x.task.allowdown === '0' ? ' | 教师关下载' : '';
      if (!a.length) { log(`   [无附件] ${x.title}`); continue; }
      for (const f of a) log(`   - ${f.name} | ${f.size || ''} | ${f.ext_type || ''} | ${dir}${noDown}`);
    }
  }
}

function magic(name, buf) {
  const low = name.toLowerCase();
  const hex = buf.subarray(0, 4).toString('hex');
  if (low.endsWith('.pdf')) return buf.subarray(0, 5).toString() === '%PDF-' ? 'ok(PDF)' : '异常:PDF头';
  if (/\.(docx|pptx|ppsx|xlsx|xlsm)$/.test(low)) return hex === '504b0304' ? 'ok(ZIP)' : '异常:非ZIP';
  if (/\.(doc|ppt|xls)$/.test(low)) return hex === 'd0cf11e0' ? 'ok(OLE)' : '异常:非OLE';
  if (low.endsWith('.mp4')) return buf.subarray(4, 8).toString() === 'ftyp' ? 'ok(MP4)' : '异常:非MP4';
  if (low.endsWith('.mp3')) return (buf[0] === 0xff || buf.subarray(0, 3).toString() === 'ID3') ? 'ok(MP3)' : '异常:非MP3';
  if (low.endsWith('.zip')) return hex === '504b0304' ? 'ok(ZIP)' : '异常:非ZIP';
  if (low.endsWith('.swf')) return [0x46, 0x43, 0x5a].includes(buf[0]) ? 'ok(SWF)' : '异常:非SWF';
  if (/\.(jpg|jpeg)$/.test(low)) return hex.startsWith('ffd8') ? 'ok(JPG)' : '异常:非JPG';
  if (low.endsWith('.png')) return hex === '89504e47' ? 'ok(PNG)' : '异常:非PNG';
  if (low.endsWith('.exe')) return buf.subarray(0, 2).toString() === 'MZ' ? 'ok(EXE)' : '异常:非EXE';
  return 'ok';
}

async function cmdPull(courseid, outDir, cts) {
  if (!courseid || !outDir) throw new Error('用法: node ktp.mjs pull <courseid> <outDir> [ct...]');
  const items = [];
  for (const ct of cts) {
    const d = await api.courseContent(courseid, ct);
    for (const x of (d.list || [])) items.push({ ct, item: x });
  }
  const files = [];
  for (const { ct, item } of items) {
    for (const a of normAtt(item.attachment)) files.push({ ct, item, a, dir: normDir(item.dirid) });
  }
  const announcements = items.filter(({ ct, item }) => ct === 7 && (item.title || item.content));
  if (!files.length && !announcements.length) { log('没有可下载内容'); return; }

  log(`待下载附件 ${files.length} 个${announcements.length ? `，公告 ${announcements.length} 条` : ''}`);
  fs.mkdirSync(outDir, { recursive: true });
  const rep = [];

  for (const f of files) {
    const dir = path.join(outDir, String(f.dir).replace(/[\\/:*?"<>|]/g, '_'));
    fs.mkdirSync(dir, { recursive: true });
    const safe = (f.a.name || 'file').replace(/[\\/:*?"<>|]/g, '_');
    const target = path.join(dir, safe);
    try {
      const r = await fetch(f.a.url, { redirect: 'follow' });
      if (!r.ok) { rep.push({ file: safe, status: `HTTP ${r.status}` }); continue; }
      const buf = Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(target, buf);
      const st = magic(safe, buf);
      const sizeOk = f.a.orgin_size ? buf.length === Number(f.a.orgin_size) : true;
      rep.push({
        file: safe, ct: f.ct, dir: f.dir,
        status: st + (sizeOk ? '' : ' (大小不符)'),
        size: buf.length, expect: f.a.orgin_size,
      });
      log(`${st.padEnd(9)} ${(buf.length / 1048576).toFixed(2).padStart(8)}MB  ${safe}`);
    } catch (e) {
      rep.push({ file: safe, status: `ERR ${e.message}` });
      log('ERR', safe, e.message);
    }
  }

  if (announcements.length) {
    const dir = path.join(outDir, '公告');
    fs.mkdirSync(dir, { recursive: true });
    const unescape = s => String(s || '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');
    const body = s => unescape(s).replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
    const used = new Map();
    for (const { item } of announcements) {
      const base = (item.title || '公告').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
      const n = (used.get(base) || 0) + 1;
      used.set(base, n);
      const safe = (n > 1 ? `${base}_${n}` : base) + '.txt';
      const text = body(item.content || item.description || '');
      const when = item.releasetime ? new Date(Number(item.releasetime) * 1000).toLocaleString('zh-CN') : '';
      fs.writeFileSync(path.join(dir, safe),
        `【${item.title || ''}】\n发布时间：${when}\n\n${text}\n`, 'utf8');
      rep.push({ file: `公告/${safe}`, ct: 7, status: 'ok(TXT)', size: text.length });
      log(`ok(TXT)               公告/${safe}`);
    }
  }

  fs.writeFileSync(path.join(outDir, '_download-report.json'), JSON.stringify(rep, null, 1), 'utf8');
  const bad = rep.filter(r => !r.status.startsWith('ok'));
  log(`\n完成 ${rep.length - bad.length}/${rep.length}`);
  if (bad.length) { log('异常：'); bad.forEach(b => log('  ', b.file, b.status)); }
}

async function cmdZip(dir) {
  if (!dir) throw new Error('用法: node ktp.mjs zip <dir>');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`目录不存在：${dir}`);
  const out = path.resolve(dir).replace(/[\\/]+$/, '') + '.zip';
  const r = zipDirectory(dir, out);
  const mb = (r.bytes / 1048576).toFixed(2);
  log(`zip: ${mb} MB（${r.files} 个文件 / ${r.dirs} 个目录）→ ${out}`);
}

// ───────────────────────── 账号 ─────────────────────────

async function cmdWho(port) {
  const id = await readIdentity(port);
  if (id?.error) throw new Error(id.error);
  const { key } = users.saveUser(ROOT, id);
  log(`已存档并设为当前账号：${id.username}（${id.stno}）→ kt-users/${key}.json`);
}

function cmdUsers() {
  const list = users.listUsers(ROOT);
  const cur = users.currentUser(ROOT);
  if (!list.length) { log('还没有存档账号，先执行 `node ktp.mjs who`'); return; }
  log(`已存档 ${list.length} 个账号${cur ? `，当前：${cur.username}（${cur.stno}）` : ''}：`);
  for (const u of list) {
    const mark = cur && cur.stno === u.stno ? ' ← 当前' : '';
    log(`  ${u.stno || '-'} | ${u.username || '-'} | 存档于 ${u.savedAt || '-'}${mark}`);
  }
}

function cmdUse(key) {
  if (!key) throw new Error('用法: node ktp.mjs use <学号|姓名>');
  const u = users.useUser(ROOT, key);
  log(`已切换当前账号：${u.username}（${u.stno}）`);
}

async function cmdLogout(port) {
  const st = await logout(port);
  log('已清除登录态：', JSON.stringify(st));
}

// ───────────────────────── 试卷 ─────────────────────────

/** 列出课程 ct=6 的全部测试并按可答性分类 */
async function cmdTests(courseid) {
  if (!courseid) throw new Error('用法: node ktp.mjs tests <courseid>');
  const d = await api.courseContent(courseid, 6);
  const entries = d.list || [];
  if (!entries.length) { log('该课程没有测试栏目'); return; }
  const now = Math.floor(Date.now() / 1000);
  const rows = [];
  for (const it of entries) {
    const tp = it.testpaperid || it.id;
    let lists = [], handupState = '-', remain = '-';
    let end = num(it.endtime);
    let over = String(it.over ?? '-');
    try {
      const s = await api.subjectList(tp, { courseid });
      lists = s.lists;
      handupState = s.handupState;
      remain = s.remainTimes;
      end = num(s.testpaper.endtime);
      over = String(s.testpaper.over);
    } catch { /* 取不到就只报条目 */ }
    const answerable = handupState === '0' && over === '0' && (!end || end > now);
    const state = answerable ? '可作答' : (handupState !== '0' ? '已交卷' : '已结束');
    rows.push({ 标题: it.title, testpaperid: tp, 题数: lists.length || '-', 状态: state, 剩余秒: remain });
  }
  console.table(rows);
  const todo = rows.filter(r => r.状态 === '可作答');
  log(`\n可作答 ${todo.length} 份：`);
  for (const t of todo) log(`  node ktp.mjs fetch ${t.testpaperid}   # ${t.标题}（${t.题数} 题）`);
}

async function cmdFetch(testpaperid, outFile, courseid) {
  if (!testpaperid) throw new Error('用法: node ktp.mjs fetch <testpaperid> [out.json] [--courseid=xxx]');
  const s = await api.subjectList(testpaperid, { courseid });
  const info = await api.testpaper(testpaperid);
  const title = info.title || s.testpaper.title || testpaperid;
  const payload = {
    title, testpaperid, courseid,
    info: { ...s.testpaper, ...info },
    handupState: s.handupState, remainTimes: s.remainTimes,
    lists: s.lists,
  };
  const out = outFile || `${title.replace(/[\\/:*?"<>|]/g, '_')}.json`;
  fs.writeFileSync(out, JSON.stringify(payload, null, 1), 'utf8');

  const md = [`# ${title}`, `testpaperid: ${testpaperid}`, `题数: ${s.lists.length}`, ''];
  s.lists.forEach((q, i) => {
    md.push(`## Q${i + 1} [${q.id}] (${q.score}分, type ${q.type})`);
    md.push(stripHtml(q.title));
    (q.options || []).forEach((o, k) => md.push(`  ${String.fromCharCode(65 + k)}. ${stripHtml(o.title)}   [id=${o.id}]`));
    md.push('');
  });
  fs.writeFileSync(out.replace(/\.json$/, '') + '.md', md.join('\n'), 'utf8');
  log(`已保存 ${out} 与同名 .md：${s.lists.length} 题，状态 handupState=${s.handupState}`);
}

/** answers.json 支持三种键：Q7 / 完整 subjectid / 题干前缀 */
function resolveAnswerKey(key, lists) {
  const m = /^Q(\d+)$/i.exec(String(key));
  if (m) {
    const q = lists[Number(m[1]) - 1];
    if (!q) throw new Error(`answers 里的 ${key} 超出题数（共 ${lists.length} 题）`);
    return q.id;
  }
  const byId = lists.find(q => q.id === key);
  if (byId) return byId.id;
  const byStem = lists.find(q => stripHtml(q.title).startsWith(String(key).slice(0, 20)));
  if (byStem) return byStem.id;
  throw new Error(`answers 里的键「${key}」匹配不到题目`);
}

/** 题序参照系：优先用 fetch 落盘的题面（顺序与写答案时一致），否则退回当前接口顺序 */
function refListsFrom(listFile, current) {
  if (!listFile) {
    return { lists: current, source: 'server', warn: '题序取自当前接口；isrand=1 时与写答案时的顺序可能不同，Q<序号> 键有风险，建议改用 subjectid 键或加 --list=<题面.json>' };
  }
  const j = JSON.parse(fs.readFileSync(listFile, 'utf8'));
  const lists = j.lists || [];
  if (!lists.length) throw new Error(`${listFile} 里没有 lists`);
  return { lists, source: listFile, warn: '' };
}

async function cmdAnswer(testpaperid, answerFile, courseid, opts = {}) {
  if (!testpaperid || !answerFile) {
    throw new Error('用法: node ktp.mjs answer <testpaperid> <answers.json> [--courseid=xxx] [--list=<题面.json>]');
  }
  const raw = JSON.parse(fs.readFileSync(answerFile, 'utf8'));
  const map = raw.answers || raw;
  const cid = courseid || raw.courseid || '';
  const listFile = opts.listFile || raw.listsFile || '';

  const before = await api.subjectList(testpaperid, { courseid: cid });
  const live = before.lists;
  const ref = refListsFrom(listFile, live);
  log(`题目 ${live.length} 道，待提交 ${Object.keys(map).length} 条，题序参照：${ref.source}`);
  if (ref.warn) log(`  注意：${ref.warn}`);

  const result = { ok: [], failed: [], skipped: [] };
  for (const [key, value] of Object.entries(map)) {
    let qid;
    try { qid = resolveAnswerKey(key, ref.lists); } catch (e) { result.skipped.push(`${key}: ${e.message}`); continue; }
    if (value === null || value === undefined || value === '') { result.skipped.push(`${key}: 空答案`); continue; }
    if (!live.some(q => q.id === qid)) { result.skipped.push(`${key}: subjectid 不在当前试卷`); continue; }

    let done = false;
    for (let attempt = 0; attempt < 3 && !done; attempt++) {
      try {
        done = await api.saveAnswer({ testpaperid, courseid: cid, subjectid: qid, answer: value });
      } catch { done = false; }
      if (!done) await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
    }
    done ? result.ok.push(qid) : result.failed.push(qid);
    await new Promise(r => setTimeout(r, opts.gap ?? 1200));
  }

  const after = await api.subjectList(testpaperid, { courseid: cid });
  const answered = after.lists.filter(q => q.myanswer).length;
  const empty = after.lists.map((q, i) => (q.myanswer ? null : i + 1)).filter(Boolean);

  log(`\n提交 ${result.ok.length} 成功 / ${result.failed.length} 失败 / ${result.skipped.length} 跳过`);
  if (result.skipped.length) result.skipped.forEach(s => log('  跳过：' + s));
  if (result.failed.length) log('  失败 qid：' + result.failed.join(','));
  log(`回读校验：已答 ${answered}/${after.lists.length}${empty.length ? '，空题号 ' + empty.join(',') : '，无空题'}`);
  log(`交卷状态 handupState=${after.handupState}（0=未交卷；交卷用 handup 子命令）`);
  if (answered !== after.lists.length) process.exitCode = 2;
}

async function cmdVerify(testpaperid, answerFile, courseid, opts = {}) {
  if (!testpaperid) throw new Error('用法: node ktp.mjs verify <testpaperid> [answers.json] [--courseid=xxx] [--list=<题面.json>]');
  const s = await api.subjectList(testpaperid, { courseid });
  const map = {};
  const unresolved = [];
  if (answerFile) {
    const raw = JSON.parse(fs.readFileSync(answerFile, 'utf8'));
    const src = raw.answers || raw;
    const ref = refListsFrom(opts.listFile || raw.listsFile || '', s.lists);
    if (ref.warn) log(`注意：${ref.warn}`);
    for (const [k, v] of Object.entries(src)) {
      if (/^Q\d+$/i.test(k) && !opts.listFile && !raw.listsFile) { unresolved.push(k); continue; }
      try { map[resolveAnswerKey(k, ref.lists)] = String(v); } catch { unresolved.push(k); }
    }
  }
  let answered = 0, mismatch = 0;
  s.lists.forEach((q, i) => {
    const chosen = String(q.myanswer || '');
    if (chosen) answered++;
    const idx = (q.options || []).findIndex(o => String(o.id) === chosen);
    const letter = idx >= 0 ? String.fromCharCode(65 + idx) : '×';
    const text = idx >= 0 ? stripHtml(q.options[idx].title).slice(0, 34) : '（未答）';
    let flag = '';
    if (map[q.id]) {
      const expectIdx = (q.options || []).findIndex(o => String(o.id) === map[q.id]);
      flag = expectIdx === idx ? '  [与答案文件一致]' : `  [不一致→应为 ${expectIdx >= 0 ? String.fromCharCode(65 + expectIdx) : '?'}]`;
      if (expectIdx !== idx) mismatch++;
    }
    log(`Q${i + 1} ${letter} | ${stripHtml(q.title).slice(0, 40)} → ${text}${flag}`);
  });
  const cmp = Object.keys(map).length;
  log(`\n已答 ${answered}/${s.lists.length}，handupState=${s.handupState}` +
    (cmp ? `，比对 ${cmp} 题，不一致 ${mismatch} 题` : ''));
  if (unresolved.length) {
    log(`无法比对 ${unresolved.length} 条（${unresolved.slice(0, 5).join(',')}…）：` +
      'Q<序号> 键需要与写答案时同一份题面，请加 --list=<fetch 出的题面.json>，或改用 subjectid 键');
  }
  if (answered !== s.lists.length || mismatch) process.exitCode = 2;
}

async function cmdHandup(testpaperid, courseid, yes) {
  if (!testpaperid) throw new Error('用法: node ktp.mjs handup <testpaperid> --courseid=xxx --yes');
  const s = await api.subjectList(testpaperid, { courseid });
  const empty = s.lists.map((q, i) => (q.myanswer ? null : i + 1)).filter(Boolean);
  log(`交卷前检查：已答 ${s.lists.length - empty.length}/${s.lists.length}${empty.length ? '，空题号 ' + empty.join(',') : ''}`);

  if (s.handupState !== '0') { log(`该卷已是提交态（handupState=${s.handupState}），无需重复交卷`); return; }
  if (!yes) throw new Error('交卷不可逆，确认请加 --yes');

  const r = await api.handup({ testpaperid, courseid });
  const st = await api.handupState(testpaperid);
  log(`handup 返回 ${r.ok ? 'ok' : r.message}；handupState=${st.handupstate ?? '?'}`);
  if (String(st.handupstate) === '0') { log('交卷未生效，请检查 courseid 或稍后重试'); process.exitCode = 2; }
}

// ───────────────────────── 入口 ─────────────────────────

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (m) flags[m[1]] = m[2] === undefined ? true : m[2];
    else positional.push(a);
  }
  return { positional, flags };
}

const HELP = `课堂派工具 v3
  环境变量: KT_API_BASE / KT_WEB_BASE（私有部署地址，默认 jmu 示例）、KT_TOKEN（登录 token）
  课程资料
    node ktp.mjs courses
    node ktp.mjs list   <courseid> [ct...]
    node ktp.mjs pull   <courseid> <outDir> [ct...]
    node ktp.mjs zip    <dir>
  账号
    node ktp.mjs token                    打印当前 token
    node ktp.mjs who                      从已登录浏览器抓账号并存档
    node ktp.mjs users                    列出已存档账号
    node ktp.mjs use    <学号|姓名>        切换当前账号
    node ktp.mjs logout                   清浏览器登录态回登录页
  试卷
    node ktp.mjs tests  <courseid>                     列出测试并分类
    node ktp.mjs fetch  <testpaperid> [out]            取题面
    node ktp.mjs answer <testpaperid> <answers.json>   批量保存（自动回读校验）
    node ktp.mjs verify <testpaperid> [answers.json]   逐题反查
    node ktp.mjs handup <testpaperid> --yes            交卷（不可逆）

  可选：--courseid=xxx（试卷接口建议带上）、--list=<题面.json>（用 fetch 的顺序解析 Q<序号> 键）、
        --gap=<毫秒>（answer 每题间隔，默认 1200）、--port=9333（CDP 端口）`;

const { positional, flags } = parseArgs(process.argv.slice(2));
const [cmd, a1, a2] = positional;
const port = Number(flags.port || 9333);
const courseid = flags.courseid || '';

let cts = DEFAULT_CT;
if (cmd === 'list' || cmd === 'pull') {
  const nums = positional.slice(cmd === 'pull' ? 3 : 2).map(Number).filter(n => !Number.isNaN(n));
  if (nums.length) cts = nums;
}

try {
  switch (cmd) {
    case 'courses': await cmdCourses(); break;
    case 'list': await cmdList(a1, cts); break;
    case 'pull': await cmdPull(a1, a2, cts); break;
    case 'zip': await cmdZip(a1); break;
    case 'token': log(findToken(ROOT)); break;
    case 'who': await cmdWho(port); break;
    case 'users': cmdUsers(); break;
    case 'use': cmdUse(a1); break;
    case 'logout': await cmdLogout(port); break;
    case 'tests': await cmdTests(a1); break;
    case 'fetch': await cmdFetch(a1, a2, courseid); break;
    case 'answer': await cmdAnswer(a1, a2, courseid, { listFile: flags.list, gap: Number(flags.gap) || 1200 }); break;
    case 'verify': await cmdVerify(a1, a2, courseid, { listFile: flags.list }); break;
    case 'handup': await cmdHandup(a1, courseid, !!flags.yes); break;
    default: log(HELP);
  }
} catch (e) {
  console.error('错误：' + e.message);
  process.exit(1);
}

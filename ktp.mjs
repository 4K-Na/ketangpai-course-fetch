#!/usr/bin/env node
// ktp.mjs — 课堂派(kt.jmu.edu.cn)课程资料抓取工具  v2
// 用法:
//   node ktp.mjs courses                      列出全部课程
//   node ktp.mjs list   <courseid> [ct...]    列出各栏目（默认扫 1,2,3,4,6,7,8）
//   node ktp.mjs pull   <courseid> <outDir> [ct...]  下载所有附件 + 公告正文
//   node ktp.mjs zip    <dir>                 打包 <dir>.zip（UTF-8 文件名）
//   node ktp.mjs token                        打印当前 token
//
// v2 变更（2026-12 全量实测后修正）:
//   - attachment 可能是 数组 / 对象 / null 三种形态，已归一化（v1 遇对象会抛异常）
//   - 默认扫描范围扩到 1,2,3,4,6,7,8（新增 互动答题/公告/外链）
//   - 公告(ct=7) 自动把正文导出为 .txt
//   - 校验支持 mp4/mp3/swf/zip/图片等，不再一律当作 ok

import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://ktopenapi.jmu.edu.cn';

function findToken() {
  if (process.env.KT_TOKEN) return process.env.KT_TOKEN.trim();
  for (const p of [path.join(process.cwd(), 'kt-token.txt'),
                   path.join(process.cwd(), 'cua', 'tmp', 'kt-token.txt')]) {
    try { const t = fs.readFileSync(p, 'utf8').trim(); if (t) return t; } catch {}
  }
  throw new Error('未找到 token：设置 KT_TOKEN，或把 token 写入 kt-token.txt');
}
const TK = findToken();
const H = { token: TK, 'Content-Type': 'application/json' };

const CT_NAME = { 1: '互动课件', 2: '资料', 3: '互动答题', 4: '作业', 6: '测试', 7: '公告', 8: '外链' };
const DEFAULT_CT = [1, 2, 3, 4, 6, 7, 8];

const getJson = async (u) => { const r = await fetch(u, { headers: { token: TK } }); const t = await r.text(); try { return JSON.parse(t); } catch { return { raw: t.slice(0, 200) }; } };

async function getContent(courseid, contenttype) {
  const body = { courseid, contenttype, dirid: 0, lessonlink: [], sort: [], page: 1, limit: 200, desc: 3, courserole: 0, vtr_type: '', reqtimestamp: Date.now() };
  const r = await fetch(`${BASE}/FutureV2/CourseMeans/getCourseContent?token=${TK}`, { method: 'POST', headers: H, body: JSON.stringify(body) });
  try { return (await r.json())?.data || {}; } catch { return {}; }
}

// 三种形态归一化：数组 / 单对象 / 对象字典 / null
function normAtt(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.filter(Boolean);
  if (typeof v === 'object') {
    if (v.url || v.name || v.fileid) return [v];
    return Object.values(v).filter(x => x && typeof x === 'object');
  }
  return [];
}
function normDir(v) {
  if (!v) return '未分类';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(x => x && x.name).filter(Boolean).join('/') || '未分类';
  if (typeof v === 'object') return v.name || '未分类';
  return '未分类';
}

async function cmdCourses() {
  const seen = new Map();
  for (const u of [`${BASE}/TestpaperApi/importlist?courserole=0&token=${TK}`,
                   `${BASE}/CourseApi/semesterCourseList?courserole=0&token=${TK}`,
                   `${BASE}/LetterApi/getCourseList?courserole=0&token=${TK}`]) {
    let j; try { j = await getJson(u); } catch { continue; }
    const d = j?.data;
    const arr = d?.lists || (Array.isArray(d) ? d : d?.list) || [];
    for (const c of arr) {
      const id = c.id || c.courseid, name = c.coursename || c.name || c.title;
      if (id && name && !seen.has(id)) seen.set(id, { id, name, cls: c.classname || c.class || '', sem: c.semester || '' });
    }
  }
  const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  console.log(`课程 ${list.length} 门：`);
  for (const c of list) console.log(`  ${c.id} | ${c.name} | ${c.cls} ${c.sem}`);
}

async function cmdList(courseid, cts) {
  if (!courseid) throw new Error('用法: ktp.mjs list <courseid> [ct...]');
  for (const ct of cts) {
    const d = await getContent(courseid, ct);
    const L = d.list || [];
    if (!L.length) { console.log(`ct=${ct} (${CT_NAME[ct] || '-'}) 空`); continue; }
    const atts = L.flatMap(x => normAtt(x.attachment));
    console.log(`\nct=${ct} (${CT_NAME[ct] || '-'}) total=${d.total} 条目=${L.length} 附件=${atts.length}`);
    for (const x of L) {
      const a = normAtt(x.attachment);
      const dir = normDir(x.dirid);
      if (!a.length) { console.log(`   [无附件] ${x.title}`); continue; }
      for (const f of a) console.log(`   - ${f.name} | ${f.size || ''} | ${f.ext_type || ''} | ${dir}${x.task && x.task.allowdown === '0' ? ' | 教师关下载' : ''}`);
    }
  }
}

function verify(name, buf) {
  const low = name.toLowerCase();
  const hex = buf.subarray(0, 4).toString('hex');
  if (low.endsWith('.pdf')) return buf.subarray(0, 5).toString() === '%PDF-' ? 'ok(PDF)' : '异常:PDF头';
  if (/\.(docx|pptx|ppsx|xlsx|xlsm)$/.test(low)) return hex === '504b0304' ? 'ok(ZIP)' : '异常:非ZIP';
  if (/\.(doc|ppt|xls)$/.test(low)) return hex === 'd0cf11e0' ? 'ok(OLE)' : '异常:非OLE';
  if (low.endsWith('.mp4')) return buf.subarray(4, 8).toString() === 'ftyp' ? 'ok(MP4)' : '异常:非MP4';
  if (low.endsWith('.mp3')) return (buf[0] === 0xff || buf.subarray(0, 3).toString() === 'ID3') ? 'ok(MP3)' : '异常:非MP3';
  if (low.endsWith('.zip')) return hex === '504b0304' ? 'ok(ZIP)' : '异常:非ZIP';
  if (low.endsWith('.swf')) return (buf[0] === 0x46 || buf[0] === 0x43 || buf[0] === 0x5a) ? 'ok(SWF)' : '异常:非SWF';
  if (/\.(jpg|jpeg)$/.test(low)) return hex.startsWith('ffd8') ? 'ok(JPG)' : '异常:非JPG';
  if (low.endsWith('.png')) return hex === '89504e47' ? 'ok(PNG)' : '异常:非PNG';
  if (low.endsWith('.exe')) return buf.subarray(0, 2).toString() === 'MZ' ? 'ok(EXE)' : '异常:非EXE';
  return 'ok';
}

async function cmdPull(courseid, outDir, cts) {
  if (!courseid || !outDir) throw new Error('用法: ktp.mjs pull <courseid> <outDir> [ct...]');
  const items = [];
  for (const ct of cts) {
    const d = await getContent(courseid, ct);
    for (const x of (d.list || [])) items.push({ ct, item: x });
  }
  const files = [];
  for (const { ct, item } of items) for (const a of normAtt(item.attachment)) files.push({ ct, item, a, dir: normDir(item.dirid) });
  const announcements = items.filter(({ ct, item }) => ct === 7 && (item.title || item.content));

  if (!files.length && !announcements.length) { console.log('没有可下载内容'); return; }
  console.log(`待下载附件 ${files.length} 个${announcements.length ? `，公告 ${announcements.length} 条` : ''}`);
  fs.mkdirSync(outDir, { recursive: true });
  const rep = [];

  for (const f of files) {
    const dir = path.join(outDir, String(f.dir).replace(/[\\/:*?"<>|]/g, '_'));
    fs.mkdirSync(dir, { recursive: true });
    const safe = (f.a.name || 'file').replace(/[\\/:*?"<>|]/g, '_');
    const target = path.join(dir, safe);
    try {
      const r = await fetch(f.a.url, { redirect: 'follow' });
      if (!r.ok) { rep.push({ file: safe, status: 'HTTP ' + r.status }); continue; }
      const buf = Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(target, buf);
      const st = verify(safe, buf);
      const sizeOk = f.a.orgin_size ? buf.length === Number(f.a.orgin_size) : true;
      rep.push({ file: safe, ct: f.ct, status: st + (sizeOk ? '' : ' (大小不符)'), size: buf.length, expect: f.a.orgin_size });
      console.log(`${st.padEnd(9)} ${(buf.length / 1048576).toFixed(2).padStart(8)}MB  ${safe}`);
    } catch (e) { rep.push({ file: safe, status: 'ERR ' + e.message }); console.log('ERR', safe, e.message); }
  }

  if (announcements.length) {
    const dir = path.join(outDir, '公告');
    fs.mkdirSync(dir, { recursive: true });
    const un = s => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');
    const strip = s => un(s).replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
    const used = new Map();
    for (const { item } of announcements) {
      let base = (item.title || '公告').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
      const n = (used.get(base) || 0) + 1; used.set(base, n);
      const safe = (n > 1 ? `${base}_${n}` : base) + '.txt';
      const body = strip(item.content || item.description || '');
      fs.writeFileSync(path.join(dir, safe), `【${item.title || ''}】\n发布时间：${item.releasetime ? new Date(Number(item.releasetime) * 1000).toLocaleString('zh-CN') : ''}\n\n${body}\n`, 'utf8');
      rep.push({ file: '公告/' + safe, ct: 7, status: 'ok(TXT)', size: body.length });
      console.log(`ok(TXT)               公告/${safe}`);
    }
  }

  fs.writeFileSync(path.join(outDir, '_download-report.json'), JSON.stringify(rep, null, 1), 'utf8');
  const bad = rep.filter(r => !r.status.startsWith('ok'));
  console.log(`\n完成 ${rep.length - bad.length}/${rep.length}`);
  if (bad.length) { console.log('异常：'); bad.forEach(b => console.log('  ', b.file, b.status)); }
}

async function cmdZip(dir) {
  if (!dir) throw new Error('用法: ktp.mjs zip <dir>');
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync('powershell', ['-NoProfile', '-Command', `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$src='${dir.replace(/'/g, "''")}'
$zip=$src.TrimEnd('\\')+'.zip'
if(Test-Path $zip){Remove-Item $zip -Force}
$enc=New-Object System.Text.UTF8Encoding($false)
[System.IO.Compression.ZipFile]::CreateFromDirectory($src,$zip,[System.IO.Compression.CompressionLevel]::Optimal,$false,$enc)
Write-Output ("zip: "+[math]::Round((Get-Item $zip).Length/1MB,2)+" MB")
`], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('打包失败');
}

const [cmd, a1, a2, ...rest] = process.argv.slice(2);
const cts = rest.length ? rest.map(Number) : DEFAULT_CT;
try {
  if (cmd === 'courses') await cmdCourses();
  else if (cmd === 'list') await cmdList(a1, a2 && /^\d+$/.test(a2) ? [Number(a2), ...rest.map(Number)] : cts);
  else if (cmd === 'pull') await cmdPull(a1, a2, cts);
  else if (cmd === 'zip') await cmdZip(a1);
  else if (cmd === 'token') console.log(TK);
  else console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 15).join('\n'));
} catch (e) { console.error('错误：' + e.message); process.exit(1); }

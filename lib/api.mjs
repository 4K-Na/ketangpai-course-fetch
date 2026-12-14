#!/usr/bin/env node
// lib/api.mjs — 课堂派接口封装（token、请求、错误判据）
//
// 设计原则（2026-12 实测总结）：
//   1. 读接口用 header token 即可；写接口同样只需 header token，不需要 cookie。
//   2. `status:1 code:10000` 只说明"请求被受理"，不代表业务生效 —— 写操作一律回读校验。
//   3. 时间戳字段（reqtimestamp）必须现取，复用过期的会被静默丢弃。

import fs from 'node:fs';
import path from 'node:path';

export const BASE = 'https://ktopenapi.jmu.edu.cn';
export const WEB = 'https://kt.jmu.edu.cn';

export const CT_NAME = {
  1: '互动课件', 2: '资料', 3: '互动答题', 4: '作业',
  6: '测试', 7: '公告', 8: '外链',
};
export const DEFAULT_CT = [1, 2, 3, 4, 6, 7, 8];

/** token 解析优先级：KT_TOKEN 环境变量 > kt-token.txt > kt-users/current.json */
export function findToken(root = process.cwd()) {
  if (process.env.KT_TOKEN) return process.env.KT_TOKEN.trim();
  const p = path.join(root, 'kt-token.txt');
  if (fs.existsSync(p)) {
    const t = fs.readFileSync(p, 'utf8').trim();
    if (t) return t;
  }
  const cur = path.join(root, 'kt-users', 'current.json');
  if (fs.existsSync(cur)) {
    try {
      const j = JSON.parse(fs.readFileSync(cur, 'utf8'));
      if (j.token) return String(j.token).trim();
    } catch { /* ignore */ }
  }
  throw new Error('未找到 token：设置 KT_TOKEN，或把 token 写入 kt-token.txt' +
    '（可用 `node ktp.mjs who` 从已登录的浏览器自动抓取）');
}

export function makeClient(token) {
  const H = { 'Content-Type': 'application/json', token };

  async function getJson(pathname, query = {}) {
    const qs = new URLSearchParams({ ...query, token }).toString();
    const r = await fetch(`${BASE}${pathname}?${qs}`, { headers: { token } });
    const text = await r.text();
    try { return JSON.parse(text); } catch { return { status: 0, code: r.status, raw: text.slice(0, 200) }; }
  }

  async function postJson(pathname, body = {}, { query = {} } = {}) {
    const qs = new URLSearchParams({ ...query, token }).toString();
    const r = await fetch(`${BASE}${pathname}?${qs}`, {
      method: 'POST', headers: H, body: JSON.stringify(body),
    });
    const text = await r.text();
    try { return JSON.parse(text); } catch { return { status: 0, code: r.status, raw: text.slice(0, 200) }; }
  }

  const ok = j => j && j.status === 1 && j.code === 10000;

  /** 栏目内容（ct: 1 互动课件 / 2 资料 / 3 互动答题 / 4 作业 / 6 测试 / 7 公告 / 8 外链） */
  async function courseContent(courseid, contenttype) {
    const body = {
      courseid, contenttype, dirid: 0, lessonlink: [], sort: [], page: 1, limit: 200,
      desc: 3, courserole: 0, vtr_type: '', reqtimestamp: Date.now(),
    };
    const j = await postJson('/FutureV2/CourseMeans/getCourseContent', body);
    return ok(j) ? (j.data || {}) : {};
  }

  /** 题目列表（试卷）。返回 { lists, testpaper, handupState, remainTimes } */
  async function subjectList(testpaperid, { courseid = '', testCode = '' } = {}) {
    const j = await postJson('/TestpaperApi/doSubjectList',
      { testpaperid, courseid, testCode, reqtimestamp: Date.now() });
    if (!ok(j)) throw new Error(`取题失败: ${j.message || JSON.stringify(j).slice(0, 120)}`);
    const d = j.data || {};
    return {
      lists: d.lists || [],
      testpaper: d.testpaper || {},
      handupState: String(d.handupState),
      remainTimes: d.remainTimes,
    };
  }

  /** 保存单题答案。answer: 选项 id / "id1|id2" / HTML 片段 */
  async function saveAnswer({ testpaperid, courseid, subjectid, answer }) {
    const j = await postJson('/TestpaperApi/saveAnswer', {
      testpaperid, courseid, subjectid, answer: String(answer), reqtimestamp: Date.now(),
    });
    return ok(j);
  }

  /** 交卷（不可逆） */
  async function handup({ testpaperid, courseid }) {
    const j = await postJson('/TestpaperApi/handup', {
      testpaperid, courseid, reqtimestamp: Date.now(),
    });
    return { ok: ok(j), message: j.message };
  }

  async function handupState(testpaperid) {
    const j = await getJson('/TestpaperApi/getHandupState', { testpaperid, courserole: 0 });
    return ok(j) ? (j.data || {}) : {};
  }

  async function testpaper(testpaperid) {
    const j = await getJson('/TestpaperApi/getTestpaper', { testpaperid, courserole: 0 });
    return ok(j) ? (j.data?.data || j.data || {}) : {};
  }

  return { token, getJson, postJson, ok, courseContent, subjectList, saveAnswer, handup, handupState, testpaper };
}

/** 附件字段归一化：可能是 null / 数组 / 单对象 / 对象字典 */
export function normAtt(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.filter(Boolean);
  if (typeof v === 'object') {
    if (v.url || v.name || v.fileid) return [v];
    return Object.values(v).filter(x => x && typeof x === 'object');
  }
  return [];
}

/** 目录字段归一化：string / object / array / null */
export function normDir(v) {
  if (!v) return '未分类';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(x => x && x.name).filter(Boolean).join('/') || '未分类';
  if (typeof v === 'object') return v.name || '未分类';
  return '未分类';
}

export function stripHtml(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&ldquo;/g, '“').replace(/&rdquo;/g, '”')
    .replace(/\s+/g, ' ').trim();
}

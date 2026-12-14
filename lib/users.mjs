#!/usr/bin/env node
// lib/users.mjs — 多账号凭据存档
//
// 目录结构：
//   kt-users/<学号或用户名>.json   单个账号记录 { username, stno, uid, token, savedAt }
//   kt-users/current.json          当前使用的账号
//   kt-token.txt                   兼容旧调用方式的一行 token（随 use 同步更新）
//
// 用途：需要在多个账号之间反复切换（例如同一门课不同账号的测验）时，
// 保留每个账号的 token，避免重新登录，也避免单文件被反复覆盖。

import fs from 'node:fs';
import path from 'node:path';

const DIR = 'kt-users';

function ensure(root) {
  const d = path.join(root, DIR);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function saveUser(root, { username, stno, uid, token }) {
  const d = ensure(root);
  const key = String(stno || username || 'unknown').replace(/[\\/:*?"<>|\s]/g, '_');
  const rec = { username, stno, uid, token, savedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(d, `${key}.json`), JSON.stringify(rec, null, 1), 'utf8');
  fs.writeFileSync(path.join(d, 'current.json'), JSON.stringify(rec, null, 1), 'utf8');
  fs.writeFileSync(path.join(root, 'kt-token.txt'), token + '\n', 'utf8');
  return { key, rec };
}

export function listUsers(root) {
  const d = path.join(root, DIR);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d)
    .filter(f => f.endsWith('.json') && f !== 'current.json')
    .map(f => {
      try {
        return { file: f, ...JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')) };
      } catch { return null; }
    })
    .filter(Boolean);
}

export function currentUser(root) {
  const p = path.join(root, DIR, 'current.json');
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

/** 按学号 / 用户名 / 文件名片段切换当前账号 */
export function useUser(root, key) {
  const users = listUsers(root);
  const hit = users.find(u =>
    String(u.stno) === String(key) ||
    String(u.username) === String(key) ||
    u.file.startsWith(String(key)));
  if (!hit) throw new Error(`没有匹配「${key}」的账号，先执行 users 查看已存档账号`);
  fs.writeFileSync(path.join(root, DIR, 'current.json'), JSON.stringify(hit, null, 1), 'utf8');
  fs.writeFileSync(path.join(root, 'kt-token.txt'), hit.token + '\n', 'utf8');
  return hit;
}

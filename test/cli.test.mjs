import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KTP = path.join(ROOT, 'ktp.mjs');

function run(args, cwd) {
  const env = { ...process.env };
  delete env.KT_TOKEN;
  const r = spawnSync(process.execPath, [KTP, ...args], { cwd, env, encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

test('no-token invocation prints help instead of throwing', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ktp-cli-'));
  const r = run([], tmp);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /课堂派工具/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('zip subcommand works without any credential and without PowerShell', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ktp-cli-'));
  const dir = path.join(tmp, '资料');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x'.repeat(100));
  const r = run(['zip', dir], tmp);
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.existsSync(dir + '.zip'));
  fs.rmSync(tmp, { recursive: true, force: true });
});

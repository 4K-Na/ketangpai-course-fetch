import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { zipDirectory, crc32 } from '../lib/zip.mjs';

test('zipDirectory writes a readable zip with UTF-8 names and deflated content', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ktp-zip-'));
  const src = path.join(tmp, 'src');
  fs.mkdirSync(path.join(src, '子目录'), { recursive: true });
  fs.writeFileSync(path.join(src, 'hello.txt'), 'hello world\n'.repeat(50));
  fs.writeFileSync(path.join(src, '子目录', '中文名.txt'), '课程资料内容');
  fs.writeFileSync(path.join(src, 'tiny.txt'), 'a');

  const out = path.join(tmp, 'out.zip');
  const stat = zipDirectory(src, out);
  assert.equal(stat.files, 3);
  assert.ok(fs.statSync(out).size > 0);

  // 简单 ZIP 读取：顺序读 local file header
  const buf = fs.readFileSync(out);
  let off = 0;
  const found = {};
  while (buf.readUInt32LE(off) === 0x04034b50) {
    const method = buf.readUInt16LE(off + 8);
    const flags = buf.readUInt16LE(off + 6);
    const crc = buf.readUInt32LE(off + 14);
    const csize = buf.readUInt32LE(off + 18);
    const usize = buf.readUInt32LE(off + 22);
    const nlen = buf.readUInt16LE(off + 26);
    const elen = buf.readUInt16LE(off + 28);
    const name = buf.subarray(off + 30, off + 30 + nlen).toString('utf8');
    const data = buf.subarray(off + 30 + nlen + elen, off + 30 + nlen + elen + csize);
    const raw = method === 8 ? zlib.inflateRawSync(data) : data;
    assert.equal(flags & 0x0800, 0x0800, 'UTF-8 flag set');
    assert.equal(raw.length, usize);
    assert.equal(crc32(raw), crc);
    if (name.endsWith('/')) { found[name] = true; off += 30 + nlen + elen + csize; continue; }
    found[name] = raw.toString('utf8');
    off += 30 + nlen + elen + csize;
  }
  assert.equal(found['hello.txt'], 'hello world\n'.repeat(50));
  assert.equal(found['子目录/中文名.txt'], '课程资料内容');
  assert.equal(found['tiny.txt'], 'a');
  assert.ok(found['子目录/']);

  // 结尾必须有 EOCD
  assert.equal(buf.readUInt32LE(buf.length - 22), 0x06054b50);
  fs.rmSync(tmp, { recursive: true, force: true });
});

#!/usr/bin/env node
// lib/zip.mjs — 零依赖 ZIP 写入器（跨平台，Windows / Linux / macOS 通用）
//
// 为什么不用系统命令：`powershell` 只在 Windows 有，`zip` 命令在不少精简 Linux 镜像里也没有；
// Node 核心库自带 zlib，直接用 zlib.deflateRawSync 写 ZIP 结构即可，不依赖任何外部程序。
//
// 支持：目录递归、UTF-8 文件名（通用位 0x0800）、deflate 压缩、目录条目、CRC32 校验。
// 限制：单个文件 / 总大小 < 4 GB（不生成 ZIP64 结构）。

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ── CRC32 表 ──
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const d = date instanceof Date ? date : new Date();
  const year = Math.max(1980, d.getFullYear());
  const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() / 2) & 31);
  const day = (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  return { time: time & 0xffff, day: day & 0xffff };
}

function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const rel = path.relative(base, full).split(path.sep).join('/');
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      out.push({ rel: rel + '/', full, dir: true, st });
      walk(full, base, out);
    } else if (st.isFile()) {
      out.push({ rel, full, dir: false, st });
    }
  }
}

/**
 * 把目录打包成 zip。
 * @param {string} srcDir  源目录
 * @param {string} outZip  输出 zip 路径（已存在会被覆盖）
 * @returns {{files:number, dirs:number, bytes:number}}
 */
export function zipDirectory(srcDir, outZip) {
  const entries = [];
  walk(srcDir, srcDir, entries);

  const chunks = [];
  const central = [];
  let offset = 0;
  let files = 0, dirs = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.rel, 'utf8');
    const { time, day } = dosDateTime(e.st);
    let method = 0, data = Buffer.alloc(0), crc = 0, uncomp = 0;

    if (!e.dir) {
      const raw = fs.readFileSync(e.full);
      uncomp = raw.length;
      crc = crc32(raw);
      const deflated = zlib.deflateRawSync(raw, { level: 9 });
      if (deflated.length < raw.length) { method = 8; data = deflated; } else { method = 0; data = raw; }
      files++;
    } else {
      dirs++;
    }

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);        // local file header signature
    local.writeUInt16LE(20, 4);                // version needed
    local.writeUInt16LE(0x0800, 6);            // general purpose flag: UTF-8
    local.writeUInt16LE(method, 8);            // compression method
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(uncomp, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    chunks.push(local, nameBuf, data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);           // central directory signature
    cd.writeUInt16LE(20, 4);                   // version made by
    cd.writeUInt16LE(20, 6);                   // version needed
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(day, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(uncomp, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);                   // extra len
    cd.writeUInt16LE(0, 32);                   // comment len
    cd.writeUInt16LE(0, 34);                   // disk number start
    cd.writeUInt16LE(0, 36);                   // internal attrs
    cd.writeUInt32LE(e.dir ? 0x10 : 0, 38);    // external attrs (dir flag)
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += local.length + nameBuf.length + data.length;
  }

  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.mkdirSync(path.dirname(path.resolve(outZip)), { recursive: true });
  fs.writeFileSync(outZip, Buffer.concat([...chunks, centralBuf, eocd]));
  return { files, dirs, bytes: fs.statSync(outZip).size };
}

#!/usr/bin/env node
// PM Work helper for fill-dingtalk-doc (zero dependencies, cross-platform Node 16+)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

const MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
};

function genUuid() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(16);
  let out = 'mwk';
  for (let i = 0; i < 16; i++) out += chars[bytes[i] % chars.length];
  return out;
}

function getImageSize(buf) {
  // PNG
  if (buf.length >= 24 && buf.toString('ascii', 1, 4) === 'PNG') {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  // GIF
  if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'GIF') {
    return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  }
  // BMP
  if (buf.length >= 26 && buf.toString('ascii', 0, 2) === 'BM') {
    return { w: buf.readInt32LE(18), h: Math.abs(buf.readInt32LE(22)) };
  }
  // WebP
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    if (chunk === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
  }
  // JPEG
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = buf.readUInt16BE(i + 2);
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      if (len < 2) break;
      i += 2 + len;
    }
  }
  return null;
}

function calcDisplaySize(origW, origH) {
  const isPortrait = origH > origW;
  const targetW = isPortrait ? 300 : 500;
  const maxDirectW = isPortrait ? 330 : 550;
  const width = origW <= maxDirectW ? origW : targetW;
  const height = Math.round((width * origH) / origW);
  return { width, height, orientation: isPortrait ? 'portrait' : 'landscape' };
}

function inspectImages(mdPath) {
  const absMd = path.resolve(mdPath);
  const baseDir = path.dirname(absMd);
  const text = fs.readFileSync(absMd, 'utf8');
  const refs = [];
  const reMd = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const reHtml = /<img[^>]+src=["']([^"']+)["']/gi;
  for (const re of [reMd, reHtml]) {
    let m;
    while ((m = re.exec(text))) {
      const ref = m[1].replace(/^<|>$/g, '');
      if (!/^https?:\/\//i.test(ref) && !ref.startsWith('data:')) refs.push(ref);
    }
  }
  return refs.map((mdRef) => {
    const absPath = path.resolve(baseDir, decodeURIComponent(mdRef));
    const ext = path.extname(absPath).toLowerCase();
    const mimeType = MIME_MAP[ext] || 'application/octet-stream';
    if (!fs.existsSync(absPath)) {
      return { mdRef, absPath, exists: false, fileName: path.basename(absPath), mimeType };
    }
    const buf = fs.readFileSync(absPath);
    const dim = getImageSize(buf);
    const display = dim ? calcDisplaySize(dim.w, dim.h) : null;
    return {
      mdRef,
      absPath,
      exists: true,
      fileName: path.basename(absPath),
      fileSize: buf.length,
      mimeType,
      origWidth: dim?.w ?? null,
      origHeight: dim?.h ?? null,
      width: display?.width ?? null,
      height: display?.height ?? null,
      orientation: display?.orientation ?? null,
    };
  });
}

function uploadImg(filePath, uploadUrl, mimeArg) {
  return new Promise((resolve, reject) => {
    const absPath = path.resolve(filePath);
    const buf = fs.readFileSync(absPath);
    const ext = path.extname(absPath).toLowerCase();
    const mimeType = mimeArg || MIME_MAP[ext] || 'application/octet-stream';
    const url = new URL(uploadUrl);
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(url, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType, 'Content-Length': buf.length },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve({
        ok: res.statusCode === 200,
        statusCode: res.statusCode,
        fileSize: buf.length,
        mimeType,
      }));
    });
    req.on('error', reject);
    req.write(buf);
    req.end();
  });
}

function buildNewTitle(baseTitle, customSuffix) {
  if (customSuffix) return `${baseTitle}${customSuffix}`;
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const ts = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `${baseTitle}_${ts}`;
}

function buildImgJsonml(resourceUrl, resourceId, width, height) {
  return [
    'p', { uuid: genUuid() },
    ['span', { 'data-type': 'text' }, ['span', { 'data-type': 'leaf' }, '']],
    ['img', {
      uuid: genUuid(),
      src: resourceUrl,
      width: Number(width),
      height: Number(height),
      extraData: { resourceId },
      outline: { width: 1, type: 'solid', color: 'var(--we_line_light_color, rgba(23, 26, 29, 0.08))' },
      radius: 2,
      shadow: '',
    }, ['span', { 'data-type': 'text' }, ['span', { 'data-type': 'leaf' }, '']]],
    ['span', { 'data-type': 'text' }, ['span', { 'data-type': 'leaf' }, '']],
  ];
}

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === 'inspect-images') {
    console.log(JSON.stringify(inspectImages(args[0]), null, 2));
  } else if (cmd === 'upload-img') {
    const res = await uploadImg(args[0], args[1], args[2]);
    console.log(JSON.stringify(res));
    if (!res.ok) process.exit(1);
  } else if (cmd === 'new-title') {
    console.log(buildNewTitle(args[0], args[1]));
  } else if (cmd === 'uuid') {
    const n = Math.max(1, Number(args[0] || 1));
    console.log(JSON.stringify(Array.from({ length: n }, genUuid)));
  } else if (cmd === 'build-img') {
    console.log(JSON.stringify(buildImgJsonml(args[0], args[1], args[2], args[3])));
  } else {
    console.error('Usage: dingtalk-helper.mjs <inspect-images|upload-img|new-title|uuid|build-img> ...');
    process.exit(1);
  }
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}

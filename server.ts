import * as cheerio from 'cheerio';
import express from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const FETCH_TIMEOUT_MS = 12_000;
const PROBE_TIMEOUT_MS = 4_500;
const MAX_REDIRECT_HOPS = 5;
const MAX_HTML_BYTES = 4 * 1024 * 1024;
const MAX_M3U8_BYTES = 2 * 1024 * 1024;

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

const AD_DOMAIN_PATTERNS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'googletagmanager.com',
  'google-analytics.com',
  'adnxs.com',
  'popads.net',
  'popcash.net',
  'exoclick.com',
  'propellerads.com',
  'juicyads.com',
  'taboola.com',
  'outbrain.com',
  'mgid.com',
  'adsterra',
  'hilltopads',
  'trafficjunky',
  'realsrv.com',
  'tsyndicate.com',
  'onclickads',
  'adroll.com',
  'criteo.com',
  'pubmatic.com',
  'rubiconproject.com',
  'openx.net',
  'scorecardresearch.com',
  'quantserve.com',
  'facebook.net',
  'connect.facebook.net',
  'mc.yandex.ru',
  'imasdk.googleapis.com',
  'mosevura.com',
];

const AD_PATH_PATTERNS = [
  '/ads/',
  '/adserver/',
  '/vast',
  '/vpaid',
  'popunder',
  'clicktrack',
  'pixel.gif',
  '1x1.',
  'spacer.gif',
];

interface ExtractedVideo {
  id: string;
  url: string;
  proxyUrl: string;
  title: string;
  format: 'hls' | 'mp4' | 'webm' | 'dash' | 'stream';
  mimeType?: string;
  posterUrl?: string;
  qualityLabel?: string;
  sourceKind: 'direct' | 'html-video' | 'meta' | 'script-stream' | 'embed-extracted';
  host: string;
}

interface ExtractedImage {
  id: string;
  url: string;
  proxyUrl: string;
  alt: string;
  width?: number;
  height?: number;
  sourceKind: 'og-image' | 'poster' | 'gallery' | 'json-ld';
  host: string;
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return 0;
  }
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  const inRange = (start: string, end: string) => {
    const s = ipv4ToInt(start);
    const e = ipv4ToInt(end);
    return n >= s && n <= e;
  };
  return (
    inRange('0.0.0.0', '0.255.255.255') ||
    inRange('10.0.0.0', '10.255.255.255') ||
    inRange('100.64.0.0', '100.127.255.255') ||
    inRange('127.0.0.0', '127.255.255.255') ||
    inRange('169.254.0.0', '169.254.255.255') ||
    inRange('172.16.0.0', '172.31.255.255') ||
    inRange('192.0.0.0', '192.0.0.255') ||
    inRange('192.0.2.0', '192.0.2.255') ||
    inRange('192.168.0.0', '192.168.255.255') ||
    inRange('198.18.0.0', '198.19.255.255') ||
    inRange('198.51.100.0', '198.51.100.255') ||
    inRange('203.0.113.0', '203.0.113.255') ||
    inRange('224.0.0.0', '255.255.255.255')
  );
}

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.split('%')[0].toLowerCase();
  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (ipVersion === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
    }
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true;
    }
    if (clean.startsWith('ff')) return true;
    return false;
  }
  return true;
}

async function validatePublicUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Please enter a link to inspect.');
  }
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Invalid URL format. Provide an http:// or https:// web link.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// links are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Local or private network addresses cannot be inspected.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private or reserved IP addresses cannot be accessed.');
    }
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Could not resolve domain "${host}". Check the URL and try again.`);
  }

  if (!resolved.length || resolved.some((record) => isPrivateOrReservedIp(record.address))) {
    throw new Error('Target domain resolves to a restricted network address.');
  }

  return parsed;
}

function isBlockedAdUrl(urlStr: string, domainsOnly = false): boolean {
  const lower = urlStr.toLowerCase();
  if (AD_DOMAIN_PATTERNS.some((domain) => lower.includes(domain))) {
    return true;
  }
  if (!domainsOnly && AD_PATH_PATTERNS.some((pat) => lower.includes(pat))) {
    return true;
  }
  return false;
}

function resolveHttpUrl(candidate: string | undefined, baseUrl: string): string | null {
  if (!candidate) return null;
  const cleaned = candidate
    .trim()
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/^['"]|['"]$/g, '');
  if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('javascript:') || cleaned.startsWith('blob:')) {
    return null;
  }
  try {
    const resolved = new URL(cleaned, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

function inferVideoFormat(urlStr: string, mimeType?: string): ExtractedVideo['format'] | null {
  const lowerUrl = urlStr.toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();
  if (lowerMime.includes('mpegurl') || /\.m3u8(\?|#|$)/i.test(lowerUrl)) return 'hls';
  if (lowerMime.includes('dash+xml') || /\.mpd(\?|#|$)/i.test(lowerUrl)) return 'dash';
  if (lowerMime.includes('webm') || /\.webm(\?|#|$)/i.test(lowerUrl)) return 'webm';
  if (
    lowerMime.includes('mp4') ||
    lowerMime.includes('quicktime') ||
    /\.(mp4|m4v|mov)(\?|#|$)/i.test(lowerUrl)
  ) {
    return 'mp4';
  }
  if (lowerMime.startsWith('video/')) return 'stream';
  return null;
}

function buildProxyUrl(
  targetUrl: string,
  refererOrigin?: string,
  opts: { isSegment?: boolean; isHls?: boolean } = {},
): string {
  const params = new URLSearchParams({ url: targetUrl });
  if (refererOrigin) {
    params.set('ref', refererOrigin);
  }
  if (opts.isSegment) {
    params.set('seg', '1');
  }
  if (opts.isHls) {
    params.set('hls', '1');
  }
  return `/api/proxy?${params.toString()}`;
}

/**
 * Pure deterministic unpacker for Dean Edwards Packer obfuscated player scripts
 * (eval(function(p,a,c,k,e,d){...}('...',36,506,'...'.split('|')))).
 * Never executes arbitrary JavaScript via eval() or Function().
 */
function unpackDeanEdwardsScripts(source: string): string[] {
  const outputs: string[] = [];
  const pattern =
    /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]{10,260}?\}\('((?:\\.|[^'\\])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\.|[^'\\])*)'\.split\('\|'\)/g;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    try {
      const payload = match[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
      const radix = Math.max(2, Math.min(62, Number(match[2])));
      let count = Number(match[3]);
      const symtab = match[4].replace(/\\'/g, "'").split('|');

      const encodeBase = (num: number): string => {
        if (radix <= 36) {
          return num.toString(radix);
        }
        const prefix = num < radix ? '' : encodeBase(Math.floor(num / radix));
        const rem = num % radix;
        const digit = rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36);
        return prefix + digit;
      };

      const lookup: Record<string, string> = Object.create(null);
      while (count-- > 0) {
        const key = encodeBase(count);
        lookup[key] = symtab[count] || key;
      }

      const unpacked = payload.replace(/\b\w+\b/g, (word) => lookup[word] || word);
      outputs.push(unpacked);
    } catch {
      // Skip malformed packed block cleanly
    }
  }

  return outputs;
}

/**
 * Decodes harmless atob("...") strings containing http(s):// or /... media paths.
 */
function extractAtobCandidates(source: string): string[] {
  const results: string[] = [];
  const b64Regex = /(?:atob|Base64\.decode)\(\s*['"]([A-Za-z0-9+/=_-]{16,1200})['"]\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = b64Regex.exec(source)) !== null) {
    try {
      const normalized = m[1].replace(/-/g, '+').replace(/_/g, '/');
      const decoded = Buffer.from(normalized, 'base64').toString('utf8').trim();
      if (/^(https?:\/\/|\/\/|\/[a-zA-Z0-9_\-./]+)/.test(decoded)) {
        results.push(decoded);
      }
    } catch {
      // Ignore invalid base64
    }
  }

  // Decode String.fromCharCode(104,116,116,112,...) obfuscated stream/iframe URLs
  const charCodeRegex = /String\.fromCharCode\(\s*([0-9,\s]{24,1500})\s*\)/g;
  let ccMatch: RegExpExecArray | null;
  while ((ccMatch = charCodeRegex.exec(source)) !== null) {
    try {
      const codes = ccMatch[1]
        .split(',')
        .map((n) => Number.parseInt(n.trim(), 10))
        .filter((n) => Number.isInteger(n) && n >= 9 && n <= 126);
      if (codes.length >= 8) {
        const decoded = String.fromCharCode(...codes).trim();
        if (/https?:\/\/|\/\/|<iframe|\.m3u8|\.mp4/i.test(decoded)) {
          results.push(decoded);
        }
      }
    } catch {
      // Ignore malformed char code arrays
    }
  }

  return results;
}

/**
 * Extracts balanced JSON object literal starting at the first '{' at or after startIdx.
 */
function extractBalancedJsonObject(source: string, startIdx: number): string | null {
  const openIdx = source.indexOf('{', startIdx);
  if (openIdx === -1) return null;

  let depth = 0;
  let inString = false;
  let stringQuote = '';
  let escaped = false;

  for (let i = openIdx; i < source.length && i - openIdx < 256 * 1024; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === stringQuote) {
        inString = false;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = true;
      stringQuote = ch;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openIdx, i + 1);
      }
    }
  }
  return null;
}

function decodePaSealedString(sealed: string, sealKey: string): string | null {
  if (!sealed.startsWith('pa!~') || !sealKey) return null;
  try {
    let b64 = sealed.slice(4).replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4;
    if (pad > 0) b64 += '='.repeat(4 - pad);
    const bytes = Buffer.from(b64, 'base64');
    const out = Buffer.alloc(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      out[i] = bytes[i] ^ sealKey.charCodeAt(i % sealKey.length);
    }
    const decoded = out.toString('utf8').trim();
    return /^(https?:\/\/|\/)/i.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

const PA_V2_PEPPER = 'f7329be5140bfa12d1865b74cb5b39a310bf83344e86a977dce89065d549f926';

interface PaV2SealedEnvelope {
  v?: number;
  s?: unknown;
  c?: unknown;
  m?: unknown;
  b?: unknown;
}

function isSafeObjectKey(key: string): boolean {
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function decodePaV2Patches(envelope: PaV2SealedEnvelope): Array<[unknown[], unknown]> {
  if (
    envelope.v !== 2 ||
    typeof envelope.s !== 'string' ||
    typeof envelope.c !== 'string' ||
    typeof envelope.b !== 'string' ||
    !envelope.s ||
    !/^[a-f0-9]{64}$/i.test(envelope.c)
  ) {
    return [];
  }

  const maxNonce = Math.max(1, Math.min(Number(envelope.m) || 150_000, 500_000));
  const targetHash = envelope.c.toLowerCase();
  const salt = envelope.s;

  let solvedNonce = -1;
  for (let n = 0; n <= maxNonce; n++) {
    const digest = crypto.createHash('sha256').update(`${salt}${n}`).digest('hex');
    if (digest === targetHash) {
      solvedNonce = n;
      break;
    }
  }
  if (solvedNonce === -1) return [];

  const masterKey = crypto
    .createHash('sha256')
    .update(`${salt}:${solvedNonce}:${PA_V2_PEPPER}`)
    .digest();

  const encrypted = Buffer.from(envelope.b, 'base64');
  if (!encrypted.length || encrypted.length > 512 * 1024) {
    return [];
  }

  const decrypted = Buffer.alloc(encrypted.length);
  const ctrBuf = Buffer.alloc(4);
  for (let offset = 0, ctr = 0; offset < encrypted.length; offset += 32, ctr += 1) {
    ctrBuf.writeUInt32BE(ctr, 0);
    const blockKey = crypto.createHash('sha256').update(Buffer.concat([masterKey, ctrBuf])).digest();
    const chunkLen = Math.min(32, encrypted.length - offset);
    for (let j = 0; j < chunkLen; j++) {
      decrypted[offset + j] = encrypted[offset + j] ^ blockKey[j];
    }
  }

  const parsedPatches = JSON.parse(decrypted.toString('utf8')) as unknown;
  if (!Array.isArray(parsedPatches)) return [];
  return parsedPatches.filter(
    (entry): entry is [unknown[], unknown] =>
      Array.isArray(entry) && entry.length >= 2 && Array.isArray(entry[0]),
  );
}

function applyPaV2Patch(root: Record<string, unknown>, rawPath: unknown[], value: unknown): void {
  const pathSegments = rawPath[0] === 'p' ? rawPath.slice(1) : rawPath;
  if (!pathSegments.length) return;

  let cursor: unknown = root;
  for (let i = 0; i < pathSegments.length - 1; i++) {
    const seg = pathSegments[i];
    if (typeof seg === 'string') {
      if (!isSafeObjectKey(seg) || !cursor || typeof cursor !== 'object') return;
      const rec = cursor as Record<string, unknown>;
      const nextSeg = pathSegments[i + 1];
      if (!rec[seg] || typeof rec[seg] !== 'object') {
        rec[seg] = typeof nextSeg === 'number' ? [] : {};
      }
      cursor = rec[seg];
    } else if (typeof seg === 'number' && Number.isInteger(seg) && seg >= 0 && seg < 200) {
      if (!Array.isArray(cursor)) return;
      const nextSeg = pathSegments[i + 1];
      if (!cursor[seg] || typeof cursor[seg] !== 'object') {
        cursor[seg] = typeof nextSeg === 'number' ? [] : {};
      }
      cursor = cursor[seg];
    } else {
      return;
    }
  }

  const last = pathSegments[pathSegments.length - 1];
  if (typeof last === 'string') {
    if (!isSafeObjectKey(last) || !cursor || typeof cursor !== 'object') return;
    (cursor as Record<string, unknown>)[last] = value;
  } else if (typeof last === 'number' && Number.isInteger(last) && last >= 0 && last < 200) {
    if (!Array.isArray(cursor)) return;
    cursor[last] = value;
  }
}

interface PlaydriveExtracted {
  title?: string;
  videos: Array<{ url: string; qualityLabel?: string; forceFormat?: ExtractedVideo['format'] }>;
  images: string[];
}

/**
 * Extracts media from Playdrive / Play4u player pages (window.__PA_PLAY__ + XOR seal key + v2 PoW patches).
 */
function extractPlaydriveMedia(html: string): PlaydriveExtracted {
  const result: PlaydriveExtracted = { videos: [], images: [] };
  const playMarker = /window\.__PA_PLAY__\s*=\s*/.exec(html);
  if (!playMarker) return result;

  const jsonSlice = extractBalancedJsonObject(html, playMarker.index + playMarker[0].length);
  if (!jsonSlice) return result;

  const keyMatch = /window\.__PA_SEAL_KEY__\s*=\s*["']([^"']+)["']/.exec(html);
  const sealKey = keyMatch?.[1] || 'pa4u-stream-seal-v1';

  try {
    const parsed = JSON.parse(jsonSlice) as {
      k?: PaV2SealedEnvelope;
      item?: Record<string, unknown>;
      streams?: unknown[];
    } & Record<string, unknown>;

    const extraVideoUrls: Array<{ url: string; qualityLabel?: string }> = [];
    if (parsed.k && typeof parsed.k === 'object') {
      const patches = decodePaV2Patches(parsed.k);
      for (const [patchPath, patchVal] of patches) {
        applyPaV2Patch(parsed, patchPath, patchVal);
        const lastKey = String(patchPath[patchPath.length - 1] ?? '').toLowerCase();
        if (
          typeof patchVal === 'string' &&
          /^(https?:\/\/|\/)/i.test(patchVal.trim()) &&
          /(?:m3u8_url|video_url|hls_url|stream_url|playback_url|manifest_url|file|src|url)$/.test(
            lastKey,
          ) &&
          !/poster|thumb|image|backdrop|portrait|landscape/i.test(lastKey)
        ) {
          extraVideoUrls.push({ url: patchVal.trim() });
        }
      }
    }

    const item = (parsed.item && typeof parsed.item === 'object' ? parsed.item : parsed) as Record<
      string,
      unknown
    >;

    const resolveSealedOrPlain = (val: unknown): string | null => {
      if (typeof val !== 'string') return null;
      const trimmed = val.trim();
      if (!trimmed) return null;
      if (trimmed.startsWith('pa!~')) {
        return decodePaSealedString(trimmed, sealKey);
      }
      return /^(https?:\/\/|\/)/i.test(trimmed) ? trimmed : null;
    };

    const rawTitle =
      (typeof item.title === 'string' && item.title) ||
      (typeof item.name === 'string' && item.name) ||
      (typeof item.series_title === 'string' && item.series_title) ||
      undefined;
    if (rawTitle) {
      result.title = rawTitle.trim();
    }

    const videoFields = ['video_url', 'hls_url', 'stream_url', 'file', 'src', 'url'];
    for (const field of videoFields) {
      const candidate = resolveSealedOrPlain(item[field]);
      if (candidate) {
        const inferred = inferVideoFormat(candidate);
        result.videos.push({
          url: candidate,
          forceFormat: inferred || 'hls',
        });
      }
    }

    if (Array.isArray(item.sources)) {
      for (const entry of item.sources) {
        if (!entry || typeof entry !== 'object') continue;
        const rec = entry as Record<string, unknown>;
        const candidate = resolveSealedOrPlain(rec.url || rec.file || rec.src);
        if (candidate) {
          const inferred = inferVideoFormat(candidate);
          result.videos.push({
            url: candidate,
            qualityLabel:
              typeof rec.label === 'string'
                ? rec.label
                : typeof rec.quality === 'string'
                  ? rec.quality
                  : undefined,
            forceFormat: inferred || 'hls',
          });
        }
      }
    }

    if (Array.isArray(parsed.streams)) {
      for (const entry of parsed.streams) {
        if (!entry || typeof entry !== 'object') continue;
        const rec = entry as Record<string, unknown>;
        const candidate = resolveSealedOrPlain(
          rec.m3u8_url || rec.video_url || rec.hls_url || rec.stream_url || rec.url,
        );
        if (candidate) {
          const inferred = inferVideoFormat(candidate);
          const qualityLabel =
            (typeof rec.label === 'string' && rec.label) ||
            (typeof rec.print_name === 'string' && rec.print_name) ||
            undefined;
          result.videos.push({
            url: candidate,
            qualityLabel,
            forceFormat: inferred || 'hls',
          });
        }
      }
    }

    for (const imgField of ['poster', 'landscape', 'portrait', 'backdrop', 'thumbnail', 'cover']) {
      const img = resolveSealedOrPlain(item[imgField]);
      if (img) result.images.push(img);
    }

    for (const extra of extraVideoUrls) {
      if (!result.videos.some((v) => v.url === extra.url)) {
        const inferred = inferVideoFormat(extra.url);
        result.videos.push({
          url: extra.url,
          qualityLabel: extra.qualityLabel,
          forceFormat: inferred || 'hls',
        });
      }
    }
  } catch {
    // Ignore malformed __PA_PLAY__ payload
  }

  return result;
}

/**
 * Deterministically evaluates Streamtape-style string concatenation + .substring/.substr/.slice
 * expressions without eval() or Function().
 */
function evalSafeStringConcatExpr(expr: string): string | null {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  let escaped = false;
  let parenDepth = 0;

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
    } else if (ch === '(') {
      parenDepth += 1;
      current += ch;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
    } else if (ch === '+' && parenDepth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  if (!parts.length) return null;

  let output = '';
  for (const term of parts) {
    // Check for parenthesized sub-expression followed by optional chained .substring/.substr/.slice
    let value: string | null = null;
    let rest = '';
    if (term.startsWith('(')) {
      let depth = 0;
      let q: string | null = null;
      let esc = false;
      let closeIdx = -1;
      for (let i = 0; i < term.length; i++) {
        const c = term[i];
        if (q) {
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === q) q = null;
          continue;
        }
        if (c === "'" || c === '"') q = c;
        else if (c === '(') depth += 1;
        else if (c === ')') {
          depth -= 1;
          if (depth === 0) {
            closeIdx = i;
            break;
          }
        }
      }
      if (closeIdx === -1) return null;
      value = evalSafeStringConcatExpr(term.slice(1, closeIdx));
      if (value === null) return null;
      rest = term.slice(closeIdx + 1).trim();
    } else {
      const litMatch = /^(['"])((?:\\.|(?!\1)[^\\])*)\1([\s\S]*)$/.exec(term);
      if (!litMatch) return null;

      value = litMatch[2]
        .replace(/\\'/g, "'")
        .replace(/\\"/g, '"')
        .replace(/\\\//g, '/')
        .replace(/\\\\/g, '\\');
      rest = litMatch[3].trim();
    }

    while (rest.length > 0) {
      const methodMatch = /^\.\s*(substring|substr|slice)\s*\(\s*(-?\d+)\s*(?:,\s*(-?\d+)\s*)?\)([\s\S]*)$/.exec(
        rest,
      );
      if (!methodMatch) return null;
      const method = methodMatch[1];
      const arg1 = Number(methodMatch[2]);
      const arg2 = methodMatch[3] !== undefined ? Number(methodMatch[3]) : undefined;

      if (method === 'substring') {
        value = arg2 !== undefined ? value.substring(arg1, arg2) : value.substring(arg1);
      } else if (method === 'substr') {
        value = arg2 !== undefined ? value.substr(arg1, arg2) : value.substr(arg1);
      } else {
        value = arg2 !== undefined ? value.slice(arg1, arg2) : value.slice(arg1);
      }
      rest = methodMatch[4].trim();
    }

    output += value;
  }

  return output.trim() || null;
}

function extractStreamtapeMedia(html: string, $: cheerio.CheerioAPI): string[] {
  const byElement = new Map<string, string>();
  const assignRegex =
    /document\.getElementById\(\s*['"](robotlink|norobotlink|ideoolink|botlink)['"]\s*\)\.innerHTML\s*=\s*([^;]+);/gi;

  let m: RegExpExecArray | null;
  while ((m = assignRegex.exec(html)) !== null) {
    const id = m[1].toLowerCase();
    const evaluated = evalSafeStringConcatExpr(m[2]);
    if (evaluated && (evaluated.includes('get_video') || /^(\/\/|https?:\/\/)/i.test(evaluated))) {
      // Keep the final assignment per element ID (earlier ones are often decoys)
      byElement.set(id, evaluated);
    }
  }

  const orderedIds = ['norobotlink', 'ideoolink', 'robotlink', 'botlink'];
  const candidates: string[] = [];
  for (const id of orderedIds) {
    const val = byElement.get(id);
    if (val) candidates.push(val);
    const domText = $(`#${id}`).text().trim();
    if (domText && domText.includes('get_video')) {
      candidates.push(domText);
    }
  }

  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidates) {
    let url = raw.trim();
    if (url.startsWith('//')) {
      url = `https:${url}`;
    } else if (url.startsWith('/get_video')) {
      url = `https://streamtape.com${url}`;
    }
    if (url.includes('get_video?') && !/[?&]stream=1(?:&|$)/i.test(url)) {
      url = `${url}&stream=1`;
    }
    if (/^https?:\/\//i.test(url) && !seen.has(url)) {
      seen.add(url);
      normalized.push(url);
    }
  }

  const withToken = normalized.filter((u) => /[?&]token=/i.test(u));
  return withToken.length > 0 ? withToken : normalized;
}

async function fetchPublicWithSafeRedirects(
  rawUrl: string,
  extraHeaders: Record<string, string> = {},
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = (await validatePublicUrl(rawUrl)).toString();

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const parsed = new URL(currentUrl);
    const referer = extraHeaders.Referer || `${parsed.origin}/`;
    const response = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: extraHeaders.Accept || '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
        ...extraHeaders,
        Referer: referer,
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) {
        throw new Error('Upstream server returned an incomplete redirect.');
      }
      const nextUrl = resolveHttpUrl(location, currentUrl);
      if (!nextUrl) {
        throw new Error('Upstream redirect pointed to an unsupported protocol.');
      }
      currentUrl = (await validatePublicUrl(nextUrl)).toString();
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new Error('Too many redirects while fetching the link.');
}

async function readTextUpTo(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        const excess = total - maxBytes;
        chunks.push(value.subarray(0, value.byteLength - excess));
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  }

  const merged = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

function pickBestSrcsetUrl(srcset: string, baseUrl: string): string | null {
  const candidates = srcset
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((entry) => {
      const parts = entry.split(/\s+/);
      const urlPart = parts[0];
      const descriptor = parts[1] || '';
      const widthMatch = descriptor.match(/^(\d+)w$/i);
      const densityMatch = descriptor.match(/^(\d+(?:\.\d+)?)x$/i);
      const score = widthMatch
        ? Number(widthMatch[1])
        : densityMatch
          ? Number(densityMatch[1]) * 1000
          : 500;
      return { url: resolveHttpUrl(urlPart, baseUrl), score };
    })
    .filter((c): c is { url: string; score: number } => Boolean(c.url));

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].url;
}

function isLikelyIconOrTrackingImage(urlStr: string): boolean {
  const lower = urlStr.toLowerCase();
  return (
    lower.includes('favicon') ||
    lower.includes('/sprite') ||
    lower.includes('pixel.') ||
    lower.includes('1x1') ||
    lower.endsWith('.ico')
  );
}

interface SeriesSeasonLink {
  label: string;
  url: string;
  active: boolean;
}

interface SeriesEpisodeLink {
  number: string;
  title: string;
  duration?: string;
  url: string;
  active: boolean;
}

interface CatalogItem {
  id: string;
  title: string;
  subtitle: string;
  year?: string;
  ageRating?: string;
  qualityBadge?: string;
  seasonBadge?: string;
  languages: string[];
  kind: 'movie' | 'series';
  posterUrl?: string;
  pageUrl: string;
  source: 'horizon' | 'sodium' | 'rust';
}

const CATALOG_SOURCES = {
  horizon: {
    id: 'horizon' as const,
    name: 'Horizon',
    baseUrl: 'https://hdplay4u.tv',
  },
  sodium: {
    id: 'sodium' as const,
    name: 'Sodium',
    baseUrl: 'https://play4u.org',
  },
  rust: {
    id: 'rust' as const,
    name: 'Rust',
    baseUrl: 'https://www.hellosports.lol',
  },
};

interface HtmlExtractionPayload {
  pageTitle: string;
  siteName: string;
  description: string;
  videos: ExtractedVideo[];
  images: ExtractedImage[];
  embedCandidates: string[];
  seasons: SeriesSeasonLink[];
  episodes: SeriesEpisodeLink[];
  blockedAdsCount: number;
}

function extractMediaFromHtml(
  html: string,
  pageUrl: string,
  sourceKindOverride?: ExtractedVideo['sourceKind'],
): HtmlExtractionPayload {
  const $ = cheerio.load(html);
  const parsedPage = new URL(pageUrl);
  const pageHost = parsedPage.hostname;
  const pageOrigin = parsedPage.origin;

  const pageTitle =
    $('meta[property="og:title"], meta[name="og:title"]').attr('content')?.trim() ||
    $('meta[name="twitter:title"]').attr('content')?.trim() ||
    $('title').first().text().trim() ||
    pageHost;

  const normalizedHost = pageHost.replace(/^www\./, '').toLowerCase();
  const mappedCatalogSource = Object.values(CATALOG_SOURCES).find((src) => {
    try {
      return new URL(src.baseUrl).hostname.replace(/^www\./, '').toLowerCase() === normalizedHost;
    } catch {
      return false;
    }
  });

  const siteName = mappedCatalogSource
    ? mappedCatalogSource.name
    : $('meta[property="og:site_name"], meta[name="og:site_name"]').attr('content')?.trim() ||
      pageHost.replace(/^www\./, '');

  const description =
    $('meta[property="og:description"], meta[name="og:description"]').attr('content')?.trim() ||
    $('meta[name="description"]').attr('content')?.trim() ||
    '';

  let blockedAdsCount = 0;
  const seenVideoUrls = new Set<string>();
  const seenImageUrls = new Set<string>();
  const videos: ExtractedVideo[] = [];
  const images: ExtractedImage[] = [];
  const embedCandidates: string[] = [];
  const seenEmbeds = new Set<string>();

  $('script[src], iframe[src]').each((_idx, el) => {
    const src = $(el).attr('src');
    if (src && isBlockedAdUrl(src)) {
      blockedAdsCount += 1;
    }
  });

  // Unpack Dean Edwards packed scripts & decode escaped/encoded URL snippets safely as text
  const unpackedScripts = unpackDeanEdwardsScripts(html);
  const decodedExtras: string[] = [];

  // Safely unescape JS hex/unicode slashes (\x2f, \u002f) and array.join('/') URLs
  const slashUnescaped = html
    .replace(/\\u002[fF]/g, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003[aA]/gi, ':')
    .replace(/\\u003[fF]/gi, '?')
    .replace(/\\x2[fF]/g, '/')
    .replace(/\\x3[aA]/g, ':')
    .replace(/\\x3[fF]/g, '?')
    .replace(/\\x26/g, '&')
    .replace(/\\x3[dD]/g, '=');
  if (slashUnescaped !== html) {
    decodedExtras.push(slashUnescaped);
  }

  // Reconstruct common sports-stream obfuscation: ['https:', '', 'cdn.host', 'live.m3u8'].join('/')
  const arrayJoinRegex = /\[([^\]]{12,500})\]\.join\(\s*['"]([^'"]{0,3})['"]\s*\)/g;
  let ajMatch: RegExpExecArray | null;
  while ((ajMatch = arrayJoinRegex.exec(html)) !== null) {
    try {
      const parts = ajMatch[1]
        .split(',')
        .map((p) => p.trim().replace(/^['"]|['"]$/g, ''));
      const joined = parts.join(ajMatch[2]).replace(/\\\//g, '/');
      if (/https?:\/\/|\.(m3u8|mp4|webm|mpd)/i.test(joined)) {
        decodedExtras.push(joined);
      }
    } catch {
      // Ignore non-string array literals
    }
  }

  // Decode decodeURIComponent("...") and unescape("...") literals
  const uriEncodedRegex = /(?:decodeURIComponent|unescape)\(\s*['"]([^'"]{12,1500})['"]\s*\)/g;
  let uriMatch: RegExpExecArray | null;
  while ((uriMatch = uriEncodedRegex.exec(html)) !== null) {
    try {
      const dec = decodeURIComponent(uriMatch[1]);
      if (/^(https?:\/\/|\/\/|\/|<iframe|<video)/i.test(dec) || /\.(m3u8|mp4|webm|mpd)/i.test(dec)) {
        decodedExtras.push(dec);
      }
    } catch {
      // Ignore malformed percent-encoding
    }
  }

  const combinedScriptCorpus = [html, ...unpackedScripts, ...decodedExtras].join('\n');
  if (combinedScriptCorpus.includes('vastdone') || combinedScriptCorpus.includes('pop3done')) {
    blockedAdsCount += 2;
  }

  const addImage = (
    rawCandidate: string | undefined,
    alt: string,
    sourceKind: ExtractedImage['sourceKind'],
    width?: number,
    height?: number,
  ) => {
    const resolved = resolveHttpUrl(rawCandidate, pageUrl);
    if (!resolved) return;
    if (isBlockedAdUrl(resolved)) {
      blockedAdsCount += 1;
      return;
    }
    if (isLikelyIconOrTrackingImage(resolved)) return;
    if (width && width <= 24 && height && height <= 24) return;
    if (seenImageUrls.has(resolved)) return;
    seenImageUrls.add(resolved);

    images.push({
      id: `img_${images.length + 1}`,
      url: resolved,
      proxyUrl: buildProxyUrl(resolved, pageOrigin),
      alt: alt.trim() || pageTitle,
      width: width && Number.isFinite(width) ? width : undefined,
      height: height && Number.isFinite(height) ? height : undefined,
      sourceKind,
      host: new URL(resolved).hostname,
    });
  };

  const addVideo = (
    rawCandidate: string | undefined,
    opts: {
      title?: string;
      mimeType?: string;
      posterUrl?: string;
      qualityLabel?: string;
      sourceKind: ExtractedVideo['sourceKind'];
      forceFormat?: ExtractedVideo['format'];
    },
  ) => {
    const resolved = resolveHttpUrl(rawCandidate, pageUrl);
    if (!resolved) return;
    if (isBlockedAdUrl(resolved)) {
      blockedAdsCount += 1;
      return;
    }
    const format = opts.forceFormat || inferVideoFormat(resolved, opts.mimeType);
    if (!format) return;
    if (seenVideoUrls.has(resolved)) return;
    seenVideoUrls.add(resolved);

    const poster = resolveHttpUrl(opts.posterUrl, pageUrl) || undefined;
    videos.push({
      id: `vid_${videos.length + 1}`,
      url: resolved,
      proxyUrl: buildProxyUrl(resolved, pageOrigin, { isHls: format === 'hls' }),
      title: (opts.title || pageTitle).trim(),
      format,
      mimeType: opts.mimeType,
      posterUrl: poster,
      qualityLabel: opts.qualityLabel,
      sourceKind: sourceKindOverride || opts.sourceKind,
      host: new URL(resolved).hostname,
    });
  };

  // 1. OpenGraph & Twitter Video / Image Meta Tags (check both property= and name=)
  const ogImage =
    $('meta[property="og:image:secure_url"], meta[name="og:image:secure_url"]').attr('content') ||
    $('meta[property="og:image"], meta[name="og:image"]').attr('content') ||
    $('meta[name="twitter:image"]').attr('content');
  if (ogImage) addImage(ogImage, pageTitle, 'og-image');

  $(
    'meta[property="og:video"], meta[name="og:video"], meta[property="og:video:url"], meta[property="og:video:secure_url"], meta[name="twitter:player:stream"]',
  ).each((_idx, el) => {
    const content = $(el).attr('content');
    const mimeType = $('meta[property="og:video:type"], meta[name="og:video:type"]').attr('content');
    addVideo(content, {
      title: pageTitle,
      mimeType,
      posterUrl: ogImage,
      sourceKind: 'meta',
    });
  });

  // 2. HTML <video> & <source> tags
  $('video').each((idx, el) => {
    const $video = $(el);
    const poster = $video.attr('poster') || $video.attr('data-poster') || ogImage;
    if (poster) {
      addImage(poster, `${pageTitle} Poster`, 'poster');
    }
    const label = $video.attr('title') || $video.attr('aria-label') || `${pageTitle} · Stream ${idx + 1}`;
    const directSrc = $video.attr('src') || $video.attr('data-src');
    if (directSrc) {
      addVideo(directSrc, {
        title: label,
        posterUrl: poster,
        sourceKind: 'html-video',
      });
    }
    $video.find('source').each((_sIdx, sEl) => {
      const $src = $(sEl);
      const srcUrl = $src.attr('src') || $src.attr('data-src');
      const mimeType = $src.attr('type');
      const qualityLabel = $src.attr('label') || $src.attr('res') || $src.attr('size');
      addVideo(srcUrl, {
        title: label,
        mimeType,
        posterUrl: poster,
        qualityLabel,
        sourceKind: 'html-video',
      });
    });
  });

  // 3. Standalone <source> elements outside <video>
  $('source[src]').each((_idx, el) => {
    const src = $(el).attr('src');
    const mimeType = $(el).attr('type');
    if (mimeType?.startsWith('video/') || inferVideoFormat(src || '', mimeType)) {
      addVideo(src, {
        title: pageTitle,
        mimeType,
        posterUrl: ogImage,
        sourceKind: 'html-video',
      });
    }
  });

  // 4. JSON-LD structured data
  $('script[type="application/ld+json"]').each((_idx, el) => {
    const rawJson = $(el).html();
    if (!rawJson) return;
    try {
      const parsed = JSON.parse(rawJson);
      const visit = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          node.forEach(visit);
          return;
        }
        const obj = node as Record<string, unknown>;
        const nodeTitle = typeof obj.name === 'string' ? obj.name : pageTitle;
        const thumb = typeof obj.thumbnailUrl === 'string' ? obj.thumbnailUrl : undefined;
        if (thumb) addImage(thumb, nodeTitle, 'json-ld');
        if (typeof obj.contentUrl === 'string') {
          addVideo(obj.contentUrl, {
            title: nodeTitle,
            posterUrl: thumb || ogImage,
            sourceKind: 'meta',
          });
        }
        if (typeof obj.embedUrl === 'string') {
          const resolvedEmbed = resolveHttpUrl(obj.embedUrl, pageUrl);
          if (resolvedEmbed && !isBlockedAdUrl(resolvedEmbed) && !seenEmbeds.has(resolvedEmbed)) {
            seenEmbeds.add(resolvedEmbed);
            embedCandidates.push(resolvedEmbed);
          }
        }
        if (typeof obj.image === 'string') {
          addImage(obj.image, nodeTitle, 'json-ld');
        }
        Object.values(obj).forEach(visit);
      };
      visit(parsed);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  // 5. Scan scripts (original + unpacked Dean Edwards scripts) for:
  //    (a) absolute stream URLs (.m3u8, .mp4, .webm, .mpd, .m4v)
  //    (b) root-relative stream URLs ("/stream/.../master.m3u8")
  //    (c) player key-value maps (hls4, hls2, hls3, file, video_url, etc.)
  //    (d) player poster/thumbnail images
  const absStreamRegex =
    /(?:https?:)?\\?\/\\?\/[^\s"'`<>\\)]+\.(?:m3u8|mp4|webm|mpd|m4v)(?:\?[^\s"'`<>\\)]*)?/gi;
  for (const match of combinedScriptCorpus.match(absStreamRegex) || []) {
    const qualityMatch = match.match(/(?:^|[^0-9])(2160|1440|1080|720|480|360)p?(?:[^0-9]|$)/i);
    addVideo(match, {
      title: pageTitle,
      posterUrl: ogImage,
      qualityLabel: qualityMatch ? `${qualityMatch[1]}p` : undefined,
      sourceKind: 'script-stream',
    });
  }

  const relStreamRegex =
    /["'](\/[a-zA-Z0-9_\-./%]+\.(?:m3u8|mp4|webm|mpd|m4v)(?:\?[^"'`<>]*)?)["']/gi;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relStreamRegex.exec(combinedScriptCorpus)) !== null) {
    addVideo(relMatch[1], {
      title: pageTitle,
      posterUrl: ogImage,
      sourceKind: 'script-stream',
    });
  }

  // Catch player maps like var links={"hls4":"/stream/..."} and Clappr/Hls.js/Video.js loadSource calls
  const playerPropRegex =
    /["']?(?:hls\d*|stream\d*|file|src|source|video_url|videoUrl|hls_url|hlsUrl|mp4|mp4Url|m3u8|stream_url|streamUrl|playback_url|playbackUrl|manifest_url|manifestUrl|fallback_url|dash_url|liveUrl|live_url|channelUrl|url)["']?\s*:\s*["']((?:https?:\/\/|\/\/|\/)[^"']+)["']/gi;
  let propMatch: RegExpExecArray | null;
  while ((propMatch = playerPropRegex.exec(combinedScriptCorpus)) !== null) {
    const candidate = propMatch[1];
    const isAssetFile = /\.(?:css|js|png|jpg|jpeg|webp|svg|ico|woff2?|json)(?:\?|$)/i.test(candidate);
    if (
      inferVideoFormat(candidate) ||
      (!isAssetFile && /master\.txt|playlist\.txt|\/stream\/|\/hls\d*\/|\/live\/|manifest|get_video|\.m3u8/i.test(candidate))
    ) {
      const isHlsLike = /m3u8|master\.txt|playlist\.txt|\/hls\d*\/|\/live\/|manifest/i.test(candidate);
      addVideo(candidate, {
        title: pageTitle,
        posterUrl: ogImage,
        sourceKind: 'script-stream',
        forceFormat: isHlsLike ? 'hls' : undefined,
      });
    }
  }

  // Catch hls.loadSource("...") / player.src("...") / video.src = "..."
  const methodStreamRegex =
    /(?:\.loadSource|\.src|Clappr\.Player|Artplayer|DPlayer)\s*\(\s*['"]((?:https?:\/\/|\/\/|\/)[^'"]+)['"]|\.src\s*=\s*['"]((?:https?:\/\/|\/\/|\/)[^'"]+)['"]/gi;
  let mStream: RegExpExecArray | null;
  while ((mStream = methodStreamRegex.exec(combinedScriptCorpus)) !== null) {
    const candidate = mStream[1] || mStream[2];
    if (!candidate) continue;
    const isAssetFile = /\.(?:css|js|png|jpg|jpeg|webp|svg|ico|woff2?)(?:\?|$)/i.test(candidate);
    if (!isAssetFile && (inferVideoFormat(candidate) || /m3u8|hls|live|stream|playlist/i.test(candidate))) {
      addVideo(candidate, {
        title: pageTitle,
        posterUrl: ogImage,
        sourceKind: 'script-stream',
        forceFormat: inferVideoFormat(candidate) || (/m3u8|hls|live|playlist/i.test(candidate) ? 'hls' : undefined),
      });
    }
  }

  // Collect embed/player URLs declared in JSON script properties, meta-refresh, or JS iframe injections
  const scriptEmbedRegex =
    /["']?(?:embed_url|embedUrl|player_url|playerUrl|iframe_url|iframeUrl|stream_page|channel_url)["']?\s*:\s*["']((?:https?:\/\/|\/\/|\/)[^"']+)["']/gi;
  let scriptEmbedMatch: RegExpExecArray | null;
  while ((scriptEmbedMatch = scriptEmbedRegex.exec(combinedScriptCorpus)) !== null) {
    const resolvedEmbed = resolveHttpUrl(scriptEmbedMatch[1], pageUrl);
    if (
      resolvedEmbed &&
      resolvedEmbed !== pageUrl &&
      !isBlockedAdUrl(resolvedEmbed) &&
      !seenEmbeds.has(resolvedEmbed)
    ) {
      seenEmbeds.add(resolvedEmbed);
      embedCandidates.push(resolvedEmbed);
    }
  }

  const inlineIframeRegex = /<iframe[^>]+src=['"]([^'"]+)['"]/gi;
  let inlineIframeMatch: RegExpExecArray | null;
  while ((inlineIframeMatch = inlineIframeRegex.exec(combinedScriptCorpus)) !== null) {
    const resolvedEmbed = resolveHttpUrl(inlineIframeMatch[1], pageUrl);
    if (
      resolvedEmbed &&
      resolvedEmbed !== pageUrl &&
      !isBlockedAdUrl(resolvedEmbed) &&
      !seenEmbeds.has(resolvedEmbed)
    ) {
      seenEmbeds.add(resolvedEmbed);
      embedCandidates.push(resolvedEmbed);
    }
  }

  $('meta[http-equiv="refresh" i]').each((_idx, el) => {
    const content = $(el).attr('content') || '';
    const m = content.match(/url\s*=\s*['"]?([^'";\s]+)/i);
    const resolvedRefresh = m ? resolveHttpUrl(m[1], pageUrl) : null;
    if (resolvedRefresh && resolvedRefresh !== pageUrl && !isBlockedAdUrl(resolvedRefresh) && !seenEmbeds.has(resolvedRefresh)) {
      seenEmbeds.add(resolvedRefresh);
      embedCandidates.push(resolvedRefresh);
    }
  });

  // Decode atob() / fromCharCode() stream & iframe strings
  for (const decoded of extractAtobCandidates(combinedScriptCorpus)) {
    const inlineIframe = decoded.match(/<iframe[^>]+src=['"]([^'"]+)['"]/i);
    if (inlineIframe) {
      const resolvedEmbed = resolveHttpUrl(inlineIframe[1], pageUrl);
      if (resolvedEmbed && !isBlockedAdUrl(resolvedEmbed) && !seenEmbeds.has(resolvedEmbed)) {
        seenEmbeds.add(resolvedEmbed);
        embedCandidates.push(resolvedEmbed);
      }
      continue;
    }
    addVideo(decoded, {
      title: pageTitle,
      posterUrl: ogImage,
      sourceKind: 'script-stream',
      forceFormat: /m3u8|hls|playlist/i.test(decoded) ? 'hls' : undefined,
    });
  }

  // Extract Playdrive / Play4u sealed streams (window.__PA_PLAY__ + XOR seal key)
  const playdrive = extractPlaydriveMedia(html);
  const playdriveTitle = playdrive.title || pageTitle;
  const playdrivePoster =
    resolveHttpUrl(playdrive.images[0], pageUrl) || ogImage;
  for (const img of playdrive.images) {
    addImage(img, playdriveTitle, 'poster');
  }
  for (const pdVid of playdrive.videos) {
    addVideo(pdVid.url, {
      title: playdriveTitle,
      posterUrl: playdrivePoster,
      qualityLabel: pdVid.qualityLabel,
      sourceKind: 'script-stream',
      forceFormat: pdVid.forceFormat,
    });
  }

  // Extract Streamtape dynamic token links (#norobotlink / #ideoolink / #robotlink)
  for (const stUrl of extractStreamtapeMedia(html, $)) {
    addVideo(stUrl, {
      title: pageTitle,
      posterUrl: ogImage,
      mimeType: 'video/mp4',
      sourceKind: 'script-stream',
      forceFormat: 'mp4',
    });
  }

  // Extract poster / thumbnail images from unpacked player configs (e.g. image:"https://.../poster.jpg")
  const scriptPosterRegex =
    /["']?(?:image|poster|thumb|thumbnail)["']?\s*:\s*["'](https?:\/\/[^"']+\.(?:jpg|jpeg|png|webp)(?:\?[^"']*)?)["']/gi;
  let posterMatch: RegExpExecArray | null;
  while ((posterMatch = scriptPosterRegex.exec(combinedScriptCorpus)) !== null) {
    addImage(posterMatch[1], `${pageTitle} Thumbnail`, 'poster');
  }

  // 6. Anchor links pointing directly to video files
  $('a[href]').each((_idx, el) => {
    const href = $(el).attr('href');
    if (href && inferVideoFormat(href)) {
      const linkText = $(el).text().trim() || pageTitle;
      addVideo(href, {
        title: linkText,
        posterUrl: ogImage,
        sourceKind: 'html-video',
      });
    }
  });

  // 7. Collect non-ad <iframe> & data-embed / mirror player candidates
  $('iframe').each((_idx, el) => {
    const rawSrc =
      $(el).attr('src') ||
      $(el).attr('data-src') ||
      $(el).attr('data-lazy-src') ||
      $(el).attr('data-litespeed-src') ||
      $(el).attr('data-iframe');
    const resolved = resolveHttpUrl(rawSrc, pageUrl);
    if (!resolved) return;
    if (isBlockedAdUrl(resolved)) {
      blockedAdsCount += 1;
      return;
    }
    if (!seenEmbeds.has(resolved)) {
      seenEmbeds.add(resolved);
      embedCandidates.push(resolved);
    }
  });

  $('[data-embed], [data-player], [data-video], [data-stream], [data-link], [data-url]').each(
    (_idx, el) => {
      const $el = $(el);
      const raw =
        $el.attr('data-stream') ||
        $el.attr('data-video') ||
        $el.attr('data-embed') ||
        $el.attr('data-player') ||
        $el.attr('data-link') ||
        $el.attr('data-url');
      if (!raw) return;
      if (inferVideoFormat(raw)) {
        addVideo(raw, {
          title: $el.text().trim() || pageTitle,
          posterUrl: ogImage,
          sourceKind: 'html-video',
        });
        return;
      }
      const resolved = resolveHttpUrl(raw, pageUrl);
      if (
        resolved &&
        !isBlockedAdUrl(resolved) &&
        !/\.(?:css|js|png|jpg|jpeg|webp|gif|svg|ico)(?:\?|$)/i.test(resolved) &&
        !seenEmbeds.has(resolved)
      ) {
        seenEmbeds.add(resolved);
        embedCandidates.push(resolved);
      }
    },
  );

  // 8. Extract related images from <picture> and <img> tags
  $('picture source[srcset]').each((_idx, el) => {
    const srcset = $(el).attr('srcset');
    if (srcset) {
      const best = pickBestSrcsetUrl(srcset, pageUrl);
      if (best) addImage(best, pageTitle, 'gallery');
    }
  });

  $('img').each((_idx, el) => {
    const $img = $(el);
    const width = Number($img.attr('width'));
    const height = Number($img.attr('height'));
    const alt = $img.attr('alt') || $img.attr('title') || '';
    const srcset = $img.attr('srcset') || $img.attr('data-srcset');
    const rawSrc =
      (srcset ? pickBestSrcsetUrl(srcset, pageUrl) : null) ||
      $img.attr('data-src') ||
      $img.attr('data-original') ||
      $img.attr('data-lazy-src') ||
      $img.attr('src');

    if (rawSrc) {
      addImage(rawSrc, alt, 'gallery', width, height);
    }
  });

  const seasons: SeriesSeasonLink[] = [];
  const seenSeasons = new Set<string>();
  $('a.chip[href*="/s-"]').each((_idx, el) => {
    const href = resolveHttpUrl($(el).attr('href'), pageUrl);
    const label = $(el).text().trim();
    if (!href || !label || seenSeasons.has(href)) return;
    seenSeasons.add(href);
    seasons.push({
      label,
      url: href,
      active: $(el).hasClass('is-on'),
    });
  });

  const episodes: SeriesEpisodeLink[] = [];
  const seenEpisodes = new Set<string>();
  $('a.ep[href*="/ep-"]').each((idx, el) => {
    const $ep = $(el);
    const href = resolveHttpUrl($ep.attr('href'), pageUrl);
    if (!href || seenEpisodes.has(href)) return;
    seenEpisodes.add(href);
    const numText =
      $ep.find('.ep-num, .ep-no, .ep-n').first().text().trim() ||
      String(idx + 1).padStart(2, '0');
    const $h3 = $ep.find('h3, h4').first().clone();
    $h3.find('.ep-num, .ep-no, .ep-n').remove();
    const titleText =
      $h3.text().trim() ||
      $ep.find('.ep-title, .ep-name, strong').first().text().trim() ||
      $ep
        .text()
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
    const durText = $ep.find('.rt, .ep-dur, .ep-time, .ep-runtime').first().text().trim() || undefined;
    episodes.push({
      number: numText,
      title: titleText,
      duration: durText,
      url: href,
      active: $ep.hasClass('is-on'),
    });
  });

  return {
    pageTitle,
    siteName,
    description,
    videos,
    images: images.slice(0, 80),
    embedCandidates: embedCandidates.slice(0, 6),
    seasons,
    episodes: episodes.slice(0, 100),
    blockedAdsCount,
  };
}

/**
 * Probes candidate extracted video streams in parallel so live 200/206 streams
 * are surfaced first and broken 502/404 mirror URLs don't block playback.
 */
async function prioritizeLiveVideos(
  videos: ExtractedVideo[],
  pageOrigin: string,
): Promise<ExtractedVideo[]> {
  if (videos.length <= 1) return videos;

  const candidates = videos.slice(0, 8);
  const rest = videos.slice(8);

  const checks = await Promise.all(
    candidates.map(async (vid, index) => {
      const isHlsCandidate = vid.format === 'hls' || /\.m3u8(\?|#|$)/i.test(vid.url);
      try {
        const probeHeaders: Record<string, string> = {
          Referer: `${pageOrigin}/`,
          Origin: pageOrigin,
        };
        if (!isHlsCandidate) {
          probeHeaders.Range = 'bytes=0-127';
        }
        const { response } = await fetchPublicWithSafeRedirects(
          vid.url,
          probeHeaders,
          PROBE_TIMEOUT_MS,
        );
        const status = response.status;
        const ctype = (response.headers.get('content-type') || '').toLowerCase();
        await response.body?.cancel();

        const isErrorHtml = status === 200 && ctype.includes('text/html');
        const ok = status >= 200 && status < 400 && !isErrorHtml;
        const hardDead = status === 404 || status === 410 || status >= 500 || isErrorHtml;

        let score = ok ? 100 : hardDead ? -50 : 10;
        if (vid.host === new URL(pageOrigin).hostname) score += 25;
        if (isHlsCandidate) score += 15;
        else if (vid.format === 'mp4' || /\.mp4(\?|$)/i.test(vid.url)) score += 12;
        if (/\.txt(\?|$)/i.test(vid.url)) score -= 5;
        score -= index * 0.01;

        return { vid, ok, hardDead, score };
      } catch {
        return { vid, ok: false, hardDead: false, score: -index * 0.01 };
      }
    }),
  );

  const live = checks.filter((c) => c.ok);
  if (live.length > 0) {
    const unknown = checks.filter((c) => !c.ok && !c.hardDead);
    live.sort((a, b) => b.score - a.score);
    return live
      .map((c) => c.vid)
      .concat(unknown.map((c) => c.vid))
      .concat(rest);
  }

  return videos;
}

function rewriteM3u8Playlist(
  manifest: string,
  playlistUrl: string,
  refererOrigin?: string,
): string {
  const lines = manifest.split(/\r?\n/);
  let nextUriIsVariantPlaylist = false;

  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith('#')) {
        if (trimmed.startsWith('#EXT-X-STREAM-INF')) {
          nextUriIsVariantPlaylist = true;
        }
        const isMediaPlaylistTag =
          trimmed.startsWith('#EXT-X-MEDIA') || trimmed.startsWith('#EXT-X-I-FRAME-STREAM-INF');
        const isInitSegmentTag = trimmed.startsWith('#EXT-X-MAP');
        return line.replace(/URI="([^"]+)"/gi, (_full, uri: string) => {
          const resolved = resolveHttpUrl(uri, playlistUrl);
          if (!resolved) return `URI="${uri}"`;
          return `URI="${buildProxyUrl(resolved, refererOrigin, {
            isHls: isMediaPlaylistTag,
            isSegment: isInitSegmentTag,
          })}"`;
        });
      }

      const resolved = resolveHttpUrl(trimmed, playlistUrl);
      const isVariant = nextUriIsVariantPlaylist;
      nextUriIsVariantPlaylist = false;

      if (!resolved || isBlockedAdUrl(resolved, true)) {
        return line;
      }

      const isPlaylistTarget =
        isVariant || /\.m3u8(\?|#|$)/i.test(resolved) || /\.txt(\?|#|$)/i.test(resolved);
      return buildProxyUrl(resolved, refererOrigin, {
        isHls: isPlaylistTarget,
        isSegment: !isPlaylistTarget,
      });
    })
    .join('\n');
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // Allow cross-origin requests strictly on lightweight JSON APIs for hybrid mobile builds
  const jsonApiRoutes = new Set([
    '/api/health',
    '/api/catalog',
    '/api/inspect',
    '/api/rust-live',
    '/api/app-update',
  ]);
  app.use((req, res, next) => {
    if (jsonApiRoutes.has(req.path)) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  const GITHUB_UPDATE_REPO = (process.env.GITHUB_REPO || 'zecarxus/StreamVault-App').trim();
  const UPDATE_CACHE_TTL_MS = 10 * 60 * 1000;
  let appUpdateCache: { expiresAt: number; payload: Record<string, unknown> } | null = null;

  app.get('/api/app-update', async (_req, res) => {
    const now = Date.now();
    if (appUpdateCache && appUpdateCache.expiresAt > now) {
      res.json(appUpdateCache.payload);
      return;
    }

    try {
      const safeRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(GITHUB_UPDATE_REPO)
        ? GITHUB_UPDATE_REPO
        : 'zecarxus/StreamVault-App';
      const { response } = await fetchPublicWithSafeRedirects(
        `https://api.github.com/repos/${safeRepo}/releases/latest`,
        {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'StreamVault-UpdateChecker',
        },
      );
      if (!response.ok) {
        const empty = { available: false };
        appUpdateCache = { expiresAt: now + 2 * 60 * 1000, payload: empty };
        res.json(empty);
        return;
      }
      const raw = await readTextUpTo(response, 512 * 1024);
      const data = JSON.parse(raw) as {
        tag_name?: string;
        name?: string;
        body?: string;
        html_url?: string;
        published_at?: string;
        draft?: boolean;
        prerelease?: boolean;
        assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
      };
      if (!data.tag_name || data.draft) {
        const empty = { available: false };
        appUpdateCache = { expiresAt: now + 2 * 60 * 1000, payload: empty };
        res.json(empty);
        return;
      }
      const apkAsset = (data.assets || []).find((a) =>
        (a.name || '').toLowerCase().endsWith('.apk'),
      );
      const payload = {
        available: true,
        tagName: data.tag_name,
        version: data.tag_name.replace(/^v/i, '').split('-')[0],
        title: data.name || `StreamVault ${data.tag_name}`,
        releaseNotes: typeof data.body === 'string' ? data.body.slice(0, 4000) : '',
        downloadUrl: apkAsset?.browser_download_url || data.html_url || '',
        releasePageUrl: data.html_url || '',
        assetName: apkAsset?.name,
        assetSizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : undefined,
        publishedAt: data.published_at,
      };
      appUpdateCache = { expiresAt: now + UPDATE_CACHE_TTL_MS, payload };
      res.json(payload);
    } catch {
      res.json({ available: false });
    }
  });

  const parseCardElement = (
    $: cheerio.CheerioAPI,
    $card: cheerio.Cheerio<any>,
    finalUrl: string,
    sourceCfg: (typeof CATALOG_SOURCES)['horizon'] | (typeof CATALOG_SOURCES)['sodium'],
    idPrefix: string,
    idx: number,
  ): CatalogItem | null => {
    const currentYear = new Date().getFullYear();
    const $link = $card.find('a.poster-link').first();
    const href = $link.attr('href');
    const pageUrl = resolveHttpUrl(href, finalUrl);
    if (!pageUrl) return null;

    const title =
      $card.find('.poster-name').first().text().trim() ||
      $link.attr('aria-label')?.trim() ||
      $card.find('img').attr('alt')?.trim() ||
      'Untitled';
    const subtitle = $card.find('.poster-sub').first().text().trim() || '';
    const rawYearMatch = subtitle.match(/\b(19|20)\d{2}\b/) || title.match(/\b(19|20)\d{2}\b/);
    const parsedYear = rawYearMatch ? Number.parseInt(rawYearMatch[0], 10) : NaN;
    const year =
      Number.isInteger(parsedYear) && parsedYear >= 1900 && parsedYear <= currentYear + 1
        ? String(parsedYear)
        : undefined;
    const ageRating = $card.find('.badge-age').first().text().trim() || undefined;
    const seasonBadge = $card.find('.badge-season').first().text().trim() || undefined;
    const hasImax = $card.find('.badge-imax').length > 0 || $card.attr('data-imax') === '1';
    const rawQuality = ($card.attr('data-quality') || '').trim();
    const qualityBadge = hasImax
      ? 'IMAX'
      : rawQuality.toLowerCase() === 'hdcam'
        ? 'HDCam'
        : undefined;
    const languages = $card
      .find('.badge-lang')
      .map((_i, langEl) => $(langEl).text().trim())
      .get()
      .filter(Boolean)
      .slice(0, 6);

    const $img = $card.find('img').first();
    const rawPoster =
      $img.attr('src') ||
      $img.attr('data-src') ||
      ($img.attr('srcset') ? pickBestSrcsetUrl($img.attr('srcset') || '', finalUrl) : null) ||
      undefined;

    return {
      id: `${sourceCfg.id}_${idPrefix}_${idx}`,
      title,
      subtitle,
      year,
      ageRating,
      qualityBadge,
      seasonBadge,
      languages,
      kind: pageUrl.includes('/series/') ? 'series' : 'movie',
      posterUrl: resolveHttpUrl(rawPoster || undefined, finalUrl) || undefined,
      pageUrl,
      source: sourceCfg.id,
    };
  };

  const parseCatalogHtml = (
    html: string,
    finalUrl: string,
    sourceCfg: (typeof CATALOG_SOURCES)['horizon'] | (typeof CATALOG_SOURCES)['sodium'],
    currentPageNum: number,
  ) => {
    const $ = cheerio.load(html);
    const spotlight: CatalogItem[] = [];
    const seenSpotlight = new Set<string>();

    $('#customSlider article.poster-card').each((idx, el) => {
      const parsed = parseCardElement($, $(el), finalUrl, sourceCfg, 'spot', idx + 1);
      if (parsed && !seenSpotlight.has(parsed.pageUrl)) {
        seenSpotlight.add(parsed.pageUrl);
        spotlight.push(parsed);
      }
    });

    const items: CatalogItem[] = [];
    const seenUrls = new Set<string>();
    const mainCards =
      $('#row-all article.poster-card').length > 0
        ? $('#row-all article.poster-card')
        : $('article.poster-card').filter((_i, el) => $(el).closest('#customSlider').length === 0);

    mainCards.each((_idx, el) => {
      const parsed = parseCardElement($, $(el), finalUrl, sourceCfg, 'item', items.length + 1);
      if (parsed && !seenUrls.has(parsed.pageUrl)) {
        seenUrls.add(parsed.pageUrl);
        items.push(parsed);
      }
    });

    const countLabel =
      $('#row-all .row-count, .row-count').first().text().trim().replace(/\s+/g, ' ') || undefined;

    let totalPages = currentPageNum;
    $('a[href*="page="], .pager-num, .pagination a').each((_i, el) => {
      const href = $(el).attr('href') || '';
      const hrefMatch = href.match(/[?&]page=(\d+)/);
      const num = hrefMatch ? Number(hrefMatch[1]) : Number($(el).text().trim());
      if (Number.isInteger(num) && num > totalPages && num <= 200) {
        totalPages = num;
      }
    });

    return { items, spotlight, totalPages, countLabel };
  };

  const latestPoolCache = new Map<
    string,
    { expiresAt: number; items: CatalogItem[]; totalPages: number }
  >();
  const LATEST_POOL_TTL_MS = 2 * 60 * 1000;
  const LATEST_PAGE_SIZE = 30;
  const LATEST_PREFETCH_PAGES = 6;

  const ALLOWED_TAGS = new Set([
    'netflix',
    'prime-video',
    'jiohotstar',
    'zee5',
    'sonyliv',
    'apple-tv',
    'aha',
    'sun-nxt',
    'south',
  ]);
  const ALLOWED_LANGS = new Set(['en', 'hi', 'ta', 'te', 'ml', 'kn', 'ko', 'ja', 'mr', 'bn']);
  const ALLOWED_GENRES = new Set([
    'drama',
    'action',
    'thriller',
    'crime',
    'comedy',
    'adventure',
    'romance',
    'mystery',
    'science-fiction',
    'fantasy',
    'action-adventure',
    'horror',
    'sci-fi-fantasy',
    'family',
    'animation',
  ]);

  const RUST_DEFAULT_COMP_IDS = [
    7, 11, 17, 25, 35, 572, 104, 113, 649,
    573, 7685, 472, 7016, 6316, 5930, 5096, 595, 102, 389, 623, 6164,
  ];
  const RUST_DEFAULT_COMP_SET = new Set(RUST_DEFAULT_COMP_IDS.map((id) => String(id)));
  const RUST_STANDINGS_IDS = [
    7, 11, 17, 25, 35, 572, 104, 113, 649,
    102, 389, 573, 7685, 623, 6172,
    73, 57, 78, 61, 98, 141, 1,
  ];
  const RUST_ALL_COMP_IDS = [
    // Major + default ON (9)
    7, 11, 17, 25, 35, 572, 104, 113, 649,
    // Continental & international (12)
    102, 389, 573, 7685, 472, 7016, 6316, 5930, 5096, 595, 623, 570,
    // Domestic cups & regional leagues (15)
    6164, 6172, 8, 9, 1, 13, 20, 28, 37, 73, 57, 78, 61, 98, 141,
  ];
  const RUST_ALLOWED_COMP_SET = new Set(RUST_ALL_COMP_IDS.map((id) => String(id)));
  const RUST_COMPETITION_IDS = RUST_ALL_COMP_IDS.join(',');
  const RUST_LEAGUE_NAMES: Record<string, string> = {
    '7': 'Premier League',
    '11': 'LaLiga',
    '17': 'Serie A',
    '25': 'Bundesliga',
    '35': 'Ligue 1',
    '572': 'UEFA Champions League',
    '104': 'MLS',
    '113': 'Brasileirão Série A',
    '649': 'Saudi Pro League',
    '102': 'CONMEBOL Libertadores',
    '389': 'CONMEBOL Sudamericana',
    '573': 'UEFA Europa League',
    '7685': 'UEFA Conference League',
    '472': 'UEFA Super Cup',
    '7016': 'UEFA Nations League',
    '6316': 'UEFA Euro',
    '5930': 'FIFA World Cup',
    '5096': 'FIFA Club World Cup',
    '595': 'Copa América',
    '623': 'AFC Champions League Elite',
    '6164': 'Saudi Super Cup',
    '6172': 'Indian Super League',
    '8': 'FA Cup',
    '9': 'EFL Cup',
    '1': 'EFL Championship',
    '13': 'Copa del Rey',
    '20': 'Coppa Italia',
    '28': 'DFB-Pokal',
    '37': 'Coupe de France',
    '73': 'Liga Portugal',
    '57': 'Eredivisie',
    '78': 'Süper Lig',
    '61': 'Scottish Premiership',
    '98': 'Jupiler Pro League',
    '141': 'Liga MX',
    '570': 'International Friendlies',
  };

  const isAllowedRustCompName = (name: string): boolean => {
    const n = name.toLowerCase();
    if (/(women|femenin|frauen|u\d\d|reserve|next pro|\b2\b|\bb\b|\bc\b|rfef|trophy|sub-\d\d|youth)/i.test(n)) {
      return false;
    }
    return (
      n === 'premier league' ||
      n === 'laliga' ||
      n === 'la liga' ||
      n === 'serie a' ||
      n === 'bundesliga' ||
      n === 'ligue 1' ||
      n.includes('champions league') ||
      n.includes('europa league') ||
      n.includes('conference league') ||
      n.includes('super cup') ||
      n.includes('nations league') ||
      n.includes('world cup') ||
      n === 'euro' ||
      n.includes('uefa euro') ||
      n.includes('copa am') ||
      n === 'mls' ||
      n.includes('major league soccer') ||
      n.includes('brasileir') ||
      n.includes('conmebol') ||
      n.includes('libertadores') ||
      n.includes('sudamericana') ||
      n.includes('saudi') ||
      n.includes('indian super league') ||
      n === 'fa cup' ||
      n === 'efl cup' ||
      n === 'carabao cup' ||
      n === 'championship' ||
      n.includes('efl championship') ||
      n.includes('copa del rey') ||
      n.includes('coppa italia') ||
      n.includes('dfb-pokal') ||
      n.includes('dfb pokal') ||
      n.includes('coupe de france') ||
      n.includes('liga portugal') ||
      n.includes('primeira liga') ||
      n.includes('eredivisie') ||
      n.includes('süper lig') ||
      n.includes('super lig') ||
      n.includes('scottish premiership') ||
      n.includes('jupiler') ||
      n.includes('liga mx') ||
      n.includes('friendly international') ||
      n.includes('international friendlies')
    );
  };

  interface SportsStreamOptionPayload {
    id: string;
    title: string;
    label: string;
    url: string;
    backupUrl?: string;
    kind: 'embed-player' | 'direct-stream';
  }

  interface RustCachePayload {
    expiresAt: number;
    matches: Array<{
      id: string;
      homeTeam: string;
      awayTeam: string;
      homeLogo?: string;
      awayLogo?: string;
      homeScore?: number;
      awayScore?: number;
      competition: string;
      competitionId?: string;
      competitionLogo?: string;
      sport: string;
      status: 'live' | 'upcoming' | 'finished';
      statusText: string;
      startTime: string;
      label?: string;
      watchUrl?: string;
      isFeatured: boolean;
      liveStreams?: SportsStreamOptionPayload[];
    }>;
    articles: Array<{
      id: string;
      title: string;
      summary: string;
      publishedAt: string;
      thumbnailUrl?: string;
      url: string;
      category?: string;
    }>;
    standings: Array<{
      id: string;
      name: string;
      logo?: string;
      rows: Array<{
        position: number;
        team: string;
        teamLogo?: string;
        played: number;
        won: number;
        drawn: number;
        lost: number;
        points: number;
        goalDiff?: number;
      }>;
    }>;
  }

  let rustCache: RustCachePayload | null = null;
  const RUST_CACHE_TTL_MS = 60 * 1000;

  interface RustLiveCachePayload {
    expiresAt: number;
    updated: string | null;
    streams: SportsStreamOptionPayload[];
  }

  let rustLiveCache: RustLiveCachePayload | null = null;
  const RUST_LIVE_CACHE_TTL_MS = 30 * 1000;
  const RUST_LIVE_JSON_MIRRORS = [
    'https://cdn.jsdelivr.net/gh/lordatomic/hellosports-live-data@main-df/streams.json',
    'https://raw.githubusercontent.com/lordatomic/hellosports-live-data/main-df/streams.json',
    'https://lordatomic.github.io/hellosports-live-data/streams.json',
  ];
  const RUST_SITE_MATCHES_MIRRORS = [
    'https://cdn.jsdelivr.net/gh/lordatomic/hellosports-live-data@main-df/site-matches.json',
    'https://raw.githubusercontent.com/lordatomic/hellosports-live-data/main-df/site-matches.json',
    'https://lordatomic.github.io/hellosports-live-data/site-matches.json',
  ];
  const RUST_LIVE_BASE_URL = 'https://lordatomic.github.io/hellosports-live-data/';
  const TEAM_STOP_WORDS = new Set([
    'fc',
    'sc',
    'cf',
    'ac',
    'as',
    'cd',
    'fk',
    'rb',
    'ud',
    'rc',
    'afc',
    'club',
    'united',
    'city',
    'real',
    'inter',
    'sporting',
    'athletic',
    'atletico',
    'deportivo',
    'town',
    'rovers',
    'women',
    'u21',
    'u23',
    'the',
    'and',
    'los',
    'las',
    'san',
    'al',
  ]);

  const normalizeTeamText = (value: string): string =>
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const extractDistinctTeamTokens = (teamName: string): string[] => {
    const normalized = normalizeTeamText(teamName);
    if (!normalized) return [];
    const tokens = normalized.split(' ').filter((tok) => tok.length >= 3 && !TEAM_STOP_WORDS.has(tok));
    return tokens.length > 0 ? tokens : normalized.split(' ').filter((tok) => tok.length >= 2);
  };

  const doTeamsMatch = (a: string, b: string): boolean => {
    const normA = normalizeTeamText(a);
    const normB = normalizeTeamText(b);
    if (!normA || !normB) return false;
    if (normA === normB) return true;
    const tokensA = extractDistinctTeamTokens(a);
    const tokensB = extractDistinctTeamTokens(b);
    if (!tokensA.length || !tokensB.length) return false;
    // Drop tokens that are solely a city word shared across different clubs when another club-specific token exists
    const stripGenericCity = (tokens: string[]) => {
      const generic = new Set(['riyadh', 'jeddah', 'madrid', 'london', 'milan', 'manchester', 'barcelona', 'rome', 'paris', 'lisbon', 'berlin', 'munich', 'seville']);
      const specific = tokens.filter((t) => !generic.has(t));
      return specific.length > 0 ? specific : tokens;
    };
    const coreA = stripGenericCity(tokensA);
    const coreB = stripGenericCity(tokensB);
    return coreA.some((tok) => coreB.includes(tok));
  };

  const doesStreamMatchTeams = (
    streamTitle: string,
    homeTeam: string,
    awayTeam: string,
  ): boolean => {
    const normTitle = normalizeTeamText(streamTitle);
    if (!normTitle) return false;
    const normHome = normalizeTeamText(homeTeam);
    const normAway = normalizeTeamText(awayTeam);

    if (normHome && normAway && normTitle.includes(normHome) && normTitle.includes(normAway)) {
      return true;
    }

    // If title has an explicit "vs" separator, match each side separately so shared tokens can't satisfy both teams.
    const vsParts = normTitle.split(/\s+(?:vs|v)\s+/);
    if (vsParts.length === 2) {
      const [left, right] = vsParts;
      return (
        (doTeamsMatch(left, homeTeam) && doTeamsMatch(right, awayTeam)) ||
        (doTeamsMatch(left, awayTeam) && doTeamsMatch(right, homeTeam))
      );
    }

    const homeTokens = extractDistinctTeamTokens(homeTeam);
    const awayTokens = extractDistinctTeamTokens(awayTeam);
    if (!homeTokens.length || !awayTokens.length) return false;

    const matchedHome = homeTokens.filter((tok) => normTitle.includes(tok));
    const matchedAway = awayTokens.filter((tok) => normTitle.includes(tok));
    if (!matchedHome.length || !matchedAway.length) return false;

    // Require at least one distinct matching token pair (prevents a single word like "riyadh" from matching both sides)
    return matchedHome.some((h) => matchedAway.some((a) => h !== a));
  };

  const fetchRustLiveStreams = async (force = false): Promise<RustLiveCachePayload> => {
    const now = Date.now();
    if (!force && rustLiveCache && rustLiveCache.expiresAt > now) {
      return rustLiveCache;
    }

    let updated: string | null = null;
    const streams: SportsStreamOptionPayload[] = [];

    for (const mirrorUrl of RUST_LIVE_JSON_MIRRORS) {
      try {
        const { response } = await fetchPublicWithSafeRedirects(mirrorUrl, {
          Accept: 'application/json,text/plain,*/*',
          Referer: `${CATALOG_SOURCES.rust.baseUrl}/`,
        });
        const raw = await readTextUpTo(response, 1024 * 1024);
        const trimmed = raw.trimStart();
        if (!trimmed || trimmed.startsWith('<')) continue;
        const parsed = JSON.parse(raw) as {
          updated?: unknown;
          streams?: Record<string, { t?: unknown; l?: unknown; h1?: unknown; h2?: unknown }>;
        };
        if (!parsed || typeof parsed !== 'object') continue;

        updated = typeof parsed.updated === 'string' ? parsed.updated : null;
        const rawStreams = parsed.streams && typeof parsed.streams === 'object' ? parsed.streams : {};
        for (const [key, entry] of Object.entries(rawStreams)) {
          if (!entry || typeof entry !== 'object') continue;
          const rawH1 = typeof entry.h1 === 'string' ? entry.h1.trim() : '';
          const rawH2 = typeof entry.h2 === 'string' ? entry.h2.trim() : '';
          const url = rawH1 ? resolveHttpUrl(rawH1, RUST_LIVE_BASE_URL) : undefined;
          const backupUrl = rawH2 ? resolveHttpUrl(rawH2, RUST_LIVE_BASE_URL) : undefined;
          if (!url && !backupUrl) continue;

          const primaryUrl = (url || backupUrl)!;
          const secondaryUrl = url && backupUrl && backupUrl !== primaryUrl ? backupUrl : undefined;
          const title = typeof entry.t === 'string' && entry.t.trim() ? entry.t.trim() : key;
          const label =
            typeof entry.l === 'string' && entry.l.trim() ? entry.l.trim() : 'Live Feed';
          const isDirect = /\.(m3u8|mp4|webm|mpd)(\?|$)/i.test(primaryUrl);

          streams.push({
            id: key,
            title,
            label,
            url: primaryUrl,
            backupUrl: secondaryUrl,
            kind: isDirect ? 'direct-stream' : 'embed-player',
          });
        }
        break;
      } catch {
        // Try next mirror
      }
    }

    rustLiveCache = {
      expiresAt: now + RUST_LIVE_CACHE_TTL_MS,
      updated,
      streams,
    };
    return rustLiveCache;
  };

  const build365CompetitorLogo = (id?: string | number, ver?: string | number): string | undefined => {
    if (!id) return undefined;
    return `https://imagecache.365scores.com/image/upload/f_png,w_80,h_80,c_limit,q_auto:eco,dpr_2/v${ver || 1}/Competitors/${id}`;
  };

  const build365CompetitionLogo = (id?: string | number, ver?: string | number): string | undefined => {
    if (!id) return undefined;
    return `https://imagecache.365scores.com/image/upload/f_png,w_40,h_40,c_limit,q_auto:eco,dpr_2/v${ver || 1}/Competitions/${id}`;
  };

  const format365Date = (date: Date): string =>
    `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;

  const fetchRustData = async (): Promise<RustCachePayload> => {
    const now = Date.now();
    if (rustCache && rustCache.expiresAt > now) {
      return rustCache;
    }

    const baseUrl = CATALOG_SOURCES.rust.baseUrl;
    const today = new Date();
    const fourteenDaysAhead = new Date(today.getTime() + 14 * 24 * 60 * 60 * 1000);

    const scoresUrl =
      `https://webws.365scores.com/web/games/allscores/?appTypeId=5&langId=1&sports=1` +
      `&startDate=${encodeURIComponent(format365Date(today))}` +
      `&endDate=${encodeURIComponent(format365Date(fourteenDaysAhead))}` +
      `&competitions=${RUST_COMPETITION_IDS}`;

    const standingsLeagueIds = RUST_STANDINGS_IDS;

    const fetchSiteMatchesJson = async (): Promise<Array<Record<string, unknown>>> => {
      for (const mirrorUrl of RUST_SITE_MATCHES_MIRRORS) {
        try {
          const { response } = await fetchPublicWithSafeRedirects(mirrorUrl, {
            Accept: 'application/json,text/plain,*/*',
            Referer: `${baseUrl}/`,
          });
          const raw = await readTextUpTo(response, 512 * 1024);
          const trimmed = raw.trimStart();
          if (!trimmed || trimmed.startsWith('<')) continue;
          const parsed = JSON.parse(raw) as { cards?: unknown };
          if (Array.isArray(parsed?.cards)) {
            return parsed.cards.filter(
              (c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object',
            );
          }
        } catch {
          // Try next mirror
        }
      }
      return [];
    };

    const [liveData, featuredJsonCards, homeRes, scoresRes, ...standingsResults] =
      await Promise.allSettled([
        fetchRustLiveStreams(),
        fetchSiteMatchesJson(),
        fetchPublicWithSafeRedirects(`${baseUrl}/`, {
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          Referer: `${baseUrl}/`,
        }).then((r) => readTextUpTo(r.response, MAX_HTML_BYTES)),
        fetchPublicWithSafeRedirects(scoresUrl, {
          Accept: 'application/json',
          Referer: `${baseUrl}/`,
        }).then((r) => readTextUpTo(r.response, 4 * 1024 * 1024)),
        ...standingsLeagueIds.map((leagueId) =>
          fetchPublicWithSafeRedirects(
            `https://webws.365scores.com/web/standings/?appTypeId=5&langId=1&timezoneName=UTC&competitions=${leagueId}`,
            {
              Accept: 'application/json',
              Referer: `${baseUrl}/`,
            },
          ).then((r) => readTextUpTo(r.response, 1024 * 1024)),
        ),
      ]);

    const activeLiveStreams = liveData.status === 'fulfilled' ? liveData.value.streams : [];
    const matches: RustCachePayload['matches'] = [];
    const watchByGameId = new Map<string, string>();
    const featuredIds = new Set<string>();

    const samePairMatches = (aHome: string, aAway: string, bHome: string, bAway: string): boolean =>
      (doTeamsMatch(aHome, bHome) && doTeamsMatch(aAway, bAway)) ||
      (doTeamsMatch(aHome, bAway) && doTeamsMatch(aAway, bHome));

    const addFeaturedCard = (card: {
      rawId: string;
      homeTeam: string;
      awayTeam: string;
      homeLogo?: string;
      awayLogo?: string;
      compId: string;
      compVer?: string;
      competition: string;
      watchUrl?: string;
      startTime: string;
      sport?: string;
      label?: string;
    }) => {
      if (!card.homeTeam || !card.awayTeam) return;
      if (
        !(card.compId && RUST_ALLOWED_COMP_SET.has(card.compId)) &&
        !(card.competition && isAllowedRustCompName(card.competition))
      ) {
        return;
      }
      if (featuredIds.has(card.rawId)) return;

      const startMs = Date.parse(card.startTime);
      let status: 'live' | 'upcoming' | 'finished' = 'upcoming';
      let statusText = 'Scheduled';
      if (Number.isFinite(startMs)) {
        const diffMin = (now - startMs) / 60000;
        if (diffMin >= 0 && diffMin <= 130) {
          status = 'live';
          statusText = 'Live Now';
        } else if (diffMin > 130) {
          status = 'finished';
          statusText = 'Replay / FT';
        } else {
          status = 'upcoming';
          statusText = 'Upcoming';
        }
      }

      if (card.watchUrl) watchByGameId.set(card.rawId, card.watchUrl);
      featuredIds.add(card.rawId);

      const isCricket = /icc|odi|t20|test|cricket|ipl/i.test(card.competition);
      matches.push({
        id: card.rawId,
        homeTeam: card.homeTeam,
        awayTeam: card.awayTeam,
        homeLogo: card.homeLogo,
        awayLogo: card.awayLogo,
        competition: card.competition || RUST_LEAGUE_NAMES[card.compId] || 'Football',
        competitionId: card.compId || undefined,
        competitionLogo: build365CompetitionLogo(card.compId, card.compVer),
        sport: isCricket ? 'cricket' : (card.sport || 'football').trim().toLowerCase(),
        status,
        statusText,
        startTime: card.startTime,
        label: (card.label || 'Featured').trim(),
        watchUrl: card.watchUrl,
        isFeatured: true,
      });
    };

    // 1a. Parse live featured cards directly from site-matches.json (primary source)
    if (featuredJsonCards.status === 'fulfilled') {
      for (let idx = 0; idx < featuredJsonCards.value.length; idx++) {
        const rec = featuredJsonCards.value[idx];
        const rawId = String(rec.id || `hs_json_${idx + 1}`).trim();
        const homeTeam = typeof rec.home === 'string' ? rec.home.trim() : '';
        const awayTeam = typeof rec.away === 'string' ? rec.away.trim() : '';
        const compId = String(rec['comp-id'] || '').trim();
        const compVer = rec['comp-ver'] ? String(rec['comp-ver']) : undefined;
        const rawCompName = typeof rec['comp-name'] === 'string' ? rec['comp-name'].trim() : '';
        const competition =
          compId === '6164'
            ? RUST_LEAGUE_NAMES['6164']
            : rawCompName || (compId && RUST_LEAGUE_NAMES[compId]) || '';
        const homeLogo =
          resolveHttpUrl(typeof rec['home-logo'] === 'string' ? rec['home-logo'] : undefined, baseUrl) ||
          build365CompetitorLogo(
            typeof rec['home-id'] === 'string' || typeof rec['home-id'] === 'number'
              ? rec['home-id']
              : undefined,
            typeof rec['home-ver'] === 'string' || typeof rec['home-ver'] === 'number'
              ? rec['home-ver']
              : undefined,
          );
        const awayLogo =
          resolveHttpUrl(typeof rec['away-logo'] === 'string' ? rec['away-logo'] : undefined, baseUrl) ||
          build365CompetitorLogo(
            typeof rec['away-id'] === 'string' || typeof rec['away-id'] === 'number'
              ? rec['away-id']
              : undefined,
            typeof rec['away-ver'] === 'string' || typeof rec['away-ver'] === 'number'
              ? rec['away-ver']
              : undefined,
          );
        const watchUrl =
          resolveHttpUrl(typeof rec.url === 'string' ? rec.url : undefined, baseUrl) || undefined;
        const startTime = typeof rec.start === 'string' ? rec.start.trim() : '';

        addFeaturedCard({
          rawId,
          homeTeam,
          awayTeam,
          homeLogo,
          awayLogo,
          compId,
          compVer,
          competition,
          watchUrl,
          startTime,
          sport: typeof rec.sport === 'string' ? rec.sport : 'football',
          label: typeof rec.label === 'string' ? rec.label : 'Featured',
        });
      }
    }

    // 1b. Secondary fallback: parse inline #msw-custom-cards if any exist in HTML
    if (homeRes.status === 'fulfilled') {
      const $ = cheerio.load(homeRes.value);
      $('#msw-custom-cards .msw-card').each((idx, el) => {
        const $card = $(el);
        const rawId = ($card.attr('data-id') || `hs_${idx + 1}`).trim();
        const compId = String($card.attr('data-comp-id') || '').trim();
        const compVer = $card.attr('data-comp-ver');
        addFeaturedCard({
          rawId,
          homeTeam: ($card.attr('data-home') || '').trim(),
          awayTeam: ($card.attr('data-away') || '').trim(),
          homeLogo:
            resolveHttpUrl($card.attr('data-home-logo') || undefined, baseUrl) ||
            build365CompetitorLogo($card.attr('data-home-id'), $card.attr('data-home-ver')),
          awayLogo:
            resolveHttpUrl($card.attr('data-away-logo') || undefined, baseUrl) ||
            build365CompetitorLogo($card.attr('data-away-id'), $card.attr('data-away-ver')),
          compId,
          compVer,
          competition:
            ($card.attr('data-comp-name') || '').trim() ||
            (compId && RUST_LEAGUE_NAMES[compId]) ||
            '',
          watchUrl: resolveHttpUrl($card.attr('data-url') || undefined, baseUrl) || undefined,
          startTime: ($card.attr('data-start') || '').trim(),
          sport: ($card.attr('data-sport') || 'football').trim().toLowerCase(),
          label: ($card.attr('data-label') || 'Featured').trim(),
        });
      });
    }

    // 2. Merge live & upcoming football fixtures from 365scores (allscores + per-league fixtures)
    const seenGameIds = new Set<string>();
    const merge365Payload = (
      rawJson: string,
      maxUpcomingPerComp?: number,
    ) => {
      try {
        const parsed = JSON.parse(rawJson) as {
          games?: Array<Record<string, any>>;
          competitions?: Array<Record<string, any>>;
        };
        const compMap = new Map<string, { name: string; logo?: string }>();
        if (Array.isArray(parsed.competitions)) {
          for (const c of parsed.competitions) {
            const cid = String(c.id || '');
            if (!cid) continue;
            compMap.set(cid, {
              name:
                cid === '6164'
                  ? RUST_LEAGUE_NAMES['6164']
                  : String(c.name || RUST_LEAGUE_NAMES[cid] || 'Football'),
              logo: build365CompetitionLogo(cid, c.imageVersion),
            });
          }
        }

        const games = Array.isArray(parsed.games) ? parsed.games : [];
        const addedPerComp = new Map<string, number>();
        for (const g of games) {
          const gid = String(g.id || '');
          const home = g.homeCompetitor;
          const away = g.awayCompetitor;
          if (!gid || !home?.name || !away?.name) continue;

          const statusGroup = Number(g.statusGroup);
          const status: 'live' | 'upcoming' | 'finished' =
            statusGroup === 3 ? 'live' : statusGroup === 4 ? 'finished' : 'upcoming';
          if (status === 'finished' && !featuredIds.has(gid)) continue;

          const compId = String(g.competitionId || '');
          if (!RUST_ALLOWED_COMP_SET.has(compId)) continue;

          // Skip games already merged from the live allscores / featured feed
          if (seenGameIds.has(gid)) continue;

          if (maxUpcomingPerComp && status === 'upcoming') {
            const count = addedPerComp.get(compId) || 0;
            if (count >= maxUpcomingPerComp) continue;
            addedPerComp.set(compId, count + 1);
          }

          const statusText = String(
            g.shortStatusText ||
              g.statusText ||
              (status === 'live' ? 'LIVE' : status === 'finished' ? 'FT' : 'Scheduled'),
          );

          const homeScore =
            typeof home.score === 'number' && home.score >= 0 ? home.score : undefined;
          const awayScore =
            typeof away.score === 'number' && away.score >= 0 ? away.score : undefined;
          const compMeta = compMap.get(compId);
          const watchUrl = watchByGameId.get(gid);

          const existingIdx = featuredIds.has(gid)
            ? matches.findIndex((m) => m.id === gid)
            : matches.findIndex(
                (m) =>
                  m.isFeatured &&
                  samePairMatches(m.homeTeam, m.awayTeam, String(home.name), String(away.name)),
              );

          seenGameIds.add(gid);

          if (existingIdx >= 0) {
            matches[existingIdx] = {
              ...matches[existingIdx],
              homeScore,
              awayScore,
              status,
              statusText,
              startTime: String(g.startTime || matches[existingIdx].startTime || ''),
              competitionId: matches[existingIdx].competitionId || compId,
              homeLogo:
                matches[existingIdx].homeLogo ||
                build365CompetitorLogo(home.id, home.imageVersion),
              awayLogo:
                matches[existingIdx].awayLogo ||
                build365CompetitorLogo(away.id, away.imageVersion),
              competitionLogo: matches[existingIdx].competitionLogo || compMeta?.logo,
            };
            continue;
          }

          matches.push({
            id: gid,
            homeTeam: String(home.name),
            awayTeam: String(away.name),
            homeLogo: build365CompetitorLogo(home.id, home.imageVersion),
            awayLogo: build365CompetitorLogo(away.id, away.imageVersion),
            homeScore,
            awayScore,
            competition:
              compId === '6164'
                ? RUST_LEAGUE_NAMES['6164']
                : compMeta?.name || RUST_LEAGUE_NAMES[compId] || 'Football',
            competitionId: compId,
            competitionLogo: compMeta?.logo,
            sport: 'football',
            status,
            statusText,
            startTime: String(g.startTime || ''),
            watchUrl,
            isFeatured: false,
          });
        }
      } catch {
        // Ignore malformed scores payload
      }
    };

    if (scoresRes.status === 'fulfilled') {
      merge365Payload(scoresRes.value);
    }

    // Fetch per-league upcoming fixtures so toggling any league in Preferences
    // immediately surfaces its next matches in All Matches (allscores only covers ~2 days).
    for (let i = 0; i < RUST_ALL_COMP_IDS.length; i += 12) {
      const chunk = RUST_ALL_COMP_IDS.slice(i, i + 12);
      const chunkResults = await Promise.allSettled(
        chunk.map((leagueId) =>
          fetchPublicWithSafeRedirects(
            `https://webws.365scores.com/web/games/fixtures/?appTypeId=5&langId=1&competitions=${leagueId}`,
            {
              Accept: 'application/json',
              Referer: `${baseUrl}/`,
            },
          ).then((r) => readTextUpTo(r.response, 1024 * 1024)),
        ),
      );
      for (const fRes of chunkResults) {
        if (fRes.status === 'fulfilled') {
          merge365Payload(fRes.value, 12);
        }
      }
    }

    // Keep ONLY live or upcoming matches (exclude finished / ended fixtures)
    const activeMatches = matches.filter((m) => m.status === 'live' || m.status === 'upcoming');

    // Sort: live first, then featured upcoming, then default major leagues, then other upcoming chronologically
    const statusWeight = (m: RustCachePayload['matches'][number]) => {
      if (m.status === 'live') return 0;
      if (m.isFeatured) return 1;
      if (m.competitionId && RUST_DEFAULT_COMP_SET.has(m.competitionId)) return 2;
      return 3;
    };

    activeMatches.sort((a, b) => {
      const wa = statusWeight(a);
      const wb = statusWeight(b);
      if (wa !== wb) return wa - wb;
      const ta = Date.parse(a.startTime) || 0;
      const tb = Date.parse(b.startTime) || 0;
      return ta - tb;
    });

    // Sports Stories & Guides removed per user request
    const articles: RustCachePayload['articles'] = [];

    // 4. Parse full standings across all eligible competitions
    const standings: RustCachePayload['standings'] = [];
    for (const sResult of standingsResults) {
      if (sResult.status !== 'fulfilled') continue;
      try {
        const parsed = JSON.parse(sResult.value) as {
          standings?: Array<Record<string, any>>;
          competitions?: Array<Record<string, any>>;
        };
        const compMeta = new Map<string, { name: string; logo?: string }>();
        for (const c of parsed.competitions || []) {
          const cid = String(c.id || '');
          if (!cid) continue;
          compMeta.set(cid, {
            name: String(c.name || RUST_LEAGUE_NAMES[cid] || 'League'),
            logo: build365CompetitionLogo(cid, c.imageVersion),
          });
        }
        const st = Array.isArray(parsed.standings) ? parsed.standings[0] : undefined;
        if (!st) continue;
        const cid = String(st.competitionId || '');
        const rawRows = Array.isArray(st.rows) ? st.rows : [];
        if (rawRows.length === 0) continue;
        const rows = rawRows.map((row: Record<string, any>, rIdx: number) => ({
          position: Number(row.position || rIdx + 1),
          team: String(row.competitor?.name || 'Team'),
          teamLogo: build365CompetitorLogo(row.competitor?.id, row.competitor?.imageVersion),
          played: Number(row.gamePlayed || 0),
          won: Number(row.gamesWon || 0),
          drawn: Number(row.gamesEven || 0),
          lost: Number(row.gamesLost || 0),
          points: Number(row.points || 0),
          goalDiff:
            typeof row.for === 'number' && typeof row.against === 'number'
              ? row.for - row.against
              : undefined,
        }));
        const meta = compMeta.get(cid);
        standings.push({
          id: cid || `league_${standings.length + 1}`,
          name: meta?.name || String(st.displayName || 'League'),
          logo: meta?.logo,
          rows,
        });
      } catch {
        // Ignore standings parse errors
      }
    }

    // Keep standings in exact requested league order
    const leagueOrder = new Map(RUST_STANDINGS_IDS.map((id, idx) => [String(id), idx]));
    standings.sort((a, b) => (leagueOrder.get(a.id) ?? 99) - (leagueOrder.get(b.id) ?? 99));

    // 5. Attach matching live language/channel streams directly onto each active fixture
    if (activeLiveStreams.length > 0) {
      for (const match of activeMatches) {
        const matched = activeLiveStreams.filter((stream) =>
          doesStreamMatchTeams(stream.title, match.homeTeam, match.awayTeam),
        );
        if (matched.length > 0) {
          match.liveStreams = matched;
        }
      }
    }

    rustCache = {
      expiresAt: now + RUST_CACHE_TTL_MS,
      matches: activeMatches.slice(0, 600),
      articles,
      standings: standings.slice(0, RUST_STANDINGS_IDS.length),
    };
    return rustCache;
  };

  app.get('/api/rust-live', async (req, res) => {
    try {
      const force = req.query.refresh === '1' || req.query.refresh === 'true';
      const home = typeof req.query.home === 'string' ? req.query.home.trim().slice(0, 80) : '';
      const away = typeof req.query.away === 'string' ? req.query.away.trim().slice(0, 80) : '';
      const data = await fetchRustLiveStreams(force);
      const matched =
        home && away
          ? data.streams.filter((stream) => doesStreamMatchTeams(stream.title, home, away))
          : data.streams;

      res.json({
        updated: data.updated,
        checkedAt: new Date().toISOString(),
        streams: data.streams,
        matched,
      });
    } catch {
      res.status(502).json({ error: 'Could not refresh live feeds right now.' });
    }
  });

  app.get('/api/sports-players', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    if (rawQuery.length < 2) {
      res.json({ query: rawQuery, players: [] });
      return;
    }
    try {
      const searchUrl = `https://webws.365scores.com/web/search/?appTypeId=5&langId=1&query=${encodeURIComponent(rawQuery)}`;
      const { response } = await fetchPublicWithSafeRedirects(searchUrl, {
        Accept: 'application/json',
      });
      const text = await readTextUpTo(response, 512 * 1024);
      const parsed = JSON.parse(text) as {
        athletes?: Array<Record<string, any>>;
      };
      const athletes = Array.isArray(parsed.athletes) ? parsed.athletes : [];
      const players = athletes
        .filter((a) => Number(a.sportId) === 1 && typeof a.name === 'string' && a.name.trim())
        .sort((a, b) => Number(b.popularityRank || 0) - Number(a.popularityRank || 0))
        .slice(0, 15)
        .map((a) => {
          const id = String(a.id || '');
          const imgVer = Number(a.imageVersion || 0);
          const photo =
            id && imgVer > 0
              ? `https://imagecache.365scores.com/image/upload/f_png,w_64,h_64,c_limit,q_auto:eco,dpr_2,d_Athletes:default.png/v${imgVer}/Athletes/${encodeURIComponent(id)}`
              : undefined;
          const rawClub = typeof a.clubName === 'string' ? a.clubName.trim() : '';
          const clubId =
            typeof a.clubId === 'number' && a.clubId > 0 ? String(a.clubId) : undefined;
          return {
            id,
            name: String(a.name).trim(),
            clubName: rawClub || undefined,
            clubId,
            photo,
          };
        });
      res.json({ query: rawQuery, players });
    } catch {
      res.status(502).json({ error: 'Could not search players right now.' });
    }
  });

  app.get('/api/catalog', async (req, res) => {
    try {
      const rawSource = typeof req.query.source === 'string' ? req.query.source.toLowerCase() : 'horizon';
      const sourceCfg =
        rawSource === 'sodium'
          ? CATALOG_SOURCES.sodium
          : rawSource === 'rust'
            ? CATALOG_SOURCES.rust
            : CATALOG_SOURCES.horizon;
      const queryText = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
      const category = typeof req.query.category === 'string' ? req.query.category.toLowerCase() : 'all';

      // Dedicated Rust (HelloSports) sports catalog response
      if (sourceCfg.id === 'rust') {
        const rawTag = typeof req.query.tag === 'string' ? req.query.tag.trim().toLowerCase() : '';
        const data = await fetchRustData();
        const q = queryText.toLowerCase();

        let filteredMatches = data.matches;
        if (category === 'live') {
          filteredMatches = filteredMatches.filter(
            (m) => m.status === 'live' && (m.isFeatured || Boolean(m.liveStreams?.length)),
          );
        } else if (category === 'featured') {
          filteredMatches = filteredMatches.filter((m) => m.isFeatured);
        } else if (category === 'football') {
          filteredMatches = filteredMatches.filter((m) => m.sport === 'football');
        } else if (category === 'news') {
          filteredMatches = [];
        }

        if (rawTag) {
          const tagKey = rawTag.replace(/-/g, ' ');
          filteredMatches = filteredMatches.filter(
            (m) =>
              m.competition.toLowerCase().includes(tagKey) ||
              m.sport.toLowerCase().includes(tagKey),
          );
        }

        if (q) {
          filteredMatches = filteredMatches.filter(
            (m) =>
              m.homeTeam.toLowerCase().includes(q) ||
              m.awayTeam.toLowerCase().includes(q) ||
              m.competition.toLowerCase().includes(q) ||
              m.sport.toLowerCase().includes(q),
          );
        }

        const filteredArticles = q
          ? data.articles.filter(
              (a) =>
                a.title.toLowerCase().includes(q) ||
                a.summary.toLowerCase().includes(q),
            )
          : data.articles;

        const mappedItems: CatalogItem[] = filteredMatches
          .filter((m) => Boolean(m.watchUrl))
          .slice(0, 30)
          .map((m, idx) => ({
            id: `rust_item_${idx + 1}`,
            title: `${m.homeTeam} vs ${m.awayTeam}`,
            subtitle: `${m.competition} · ${m.statusText}`,
            languages: [m.sport.toUpperCase()],
            kind: 'movie',
            posterUrl: m.homeLogo || m.awayLogo,
            pageUrl: m.watchUrl!,
            source: 'rust',
          }));

        res.json({
          source: 'rust',
          sourceName: 'Rust',
          baseUrl: sourceCfg.baseUrl,
          page: 1,
          totalPages: 1,
          countLabel:
            category === 'news'
              ? `${filteredArticles.length} stories`
              : `${filteredMatches.length} matches`,
          query: queryText,
          category,
          tag: rawTag || undefined,
          items: mappedItems,
          sportsMatches: filteredMatches.slice(0, 600),
          sportsArticles: filteredArticles,
          sportsStandings: data.standings,
        });
        return;
      }
      const tagParam =
        typeof req.query.tag === 'string' && ALLOWED_TAGS.has(req.query.tag.toLowerCase())
          ? req.query.tag.toLowerCase()
          : '';
      const langParam =
        typeof req.query.lang === 'string' && ALLOWED_LANGS.has(req.query.lang.toLowerCase())
          ? req.query.lang.toLowerCase()
          : '';
      const genreParam =
        typeof req.query.genre === 'string' && ALLOWED_GENRES.has(req.query.genre.toLowerCase())
          ? req.query.genre.toLowerCase()
          : '';
      const pageNum = Math.max(1, Math.min(50, Number.parseInt(String(req.query.page || '1'), 10) || 1));

      if (queryText) {
        const searchParams = new URLSearchParams({
          q: queryText,
          per_page: '30',
          page: String(pageNum),
        });
        if (category === 'movie' || category === 'series') {
          searchParams.set('type', category);
        } else if (
          category === 'bollywood' ||
          category === 'hollywood' ||
          category === 'korean' ||
          category === 'british' ||
          category === 'japanese'
        ) {
          searchParams.set('industry', category);
        }
        if (langParam) searchParams.set('lang', langParam);
        if (genreParam) searchParams.set('genre', genreParam);

        const apiUrl = `${sourceCfg.baseUrl}/api/search.php?${searchParams.toString()}`;
        const { response } = await fetchPublicWithSafeRedirects(apiUrl, {
          Accept: 'application/json',
          Referer: `${sourceCfg.baseUrl}/`,
        });
        const rawJson = await readTextUpTo(response, 1024 * 1024);
        const trimmedJson = rawJson.trimStart();
        if (!trimmedJson || trimmedJson.startsWith('<')) {
          res.status(502).json({
            error: `The ${sourceCfg.name} search endpoint returned an HTML page instead of results. Please try again in a moment.`,
          });
          return;
        }
        let parsed: {
          ok?: boolean;
          pages?: number;
          total?: number;
          items?: Array<Record<string, unknown>>;
        };
        try {
          parsed = JSON.parse(rawJson) as typeof parsed;
        } catch {
          res.status(502).json({
            error: `Could not parse search results from ${sourceCfg.name}. Please try again.`,
          });
          return;
        }

        const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
        const items: CatalogItem[] = [];
        const seenUrls = new Set<string>();

        for (const rec of rawItems) {
          const watchPath =
            (typeof rec.watch === 'string' && rec.watch) ||
            (typeof rec.imdb === 'string' ? `/watch/${rec.imdb}` : '');
          const pageUrl = resolveHttpUrl(watchPath, sourceCfg.baseUrl);
          if (!pageUrl || seenUrls.has(pageUrl)) continue;
          seenUrls.add(pageUrl);

          const rawTitle = typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : 'Untitled';
          const year = rec.year ? String(rec.year).trim() : undefined;
          const runtime = typeof rec.runtime === 'string' ? rec.runtime.trim() : '';
          const subtitle = [year, runtime].filter(Boolean).join(' · ') || sourceCfg.name;
          const rawPoster =
            (typeof rec.poster_sm === 'string' && rec.poster_sm) ||
            (typeof rec.poster === 'string' && rec.poster) ||
            (typeof rec.poster_url === 'string' && rec.poster_url) ||
            undefined;
          const langs = Array.isArray(rec.langs)
            ? rec.langs.filter((l): l is string => typeof l === 'string').slice(0, 6)
            : [];

          items.push({
            id: `${sourceCfg.id}_${items.length + 1}`,
            title: rawTitle,
            subtitle,
            year,
            ageRating: typeof rec.age_rating === 'string' ? rec.age_rating.trim() : undefined,
            languages: langs,
            kind: pageUrl.includes('/series/') ? 'series' : 'movie',
            posterUrl: resolveHttpUrl(rawPoster, sourceCfg.baseUrl) || undefined,
            pageUrl,
            source: sourceCfg.id,
          });
        }

        if (category === 'latest') {
          items.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
        }

        res.json({
          source: sourceCfg.id,
          sourceName: sourceCfg.name,
          baseUrl: sourceCfg.baseUrl,
          page: pageNum,
          totalPages: Math.max(1, Number(parsed.pages) || 1),
          countLabel: typeof parsed.total === 'number' ? `${items.length} of ${parsed.total}` : undefined,
          query: queryText,
          category,
          tag: tagParam || undefined,
          lang: langParam || undefined,
          genre: genreParam || undefined,
          items,
        });
        return;
      }

      const hasSubFilter = Boolean(tagParam || langParam || genreParam);
      if (category === 'latest' && !hasSubFilter) {
        const now = Date.now();
        let pool = latestPoolCache.get(sourceCfg.id);
        if (!pool || pool.expiresAt <= now) {
          const pageIndices = Array.from({ length: LATEST_PREFETCH_PAGES }, (_v, idx) => idx + 1);
          const fetchedPages = await Promise.allSettled(
            pageIndices.map(async (p) => {
              const targetUrl =
                p === 1
                  ? `${sourceCfg.baseUrl}/?cat=latest`
                  : `${sourceCfg.baseUrl}/?cat=latest&page=${p}`;
              const { response, finalUrl } = await fetchPublicWithSafeRedirects(targetUrl, {
                Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
                Referer: `${sourceCfg.baseUrl}/`,
              });
              const html = await readTextUpTo(response, MAX_HTML_BYTES);
              return parseCatalogHtml(html, finalUrl, sourceCfg, p);
            }),
          );

          const merged: Array<{ item: CatalogItem; order: number; yearNum: number }> = [];
          const seenUrls = new Set<string>();
          let maxTotalPages = 1;
          let orderCounter = 0;

          for (const result of fetchedPages) {
            if (result.status !== 'fulfilled') continue;
            if (result.value.totalPages > maxTotalPages) {
              maxTotalPages = result.value.totalPages;
            }
            for (const item of result.value.items) {
              if (seenUrls.has(item.pageUrl)) continue;
              seenUrls.add(item.pageUrl);
              const yearNum = item.year ? Number.parseInt(item.year, 10) || 0 : 0;
              merged.push({ item, order: orderCounter++, yearNum });
            }
          }

          if (merged.length === 0) {
            throw new Error('Unable to load latest releases from this source.');
          }

          merged.sort((a, b) => {
            if (b.yearNum !== a.yearNum) return b.yearNum - a.yearNum;
            return a.order - b.order;
          });

          const sortedItems = merged.map((entry, idx) => ({
            ...entry.item,
            id: `${sourceCfg.id}_latest_${idx + 1}`,
          }));

          pool = {
            expiresAt: now + LATEST_POOL_TTL_MS,
            items: sortedItems,
            totalPages: Math.max(maxTotalPages, Math.ceil(sortedItems.length / LATEST_PAGE_SIZE)),
          };
          latestPoolCache.set(sourceCfg.id, pool);
        }

        const startIdx = (pageNum - 1) * LATEST_PAGE_SIZE;
        if (startIdx < pool.items.length) {
          const slice = pool.items.slice(startIdx, startIdx + LATEST_PAGE_SIZE);
          res.json({
            source: sourceCfg.id,
            sourceName: sourceCfg.name,
            baseUrl: sourceCfg.baseUrl,
            page: pageNum,
            totalPages: Math.max(1, pool.totalPages),
            countLabel: `${startIdx + 1}–${startIdx + slice.length}`,
            query: '',
            category,
            items: slice,
          });
          return;
        }
      }

      const browseParams = new URLSearchParams();
      if (pageNum > 1) browseParams.set('page', String(pageNum));
      if (tagParam) browseParams.set('tag', tagParam);
      else if (langParam) browseParams.set('lang', langParam);
      else if (genreParam) browseParams.set('genre', genreParam);
      else if (category === 'latest') browseParams.set('cat', 'latest');
      else if (category === 'movie' || category === 'series') browseParams.set('type', category);
      else if (category === 'south') browseParams.set('tag', 'south');
      else if (
        category === 'bollywood' ||
        category === 'hollywood' ||
        category === 'korean' ||
        category === 'british' ||
        category === 'japanese'
      ) {
        browseParams.set('industry', category);
      }

      const qs = browseParams.toString();
      const targetUrl = qs ? `${sourceCfg.baseUrl}/?${qs}` : `${sourceCfg.baseUrl}/`;
      const { response, finalUrl } = await fetchPublicWithSafeRedirects(targetUrl, {
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        Referer: `${sourceCfg.baseUrl}/`,
      });
      const html = await readTextUpTo(response, MAX_HTML_BYTES);
      const { items, spotlight, totalPages, countLabel } = parseCatalogHtml(
        html,
        finalUrl,
        sourceCfg,
        pageNum,
      );
      if (category === 'latest') {
        items.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
      }

      res.json({
        source: sourceCfg.id,
        sourceName: sourceCfg.name,
        baseUrl: sourceCfg.baseUrl,
        page: pageNum,
        totalPages: Math.max(1, totalPages),
        countLabel,
        query: '',
        category,
        tag: tagParam || undefined,
        lang: langParam || undefined,
        genre: genreParam || undefined,
        spotlight: !hasSubFilter && category === 'all' && pageNum === 1 ? spotlight : undefined,
        items: items.slice(0, 48),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load catalog.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/inspect', async (req, res) => {
    try {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
      const { response, finalUrl } = await fetchPublicWithSafeRedirects(rawUrl, {
        Accept: 'text/html,application/xhtml+xml,video/*,image/*,application/vnd.apple.mpegurl;q=0.9,*/*;q=0.8',
      });

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const parsedFinal = new URL(finalUrl);
      const host = parsedFinal.hostname;
      const pageOrigin = parsedFinal.origin;
      const filename = decodeURIComponent(parsedFinal.pathname.split('/').pop() || host);

      const directVideoFmt = inferVideoFormat(finalUrl, contentType);
      if (directVideoFmt || contentType.startsWith('video/') || contentType.includes('mpegurl')) {
        await response.body?.cancel();
        const video: ExtractedVideo = {
          id: 'vid_1',
          url: finalUrl,
          proxyUrl: buildProxyUrl(finalUrl, pageOrigin, {
            isHls: directVideoFmt === 'hls',
          }),
          title: filename || host,
          format: directVideoFmt || 'stream',
          mimeType: contentType.split(';')[0] || undefined,
          sourceKind: 'direct',
          host,
        };
        res.json({
          sourceUrl: rawUrl,
          finalUrl,
          pageTitle: filename || host,
          siteName: host.replace(/^www\./, ''),
          description: `Direct ${video.format.toUpperCase()} stream loaded cleanly without external scripts or ads.`,
          videos: [video],
          images: [],
          embedCandidates: [],
          blockedAdsCount: 0,
          inspectedAt: Date.now(),
        });
        return;
      }

      const mayBeDisguisedHls =
        contentType.startsWith('image/') ||
        contentType.includes('text/css') ||
        contentType.includes('text/plain') ||
        contentType.includes('octet-stream');

      let preReadHtml = '';
      if (mayBeDisguisedHls && response.body) {
        const peeked = await readTextUpTo(response, 4096);
        if (peeked.trimStart().startsWith('#EXTM3U')) {
          const video: ExtractedVideo = {
            id: 'vid_1',
            url: finalUrl,
            proxyUrl: buildProxyUrl(finalUrl, pageOrigin, { isHls: true }),
            title: filename || host,
            format: 'hls',
            mimeType: 'application/vnd.apple.mpegurl',
            sourceKind: 'direct',
            host,
          };
          res.json({
            sourceUrl: rawUrl,
            finalUrl,
            pageTitle: filename || host,
            siteName: host.replace(/^www\./, ''),
            description: 'Direct HLS playlist stream loaded cleanly without external scripts or ads.',
            videos: [video],
            images: [],
            embedCandidates: [],
            blockedAdsCount: 0,
            inspectedAt: Date.now(),
          });
          return;
        }
        if (contentType.startsWith('image/')) {
          const img: ExtractedImage = {
            id: 'img_1',
            url: finalUrl,
            proxyUrl: buildProxyUrl(finalUrl, pageOrigin),
            alt: filename || host,
            sourceKind: 'gallery',
            host,
          };
          res.json({
            sourceUrl: rawUrl,
            finalUrl,
            pageTitle: filename || host,
            siteName: host.replace(/^www\./, ''),
            description: 'Direct image asset fetched cleanly.',
            videos: [],
            images: [img],
            embedCandidates: [],
            blockedAdsCount: 0,
            inspectedAt: Date.now(),
          });
          return;
        }
        preReadHtml = peeked;
      }

      const html = preReadHtml + (await readTextUpTo(response, MAX_HTML_BYTES));
      const extracted = extractMediaFromHtml(html, finalUrl);

      const seenVideos = new Set(extracted.videos.map((v) => v.url));
      const seenImages = new Set(extracted.images.map((i) => i.url));
      const visitedEmbeds = new Set<string>([finalUrl]);

      const inspectEmbedBatch = async (targets: string[]): Promise<string[]> => {
        const nextHopCandidates: string[] = [];
        const subResults = await Promise.allSettled(
          targets.map(async (embedUrl) => {
            visitedEmbeds.add(embedUrl);
            const subOrigin = new URL(embedUrl).origin;
            const subRes = await fetchPublicWithSafeRedirects(embedUrl, {
              Accept: 'text/html,video/*,application/vnd.apple.mpegurl,*/*;q=0.8',
              Referer: finalUrl,
              Origin: pageOrigin,
            });
            const subType = (subRes.response.headers.get('content-type') || '').toLowerCase();
            if (inferVideoFormat(subRes.finalUrl, subType)) {
              await subRes.response.body?.cancel();
              return {
                pageTitle: extracted.pageTitle,
                siteName: extracted.siteName,
                description: '',
                videos: [
                  {
                    id: 'sub_direct',
                    url: subRes.finalUrl,
                    proxyUrl: buildProxyUrl(subRes.finalUrl, subOrigin, {
                      isHls: inferVideoFormat(subRes.finalUrl, subType) === 'hls',
                    }),
                    title: `${extracted.pageTitle} (Extracted Player Stream)`,
                    format: inferVideoFormat(subRes.finalUrl, subType) || 'stream',
                    mimeType: subType.split(';')[0] || undefined,
                    sourceKind: 'embed-extracted' as const,
                    host: new URL(subRes.finalUrl).hostname,
                  },
                ],
                images: [] as ExtractedImage[],
                embedCandidates: [] as string[],
                blockedAdsCount: 0,
              };
            }
            const subHtml = await readTextUpTo(subRes.response, 1024 * 1024);
            return extractMediaFromHtml(subHtml, subRes.finalUrl, 'embed-extracted');
          }),
        );

        for (const result of subResults) {
          if (result.status !== 'fulfilled') continue;
          extracted.blockedAdsCount += result.value.blockedAdsCount;
          for (const vid of result.value.videos) {
            if (!seenVideos.has(vid.url)) {
              seenVideos.add(vid.url);
              extracted.videos.push({
                ...vid,
                id: `vid_${extracted.videos.length + 1}`,
                title: vid.title === vid.host ? extracted.pageTitle : vid.title,
              });
            }
          }
          for (const img of result.value.images) {
            if (!seenImages.has(img.url) && extracted.images.length < 80) {
              seenImages.add(img.url);
              extracted.images.push({
                ...img,
                id: `img_${extracted.images.length + 1}`,
              });
            }
          }
          for (const nested of result.value.embedCandidates) {
            if (!visitedEmbeds.has(nested) && !nextHopCandidates.includes(nested)) {
              nextHopCandidates.push(nested);
            }
          }
        }
        return nextHopCandidates;
      };

      if (extracted.embedCandidates.length > 0 && extracted.videos.length < 4) {
        const hop2Targets = await inspectEmbedBatch(extracted.embedCandidates.slice(0, 4));
        if (extracted.videos.length === 0 && hop2Targets.length > 0) {
          const hop3Targets = await inspectEmbedBatch(hop2Targets.slice(0, 4));
          if (extracted.videos.length === 0 && hop3Targets.length > 0) {
            await inspectEmbedBatch(hop3Targets.slice(0, 3));
          }
        }
      }

      // Probe video streams in parallel so working 200 streams come first and 502 mirrors are dropped
      extracted.videos = await prioritizeLiveVideos(extracted.videos, pageOrigin);
      extracted.videos = extracted.videos.map((v, idx) => ({ ...v, id: `vid_${idx + 1}` }));

      res.json({
        sourceUrl: rawUrl,
        finalUrl,
        ...extracted,
        inspectedAt: Date.now(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to inspect URL.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/proxy', async (req, res) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
      if (!rawUrl) {
        res.status(400).json({ error: 'Missing url query parameter.' });
        return;
      }

      let safeRefOrigin: string | undefined;
      if (typeof req.query.ref === 'string' && req.query.ref.trim()) {
        const validatedRef = await validatePublicUrl(req.query.ref.trim());
        safeRefOrigin = validatedRef.origin;
      }

      const headers: Record<string, string> = {};
      if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/.test(req.headers.range)) {
        headers.Range = req.headers.range;
      }
      if (safeRefOrigin) {
        headers.Referer = `${safeRefOrigin}/`;
        headers.Origin = safeRefOrigin;
      }

      const { response, finalUrl } = await fetchPublicWithSafeRedirects(rawUrl, headers);
      const contentType = (response.headers.get('content-type') || 'application/octet-stream').toLowerCase();

      const isSegmentRelay = req.query.seg === '1';
      const isActiveDocMime =
        contentType.includes('text/html') ||
        contentType.includes('application/xhtml') ||
        contentType.includes('javascript');

      const maybePlaylistByExt =
        req.query.hls === '1' ||
        /\.m3u8(\?|#|$)/i.test(finalUrl) ||
        contentType.includes('mpegurl');
      const maybeTextPlaylist = contentType.includes('text/plain');

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
      res.setHeader('X-Accel-Buffering', 'no');

      if (!isSegmentRelay && (maybePlaylistByExt || maybeTextPlaylist)) {
        const text = await readTextUpTo(response, MAX_M3U8_BYTES);
        const trimmedStart = text.replace(/^\uFEFF/, '').trimStart();
        const isValidM3u8 =
          trimmedStart.startsWith('#EXTM3U') ||
          (!isActiveDocMime &&
            (/\.m3u8(\?|#|$)/i.test(finalUrl) || contentType.includes('mpegurl')));

        if (isValidM3u8) {
          const rewritten = rewriteM3u8Playlist(
            text,
            finalUrl,
            safeRefOrigin || new URL(finalUrl).origin,
          );
          res.status(200);
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.send(rewritten);
          return;
        }

        if (isActiveDocMime) {
          res.status(415).json({ error: 'Active web documents cannot be proxied through the media relay.' });
          return;
        }

        res.status(response.status);
        res.setHeader('Content-Type', response.headers.get('content-type') || 'text/plain; charset=utf-8');
        res.send(text);
        return;
      }

      // Block active web documents unless it's an explicit HLS media segment whose leading bytes verify as binary media
      if (isActiveDocMime && !isSegmentRelay) {
        await response.body?.cancel();
        res.status(415).json({ error: 'Active web documents cannot be proxied through the media relay.' });
        return;
      }

      if (!response.body) {
        res.end();
        return;
      }

      if (isSegmentRelay) {
        const reader = response.body.getReader();
        const headerChunks: Uint8Array[] = [];
        let bufferedBytes = 0;

        while (bufferedBytes < 512) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            headerChunks.push(value);
            bufferedBytes += value.byteLength;
          }
        }

        let headBuf = Buffer.concat(headerChunks);
        let tsOffset = -1;
        let detectedContentType: string | null = null;

        // Check MPEG-TS sync cadence (0x47 at i and i+188) or fake PNG header before TS bytes
        if (headBuf.length > 0 && headBuf[0] === 0x47 && (headBuf.length < 189 || headBuf[188] === 0x47)) {
          tsOffset = 0;
          detectedContentType = 'video/mp2t';
        } else if (headBuf.length > 196) {
          const iendMarker = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
          const iendPos = headBuf.subarray(0, 512).indexOf(iendMarker);
          if (iendPos !== -1) {
            const afterIend = iendPos + iendMarker.length;
            if (headBuf[afterIend] === 0x47) {
              tsOffset = afterIend;
              detectedContentType = 'video/mp2t';
            }
          }
          if (tsOffset === -1) {
            const limit = Math.min(512, headBuf.length - 189);
            for (let i = 1; i < limit; i++) {
              if (headBuf[i] === 0x47 && headBuf[i + 188] === 0x47) {
                tsOffset = i;
                detectedContentType = 'video/mp2t';
                break;
              }
            }
          }
        }

        // Check fMP4 (ftyp/moof/styp/sidx), WebM EBML, or WebVTT if not MPEG-TS
        if (!detectedContentType && headBuf.length >= 8) {
          const box = headBuf.subarray(4, 8).toString('ascii');
          if (box === 'ftyp' || box === 'moof' || box === 'styp' || box === 'sidx') {
            detectedContentType = 'video/mp4';
          } else if (
            headBuf[0] === 0x1a &&
            headBuf[1] === 0x45 &&
            headBuf[2] === 0xdf &&
            headBuf[3] === 0xa3
          ) {
            detectedContentType = 'video/webm';
          } else if (
            headBuf
              .subarray(0, 64)
              .toString('utf8')
              .replace(/^\uFEFF/, '')
              .trimStart()
              .startsWith('WEBVTT')
          ) {
            detectedContentType = 'text/vtt; charset=utf-8';
          }
        }

        // Never relay unverified HTML/JS payloads even when ?seg=1 is set
        if (isActiveDocMime && !detectedContentType) {
          await reader.cancel().catch(() => {});
          res.status(415).json({ error: 'Active web documents cannot be proxied through the media relay.' });
          return;
        }

        res.status(response.status);
        if (tsOffset > 0) {
          res.setHeader('Content-Type', 'video/mp2t');
          const origLen = Number(response.headers.get('content-length'));
          if (Number.isFinite(origLen) && origLen > tsOffset) {
            res.setHeader('Content-Length', String(origLen - tsOffset));
          }
          headBuf = headBuf.subarray(tsOffset);
        } else {
          res.setHeader(
            'Content-Type',
            detectedContentType || response.headers.get('content-type') || 'application/octet-stream',
          );
          const origLen = response.headers.get('content-length');
          if (origLen) res.setHeader('Content-Length', origLen);
        }
        const cacheHdr = response.headers.get('cache-control');
        if (cacheHdr) res.setHeader('Cache-Control', cacheHdr);

        let closed = false;
        res.on('close', () => {
          if (!res.writableEnded) {
            closed = true;
            reader.cancel().catch(() => {});
          }
        });

        if (headBuf.length > 0 && !closed) {
          res.flushHeaders?.();
          res.write(headBuf);
        }

        try {
          while (!closed) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              res.write(value);
            }
          }
        } catch {
          // Stream aborted or ended
        } finally {
          if (!res.writableEnded) res.end();
        }
        return;
      }

      // Peek first chunk on image/css/octet-stream to catch disguised #EXTM3U playlists (even without &hls=1)
      const mayDisguiseManifest =
        !req.headers.range &&
        (contentType.startsWith('image/') ||
          contentType.includes('text/css') ||
          contentType.includes('octet-stream'));

      if (mayDisguiseManifest) {
        const reader = response.body.getReader();
        const first = await reader.read();
        const firstChunk = first.value ? Buffer.from(first.value) : Buffer.alloc(0);

        if (firstChunk.subarray(0, 64).toString('utf8').trimStart().startsWith('#EXTM3U')) {
          const chunks: Uint8Array[] = [firstChunk];
          let total = firstChunk.byteLength;
          while (!first.done) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              total += value.byteLength;
              if (total > MAX_M3U8_BYTES) {
                const excess = total - MAX_M3U8_BYTES;
                chunks.push(value.subarray(0, value.byteLength - excess));
                await reader.cancel().catch(() => {});
                break;
              }
              chunks.push(value);
            }
          }
          const manifestText = Buffer.concat(chunks).toString('utf8');
          const rewritten = rewriteM3u8Playlist(
            manifestText,
            finalUrl,
            safeRefOrigin || new URL(finalUrl).origin,
          );
          res.status(200);
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.send(rewritten);
          return;
        }

        res.status(response.status);
        res.setHeader('Content-Type', response.headers.get('content-type') || 'application/octet-stream');
        const passthroughHeaders = ['content-length', 'content-range', 'accept-ranges', 'cache-control'];
        for (const h of passthroughHeaders) {
          const val = response.headers.get(h);
          if (val) res.setHeader(h, val);
        }

        let closed = false;
        res.on('close', () => {
          if (!res.writableEnded) {
            closed = true;
            reader.cancel().catch(() => {});
          }
        });

        if (firstChunk.length > 0 && !closed) {
          res.write(firstChunk);
        }
        try {
          while (!closed && !first.done) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              res.write(value);
            }
          }
        } catch {
          // Stream aborted or ended
        } finally {
          if (!res.writableEnded) res.end();
        }
        return;
      }

      res.status(response.status);
      res.setHeader('Content-Type', response.headers.get('content-type') || 'application/octet-stream');

      const passthroughHeaders = ['content-length', 'content-range', 'accept-ranges', 'cache-control'];
      for (const h of passthroughHeaders) {
        const val = response.headers.get(h);
        if (val) res.setHeader(h, val);
      }

      const nodeStream = Readable.fromWeb(response.body as unknown as import('node:stream/web').ReadableStream);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      res.on('close', () => {
        if (!res.writableEnded) nodeStream.destroy();
      });
      nodeStream.pipe(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to relay media stream.';
      if (!res.headersSent) {
        res.status(400).json({ error: message });
      }
    }
  });

  // Ensure unmatched /api/* routes always respond with JSON (never SPA index.html)
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

async function startServer() {
  const app = createApiApp();
  const server = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[StreamVault] Media link extractor & ad-free cast server listening on port ${PORT}`);
  });
}

const isMainModule =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule && !process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Server failed to start:', err);
    process.exit(1);
  });
}

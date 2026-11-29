/**
 * 小程序端手动 Cookie 管理器
 *
 * 微信小程序 wx.request 不会自动持久化与回传 Set-Cookie，
 * 此模块在每次响应后提取 res.cookies / Set-Cookie 合并存储，并在后续请求自动拼接到 Header.Cookie。
 */
const { STORAGE_KEYS } = require('./config');

const DEFAULT_COOKIES = {
  language: 'zh-CN'
};

function readCookieMap() {
  try {
    if (typeof wx === 'undefined') return { ...DEFAULT_COOKIES };
    const stored = wx.getStorageSync(STORAGE_KEYS.COOKIES);
    if (stored && typeof stored === 'object') {
      return { ...DEFAULT_COOKIES, ...stored };
    }
  } catch (err) {
    console.warn('[Cookie] 读取缓存失败:', err);
  }
  return { ...DEFAULT_COOKIES };
}

function writeCookieMap(map) {
  try {
    if (typeof wx !== 'undefined') {
      wx.setStorageSync(STORAGE_KEYS.COOKIES, map);
    }
  } catch (err) {
    console.warn('[Cookie] 写入缓存失败:', err);
  }
}

/**
 * 将合并后的 Set-Cookie 字符串安全拆分为独立 Cookie 条目，
 * 避免误拆分 Expires=Wed, 21 Oct 2026 07:28:00 GMT 中间包含的逗号。
 */
function splitCombinedSetCookie(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const items = [];
  let start = 0;
  let inExpires = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === ';' && inExpires) {
      inExpires = false;
    } else if (
      !inExpires &&
      raw.slice(i, i + 8).toLowerCase() === 'expires='
    ) {
      inExpires = true;
    } else if (ch === ',' && !inExpires) {
      const nextChunk = raw.slice(i + 1).trim();
      if (/^[^=;,\s]+=/.test(nextChunk)) {
        items.push(raw.slice(start, i).trim());
        start = i + 1;
      }
    }
  }

  const tail = raw.slice(start).trim();
  if (tail) items.push(tail);
  return items;
}

function parseSingleSetCookie(entry) {
  if (!entry || typeof entry !== 'string') return null;
  const segments = entry.split(';').map((s) => s.trim()).filter(Boolean);
  if (!segments.length) return null;

  const firstEq = segments[0].indexOf('=');
  if (firstEq <= 0) return null;

  const name = segments[0].slice(0, firstEq).trim();
  const value = segments[0].slice(firstEq + 1).trim();
  let expired = false;

  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i];
    const eqIdx = seg.indexOf('=');
    const attrName = (eqIdx >= 0 ? seg.slice(0, eqIdx) : seg).trim().toLowerCase();
    const attrVal = eqIdx >= 0 ? seg.slice(eqIdx + 1).trim() : '';

    if (attrName === 'max-age' && Number(attrVal) <= 0) {
      expired = true;
    } else if (attrName === 'expires') {
      const ts = Date.parse(attrVal);
      if (!Number.isNaN(ts) && ts <= Date.now()) {
        expired = true;
      }
    }
  }

  return { name, value, expired };
}

/**
 * 从 wx.request 响应对象中提取原始 Set-Cookie 条目数组
 */
function extractRawSetCookies(res) {
  if (!res) return [];

  const rawList = [];
  if (Array.isArray(res.cookies) && res.cookies.length > 0) {
    res.cookies.forEach((item) => {
      if (typeof item === 'string' && item.trim()) {
        rawList.push(item.trim());
      }
    });
  } else if (res.header) {
    const headerKey = Object.keys(res.header).find(
      (k) => k.toLowerCase() === 'set-cookie'
    );
    if (headerKey) {
      const headerVal = res.header[headerKey];
      if (Array.isArray(headerVal)) {
        headerVal.forEach((v) => {
          if (typeof v === 'string' && v.trim()) rawList.push(v.trim());
        });
      } else if (typeof headerVal === 'string') {
        splitCombinedSetCookie(headerVal).forEach((v) => rawList.push(v));
      }
    }
  }
  return rawList;
}

/**
 * 从 wx.request 响应对象中提取并合并 Cookie
 */
function saveCookiesFromResponse(res) {
  const rawList = extractRawSetCookies(res);
  if (!rawList.length) return readCookieMap();

  const cookieMap = readCookieMap();
  let changed = false;

  rawList.forEach((entry) => {
    const parsed = parseSingleSetCookie(entry);
    if (!parsed) return;
    if (parsed.expired || parsed.value === '""' || parsed.value === 'deleteMe') {
      delete cookieMap[parsed.name];
    } else {
      cookieMap[parsed.name] = parsed.value;
    }
    changed = true;
  });

  if (changed) {
    writeCookieMap(cookieMap);
  }
  return cookieMap;
}

function getCookieEntries() {
  const map = readCookieMap();
  return Object.keys(map)
    .filter((k) => map[k] !== undefined && map[k] !== null && map[k] !== '')
    .map((k) => ({ name: k, value: String(map[k]) }));
}

function getCookieHeader() {
  return getCookieEntries()
    .map((item) => `${item.name}=${item.value}`)
    .join('; ');
}

function hasSessionCookies() {
  const map = readCookieMap();
  const nonDefaultKeys = Object.keys(map).filter((k) => k !== 'language');
  return nonDefaultKeys.length > 0;
}

function clearCookies() {
  writeCookieMap({ ...DEFAULT_COOKIES });
}

module.exports = {
  readCookieMap,
  splitCombinedSetCookie,
  parseSingleSetCookie,
  extractRawSetCookies,
  saveCookiesFromResponse,
  getCookieEntries,
  getCookieHeader,
  hasSessionCookies,
  clearCookies
};

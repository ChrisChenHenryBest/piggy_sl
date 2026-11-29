/**
 * UTF-8 安全的 Base64 解码工具
 * 用于解码数栖离线作业详情接口返回的 Base64 SQL 源码（source 字段）
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToUtf8(bytes) {
  let result = '';
  let i = 0;
  while (i < bytes.length) {
    const b1 = bytes[i++];
    if (b1 < 0x80) {
      result += String.fromCharCode(b1);
    } else if ((b1 & 0xe0) === 0xc0 && i < bytes.length) {
      const b2 = bytes[i++];
      result += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
    } else if ((b1 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      result += String.fromCharCode(
        ((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)
      );
    } else if ((b1 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const b4 = bytes[i++];
      let cp =
        ((b1 & 0x07) << 18) |
        ((b2 & 0x3f) << 12) |
        ((b3 & 0x3f) << 6) |
        (b4 & 0x3f);
      cp -= 0x10000;
      result += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return result;
}

function decodeBase64ToBytes(base64Str) {
  const clean = String(base64Str || '').replace(/[\r\n\s]/g, '');
  if (!clean) return new Uint8Array(0);

  if (typeof wx !== 'undefined' && typeof wx.base64ToArrayBuffer === 'function') {
    return new Uint8Array(wx.base64ToArrayBuffer(clean));
  }

  const out = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = ALPHABET.indexOf(clean[i]);
    const c2 = ALPHABET.indexOf(clean[i + 1]);
    const c3 = clean[i + 2] === '=' ? -1 : ALPHABET.indexOf(clean[i + 2]);
    const c4 = clean[i + 3] === '=' ? -1 : ALPHABET.indexOf(clean[i + 3]);

    if (c1 < 0 || c2 < 0) break;
    out.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0) {
      out.push(((c2 & 0x0f) << 4) | (c3 >> 2));
      if (c4 >= 0) {
        out.push(((c3 & 0x03) << 6) | c4);
      }
    }
  }
  return new Uint8Array(out);
}

function decodeBase64Utf8(base64Str) {
  if (!base64Str) return '';
  try {
    const bytes = decodeBase64ToBytes(base64Str);
    return bytesToUtf8(bytes);
  } catch (err) {
    return String(base64Str);
  }
}

module.exports = {
  decodeBase64Utf8
};

/**
 * 统一请求封装（基于 wx.request）
 *
 * 自动处理：
 * 1. 自动注入 Cookie（手动维护数栖同域会话）
 * 2. 自动注入 X-Requested-With / locale 及项目上下文头（projectid / nsid）
 * 3. 自动从响应中提取并更新 Set-Cookie
 * 4. 统一拦截登录过期（code: 300001005 / 300001006 或 HTTP 401/403）并跳转登录页
 */
const {
  BASE_URL,
  REQUEST_TIMEOUT,
  STORAGE_KEYS,
  AUTH_EXPIRED_CODES
} = require('./config');
const {
  getCookieHeader,
  extractRawSetCookies,
  saveCookiesFromResponse,
  clearCookies
} = require('./cookie');

let redirectingToLogin = false;

function buildUrl(url, params) {
  const fullUrl = /^https?:\/\//i.test(url) ? url : `${BASE_URL}${url}`;
  if (!params || typeof params !== 'object') return fullUrl;

  const pairs = [];
  Object.keys(params).forEach((key) => {
    const val = params[key];
    if (val === undefined || val === null) return;
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(val))}`);
  });
  if (!pairs.length) return fullUrl;

  return `${fullUrl}${fullUrl.indexOf('?') === -1 ? '?' : '&'}${pairs.join('&')}`;
}

function resolveCurrentProjectId(overrideProjectId) {
  if (overrideProjectId) return String(overrideProjectId);
  try {
    const app = getApp();
    if (app && app.globalData && app.globalData.currentProject) {
      return String(app.globalData.currentProject.projectId);
    }
    const cached = wx.getStorageSync(STORAGE_KEYS.CURRENT_PROJECT);
    if (cached && cached.projectId) {
      return String(cached.projectId);
    }
  } catch (err) {
    // ignore
  }
  return '';
}

function handleSessionExpired() {
  clearCookies();
  try {
    wx.removeStorageSync(STORAGE_KEYS.SESSION_INFO);
    const app = getApp();
    if (app && typeof app.clearSessionState === 'function') {
      app.clearSessionState();
    }
  } catch (err) {
    // ignore
  }

  if (redirectingToLogin) return;
  redirectingToLogin = true;

  const pages = getCurrentPages();
  const currentRoute = pages.length ? pages[pages.length - 1].route : '';
  if (currentRoute !== 'pages/login/login') {
    wx.showToast({
      title: 'Session expired, please sign in',
      icon: 'none',
      duration: 1800
    });
    setTimeout(() => {
      wx.reLaunch({
        url: '/pages/login/login',
        complete: () => {
          redirectingToLogin = false;
        }
      });
    }, 400);
  } else {
    redirectingToLogin = false;
  }
}

function isAuthExpiredResponse(statusCode, data) {
  if (statusCode === 401 || statusCode === 403) return true;
  if (data && data.code !== undefined && data.code !== null) {
    return AUTH_EXPIRED_CODES.indexOf(String(data.code)) !== -1;
  }
  return false;
}

/**
 * 发起请求
 * @param {Object} options
 * @param {string} options.url 接口路径，如 '/api/uac/current/account/login'
 * @param {string} [options.method='GET']
 * @param {Object} [options.params] URL 查询参数
 * @param {Object} [options.data] 请求体（POST/PUT）
 * @param {Object} [options.header] 自定义请求头
 * @param {boolean} [options.withProjectHeaders=false] 是否自动注入 projectid / nsid 请求头
 * @param {string|number} [options.projectId] 显式指定项目 ID
 * @param {boolean} [options.skipAuthRedirect=false] 登录页检查会话时设为 true，避免重复跳转
 * @param {boolean} [options.rawResponse=false] 是否返回完整响应对象
 */
function request(options) {
  const {
    url,
    method = 'GET',
    params,
    data,
    header = {},
    timeout,
    withProjectHeaders = false,
    projectId,
    skipAuthRedirect = false,
    rawResponse = false,
    onResponseMeta
  } = options;

  const reqHeaders = {
    Accept: 'application/json, text/json',
    'Content-Type': 'application/json;charset=UTF-8',
    'X-Requested-With': 'XMLHttpRequest',
    locale: 'zh-CN',
    ...header
  };

  const cookieStr = getCookieHeader();
  if (cookieStr) {
    reqHeaders.Cookie = cookieStr;
  }

  if (withProjectHeaders) {
    const pid = resolveCurrentProjectId(projectId);
    if (pid) {
      reqHeaders.projectid = pid;
      reqHeaders.nsid = pid;
    }
  }

  const finalUrl = buildUrl(url, params);

  return new Promise((resolve, reject) => {
    wx.request({
      url: finalUrl,
      method,
      data: method.toUpperCase() === 'GET' ? undefined : data,
      header: reqHeaders,
      timeout: timeout || REQUEST_TIMEOUT,
      success(res) {
        const rawSetCookies = extractRawSetCookies(res);
        saveCookiesFromResponse(res);

        if (typeof onResponseMeta === 'function') {
          try {
            onResponseMeta({
              url,
              method: method.toUpperCase(),
              statusCode: res.statusCode,
              setCookies: rawSetCookies,
              responseHeaders: res.header || {}
            });
          } catch (metaErr) {
            // ignore trace errors
          }
        }

        const body = res.data;
        if (isAuthExpiredResponse(res.statusCode, body)) {
          if (!skipAuthRedirect) {
            handleSessionExpired();
          }
          const err = new Error((body && body.message) || 'Session expired');
          err.isAuthExpired = true;
          err.statusCode = res.statusCode;
          err.body = body;
          reject(err);
          return;
        }

        if (res.statusCode < 200 || res.statusCode >= 300) {
          const err = new Error(`Request failed (HTTP ${res.statusCode})`);
          err.statusCode = res.statusCode;
          err.body = body;
          reject(err);
          return;
        }

        if (rawResponse) {
          resolve(res);
          return;
        }

        if (typeof body !== 'object' || body === null) {
          const preview = String(body || '').replace(/\s+/g, ' ').slice(0, 120);
          console.warn('[Request] Non-JSON response:', finalUrl, res.statusCode, preview);
          const err = new Error(`Non-JSON response (HTTP ${res.statusCode}): ${preview || 'empty'}`);
          err.statusCode = res.statusCode;
          err.body = body;
          reject(err);
          return;
        }

        if (body.success === false) {
          const err = new Error(body.message || body.errorMsg || 'Request failed');
          err.code = body.code;
          err.body = body;
          reject(err);
          return;
        }

        resolve(body);
      },
      fail(wxErr) {
        const msg =
          wxErr && wxErr.errMsg
            ? `Network error: ${wxErr.errMsg}`
            : 'Network connection failed';
        const err = new Error(msg);
        err.wxErr = wxErr;
        reject(err);
      }
    });
  });
}

module.exports = {
  request,
  buildUrl,
  handleSessionExpired
};

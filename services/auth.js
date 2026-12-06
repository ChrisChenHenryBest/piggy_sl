/**
 * UAC 认证与会话服务
 *
 * 完整登录链路（同域 Cookie 鉴权）：
 * Step 1: POST /api/uac/current/account/login     (密码 UTF-8 标准 32 位小写 MD5)
 * Step 2: GET  /api/uac/current/user/listUsers    (获取绑定的租户与用户列表)
 * Step 3: POST /api/uac/current/account/bindUser  (绑定目标 tenantId + userId，写入完整业务会话)
 * Step 4: GET  /api/uac/current/account/loginSessionInfo (校验会话并获取用户/部门/租户详情)
 */
const { request } = require('../utils/request');
const { md5 } = require('../utils/md5');
const { STORAGE_KEYS } = require('../utils/config');
const { clearCookies } = require('../utils/cookie');

/**
 * Step 1: 账户密码登录
 */
function loginAccount(username, password, extra = {}) {
  const payload = {
    username: String(username || '').trim(),
    password: md5(String(password || ''))
  };
  if (extra.captcha) {
    payload.captcha = extra.captcha;
  }
  if (extra.captchaSig) {
    payload.captchaSig = extra.captchaSig;
  }

  return request({
    url: '/api/uac/current/account/login',
    method: 'POST',
    data: payload,
    skipAuthRedirect: true,
    onResponseMeta: extra.onResponseMeta
  });
}

/**
 * 可选：查询登录失败次数（风控触发图形验证码时使用）
 */
function getLoginFailTimes(username) {
  return request({
    url: '/api/uac/current/account/loginFailTimes',
    method: 'GET',
    params: { username },
    skipAuthRedirect: true
  });
}

/**
 * 可选：获取图形验证码
 */
function getCaptchaImage() {
  return request({
    url: '/api/uac/current/captcha/getCaptchaImage',
    method: 'GET',
    params: { _t: Date.now() },
    skipAuthRedirect: true
  });
}

/**
 * Step 2: 获取当前账户绑定的租户/用户列表
 */
function listBoundUsers(options = {}) {
  return request({
    url: '/api/uac/current/user/listUsers',
    method: 'GET',
    skipAuthRedirect: true,
    onResponseMeta: options.onResponseMeta
  });
}

/**
 * Step 3: 绑定具体的租户与用户
 */
function bindTenantUser(userId, tenantId, options = {}) {
  return request({
    url: '/api/uac/current/account/bindUser',
    method: 'POST',
    data: {
      userId: Number(userId),
      tenantId: Number(tenantId)
    },
    skipAuthRedirect: true,
    onResponseMeta: options.onResponseMeta
  });
}

/**
 * Step 4 / 会话校验：获取当前登录账号与用户信息
 */
function getLoginSessionInfo(options = {}) {
  return request({
    url: '/api/uac/current/account/loginSessionInfo',
    method: 'GET',
    skipAuthRedirect: Boolean(options.skipAuthRedirect),
    onResponseMeta: options.onResponseMeta
  });
}

/**
 * 将 listUsers 返回的嵌套结构展平，便于选择默认绑定用户或切换租户
 */
function flattenTenantUsers(tenants) {
  const flat = [];
  if (!Array.isArray(tenants)) return flat;

  tenants.forEach((tenant) => {
    const users = Array.isArray(tenant.userSampleList) ? tenant.userSampleList : [];
    users.forEach((user) => {
      flat.push({
        tenantId: tenant.tenantId,
        tenantName: tenant.tenantName,
        userId: user.userId,
        userName: user.userName
      });
    });
  });
  return flat;
}

function formatNowTime() {
  const now = new Date();
  const pad = (n) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function syncSessionToApp(sessionContent, flatBoundUsers, loginTrace) {
  wx.setStorageSync(STORAGE_KEYS.SESSION_INFO, sessionContent);
  if (Array.isArray(flatBoundUsers)) {
    wx.setStorageSync(STORAGE_KEYS.BOUND_USERS, flatBoundUsers);
  }
  if (Array.isArray(loginTrace)) {
    wx.setStorageSync(STORAGE_KEYS.LOGIN_TRACE, loginTrace);
  }

  const app = getApp();
  if (app && app.globalData) {
    app.globalData.accountInfo = sessionContent.accountInfoVO || null;
    app.globalData.userInfo = sessionContent.userInfoVO || null;
    if (Array.isArray(flatBoundUsers)) {
      app.globalData.boundUsers = flatBoundUsers;
    }
    if (Array.isArray(loginTrace)) {
      app.globalData.loginTrace = loginTrace;
    }
  }
}

/**
 * 完整执行三步登录并校验会话
 * @param {string} username
 * @param {string} password
 * @param {Object} [options]
 * @param {string} [options.captcha]
 * @param {string} [options.captchaSig]
 * @param {Function} [options.onStep] 进度回调 (stepText) => void
 */
async function fullLogin(username, password, options = {}) {
  const notify = typeof options.onStep === 'function' ? options.onStep : () => {};
  const account = String(username || '').trim();
  const loginTrace = [];

  const recordStep = (label) => (meta) => {
    loginTrace.push({
      label,
      method: meta.method,
      url: meta.url,
      statusCode: meta.statusCode,
      setCookies: meta.setCookies || [],
      time: formatNowTime()
    });
  };

  // 清理旧 Cookie，确保全新会话
  clearCookies();

  notify('1/3 Verifying account...');
  const loginRes = await loginAccount(account, password, {
    captcha: options.captcha,
    captchaSig: options.captchaSig,
    onResponseMeta: recordStep('Step 1 · Account Login')
  });
  console.log('[Auth] Step 1 login:', {
    success: loginRes && loginRes.success,
    setCookies: loginTrace[0] && loginTrace[0].setCookies
  });

  notify('2/3 Binding tenant...');
  const listRes = await listBoundUsers({
    onResponseMeta: recordStep('Step 2 · List Users')
  });
  console.log('[Auth] Step 2 listUsers:', listRes);
  const flatUsers = flattenTenantUsers(listRes && listRes.content);
  if (!flatUsers.length) {
    const cookieHint =
      loginTrace[0] && loginTrace[0].setCookies && loginTrace[0].setCookies.length
        ? `cookies=${loginTrace[0].setCookies.length}`
        : 'no Set-Cookie on login';
    throw new Error(`No bound tenant user found (${cookieHint})`);
  }

  const bindCacheKey = `${STORAGE_KEYS.BIND_USER_PREFIX}${account}`;
  const cachedBind = wx.getStorageSync(bindCacheKey);
  let target = flatUsers[0];
  if (cachedBind && cachedBind.userId) {
    const matched = flatUsers.find((item) => item.userId === cachedBind.userId);
    if (matched) target = matched;
  }

  await bindTenantUser(target.userId, target.tenantId, {
    onResponseMeta: recordStep(`Step 3 · Bind User (${target.tenantName}/${target.userName})`)
  });
  wx.setStorageSync(bindCacheKey, {
    userId: target.userId,
    tenantId: target.tenantId
  });
  wx.setStorageSync(STORAGE_KEYS.LAST_ACCOUNT, account);
  wx.setStorageSync(STORAGE_KEYS.LAST_PASSWORD, String(password || ''));
  wx.removeStorageSync(STORAGE_KEYS.MANUAL_LOGOUT);

  notify('3/3 Loading session...');
  const sessionRes = await getLoginSessionInfo({
    skipAuthRedirect: true,
    onResponseMeta: recordStep('Step 4 · Session Info')
  });
  const sessionContent = sessionRes && sessionRes.content;
  if (!sessionContent || !sessionContent.userInfoVO) {
    throw new Error('Session verification failed');
  }

  syncSessionToApp(sessionContent, flatUsers, loginTrace);
  return {
    session: sessionContent,
    boundUsers: flatUsers,
    activeBinding: target,
    loginTrace
  };
}

/**
 * 切换租户/用户上下文（重新执行 bindUser + loginSessionInfo）
 */
async function switchTenantUser(userId, tenantId) {
  await bindTenantUser(userId, tenantId);
  const lastAccount = wx.getStorageSync(STORAGE_KEYS.LAST_ACCOUNT);
  if (lastAccount) {
    wx.setStorageSync(`${STORAGE_KEYS.BIND_USER_PREFIX}${lastAccount}`, {
      userId: Number(userId),
      tenantId: Number(tenantId)
    });
  }

  // 切换租户后清空之前缓存的项目与权限
  wx.removeStorageSync(STORAGE_KEYS.CURRENT_PROJECT);
  wx.removeStorageSync(STORAGE_KEYS.CURRENT_WORKSPACE);
  wx.removeStorageSync(STORAGE_KEYS.PROJECT_PERMISSIONS);

  const sessionRes = await getLoginSessionInfo({ skipAuthRedirect: true });
  const sessionContent = sessionRes && sessionRes.content;
  if (!sessionContent || !sessionContent.userInfoVO) {
    throw new Error('Failed to refresh session after tenant switch');
  }
  syncSessionToApp(sessionContent);
  return sessionContent;
}

/**
 * 退出登录，清理本地 Cookie 与缓存状态
 */
function logout() {
  clearCookies();
  try {
    wx.setStorageSync(STORAGE_KEYS.MANUAL_LOGOUT, true);
  } catch (err) {
    // ignore
  }
  [
    STORAGE_KEYS.SESSION_INFO,
    STORAGE_KEYS.BOUND_USERS,
    STORAGE_KEYS.LOGIN_TRACE,
    STORAGE_KEYS.CURRENT_PROJECT,
    STORAGE_KEYS.CURRENT_WORKSPACE,
    STORAGE_KEYS.PROJECT_PERMISSIONS,
    STORAGE_KEYS.USER_MENUS
  ].forEach((key) => {
    try {
      wx.removeStorageSync(key);
    } catch (err) {
      // ignore
    }
  });

  const app = getApp();
  if (app && typeof app.clearSessionState === 'function') {
    app.clearSessionState();
  }
}

module.exports = {
  loginAccount,
  getLoginFailTimes,
  getCaptchaImage,
  listBoundUsers,
  bindTenantUser,
  getLoginSessionInfo,
  flattenTenantUsers,
  fullLogin,
  switchTenantUser,
  logout
};

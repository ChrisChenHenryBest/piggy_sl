/**
 * 全局配置文件
 *
 * 本地开发阶段：直连数栖 HTTP 地址（需在微信开发者工具中勾选“不校验合法域名”）。
 * 正式发布阶段：请将 BASE_URL 替换为已备案的 HTTPS 网关/BFF 代理域名。
 */
const BASE_URL = 'http://bigdata-dtwave.bghdkj.com';

const REQUEST_TIMEOUT = 15000;
const ACTION_REQUEST_TIMEOUT = 60000;

const STORAGE_KEYS = {
  COOKIES: 'dtwave_cookies',
  LAST_ACCOUNT: 'dtwave_last_account',
  LAST_PASSWORD: 'dtwave_last_password',
  MANUAL_LOGOUT: 'dtwave_manual_logout',
  THEME: 'dtwave_theme',
  SESSION_INFO: 'dtwave_session_info',
  BOUND_USERS: 'dtwave_bound_users',
  LOGIN_TRACE: 'dtwave_login_trace',
  CURRENT_PROJECT: 'dtwave_current_project',
  CURRENT_WORKSPACE: 'dtwave_current_workspace',
  PROJECT_PERMISSIONS: 'dtwave_project_permissions',
  USER_MENUS: 'dtwave_user_menus',
  BIND_USER_PREFIX: 'dtwave_bind_user_'
};

const AUTH_EXPIRED_CODES = ['300001005', '300001006'];

module.exports = {
  BASE_URL,
  REQUEST_TIMEOUT,
  ACTION_REQUEST_TIMEOUT,
  STORAGE_KEYS,
  AUTH_EXPIRED_CODES
};

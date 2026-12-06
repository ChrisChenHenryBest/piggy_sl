/**
 * 全局主题管理工具（light / dark，本地持久化记住上次选择）
 */
const { STORAGE_KEYS } = require('./config');

const VALID_THEMES = {
  light: true,
  dark: true
};

function getTheme() {
  try {
    const saved = wx.getStorageSync(STORAGE_KEYS.THEME);
    if (VALID_THEMES[saved]) return saved;
  } catch (err) {
    // ignore
  }
  return 'light';
}

function applyNativeBarTheme(theme) {
  const isDark = theme === 'dark';
  const bgColor = isDark ? '#0D0E10' : '#F6F4EF';
  const frontColor = isDark ? '#ffffff' : '#000000';

  try {
    wx.setNavigationBarColor({
      frontColor,
      backgroundColor: bgColor,
      animation: { duration: 180, timingFunc: 'easeInOut' }
    });
  } catch (err) {
    // ignore
  }

  try {
    wx.setBackgroundColor({
      backgroundColor: bgColor,
      backgroundColorTop: bgColor,
      backgroundColorBottom: bgColor
    });
  } catch (err) {
    // ignore
  }
}

function setTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light';
  try {
    wx.setStorageSync(STORAGE_KEYS.THEME, next);
  } catch (err) {
    // ignore
  }
  try {
    const app = getApp();
    if (app && app.globalData) {
      app.globalData.theme = next;
    }
  } catch (err) {
    // ignore
  }
  applyNativeBarTheme(next);
  return next;
}

module.exports = {
  getTheme,
  setTheme,
  applyNativeBarTheme
};

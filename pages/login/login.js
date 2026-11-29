const { BASE_URL, STORAGE_KEYS } = require('../../utils/config');
const { hasSessionCookies } = require('../../utils/cookie');
const {
  fullLogin,
  getLoginSessionInfo,
  getCaptchaImage
} = require('../../services/auth');

Page({
  data: {
    baseUrl: BASE_URL,
    username: '',
    password: '',
    focusField: '',
    needCaptcha: false,
    captcha: '',
    captchaSig: '',
    captchaImgUrl: '',
    loading: false,
    stepText: 'Signing in...',
    errorMsg: ''
  },

  onLoad() {
    const lastAccount = wx.getStorageSync(STORAGE_KEYS.LAST_ACCOUNT);
    if (lastAccount) {
      this.setData({ username: lastAccount });
    }
    this.tryAutoResumeSession();
  },

  async tryAutoResumeSession() {
    if (!hasSessionCookies()) return;
    try {
      const res = await getLoginSessionInfo({ skipAuthRedirect: true });
      const content = res && res.content;
      if (content && content.userInfoVO) {
        wx.setStorageSync(STORAGE_KEYS.SESSION_INFO, content);
        const app = getApp();
        if (app && app.globalData) {
          app.globalData.accountInfo = content.accountInfoVO || null;
          app.globalData.userInfo = content.userInfoVO || null;
        }
        wx.reLaunch({ url: '/pages/home/home' });
      }
    } catch (err) {
      // 本地 Cookie 已过期，停留在登录页等待重新登录
    }
  },

  onUsernameInput(e) {
    this.setData({ username: e.detail.value, errorMsg: '' });
  },

  onPasswordInput(e) {
    this.setData({ password: e.detail.value, errorMsg: '' });
  },

  onCaptchaInput(e) {
    this.setData({ captcha: e.detail.value, errorMsg: '' });
  },

  onFocusUsername() {
    this.setData({ focusField: 'username' });
  },

  onFocusPassword() {
    this.setData({ focusField: 'password' });
  },

  onFocusCaptcha() {
    this.setData({ focusField: 'captcha' });
  },

  onBlurField() {
    this.setData({ focusField: '' });
  },

  async refreshCaptcha() {
    try {
      const res = await getCaptchaImage();
      const content = (res && res.content) || {};
      const img = content.image || content.captchaImage || content.img || '';
      const imgUrl = img && !img.startsWith('data:') ? `data:image/png;base64,${img}` : img;
      this.setData({
        needCaptcha: true,
        captchaImgUrl: imgUrl,
        captchaSig: content.captchaSig || content.sig || ''
      });
    } catch (err) {
      this.setData({ errorMsg: `Failed to load captcha: ${err.message}` });
    }
  },

  async onSubmitLogin() {
    const username = String(this.data.username || '').trim();
    const password = String(this.data.password || '');

    if (!username) {
      this.setData({ errorMsg: 'Please enter your account' });
      return;
    }
    if (!password) {
      this.setData({ errorMsg: 'Please enter your password' });
      return;
    }
    if (this.data.needCaptcha && !this.data.captcha.trim()) {
      this.setData({ errorMsg: 'Please enter the captcha' });
      return;
    }

    this.setData({
      loading: true,
      errorMsg: '',
      stepText: 'Signing in...'
    });

    try {
      await fullLogin(username, password, {
        captcha: this.data.needCaptcha ? this.data.captcha.trim() : undefined,
        captchaSig: this.data.needCaptcha ? this.data.captchaSig : undefined,
        onStep: (text) => {
          this.setData({ stepText: text });
        }
      });

      wx.showToast({ title: 'Signed in', icon: 'success', duration: 1000 });
      setTimeout(() => {
        wx.reLaunch({ url: '/pages/home/home' });
      }, 450);
    } catch (err) {
      const msg = (err && err.message) || 'Sign in failed';
      this.setData({ errorMsg: msg });

      if (/验证码|captcha/i.test(msg)) {
        this.refreshCaptcha();
      }
    } finally {
      this.setData({ loading: false });
    }
  }
});

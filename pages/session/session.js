const { STORAGE_KEYS } = require('../../utils/config');
const { getCookieEntries, getCookieHeader } = require('../../utils/cookie');
const { getLoginSessionInfo, logout } = require('../../services/auth');
const {
  DEFAULT_TASK_SEARCH_PARAMS,
  findTaskByExactKeyword,
  formatTaskAttributes
} = require('../../services/scheduler');

function formatTime(date) {
  const pad = (n) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function buildSessionFields(session) {
  const account = (session && session.accountInfoVO) || {};
  const user = (session && session.userInfoVO) || {};
  return [
    { label: 'accountId', value: account.accountId !== undefined ? String(account.accountId) : '-' },
    { label: 'accountName', value: account.accountName || '-' },
    { label: 'tenantId', value: user.tenantId !== undefined ? String(user.tenantId) : '-' },
    { label: 'tenantName', value: user.tenantName || '-' },
    { label: 'userId', value: user.userId !== undefined ? String(user.userId) : '-' },
    { label: 'userName', value: user.userName || '-' },
    { label: 'department', value: user.departmentName || '-' }
  ];
}

Page({
  data: {
    accountInfo: {},
    userInfo: {},
    avatarText: 'U',
    sessionFields: [],
    sessionJsonText: '{}',
    showCookie: false,
    showSession: false,
    showSessionJson: false,
    showTrace: false,
    cookieEntries: [],
    cookieHeader: '',
    loginTrace: [],
    checking: false,
    lastCheckedAt: '',

    // 任务搜索与精准匹配状态
    searchKeyword: DEFAULT_TASK_SEARCH_PARAMS.keyword,
    taskLoading: false,
    taskStatusText: '',
    taskError: '',
    matchedTask: null,
    taskAttrs: [],
    taskJsonText: '',
    showTaskJson: false
  },

  onLoad() {
    this.loadLocalSnapshot();
    this.runTaskSearch();
  },

  onShow() {
    this.loadLocalSnapshot();
  },

  onPullDownRefresh() {
    Promise.all([this.onRefreshSession(), this.runTaskSearch()]).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  loadLocalSnapshot() {
    const app = getApp();
    const cachedSession = wx.getStorageSync(STORAGE_KEYS.SESSION_INFO) || {
      accountInfoVO: (app && app.globalData && app.globalData.accountInfo) || {},
      userInfoVO: (app && app.globalData && app.globalData.userInfo) || {}
    };
    const loginTrace =
      (app && app.globalData && app.globalData.loginTrace && app.globalData.loginTrace.length
        ? app.globalData.loginTrace
        : wx.getStorageSync(STORAGE_KEYS.LOGIN_TRACE)) || [];

    this.applySessionData(cachedSession, loginTrace);
  },

  applySessionData(session, loginTrace) {
    const safeSession = session || {};
    const accountInfo = safeSession.accountInfoVO || {};
    const userInfo = safeSession.userInfoVO || {};
    const displayName = accountInfo.nickname || userInfo.userName || 'U';
    this.setData({
      accountInfo,
      userInfo,
      avatarText: String(displayName).slice(0, 1).toUpperCase(),
      sessionFields: buildSessionFields(safeSession),
      sessionJsonText: JSON.stringify(safeSession, null, 2),
      cookieEntries: getCookieEntries(),
      cookieHeader: getCookieHeader(),
      loginTrace: Array.isArray(loginTrace) ? loginTrace : this.data.loginTrace,
      lastCheckedAt: formatTime(new Date())
    });
  },

  onKeywordInput(e) {
    this.setData({ searchKeyword: e.detail.value });
  },

  onSearchTask() {
    this.runTaskSearch();
  },

  async runTaskSearch() {
    const keyword = String(this.data.searchKeyword || '').trim();
    if (!keyword) {
      this.setData({ taskError: 'Please enter a keyword', taskStatusText: '' });
      return;
    }

    this.setData({
      taskLoading: true,
      taskError: '',
      matchedTask: null,
      taskAttrs: [],
      taskJsonText: '',
      taskStatusText: 'Searching page 1...'
    });

    try {
      const result = await findTaskByExactKeyword({
        ...DEFAULT_TASK_SEARCH_PARAMS,
        keyword,
        onProgress: ({ currentPage, totalPages }) => {
          const suffix = totalPages ? ` / ${totalPages}` : '';
          this.setData({
            taskStatusText: `Searching page ${currentPage}${suffix}...`
          });
        }
      });

      if (result.found && result.task) {
        const attrs = formatTaskAttributes(result.task);
        const jsonText = JSON.stringify(result.task, null, 2);
        const totalHint = result.totalCount !== null ? ` · ${result.totalCount} total` : '';
        this.setData({
          matchedTask: result.task,
          taskAttrs: attrs,
          taskJsonText: jsonText,
          taskStatusText: `Matched on page ${result.matchedPage} (${attrs.length} fields${totalHint})`
        });
      } else {
        this.setData({
          taskError: `Scanned ${result.scannedPages} page(s) (${result.scannedCount} items), no exact match for "${keyword}"`,
          taskStatusText: ''
        });
      }
    } catch (err) {
      if (!err.isAuthExpired) {
        this.setData({
          taskError: err.message || 'Search failed',
          taskStatusText: ''
        });
      }
    } finally {
      this.setData({ taskLoading: false });
    }
  },

  onToggleTaskJson() {
    this.setData({ showTaskJson: !this.data.showTaskJson });
  },

  onCopyTaskJson() {
    if (!this.data.taskJsonText) return;
    wx.setClipboardData({
      data: this.data.taskJsonText,
      success() {
        wx.showToast({ title: 'Copied', icon: 'success' });
      }
    });
  },

  async onRefreshSession() {
    this.setData({ checking: true });
    try {
      const res = await getLoginSessionInfo();
      const content = (res && res.content) || {};
      wx.setStorageSync(STORAGE_KEYS.SESSION_INFO, content);
      const app = getApp();
      if (app && app.globalData) {
        app.globalData.accountInfo = content.accountInfoVO || null;
        app.globalData.userInfo = content.userInfoVO || null;
      }
      this.applySessionData(content, this.data.loginTrace);
      wx.showToast({ title: 'Session valid', icon: 'success' });
    } catch (err) {
      if (!err.isAuthExpired) {
        wx.showToast({ title: err.message || 'Check failed', icon: 'none' });
      }
    } finally {
      this.setData({ checking: false });
    }
  },

  onToggleCookie() {
    this.setData({ showCookie: !this.data.showCookie });
  },

  onToggleSession() {
    this.setData({ showSession: !this.data.showSession });
  },

  onToggleSessionJson() {
    this.setData({ showSessionJson: !this.data.showSessionJson });
  },

  onToggleTrace() {
    this.setData({ showTrace: !this.data.showTrace });
  },

  onCopyCookieHeader() {
    if (!this.data.cookieHeader) {
      wx.showToast({ title: 'No cookie', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: this.data.cookieHeader,
      success() {
        wx.showToast({ title: 'Copied', icon: 'success' });
      }
    });
  },

  onCopySessionJson() {
    wx.setClipboardData({
      data: this.data.sessionJsonText || '{}',
      success() {
        wx.showToast({ title: 'Copied', icon: 'success' });
      }
    });
  },

  onGoProjects() {
    wx.navigateTo({ url: '/pages/projects/projects' });
  },

  onLogout() {
    wx.showModal({
      title: 'Sign Out',
      content: 'Sign out and clear local session?',
      confirmText: 'Sign Out',
      cancelText: 'Cancel',
      success: (res) => {
        if (!res.confirm) return;
        logout();
        wx.reLaunch({ url: '/pages/login/login' });
      }
    });
  }
});

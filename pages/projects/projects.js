const { getLoginSessionInfo, switchTenantUser, logout } = require('../../services/auth');
const { listSimpleProjects, enterProjectBatchContext } = require('../../services/batch');

Page({
  data: {
    accountInfo: {},
    userInfo: {},
    avatarText: 'U',
    boundUsers: [],
    projects: [],
    filteredProjects: [],
    keyword: '',
    loading: true,
    errorMsg: ''
  },

  onLoad() {
    this.initPage();
  },

  onPullDownRefresh() {
    this.loadProjects().finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  async initPage() {
    const app = getApp();
    let userInfo = (app && app.globalData && app.globalData.userInfo) || null;
    let accountInfo = (app && app.globalData && app.globalData.accountInfo) || null;
    const boundUsers = (app && app.globalData && app.globalData.boundUsers) || [];

    if (!userInfo) {
      try {
        const res = await getLoginSessionInfo();
        if (res && res.content) {
          accountInfo = res.content.accountInfoVO || {};
          userInfo = res.content.userInfoVO || {};
          if (app && app.globalData) {
            app.globalData.accountInfo = accountInfo;
            app.globalData.userInfo = userInfo;
          }
        }
      } catch (err) {
        return;
      }
    }

    const displayName =
      (accountInfo && accountInfo.nickname) ||
      (userInfo && userInfo.userName) ||
      'U';

    this.setData({
      accountInfo: accountInfo || {},
      userInfo: userInfo || {},
      boundUsers,
      avatarText: String(displayName).slice(0, 1)
    });

    await this.loadProjects();
  },

  async loadProjects() {
    this.setData({ loading: true, errorMsg: '' });
    try {
      const res = await listSimpleProjects();
      const list = Array.isArray(res && res.content) ? res.content : [];
      this.setData({
        projects: list,
        filteredProjects: this.filterByKeyword(list, this.data.keyword)
      });
    } catch (err) {
      this.setData({ errorMsg: err.message || 'Failed to load projects' });
    } finally {
      this.setData({ loading: false });
    }
  },

  filterByKeyword(list, keyword) {
    const kw = String(keyword || '').trim().toLowerCase();
    if (!kw) return list;
    return list.filter((p) => {
      const name = String(p.projectName || '').toLowerCase();
      const code = String(p.projectCode || '').toLowerCase();
      const id = String(p.projectId || '');
      return name.indexOf(kw) !== -1 || code.indexOf(kw) !== -1 || id.indexOf(kw) !== -1;
    });
  },

  onSearchInput(e) {
    const keyword = e.detail.value;
    this.setData({
      keyword,
      filteredProjects: this.filterByKeyword(this.data.projects, keyword)
    });
  },

  onClearSearch() {
    this.setData({
      keyword: '',
      filteredProjects: this.data.projects
    });
  },

  async onSelectProject(e) {
    const idx = e.currentTarget.dataset.index;
    const project = this.data.filteredProjects[idx];
    if (!project) return;

    wx.showLoading({ title: 'Checking...', mask: true });
    try {
      await enterProjectBatchContext(project);
      wx.hideLoading();
      wx.navigateTo({ url: '/pages/tasks/tasks' });
    } catch (err) {
      wx.hideLoading();
      wx.showModal({
        title: 'Access Denied',
        content: err.message || 'Permission check failed',
        showCancel: false,
        confirmText: 'OK'
      });
    }
  },

  onSwitchTenant() {
    const users = this.data.boundUsers || [];
    if (users.length <= 1) return;

    wx.showActionSheet({
      itemList: users.map((u) => `${u.tenantName} / ${u.userName}`),
      success: async (res) => {
        const target = users[res.tapIndex];
        if (!target) return;
        wx.showLoading({ title: 'Switching...', mask: true });
        try {
          await switchTenantUser(target.userId, target.tenantId);
          wx.hideLoading();
          this.initPage();
        } catch (err) {
          wx.hideLoading();
          wx.showToast({ title: err.message || 'Switch failed', icon: 'none' });
        }
      }
    });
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

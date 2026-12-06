const { STORAGE_KEYS } = require('./utils/config');
const { getTheme } = require('./utils/theme');

App({
  globalData: {
    theme: 'light',
    accountInfo: null,
    userInfo: null,
    boundUsers: [],
    loginTrace: [],
    currentProject: null,
    currentWorkspace: null,
    projectPermissions: [],
    userMenus: []
  },

  onLaunch() {
    this.restoreStateFromStorage();
  },

  restoreStateFromStorage() {
    try {
      this.globalData.theme = getTheme();

      const session = wx.getStorageSync(STORAGE_KEYS.SESSION_INFO);
      if (session) {
        this.globalData.accountInfo = session.accountInfoVO || null;
        this.globalData.userInfo = session.userInfoVO || null;
      }

      const boundUsers = wx.getStorageSync(STORAGE_KEYS.BOUND_USERS);
      if (Array.isArray(boundUsers)) {
        this.globalData.boundUsers = boundUsers;
      }

      const loginTrace = wx.getStorageSync(STORAGE_KEYS.LOGIN_TRACE);
      if (Array.isArray(loginTrace)) {
        this.globalData.loginTrace = loginTrace;
      }

      const currentProject = wx.getStorageSync(STORAGE_KEYS.CURRENT_PROJECT);
      if (currentProject) {
        this.globalData.currentProject = currentProject;
      }

      const currentWorkspace = wx.getStorageSync(STORAGE_KEYS.CURRENT_WORKSPACE);
      if (currentWorkspace) {
        this.globalData.currentWorkspace = currentWorkspace;
      }

      const permissions = wx.getStorageSync(STORAGE_KEYS.PROJECT_PERMISSIONS);
      if (Array.isArray(permissions)) {
        this.globalData.projectPermissions = permissions;
      }
    } catch (err) {
      console.warn('[App] 恢复本地缓存失败:', err);
    }
  },

  /**
   * 对应 PC 端 /batch/5.2.12/main.js 中的 codeInNameSpace(code)
   * 检查当前项目下是否拥有指定 RBAC 权限码，如 "batch:task_execute[x]"
   */
  hasPermission(code) {
    if (!code) return false;
    const list = this.globalData.projectPermissions || [];
    return list.indexOf(code) !== -1;
  },

  clearSessionState() {
    this.globalData.accountInfo = null;
    this.globalData.userInfo = null;
    this.globalData.boundUsers = [];
    this.globalData.loginTrace = [];
    this.globalData.currentProject = null;
    this.globalData.currentWorkspace = null;
    this.globalData.projectPermissions = [];
    this.globalData.userMenus = [];
  }
});

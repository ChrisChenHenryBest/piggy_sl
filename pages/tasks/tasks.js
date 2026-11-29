const { listTaskCatalogs, normalizeCatalogResponse } = require('../../services/batch');

Page({
  data: {
    project: {},
    workspace: {},
    permissions: [],
    showPermissions: false,
    breadcrumbs: [{ name: 'Root', cataId: '' }],
    folders: [],
    tasks: [],
    loading: true,
    errorMsg: ''
  },

  onLoad() {
    const app = getApp();
    const project = app && app.globalData && app.globalData.currentProject;
    const workspace = app && app.globalData && app.globalData.currentWorkspace;
    const permissions = (app && app.globalData && app.globalData.projectPermissions) || [];

    if (!project || !workspace) {
      wx.showToast({ title: 'Select a project first', icon: 'none' });
      wx.navigateBack();
      return;
    }

    wx.setNavigationBarTitle({
      title: `${project.projectName || project.projectCode}`
    });

    this.setData({
      project,
      workspace,
      permissions
    });

    this.loadCatalog('');
  },

  onPullDownRefresh() {
    this.reloadCurrentCatalog().finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  togglePermissions() {
    this.setData({ showPermissions: !this.data.showPermissions });
  },

  async loadCatalog(cataId) {
    const workspaceId = this.data.workspace.workspaceId;
    this.setData({ loading: true, errorMsg: '' });

    try {
      const res = await listTaskCatalogs(workspaceId, cataId);
      const { folders, tasks } = normalizeCatalogResponse(res && res.content);
      this.setData({ folders, tasks });
    } catch (err) {
      this.setData({ errorMsg: err.message || 'Failed to load catalog' });
    } finally {
      this.setData({ loading: false });
    }
  },

  reloadCurrentCatalog() {
    const crumbs = this.data.breadcrumbs;
    const current = crumbs[crumbs.length - 1] || { cataId: '' };
    return this.loadCatalog(current.cataId);
  },

  onOpenFolder(e) {
    const idx = e.currentTarget.dataset.index;
    const folder = this.data.folders[idx];
    if (!folder) return;

    const breadcrumbs = this.data.breadcrumbs.concat([
      { name: folder.name, cataId: folder.id }
    ]);
    this.setData({ breadcrumbs });
    this.loadCatalog(folder.id);
  },

  onTapBreadcrumb(e) {
    const idx = e.currentTarget.dataset.index;
    if (idx === this.data.breadcrumbs.length - 1) return;

    const breadcrumbs = this.data.breadcrumbs.slice(0, idx + 1);
    const target = breadcrumbs[breadcrumbs.length - 1];
    this.setData({ breadcrumbs });
    this.loadCatalog(target.cataId);
  },

  onOpenTask(e) {
    const app = getApp();
    if (app && typeof app.hasPermission === 'function' && !app.hasPermission('batch:task[r]')) {
      wx.showToast({
        title: 'Missing batch:task[r] permission',
        icon: 'none'
      });
      return;
    }

    const idx = e.currentTarget.dataset.index;
    const task = this.data.tasks[idx];
    if (!task) return;

    const workspaceId = this.data.workspace.workspaceId;
    wx.navigateTo({
      url: `/pages/task-detail/task-detail?taskId=${encodeURIComponent(task.id)}&workspaceId=${encodeURIComponent(workspaceId)}&taskName=${encodeURIComponent(task.name)}`
    });
  }
});

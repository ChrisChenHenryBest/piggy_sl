const { getTaskDetail } = require('../../services/batch');
const { decodeBase64Utf8 } = require('../../utils/base64');

const RBAC_DEMO_ACTIONS = [
  { label: 'Run', code: 'batch:task_execute[x]' },
  { label: 'Stop', code: 'batch:task_stop[x]' },
  { label: 'Submit', code: 'batch:task_submit[x]' },
  { label: 'Lock', code: 'batch:task_lock[x]' },
  { label: 'Edit', code: 'batch:task[u]' },
  { label: 'Delete', code: 'batch:task[d]' }
];

Page({
  data: {
    taskId: '',
    workspaceId: '',
    taskName: '',
    detail: {},
    decodedSource: '',
    rbacActions: [],
    loading: true,
    errorMsg: ''
  },

  onLoad(options) {
    const taskId = options.taskId ? decodeURIComponent(options.taskId) : '';
    const workspaceId = options.workspaceId ? decodeURIComponent(options.workspaceId) : '';
    const taskName = options.taskName ? decodeURIComponent(options.taskName) : 'Detail';

    wx.setNavigationBarTitle({ title: taskName });

    const app = getApp();
    const rbacActions = RBAC_DEMO_ACTIONS.map((item) => ({
      ...item,
      allowed: Boolean(app && typeof app.hasPermission === 'function' && app.hasPermission(item.code))
    }));

    this.setData({
      taskId,
      workspaceId,
      taskName,
      rbacActions
    });

    this.loadDetail();
  },

  async loadDetail() {
    this.setData({ loading: true, errorMsg: '' });
    try {
      const res = await getTaskDetail(this.data.taskId, this.data.workspaceId);
      const detail = (res && res.content) || {};
      const decodedSource = detail.source ? decodeBase64Utf8(detail.source) : '';
      this.setData({ detail, decodedSource });
    } catch (err) {
      this.setData({ errorMsg: err.message || 'Failed to load detail' });
    } finally {
      this.setData({ loading: false });
    }
  },

  onCopySource() {
    if (!this.data.decodedSource) return;
    wx.setClipboardData({
      data: this.data.decodedSource,
      success() {
        wx.showToast({ title: 'Copied', icon: 'success' });
      }
    });
  },

  onTapRbacAction(e) {
    const idx = e.currentTarget.dataset.index;
    const action = this.data.rbacActions[idx];
    if (!action) return;

    wx.showModal({
      title: `Authorized: ${action.label}`,
      content: `Permission code: ${action.code} (read-only mode).`,
      showCancel: false,
      confirmText: 'OK'
    });
  }
});

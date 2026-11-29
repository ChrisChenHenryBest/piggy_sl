const { logout } = require('../../services/auth');
const {
  FLOW_OPTIONS,
  getBusinessIdByFlow,
  DEFAULT_TASK_SEARCH_PARAMS,
  MAX_INSTANCE_PAGES,
  getTodayRangeMs,
  findTaskByExactKeyword,
  searchTaskInstances,
  rerunDownStreamFailed,
  extractPageInfo,
  normalizeInstanceItem
} = require('../../services/scheduler');

Page({
  data: {
    navTop: 48,
    navBarHeight: 88,

    flowOptions: FLOW_OPTIONS,
    selectedFlowIndex: 0,
    selectedFlow: FLOW_OPTIONS[0],
    selectedStage: 'start',

    businessId: getBusinessIdByFlow(FLOW_OPTIONS[0]),
    taskId: '',
    taskName: '',
    todayRange: null,

    instances: [],
    currentPage: 0,
    maxPages: MAX_INSTANCE_PAGES,
    hasMore: false,

    loading: false,
    loadingText: '',
    loadingMore: false,
    refreshing: false,
    errorMsg: '',
    errorDetail: '',

    pigToastVisible: false,
    pigToastText: 'Rerun succeeded'
  },

  requestSeq: 0,
  pigToastTimer: null,

  onLoad() {
    this.initCustomNavBar();
    this.loadFlowInstances(0);
  },

  onUnload() {
    if (this.pigToastTimer) {
      clearTimeout(this.pigToastTimer);
      this.pigToastTimer = null;
    }
  },

  showPigToast(text, duration = 2200) {
    if (this.pigToastTimer) {
      clearTimeout(this.pigToastTimer);
    }
    this.setData({
      pigToastVisible: true,
      pigToastText: text || 'Rerun succeeded'
    });
    this.pigToastTimer = setTimeout(() => {
      this.pigToastTimer = null;
      this.setData({ pigToastVisible: false });
    }, duration);
  },

  onHidePigToast() {
    if (this.pigToastTimer) {
      clearTimeout(this.pigToastTimer);
      this.pigToastTimer = null;
    }
    this.setData({ pigToastVisible: false });
  },

  initCustomNavBar() {
    try {
      const menuRect = wx.getMenuButtonBoundingClientRect();
      if (menuRect && menuRect.top && menuRect.height) {
        this.setData({
          navTop: menuRect.top,
          navBarHeight: menuRect.top + menuRect.height + 8
        });
      }
    } catch (err) {
      // 使用默认安全高度
    }
  },

  onFlowChange(e) {
    const idx = Number(e.detail.value);
    if (Number.isNaN(idx) || idx < 0 || idx >= FLOW_OPTIONS.length) return;
    this.setData({
      selectedFlowIndex: idx,
      selectedFlow: FLOW_OPTIONS[idx]
    });
    this.loadFlowInstances(idx, { stage: this.data.selectedStage });
  },

  onStageChange(e) {
    const stage = e.currentTarget.dataset.stage;
    if (stage !== 'start' && stage !== 'end') return;
    if (stage === this.data.selectedStage) return;
    this.setData({ selectedStage: stage });
    this.loadFlowInstances(this.data.selectedFlowIndex, { stage });
  },

  onRetry() {
    this.loadFlowInstances(this.data.selectedFlowIndex, { stage: this.data.selectedStage });
  },

  onRefresh() {
    this.setData({ refreshing: true });
    this.loadFlowInstances(this.data.selectedFlowIndex, {
      stage: this.data.selectedStage,
      silentLoading: true
    }).finally(() => {
      this.setData({ refreshing: false });
    });
  },

  /**
   * 完整两步查询：
   * 1) 调「任务信息接口」翻页精准匹配 "{flow_name}_{start|end}" 拿到 taskId
   * 2) 调「任务实例接口」获取该 taskId 当天第 1 页实例列表
   */
  async loadFlowInstances(flowIndex, options = {}) {
    const flowName = FLOW_OPTIONS[flowIndex] || FLOW_OPTIONS[0];
    const stage = options.stage || this.data.selectedStage || 'start';
    const businessId = getBusinessIdByFlow(flowName);
    const targetKeyword = `${flowName}_${stage}`;
    const seq = ++this.requestSeq;

    if (!options.silentLoading) {
      this.setData({
        businessId,
        loading: true,
        loadingText: `Matching ${targetKeyword}...`,
        errorMsg: '',
        errorDetail: '',
        instances: [],
        currentPage: 0,
        hasMore: false
      });
    } else {
      this.setData({ businessId, errorMsg: '', errorDetail: '' });
    }

    try {
      const taskResult = await findTaskByExactKeyword({
        businessId,
        showType: DEFAULT_TASK_SEARCH_PARAMS.showType,
        projectId: DEFAULT_TASK_SEARCH_PARAMS.projectId,
        workspaceId: DEFAULT_TASK_SEARCH_PARAMS.workspaceId,
        expired: false,
        keyword: targetKeyword,
        pageSize: 10,
        onProgress: ({ currentPage }) => {
          if (seq !== this.requestSeq || options.silentLoading) return;
          this.setData({
            loadingText: `Searching page ${currentPage}...`
          });
        }
      });

      if (seq !== this.requestSeq) return;

      if (!taskResult.found || !taskResult.task) {
        const parts = [
          `keyword=${targetKeyword}`,
          `businessId=${businessId}`,
          `Scanned ${taskResult.scannedPages} page(s) / ${taskResult.scannedCount} item(s)`
        ];
        if (taskResult.sampleNames && taskResult.sampleNames.length) {
          parts.push(`Samples: ${taskResult.sampleNames.join(', ')}`);
        } else if (taskResult.contentKeys && taskResult.contentKeys.length) {
          parts.push(`Keys: ${taskResult.contentKeys.join(', ')}`);
        }
        this.setData({
          loading: false,
          instances: [],
          taskId: '',
          taskName: targetKeyword,
          hasMore: false,
          errorMsg: `Task not found: ${targetKeyword}`,
          errorDetail: parts.join('\n')
        });
        return;
      }

      if (!taskResult.taskId) {
        this.setData({
          loading: false,
          instances: [],
          taskId: '',
          taskName: targetKeyword,
          hasMore: false,
          errorMsg: `Matched ${targetKeyword}, missing taskId`,
          errorDetail: `Fields: ${Object.keys(taskResult.task).join(', ')}`
        });
        return;
      }

      const taskId = taskResult.taskId;
      const taskName = taskResult.taskName || targetKeyword;
      const todayRange = getTodayRangeMs();

      if (!options.silentLoading) {
        this.setData({ loadingText: 'Loading instances...' });
      }

      const pageData = await this.fetchInstancePage({
        businessId,
        taskId,
        taskName,
        todayRange,
        page: 1,
        baseCount: 0
      });

      if (seq !== this.requestSeq) return;

      this.setData({
        businessId,
        taskId,
        taskName,
        todayRange,
        instances: pageData.items,
        currentPage: 1,
        hasMore: pageData.hasMore,
        loading: false,
        errorMsg: ''
      });
    } catch (err) {
      if (seq !== this.requestSeq) return;
      if (!err.isAuthExpired) {
        this.setData({
          loading: false,
          errorMsg: err.message || 'Load failed'
        });
      }
    }
  },

  /**
   * 滑动到底部加载下一页，最多翻至第 10 页
   */
  async onLoadMore() {
    if (
      this.data.loading ||
      this.data.loadingMore ||
      !this.data.hasMore ||
      !this.data.taskId ||
      this.data.currentPage >= MAX_INSTANCE_PAGES
    ) {
      return;
    }

    const nextPage = this.data.currentPage + 1;
    const seq = this.requestSeq;
    const todayRange = this.data.todayRange || getTodayRangeMs();
    const businessId = this.data.businessId || getBusinessIdByFlow(this.data.selectedFlow);

    this.setData({ loadingMore: true });

    try {
      const pageData = await this.fetchInstancePage({
        businessId,
        taskId: this.data.taskId,
        taskName: this.data.taskName,
        todayRange,
        page: nextPage,
        baseCount: this.data.instances.length
      });

      if (seq !== this.requestSeq) return;

      const merged = this.data.instances.concat(pageData.items);
      this.setData({
        instances: merged,
        currentPage: nextPage,
        hasMore: pageData.hasMore && nextPage < MAX_INSTANCE_PAGES
      });
    } catch (err) {
      if (seq !== this.requestSeq) return;
      if (!err.isAuthExpired) {
        wx.showToast({ title: err.message || 'Failed to load more', icon: 'none' });
      }
    } finally {
      if (seq === this.requestSeq) {
        this.setData({ loadingMore: false });
      }
    }
  },

  async fetchInstancePage({ businessId, taskId, taskName, todayRange, page, baseCount }) {
    const pageSize = 10;
    const res = await searchTaskInstances({
      taskId,
      businessId,
      projectId: DEFAULT_TASK_SEARCH_PARAMS.projectId,
      workspaceId: DEFAULT_TASK_SEARCH_PARAMS.workspaceId,
      startTime: todayRange.startTime,
      endTime: todayRange.endTime,
      currentPage: page,
      pageSize
    });

    const { list, totalCount, totalPages } = extractPageInfo(res, pageSize);
    const items = list.map((raw, idx) =>
      normalizeInstanceItem(raw, taskName, baseCount + idx)
    );

    let hasMore = false;
    if (page < MAX_INSTANCE_PAGES && list.length > 0) {
      if (totalPages !== null) {
        hasMore = page < totalPages;
      } else if (totalCount !== null) {
        hasMore = page * pageSize < totalCount;
      } else {
        hasMore = list.length >= pageSize;
      }
    }

    return { items, hasMore };
  },

  /**
   * 点击列表项 / 右侧 detail，展开或收起该任务更明细信息
   */
  onToggleDetail(e) {
    const idx = e.currentTarget.dataset.index;
    const item = this.data.instances[idx];
    if (!item) return;

    const key = `instances[${idx}].expanded`;
    this.setData({
      [key]: !item.expanded
    });
  },

  async onRerunDownStreamFailed(e) {
    const idx = e.currentTarget.dataset.index;
    const item = this.data.instances[idx];
    if (!item || item.rerunning) return;

    if (!item.taskInstance) {
      wx.showToast({ title: 'Missing taskInstance', icon: 'none' });
      return;
    }

    const loadingKey = `instances[${idx}].rerunning`;
    this.setData({ [loadingKey]: true });

    try {
      const res = await rerunDownStreamFailed(item.taskInstance);
      const isOk =
        res &&
        res.success === true &&
        String(res.code) === '0' &&
        res.content === true;

      if (isOk) {
        this.showPigToast('Rerun succeeded', 2200);
      } else {
        wx.showToast({
          title: (res && res.message) || 'Rerun failed',
          icon: 'none',
          duration: 2200
        });
      }
    } catch (err) {
      if (!err.isAuthExpired) {
        wx.showToast({
          title: (err && err.message) || 'Rerun failed',
          icon: 'none',
          duration: 2200
        });
      }
    } finally {
      if (this.data.instances[idx] && this.data.instances[idx].uniqueKey === item.uniqueKey) {
        this.setData({ [loadingKey]: false });
      }
    }
  },

  onSetSuccess() {
    wx.showToast({ title: 'Not configured yet', icon: 'none' });
  },

  onStopIt() {
    wx.showToast({ title: 'Not configured yet', icon: 'none' });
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

const { STORAGE_KEYS } = require('../../utils/config');
const { getTheme, setTheme, applyNativeBarTheme } = require('../../utils/theme');
const { getLoginSessionInfo, logout } = require('../../services/auth');
const { listProjectMembers } = require('../../services/batch');
const {
  FLOW_OPTIONS,
  getBusinessIdByFlow,
  DEFAULT_TASK_SEARCH_PARAMS,
  OFL_DEFAULT_CONFIG,
  MAX_INSTANCE_PAGES,
  getTodayRangeMs,
  searchBatchTasks,
  findTaskByExactKeyword,
  searchTaskInstances,
  rerunDownStreamFailed,
  stopTaskInstance,
  setTaskInstanceSuccess,
  extractPageInfo,
  extractTaskId,
  extractTaskName,
  normalizeInstanceItem
} = require('../../services/scheduler');

function extractMemberRoles(memberListRes, userId, userName) {
  const container = memberListRes && memberListRes.content;
  const members = Array.isArray(container)
    ? container
    : container && Array.isArray(container.list)
      ? container.list
      : container && Array.isArray(container.data)
        ? container.data
        : [];

  if (!members.length) return [];

  const matched = members.find((m) => {
    if (!m || typeof m !== 'object') return false;
    if (userId !== undefined && userId !== null && String(m.userId) === String(userId)) {
      return true;
    }
    if (userName && (m.userName === userName || m.accountName === userName)) {
      return true;
    }
    return false;
  });

  if (!matched) return [];

  const rawRoles = matched.memberRoles || matched.roles || matched.roleList || [];
  if (typeof rawRoles === 'string' && rawRoles.trim()) {
    return [rawRoles.trim()];
  }
  if (!Array.isArray(rawRoles)) return [];

  return rawRoles
    .map((r) => {
      if (typeof r === 'string') return r.trim();
      if (r && typeof r === 'object') {
        return String(r.roleName || r.name || r.code || '').trim();
      }
      return '';
    })
    .filter(Boolean);
}

Page({
  data: {
    navTop: 48,
    navBarHeight: 88,

    theme: 'light',
    activeTab: 'BGY-RT',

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

    // BGY-OFL 离线查询状态
    oflDefaultKeyword: OFL_DEFAULT_CONFIG.defaultKeyword,
    oflKeyword: '',
    oflActiveKeyword: '',
    oflInputFocused: false,
    oflLoaded: false,
    oflTasks: [],
    oflTodayRange: null,
    oflInstances: [],
    oflPagingMode: 'task',
    oflCurrentPage: 0,
    oflTotalPages: 0,
    oflHasMore: false,
    oflLoading: false,
    oflLoadingText: '',
    oflLoadingMore: false,
    oflRefreshing: false,
    oflErrorMsg: '',

    // MY-CONF 账号信息（账户名、角色与主题切换）
    confLoading: false,
    confRefreshing: false,
    confLoaded: false,
    confProfile: {
      avatarText: 'U',
      accountName: '-',
      subLine: '',
      roleText: '-',
      tenantName: ''
    },

    pigToastVisible: false,
    pigToastText: 'Rerun succeeded'
  },

  requestSeq: 0,
  oflRequestSeq: 0,
  pigToastTimer: null,

  onLoad() {
    this.syncTheme();
    this.initCustomNavBar();
    this.loadFlowInstances(0);
  },

  onShow() {
    this.syncTheme();
  },

  syncTheme() {
    const theme = getTheme();
    this.setData({ theme });
    applyNativeBarTheme(theme);
  },

  onThemeChange(e) {
    const nextTheme = e.currentTarget.dataset.theme;
    if (nextTheme !== 'light' && nextTheme !== 'dark') return;
    if (nextTheme === this.data.theme) return;
    const applied = setTheme(nextTheme);
    this.setData({ theme: applied });
  },

  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (!tab || tab === this.data.activeTab) return;
    this.setData({ activeTab: tab });
    if (tab === 'BGY-OFL' && !this.data.oflLoaded) {
      this.loadOflInstances();
    } else if (tab === 'MY-CONF' && !this.data.confLoaded) {
      this.loadMyConf();
    }
  },

  onRefreshConf() {
    this.setData({ confRefreshing: true });
    this.loadMyConf({ forceRefresh: true }).finally(() => {
      this.setData({ confRefreshing: false });
    });
  },

  async loadMyConf(options = {}) {
    if (this.data.confLoading && !options.forceRefresh) return;
    this.setData({ confLoading: true });

    try {
      const app = getApp();
      const projectId = DEFAULT_TASK_SEARCH_PARAMS.projectId;

      let session = null;
      if (!options.forceRefresh) {
        session = wx.getStorageSync(STORAGE_KEYS.SESSION_INFO) || null;
      }
      if (!session || !session.userInfoVO) {
        const sessionRes = await getLoginSessionInfo().catch(() => null);
        if (sessionRes && sessionRes.content) {
          session = sessionRes.content;
          wx.setStorageSync(STORAGE_KEYS.SESSION_INFO, session);
          if (app && app.globalData) {
            app.globalData.accountInfo = session.accountInfoVO || null;
            app.globalData.userInfo = session.userInfoVO || null;
          }
        }
      }

      const accountInfo = (session && session.accountInfoVO) || (app && app.globalData && app.globalData.accountInfo) || {};
      const userInfo = (session && session.userInfoVO) || (app && app.globalData && app.globalData.userInfo) || {};

      const memberRes = await listProjectMembers(projectId).catch(() => null);

      const accountName =
        accountInfo.accountName ||
        userInfo.userName ||
        wx.getStorageSync(STORAGE_KEYS.LAST_ACCOUNT) ||
        '-';
      const tenantName = userInfo.tenantName || '';
      const subParts = [];
      if (userInfo.departmentName) subParts.push(userInfo.departmentName);
      if (accountInfo.mobile) subParts.push(accountInfo.mobile);

      const memberRoles = extractMemberRoles(memberRes, userInfo.userId, userInfo.userName);
      const fallbackRole =
        userInfo.roleName ||
        (Array.isArray(userInfo.roles) ? userInfo.roles.join(', ') : '') ||
        tenantName ||
        '-';
      const roleText = memberRoles.length ? memberRoles.join(' / ') : fallbackRole;

      const avatarSource = accountInfo.nickname || accountName || 'U';

      this.setData({
        confLoaded: true,
        confProfile: {
          avatarText: String(avatarSource).slice(0, 1).toUpperCase(),
          accountName,
          subLine: subParts.join(' · '),
          roleText,
          tenantName
        }
      });
    } finally {
      this.setData({ confLoading: false });
    }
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
        baseCount: 0,
        animate: true,
        batchId: seq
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
        baseCount: this.data.instances.length,
        animate: false,
        batchId: seq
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

  async fetchInstancePage({
    businessId,
    taskId,
    taskName,
    todayRange,
    page,
    baseCount,
    animate = false,
    batchId = 0
  }) {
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
    const items = list.map((raw, idx) => {
      const normalized = normalizeInstanceItem(raw, taskName, baseCount + idx);
      return Object.assign(normalized, {
        uniqueKey: `${batchId}_${normalized.uniqueKey}`,
        animateIn: Boolean(animate),
        animDelay: animate ? idx * 65 : 0
      });
    });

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

  /* ======================================================
   * BGY-OFL 离线任务查询与实例列表（不要求精准匹配，支持多 taskId）
   * ====================================================== */
  onOflKeywordInput(e) {
    this.setData({ oflKeyword: e.detail.value });
  },

  onOflClearKeyword() {
    this.setData({ oflKeyword: '' });
  },

  onOflInputFocus() {
    this.setData({ oflInputFocused: true });
  },

  onOflInputBlur() {
    this.setData({ oflInputFocused: false });
  },

  onOflSearch() {
    this.loadOflInstances({ fillDefaultOnEmpty: true });
  },

  onOflRetry() {
    this.loadOflInstances();
  },

  onOflRefresh() {
    this.setData({ oflRefreshing: true });
    this.loadOflInstances({ silentLoading: true }).finally(() => {
      this.setData({ oflRefreshing: false });
    });
  },

  async fetchOflTaskBatchPage({ keyword, businessId, page, pageSize }) {
    const taskRes = await searchBatchTasks({
      businessId,
      showType: OFL_DEFAULT_CONFIG.showType,
      keyword,
      projectId: OFL_DEFAULT_CONFIG.projectId,
      workspaceId: OFL_DEFAULT_CONFIG.workspaceId,
      expired: OFL_DEFAULT_CONFIG.expired,
      currentPage: page,
      pageSize
    });

    const { list, totalCount, totalPages, hasNextPage } = extractPageInfo(taskRes, pageSize);
    const seenTaskIds = {};
    const tasks = [];

    list.forEach((raw) => {
      const tid = extractTaskId(raw);
      if (tid && !seenTaskIds[tid]) {
        seenTaskIds[tid] = true;
        tasks.push({
          taskId: tid,
          taskName: extractTaskName(raw) || keyword,
          hasMore: true
        });
      }
    });

    let taskHasMore = false;
    if (list.length > 0) {
      if (hasNextPage === true) {
        taskHasMore = true;
      } else if (hasNextPage === false) {
        taskHasMore = false;
      } else if (totalPages !== null) {
        taskHasMore = page < totalPages;
      } else if (totalCount !== null) {
        taskHasMore = page * pageSize < totalCount;
      } else {
        taskHasMore = list.length >= pageSize;
      }
    }

    return {
      tasks,
      taskHasMore,
      totalPages: totalPages || 0
    };
  },

  async loadOflInstances(options = {}) {
    let keyword = String(this.data.oflKeyword || '').trim();
    if (!keyword) {
      keyword = OFL_DEFAULT_CONFIG.defaultKeyword;
      if (options.fillDefaultOnEmpty) {
        this.setData({ oflKeyword: keyword });
      }
    }

    const seq = ++this.oflRequestSeq;
    const businessId = OFL_DEFAULT_CONFIG.businessId;
    const pageSize = OFL_DEFAULT_CONFIG.pageSize;

    if (!options.silentLoading) {
      this.setData({
        oflLoaded: true,
        oflActiveKeyword: keyword,
        oflLoading: true,
        oflLoadingText: 'Searching tasks...',
        oflErrorMsg: '',
        oflInstances: [],
        oflTasks: [],
        oflPagingMode: 'task',
        oflCurrentPage: 0,
        oflTotalPages: 0,
        oflHasMore: false
      });
    } else {
      this.setData({ oflLoaded: true, oflActiveKeyword: keyword, oflErrorMsg: '' });
    }

    try {
      const todayRange = getTodayRangeMs();
      let taskPage = 1;
      let batch = await this.fetchOflTaskBatchPage({
        keyword,
        businessId,
        page: taskPage,
        pageSize
      });

      if (seq !== this.oflRequestSeq) return;

      if (!batch.tasks.length) {
        this.setData({
          oflLoading: false,
          oflTasks: [],
          oflInstances: [],
          oflHasMore: false,
          oflErrorMsg: `No tasks found: ${keyword}`
        });
        return;
      }

      if (!options.silentLoading) {
        this.setData({ oflLoadingText: 'Loading instances...' });
      }

      let pageData = await this.fetchOflInstancePage({
        tasks: batch.tasks,
        businessId,
        todayRange,
        page: 1,
        baseCount: 0,
        animate: true,
        batchId: seq,
        existingKeys: {}
      });

      if (seq !== this.oflRequestSeq) return;

      // 如果第 1 页任务当天都无实例但后面还有更多任务页，自动顺延查找直到找到实例或无更多页
      let skipCount = 0;
      while (!pageData.items.length && batch.taskHasMore && skipCount < 5) {
        taskPage += 1;
        skipCount += 1;
        batch = await this.fetchOflTaskBatchPage({
          keyword,
          businessId,
          page: taskPage,
          pageSize
        });
        if (seq !== this.oflRequestSeq) return;
        if (!batch.tasks.length) break;

        pageData = await this.fetchOflInstancePage({
          tasks: batch.tasks,
          businessId,
          todayRange,
          page: 1,
          baseCount: 0,
          animate: true,
          batchId: seq,
          existingKeys: {}
        });
        if (seq !== this.oflRequestSeq) return;
      }

      // 多页任务按 task 页翻页输出全部；单页任务按 instance 页翻页（最多 10 页，与 BGY-RT 一致）
      const pagingMode = batch.taskHasMore ? 'task' : 'instance';
      const hasMore =
        pagingMode === 'task'
          ? batch.taskHasMore
          : pageData.hasMore;
      const totalPages =
        pagingMode === 'task'
          ? batch.totalPages
          : MAX_INSTANCE_PAGES;

      this.setData({
        oflTasks: pageData.updatedTasks,
        oflTodayRange: todayRange,
        oflInstances: pageData.items,
        oflPagingMode: pagingMode,
        oflCurrentPage: pagingMode === 'task' ? taskPage : 1,
        oflTotalPages: totalPages,
        oflHasMore: hasMore,
        oflLoading: false,
        oflErrorMsg: ''
      });
    } catch (err) {
      if (seq !== this.oflRequestSeq) return;
      if (!err.isAuthExpired) {
        this.setData({
          oflLoading: false,
          oflErrorMsg: err.message || 'Load failed'
        });
      }
    }
  },

  async onOflLoadMore() {
    if (
      this.data.oflLoading ||
      this.data.oflLoadingMore ||
      !this.data.oflHasMore
    ) {
      return;
    }

    const mode = this.data.oflPagingMode || 'task';
    if (mode === 'instance' && (!this.data.oflTasks.length || this.data.oflCurrentPage >= MAX_INSTANCE_PAGES)) {
      return;
    }

    const seq = this.oflRequestSeq;
    const todayRange = this.data.oflTodayRange || getTodayRangeMs();
    const businessId = OFL_DEFAULT_CONFIG.businessId;
    const pageSize = OFL_DEFAULT_CONFIG.pageSize;

    const existingKeys = {};
    this.data.oflInstances.forEach((it) => {
      if (it.taskInstance) existingKeys[it.taskInstance] = true;
    });

    this.setData({ oflLoadingMore: true });

    try {
      if (mode === 'task') {
        const keyword = this.data.oflActiveKeyword || OFL_DEFAULT_CONFIG.defaultKeyword;
        let nextTaskPage = this.data.oflCurrentPage + 1;
        let appended = [];
        let taskHasMore = true;
        let totalPages = this.data.oflTotalPages || 0;
        let hops = 0;

        while (hops < 3) {
          hops += 1;
          const batch = await this.fetchOflTaskBatchPage({
            keyword,
            businessId,
            page: nextTaskPage,
            pageSize
          });
          if (seq !== this.oflRequestSeq) return;

          taskHasMore = batch.taskHasMore;
          if (batch.totalPages) totalPages = batch.totalPages;
          if (!batch.tasks.length) {
            taskHasMore = false;
            break;
          }

          const pageData = await this.fetchOflInstancePage({
            tasks: batch.tasks,
            businessId,
            todayRange,
            page: 1,
            baseCount: this.data.oflInstances.length + appended.length,
            animate: false,
            batchId: seq,
            existingKeys
          });
          if (seq !== this.oflRequestSeq) return;

          pageData.items.forEach((it) => {
            if (it.taskInstance) existingKeys[it.taskInstance] = true;
            appended.push(it);
          });

          if (appended.length > 0 || !taskHasMore) break;
          nextTaskPage += 1;
        }

        this.setData({
          oflInstances: this.data.oflInstances.concat(appended),
          oflCurrentPage: nextTaskPage,
          oflTotalPages: totalPages,
          oflHasMore: taskHasMore
        });
      } else {
        const nextPage = this.data.oflCurrentPage + 1;
        const pageData = await this.fetchOflInstancePage({
          tasks: this.data.oflTasks,
          businessId,
          todayRange,
          page: nextPage,
          baseCount: this.data.oflInstances.length,
          animate: false,
          batchId: seq,
          existingKeys
        });

        if (seq !== this.oflRequestSeq) return;

        this.setData({
          oflTasks: pageData.updatedTasks,
          oflInstances: this.data.oflInstances.concat(pageData.items),
          oflCurrentPage: nextPage,
          oflHasMore: pageData.hasMore && nextPage < MAX_INSTANCE_PAGES
        });
      }
    } catch (err) {
      if (seq !== this.oflRequestSeq) return;
      if (!err.isAuthExpired) {
        wx.showToast({ title: err.message || 'Failed to load more', icon: 'none' });
      }
    } finally {
      if (seq === this.oflRequestSeq) {
        this.setData({ oflLoadingMore: false });
      }
    }
  },

  async fetchOflInstancePage({
    tasks,
    businessId,
    todayRange,
    page,
    baseCount,
    animate = false,
    batchId = 0,
    existingKeys = {}
  }) {
    const pageSize = OFL_DEFAULT_CONFIG.pageSize;
    const activeTasks = tasks.filter((t) => t.hasMore);

    const results = await Promise.all(
      activeTasks.map((t) =>
        searchTaskInstances({
          taskId: t.taskId,
          businessId,
          projectId: OFL_DEFAULT_CONFIG.projectId,
          workspaceId: OFL_DEFAULT_CONFIG.workspaceId,
          startTime: todayRange.startTime,
          endTime: todayRange.endTime,
          currentPage: page,
          pageSize
        })
          .then((res) => ({ task: t, res }))
          .catch(() => ({ task: t, res: null }))
      )
    );

    const taskMoreMap = {};
    const mergedItems = [];
    const seen = Object.assign({}, existingKeys);

    results.forEach(({ task, res }) => {
      if (!res) {
        taskMoreMap[task.taskId] = false;
        return;
      }
      const { list, totalCount, totalPages } = extractPageInfo(res, pageSize);

      let taskHasMore = false;
      if (page < MAX_INSTANCE_PAGES && list.length > 0) {
        if (totalPages !== null) {
          taskHasMore = page < totalPages;
        } else if (totalCount !== null) {
          taskHasMore = page * pageSize < totalCount;
        } else {
          taskHasMore = list.length >= pageSize;
        }
      }
      taskMoreMap[task.taskId] = taskHasMore;

      list.forEach((raw) => {
        const idx = mergedItems.length;
        const normalized = normalizeInstanceItem(raw, task.taskName, baseCount + idx);
        if (normalized.taskInstance && seen[normalized.taskInstance]) {
          return;
        }
        if (normalized.taskInstance) {
          seen[normalized.taskInstance] = true;
        }
        mergedItems.push(
          Object.assign(normalized, {
            uniqueKey: `ofl_${batchId}_${task.taskId}_${normalized.uniqueKey}`,
            animateIn: Boolean(animate),
            animDelay: animate ? idx * 65 : 0
          })
        );
      });
    });

    const updatedTasks = tasks.map((t) => ({
      taskId: t.taskId,
      taskName: t.taskName,
      hasMore: taskMoreMap[t.taskId] !== undefined ? taskMoreMap[t.taskId] : false
    }));

    const hasMore =
      page < MAX_INSTANCE_PAGES && updatedTasks.some((t) => t.hasMore);

    return { items: mergedItems, updatedTasks, hasMore };
  },

  /**
   * 点击列表项 / 右侧 more，展开或收起该任务更明细信息（同时支持 BGY-RT 与 BGY-OFL）
   */
  onToggleDetail(e) {
    const idx = e.currentTarget.dataset.index;
    const listKey = e.currentTarget.dataset.list || 'instances';
    const list = this.data[listKey] || [];
    const item = list[idx];
    if (!item) return;

    const key = `${listKey}[${idx}].expanded`;
    this.setData({
      [key]: !item.expanded
    });
  },

  async onRerunDownStreamFailed(e) {
    const idx = e.currentTarget.dataset.index;
    const listKey = e.currentTarget.dataset.list || 'instances';
    const list = this.data[listKey] || [];
    const item = list[idx];
    if (!item || item.rerunning) return;

    if (!item.taskInstance) {
      wx.showToast({ title: 'Missing taskInstance', icon: 'none' });
      return;
    }

    const loadingKey = `${listKey}[${idx}].rerunning`;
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
      const currentList = this.data[listKey] || [];
      if (currentList[idx] && currentList[idx].uniqueKey === item.uniqueKey) {
        this.setData({ [loadingKey]: false });
      }
    }
  },

  async onSetSuccess(e) {
    const idx = e.currentTarget.dataset.index;
    const listKey = e.currentTarget.dataset.list || 'instances';
    const list = this.data[listKey] || [];
    const item = list[idx];
    if (!item || item.settingSuccess) return;

    if (!item.taskInstance) {
      wx.showToast({ title: 'Missing taskInstance', icon: 'none' });
      return;
    }

    const loadingKey = `${listKey}[${idx}].settingSuccess`;
    this.setData({ [loadingKey]: true });

    try {
      const res = await setTaskInstanceSuccess(item.taskInstance);
      const isOk =
        res &&
        res.success === true &&
        String(res.code) === '0' &&
        res.content === true;

      if (isOk) {
        this.showPigToast('Set success succeeded', 2200);
      } else {
        wx.showToast({
          title: (res && res.message) || 'Set success failed',
          icon: 'none',
          duration: 2200
        });
      }
    } catch (err) {
      if (!err.isAuthExpired) {
        wx.showToast({
          title: (err && err.message) || 'Set success failed',
          icon: 'none',
          duration: 2200
        });
      }
    } finally {
      const currentList = this.data[listKey] || [];
      if (currentList[idx] && currentList[idx].uniqueKey === item.uniqueKey) {
        this.setData({ [loadingKey]: false });
      }
    }
  },

  async onStopIt(e) {
    const idx = e.currentTarget.dataset.index;
    const listKey = e.currentTarget.dataset.list || 'instances';
    const list = this.data[listKey] || [];
    const item = list[idx];
    if (!item || item.stopping) return;

    if (!item.taskInstance) {
      wx.showToast({ title: 'Missing taskInstance', icon: 'none' });
      return;
    }

    const loadingKey = `${listKey}[${idx}].stopping`;
    this.setData({ [loadingKey]: true });

    try {
      const res = await stopTaskInstance(item.taskInstance);
      const isOk =
        res &&
        res.success === true &&
        String(res.code) === '0' &&
        res.content === true;

      if (isOk) {
        this.showPigToast('Stop succeeded', 2200);
      } else {
        wx.showToast({
          title: (res && res.message) || 'Stop failed',
          icon: 'none',
          duration: 2200
        });
      }
    } catch (err) {
      if (!err.isAuthExpired) {
        wx.showToast({
          title: (err && err.message) || 'Stop failed',
          icon: 'none',
          duration: 2200
        });
      }
    } finally {
      const currentList = this.data[listKey] || [];
      if (currentList[idx] && currentList[idx].uniqueKey === item.uniqueKey) {
        this.setData({ [loadingKey]: false });
      }
    }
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

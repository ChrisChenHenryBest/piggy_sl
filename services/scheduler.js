/**
 * 运维调度（scheduler）任务与实例检索服务
 *
 * 接口 1：GET /api/scheduler/current/batch/task/search
 *   - 按 keyword = "{flow_name}_start" 翻页精准匹配 taskName，获取 taskId
 * 接口 2：GET /api/scheduler/current/batch/instance/search
 *   - 按 taskId 与当天 00:00:00 ~ 23:59:59 毫秒时间戳分页获取任务实例列表
 */
const { request } = require('../utils/request');
const { ACTION_REQUEST_TIMEOUT } = require('../utils/config');

const FLOW_BUSINESS_ID_MAP = {
  FLOW_NRT_120: '7185283993871400',
  FLOW_NRT_15: '7359229756723773',
  FLOW_NRT_30: '6942630011753021',
  FLOW_NRT_30_COCP: '8888231352546181',
  FLOW_NRT_30_FRMA: '1564037403197440'
};

const FLOW_OPTIONS = [
  'FLOW_NRT_120',
  'FLOW_NRT_15',
  'FLOW_NRT_30',
  'FLOW_NRT_30_COCP',
  'FLOW_NRT_30_FRMA'
];

function getBusinessIdByFlow(flowName) {
  return FLOW_BUSINESS_ID_MAP[flowName] || FLOW_BUSINESS_ID_MAP.FLOW_NRT_30;
}

const DEFAULT_TASK_SEARCH_PARAMS = {
  businessId: FLOW_BUSINESS_ID_MAP.FLOW_NRT_120,
  showType: 'All',
  keyword: 'FLOW_NRT_120_start',
  projectId: '6648491576928542',
  workspaceId: '6',
  expired: false,
  pageSize: 10
};

const OFL_DEFAULT_CONFIG = {
  businessId: '6652459052506890',
  defaultKeyword: 'FLOW_BGYDW_start',
  showType: 'All',
  projectId: '6648491576928542',
  workspaceId: '6',
  expired: false,
  pageSize: 10
};

const MAX_INSTANCE_PAGES = 10;

function pad2(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * 获取当天日期 00:00:00 与 23:59:59 对应的 Unix 时间戳 * 1000（毫秒级整数）
 * 例如 2026-11-28 00:00:00 (UTC+8) -> 1795795200000
 *      2026-11-28 23:59:59 (UTC+8) -> 1795881599000
 */
function getTodayRangeMs(nowDate) {
  const now = nowDate instanceof Date ? nowDate : new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  const startDate = new Date(y, m, d, 0, 0, 0, 0);
  const endDate = new Date(y, m, d, 23, 59, 59, 0);

  return {
    dateStr: `${y}-${pad2(m + 1)}-${pad2(d)}`,
    startTime: Math.floor(startDate.getTime() / 1000) * 1000,
    endTime: Math.floor(endDate.getTime() / 1000) * 1000
  };
}

/**
 * Unix 时间戳（兼容 10 位秒级 / 13 位毫秒级）转 yyyy-MM-dd HH:mm:ss
 */
function formatTimestamp(ts) {
  if (ts === undefined || ts === null || ts === '') return '-';

  if (typeof ts === 'string' && !/^\d+$/.test(ts.trim())) {
    return ts.trim() || '-';
  }

  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return '-';

  const ms = num < 1e12 ? num * 1000 : num;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '-';

  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  );
}

/**
 * 单页调用「任务信息接口」
 */
function searchBatchTasks(options = {}) {
  const {
    businessId = DEFAULT_TASK_SEARCH_PARAMS.businessId,
    showType = DEFAULT_TASK_SEARCH_PARAMS.showType,
    keyword = DEFAULT_TASK_SEARCH_PARAMS.keyword,
    projectId = DEFAULT_TASK_SEARCH_PARAMS.projectId,
    workspaceId = DEFAULT_TASK_SEARCH_PARAMS.workspaceId,
    expired = DEFAULT_TASK_SEARCH_PARAMS.expired,
    currentPage = 1,
    pageSize = DEFAULT_TASK_SEARCH_PARAMS.pageSize
  } = options;

  const params = {
    businessId,
    showType,
    keyword,
    projectId,
    workspaceId,
    expired,
    currentPage,
    pageSize
  };

  console.log('[Scheduler] 请求任务信息接口:', '/api/scheduler/current/batch/task/search', params);

  return request({
    url: '/api/scheduler/current/batch/task/search',
    method: 'GET',
    params,
    withProjectHeaders: true,
    projectId
  });
}

/**
 * 单页调用「任务实例接口」
 */
function searchTaskInstances(options = {}) {
  const {
    taskId,
    businessId = DEFAULT_TASK_SEARCH_PARAMS.businessId,
    projectId = DEFAULT_TASK_SEARCH_PARAMS.projectId,
    workspaceId = DEFAULT_TASK_SEARCH_PARAMS.workspaceId,
    startTime,
    endTime,
    currentPage = 1,
    pageSize = DEFAULT_TASK_SEARCH_PARAMS.pageSize
  } = options;

  const range = getTodayRangeMs();
  const params = {
    taskId,
    businessId,
    projectId,
    workspaceId,
    startTime: startTime !== undefined ? startTime : range.startTime,
    endTime: endTime !== undefined ? endTime : range.endTime,
    currentPage,
    pageSize
  };

  console.log('[Scheduler] 请求任务实例接口:', '/api/scheduler/current/batch/instance/search', params);

  return request({
    url: '/api/scheduler/current/batch/instance/search',
    method: 'GET',
    params,
    withProjectHeaders: true,
    projectId
  });
}

/**
 * 重跑下游失败实例
 * POST /api/scheduler/current/instance/downStreamFailedBatchRetrying
 * Body: { taskInstance: "<taskInstance>" }
 * 鉴权：依赖登录后的同域 Cookie (dtwave_uac) + X-Requested-With + JSON Content-Type
 */
function rerunDownStreamFailed(taskInstance) {
  const id = String(taskInstance || '').trim();
  if (!id) {
    return Promise.reject(new Error('Missing taskInstance'));
  }

  return request({
    url: '/api/scheduler/current/instance/downStreamFailedBatchRetrying',
    method: 'POST',
    timeout: ACTION_REQUEST_TIMEOUT,
    data: {
      taskInstance: id
    }
  });
}

/**
 * 终止任务实例
 * POST /api/scheduler/current/instance/stopping/batch
 * Body: { instanceList: [{ taskInstance: "<taskInstance>" }] }
 * 鉴权：与 downStreamFailedBatchRetrying 一致（同域 Cookie dtwave_uac + X-Requested-With + JSON）
 */
function stopTaskInstance(taskInstance) {
  const id = String(taskInstance || '').trim();
  if (!id) {
    return Promise.reject(new Error('Missing taskInstance'));
  }

  return request({
    url: '/api/scheduler/current/instance/stopping/batch',
    method: 'POST',
    timeout: ACTION_REQUEST_TIMEOUT,
    data: {
      instanceList: [
        {
          taskInstance: id
        }
      ]
    }
  });
}

/**
 * 置成功任务实例
 * POST /api/scheduler/current/instance/setSuccessSimple
 * Body: { taskInstance: "<taskInstance>" }
 * 鉴权：与 downStreamFailedBatchRetrying 一致（同域 Cookie dtwave_uac + X-Requested-With + JSON）
 */
function setTaskInstanceSuccess(taskInstance) {
  const id = String(taskInstance || '').trim();
  if (!id) {
    return Promise.reject(new Error('Missing taskInstance'));
  }

  return request({
    url: '/api/scheduler/current/instance/setSuccessSimple',
    method: 'POST',
    timeout: ACTION_REQUEST_TIMEOUT,
    data: {
      taskInstance: id
    }
  });
}

function toFiniteNumber(val) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function firstFiniteNumber(values) {
  for (let i = 0; i < values.length; i++) {
    const num = toFiniteNumber(values[i]);
    if (num !== null) return num;
  }
  return null;
}

function safeParseJson(raw) {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch (err) {
    return raw;
  }
}

/**
 * 在嵌套响应对象中查找分页容器与 list 数组（兼容 content.list / content.data.list / content.rows 等）
 */
function locateListContainer(obj, depth) {
  if (!obj || typeof obj !== 'object' || depth > 3) return null;
  if (Array.isArray(obj)) {
    return { list: obj, meta: {} };
  }

  const arrayKeys = ['list', 'data', 'records', 'rows', 'items', 'result', 'pageData', 'taskList'];
  for (let i = 0; i < arrayKeys.length; i++) {
    const k = arrayKeys[i];
    if (Array.isArray(obj[k])) {
      return { list: obj[k], meta: obj };
    }
  }

  const nestedKeys = ['content', 'data', 'result', 'page', 'pageInfo', 'pagination'];
  for (let i = 0; i < nestedKeys.length; i++) {
    const k = nestedKeys[i];
    if (obj[k] && typeof obj[k] === 'object' && !Array.isArray(obj[k])) {
      const found = locateListContainer(obj[k], depth + 1);
      if (found) {
        return {
          list: found.list,
          meta: Object.assign({}, obj, found.meta)
        };
      }
    }
  }

  return null;
}

/**
 * 从响应体中兼容提取 list、totalCount、totalPages、hasNextPage
 */
function extractPageInfo(rawRes, pageSize) {
  const res = safeParseJson(rawRes);
  const located = locateListContainer(res, 0);
  const list = located ? located.list : [];
  const meta = located ? located.meta : (res && res.content) || res || {};

  const totalCount = firstFiniteNumber([
    meta.totalCount,
    meta.total,
    meta.count,
    meta.totalNum,
    meta.totalSize,
    meta.totalRecord,
    meta.totalRecords,
    meta.recordCount,
    res && res.content && res.content.totalCount,
    res && res.content && res.content.total,
    res && res.content && res.content.count,
    res && res.totalCount,
    res && res.total
  ]);

  let totalPages = firstFiniteNumber([
    meta.totalPages,
    meta.pages,
    meta.totalPage,
    meta.pageCount,
    res && res.content && res.content.totalPages,
    res && res.content && res.content.pages,
    res && res.totalPages
  ]);

  if (totalPages === null && totalCount !== null && pageSize > 0) {
    totalPages = Math.ceil(totalCount / pageSize);
  }

  const hasNextPage =
    typeof meta.hasNextPage === 'boolean'
      ? meta.hasNextPage
      : typeof meta.hasMore === 'boolean'
        ? meta.hasMore
        : null;

  return {
    list,
    totalCount,
    totalPages,
    hasNextPage,
    topKeys: res && typeof res === 'object' ? Object.keys(res) : [],
    contentKeys:
      res && res.content && typeof res.content === 'object' && !Array.isArray(res.content)
        ? Object.keys(res.content)
        : []
  };
}

/**
 * 提取任务对象中的 taskName（兼容 taskName / name / 嵌套 task.taskName）
 */
function extractTaskName(item) {
  if (!item || typeof item !== 'object') return '';
  const candidate =
    item.taskName !== undefined
      ? item.taskName
      : item.name !== undefined
        ? item.name
        : item.task && item.task.taskName !== undefined
          ? item.task.taskName
          : item.batchTask && item.batchTask.taskName !== undefined
            ? item.batchTask.taskName
            : '';
  return String(candidate || '').trim();
}

/**
 * 提取任务对象中的 taskId（兼容 taskId / id / task_id / 嵌套 task.taskId）
 */
function extractTaskId(item) {
  if (!item || typeof item !== 'object') return '';
  const candidates = [
    item.taskId,
    item.id,
    item.task_id,
    item.jobId,
    item.task && item.task.taskId,
    item.task && item.task.id,
    item.batchTask && item.batchTask.taskId,
    item.batchTask && item.batchTask.id
  ];
  for (let i = 0; i < candidates.length; i++) {
    const val = candidates[i];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val);
    }
  }
  return '';
}

/**
 * 翻页精准查找 taskName === keyword 的任务属性
 */
async function findTaskByExactKeyword(options = {}) {
  const targetKeyword = String(
    options.keyword !== undefined ? options.keyword : DEFAULT_TASK_SEARCH_PARAMS.keyword
  ).trim();
  const pageSize = Number(options.pageSize || DEFAULT_TASK_SEARCH_PARAMS.pageSize);
  const maxPages = Number(options.maxPages || 100);
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};

  if (!targetKeyword) {
    throw new Error('Please enter a keyword');
  }

  let currentPage = 1;
  let scannedCount = 0;
  let lastTotalCount = null;
  let lastTotalPages = null;
  const sampleNames = [];
  let lastContentKeys = [];

  while (currentPage <= maxPages) {
    onProgress({
      currentPage,
      totalPages: lastTotalPages,
      scannedCount
    });

    const res = await searchBatchTasks({
      ...options,
      keyword: targetKeyword,
      currentPage,
      pageSize
    });

    const pageInfo = extractPageInfo(res, pageSize);
    const { list, totalCount, totalPages, hasNextPage, contentKeys } = pageInfo;
    if (totalCount !== null) lastTotalCount = totalCount;
    if (totalPages !== null) lastTotalPages = totalPages;
    if (contentKeys.length) lastContentKeys = contentKeys;

    if (currentPage === 1) {
      console.log('[Scheduler] 任务信息接口第 1 页返回摘要:', {
        keyword: targetKeyword,
        listLength: list.length,
        totalCount,
        totalPages,
        contentKeys,
        firstItem: list[0] || null
      });
    }

    scannedCount += list.length;

    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const name = extractTaskName(item);
      if (name && sampleNames.length < 5) {
        sampleNames.push(name);
      }
      if (name === targetKeyword) {
        return {
          found: true,
          keyword: targetKeyword,
          task: item,
          taskId: extractTaskId(item),
          taskName: name,
          matchedPage: currentPage,
          scannedPages: currentPage,
          scannedCount,
          totalCount: lastTotalCount,
          totalPages: lastTotalPages,
          sampleNames,
          contentKeys: lastContentKeys
        };
      }
    }

    if (list.length === 0) break;
    if (hasNextPage === false) break;
    if (hasNextPage !== true) {
      if (lastTotalPages !== null) {
        if (currentPage >= lastTotalPages) break;
      } else if (lastTotalCount !== null) {
        if (currentPage * pageSize >= lastTotalCount) break;
      } else if (list.length < pageSize) {
        break;
      }
    }

    currentPage += 1;
  }

  return {
    found: false,
    keyword: targetKeyword,
    task: null,
    taskId: '',
    taskName: '',
    matchedPage: null,
    scannedPages: currentPage,
    scannedCount,
    totalCount: lastTotalCount,
    totalPages: lastTotalPages,
    sampleNames,
    contentKeys: lastContentKeys
  };
}

/**
 * 映射实例状态：
 * - WAIT -> { label: 'WAIT', lampClass: 'lamp-gray' }
 * - SUCCESS -> { label: 'SUCCESS', lampClass: 'lamp-green' }
 * - 其他 -> { label: 'STOP', lampClass: 'lamp-red' }
 */
function resolveInstanceStatus(rawStatus) {
  const normalized = String(rawStatus || '').trim().toUpperCase();
  if (normalized === 'WAIT') {
    return { label: 'WAIT', lampClass: 'lamp-gray' };
  }
  if (normalized === 'SUCCESS') {
    return { label: 'SUCCESS', lampClass: 'lamp-green' };
  }
  return { label: 'STOP', lampClass: 'lamp-red' };
}

/**
 * 将对象转换为适合详情面板展示的有序属性列表
 */
function formatTaskAttributes(obj) {
  if (!obj || typeof obj !== 'object') return [];

  const preferredOrder = [
    'instanceId',
    'taskId',
    'taskName',
    'instanceStatus',
    'status',
    'planTime',
    'startTime',
    'stopTime',
    'bizDate',
    'duration',
    'execTime',
    'ownerName',
    'ownerId',
    'businessId',
    'projectId',
    'workspaceId',
    'taskType',
    'nodeType',
    'cron',
    'createTime',
    'updateTime'
  ];

  const timeFields = {
    planTime: true,
    startTime: true,
    stopTime: true,
    endTime: true,
    createTime: true,
    modifyTime: true,
    updateTime: true
  };

  const keys = Object.keys(obj);
  keys.sort((a, b) => {
    const ia = preferredOrder.indexOf(a);
    const ib = preferredOrder.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });

  return keys.map((key) => {
    const val = obj[key];
    let display = '-';
    if (val === null || val === undefined || val === '') {
      display = '-';
    } else if (timeFields[key] && (typeof val === 'number' || /^\d{10,13}$/.test(String(val)))) {
      display = formatTimestamp(val);
    } else if (typeof val === 'object') {
      try {
        display = JSON.stringify(val);
      } catch (err) {
        display = String(val);
      }
    } else {
      display = String(val);
    }
    return { key, value: display };
  });
}

/**
 * 规范化单条实例数据，供列表渲染与 Detail 展开使用
 */
function normalizeInstanceItem(raw, fallbackTaskName, fallbackIndex) {
  const item = raw && typeof raw === 'object' ? raw : {};
  const rawStatus = item.instanceStatus !== undefined ? item.instanceStatus : item.status;
  const statusInfo = resolveInstanceStatus(rawStatus);
  const taskName = extractTaskName(item) || fallbackTaskName || '-';

  const planRaw =
    item.planTime !== undefined
      ? item.planTime
      : item.triggerTime !== undefined
        ? item.triggerTime
        : item.scheduleTime;
  const startRaw =
    item.startTime !== undefined
      ? item.startTime
      : item.execStartTime !== undefined
        ? item.execStartTime
        : item.beginTime;
  const stopRaw =
    item.stopTime !== undefined
      ? item.stopTime
      : item.endTime !== undefined
        ? item.endTime
        : item.finishTime;

  const planTimeStr = formatTimestamp(planRaw);
  const startTimeStr = formatTimestamp(startRaw);
  const stopTimeStr = formatTimestamp(stopRaw);

  const taskInstance =
    item.taskInstance !== undefined && item.taskInstance !== null && String(item.taskInstance).trim() !== ''
      ? String(item.taskInstance).trim()
      : item.instanceId !== undefined && item.instanceId !== null
        ? String(item.instanceId)
        : '';

  const uniqueKey = String(
    taskInstance ||
      (item.id !== undefined && item.id !== null
        ? item.id
        : `${taskName}_${planRaw || ''}_${fallbackIndex}`)
  );

  return {
    uniqueKey,
    taskInstance,
    taskName,
    planTimeStr,
    startTimeStr,
    stopTimeStr,
    statusLabel: statusInfo.label,
    lampClass: statusInfo.lampClass,
    rawStatus: rawStatus || '-',
    expanded: false,
    rerunning: false,
    settingSuccess: false,
    stopping: false,
    detailAttrs: formatTaskAttributes(item)
  };
}

module.exports = {
  FLOW_BUSINESS_ID_MAP,
  FLOW_OPTIONS,
  getBusinessIdByFlow,
  DEFAULT_TASK_SEARCH_PARAMS,
  OFL_DEFAULT_CONFIG,
  MAX_INSTANCE_PAGES,
  getTodayRangeMs,
  formatTimestamp,
  searchBatchTasks,
  searchTaskInstances,
  rerunDownStreamFailed,
  stopTaskInstance,
  setTaskInstanceSuccess,
  extractPageInfo,
  extractTaskName,
  extractTaskId,
  findTaskByExactKeyword,
  resolveInstanceStatus,
  formatTaskAttributes,
  normalizeInstanceItem
};

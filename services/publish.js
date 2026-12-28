/**
 * 发布中心（publish）待发布包列表与详情服务
 *
 * 列表接口：GET /api/scheduler/current/package/list
 *   参数：publishStatus=WAIT&workspaceId=5&currentPage=1&pageSize=10
 * 详情接口：GET /api/scheduler/current/package/{packageId}/detail
 * 撤回接口：POST /api/scheduler/current/package/canceling  Body: { packageId: <number> }
 * 拒绝接口：POST /api/scheduler/current/package/unRelease  Body: { packageId: <number>, failDescr: <string> }
 * 同意接口：POST /api/scheduler/current/package/releasing  Body: { packageId: <number> }
 * 状态查询：GET /api/scheduler/current/package/list/status?packageIds=<packageId>
 * 鉴权：依赖登录后的同域 Cookie (dtwave_uac) + X-Requested-With
 */
const { request } = require('../utils/request');
const { ACTION_REQUEST_TIMEOUT } = require('../utils/config');
const { formatTimestamp, extractPageInfo } = require('./scheduler');

const PUBLISH_DEFAULT_CONFIG = {
  publishStatus: 'WAIT',
  workspaceId: '5',
  pageSize: 10
};

/**
 * 分页查询发布包列表
 */
function listPublishPackages(options = {}) {
  const {
    publishStatus = PUBLISH_DEFAULT_CONFIG.publishStatus,
    workspaceId = PUBLISH_DEFAULT_CONFIG.workspaceId,
    currentPage = 1,
    pageSize = PUBLISH_DEFAULT_CONFIG.pageSize
  } = options;

  return request({
    url: '/api/scheduler/current/package/list',
    method: 'GET',
    params: {
      publishStatus,
      workspaceId,
      currentPage,
      pageSize
    }
  });
}

/**
 * 查询单个发布包详情（包含包含对象及其 businessName 业务流程）
 */
function getPublishPackageDetail(packageId) {
  const id = String(packageId || '').trim();
  if (!id || id === '-') {
    return Promise.reject(new Error('Missing packageId'));
  }

  return request({
    url: `/api/scheduler/current/package/${encodeURIComponent(id)}/detail`,
    method: 'GET'
  });
}

/**
 * 撤回发布包
 * POST /api/scheduler/current/package/canceling
 * Body: { packageId: 13925 }
 */
function recallPublishPackage(packageId) {
  const rawId = String(packageId || '').trim();
  if (!rawId || rawId === '-') {
    return Promise.reject(new Error('Missing packageId'));
  }

  const numericId = Number(rawId);
  const payloadId = Number.isFinite(numericId) && /^\d+$/.test(rawId) && numericId <= Number.MAX_SAFE_INTEGER
    ? numericId
    : rawId;

  return request({
    url: '/api/scheduler/current/package/canceling',
    method: 'POST',
    timeout: ACTION_REQUEST_TIMEOUT,
    data: {
      packageId: payloadId
    }
  });
}

/**
 * 拒绝发布包
 * POST /api/scheduler/current/package/unRelease
 * Body: { packageId: 13927, failDescr: "<非空拒绝理由>" }
 */
function rejectPublishPackage(packageId, failDescr) {
  const rawId = String(packageId || '').trim();
  if (!rawId || rawId === '-') {
    return Promise.reject(new Error('Missing packageId'));
  }

  const reason = String(failDescr || '').trim();
  if (!reason) {
    return Promise.reject(new Error('Please enter a reason'));
  }

  const numericId = Number(rawId);
  const payloadId =
    Number.isFinite(numericId) && /^\d+$/.test(rawId) && numericId <= Number.MAX_SAFE_INTEGER
      ? numericId
      : rawId;

  return request({
    url: '/api/scheduler/current/package/unRelease',
    method: 'POST',
    timeout: ACTION_REQUEST_TIMEOUT,
    data: {
      packageId: payloadId,
      failDescr: reason
    }
  });
}

/**
 * 同意/发布发布包
 * POST /api/scheduler/current/package/releasing
 * Body: { packageId: 13928 }
 */
function approvePublishPackage(packageId) {
  const rawId = String(packageId || '').trim();
  if (!rawId || rawId === '-') {
    return Promise.reject(new Error('Missing packageId'));
  }

  const numericId = Number(rawId);
  const payloadId =
    Number.isFinite(numericId) && /^\d+$/.test(rawId) && numericId <= Number.MAX_SAFE_INTEGER
      ? numericId
      : rawId;

  return request({
    url: '/api/scheduler/current/package/releasing',
    method: 'POST',
    timeout: ACTION_REQUEST_TIMEOUT,
    data: {
      packageId: payloadId
    }
  });
}

/**
 * 刷新指定发布包的最新状态
 * GET /api/scheduler/current/package/list/status?packageIds=13925
 */
function getPublishPackageStatus(packageIds) {
  const ids = Array.isArray(packageIds) ? packageIds.join(',') : String(packageIds || '').trim();
  if (!ids) {
    return Promise.reject(new Error('Missing packageIds'));
  }

  return request({
    url: '/api/scheduler/current/package/list/status',
    method: 'GET',
    params: {
      packageIds: ids
    }
  });
}

function toTimestampMs(ts) {
  if (ts === undefined || ts === null || ts === '') return 0;
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num < 1e12 ? num * 1000 : num;
}

function resolvePublishStatus(rawStatus) {
  const normalized = String(rawStatus || '').trim().toUpperCase();
  if (normalized === 'WAIT') {
    return { label: 'WAIT', lampClass: 'lamp-gray' };
  }
  if (normalized === 'PUBLISHING') {
    return { label: 'PUBLISHING', lampClass: 'lamp-gray' };
  }
  if (normalized === 'SUCCESS') {
    return { label: 'SUCCESS', lampClass: 'lamp-green' };
  }
  if (normalized === 'CANCEL') {
    return { label: 'CANCEL', lampClass: 'lamp-red' };
  }
  if (normalized === 'REJECT' || normalized === 'UNRELEASE' || normalized === 'REFUSE' || normalized === 'FAIL') {
    return { label: normalized, lampClass: 'lamp-red' };
  }
  return { label: normalized || 'UNKNOWN', lampClass: 'lamp-red' };
}

function normalizePackageObjectItems(rawSubItems, fallbackApplicant) {
  const arr = Array.isArray(rawSubItems) ? rawSubItems : [];
  return arr.map((sub, idx) => {
    const s = sub && typeof sub === 'object' ? sub : {};
    return {
      subKey: String(
        s.itemSubmitId !== undefined && s.itemSubmitId !== null
          ? s.itemSubmitId
          : `${s.itemId || ''}_${idx}`
      ),
      objectName: s.itemName || '-',
      objectType: s.showType || s.typeCodeName || s.itemType || '-',
      businessFlow: s.businessName || '-',
      applicant: s.applyUserName || s.dutyUserName || fallbackApplicant || '-',
      modifyTime: formatTimestamp(s.modifyTime)
    };
  });
}

/**
 * 按申请时间从近到远（降序）排序
 */
function sortPackagesByApplyTimeDesc(packages) {
  return packages.slice().sort((a, b) => (b.applyTimeMs || 0) - (a.applyTimeMs || 0));
}

/**
 * 规范化单条发布包对象
 */
function normalizePublishPackage(raw, fallbackIndex) {
  const item = raw && typeof raw === 'object' ? raw : {};
  const statusInfo = resolvePublishStatus(item.publishStatus);
  const applyTimeMs = toTimestampMs(item.applyTime);
  const applyTimeStr = formatTimestamp(item.applyTime);
  const publishTimeStr = formatTimestamp(item.publishTime);
  const applyUserName = item.applyUserName || '-';
  const packageItems = normalizePackageObjectItems(item.packageItemResList, applyUserName);

  const packageId =
    item.packageId !== undefined && item.packageId !== null ? String(item.packageId) : '';
  const uniqueKey = packageId || `${item.packageName || 'pkg'}_${fallbackIndex}`;

  return {
    uniqueKey,
    packageId: packageId || '-',
    packageName: item.packageName || '-',
    applyUserId:
      item.applyUserId !== undefined && item.applyUserId !== null
        ? String(item.applyUserId)
        : '-',
    applyUserName,
    publishStatus: item.publishStatus || '-',
    statusLabel: statusInfo.label,
    lampClass: statusInfo.lampClass,
    applyTimeMs,
    applyTimeStr,
    publishTimeStr,
    itemCount: packageItems.length,
    packageItems,
    expanded: false,
    recalling: false,
    approving: false,
    rejecting: false
  };
}

module.exports = {
  PUBLISH_DEFAULT_CONFIG,
  listPublishPackages,
  getPublishPackageDetail,
  recallPublishPackage,
  approvePublishPackage,
  rejectPublishPackage,
  getPublishPackageStatus,
  extractPageInfo,
  resolvePublishStatus,
  normalizePackageObjectItems,
  sortPackagesByApplyTimeDesc,
  normalizePublishPackage
};

/**
 * 数栖控制台 & 离线开发（batch）业务接口服务
 *
 * 严格遵循数栖四层鉴权模型：
 * 1. 会话层：Cookie (loginSessionInfo)
 * 2. 租户产品层：checkTenantProductExist?productCode=batch
 * 3. 项目与工作空间层：project/simple/list -> checkProjectProductExist -> workspace/list
 * 4. 菜单与按钮 RBAC 层：menu/listUserMenus + function/listForUserInProject
 * 业务接口请求会自动注入 projectid / nsid 请求头。
 */
const { request } = require('../utils/request');
const { STORAGE_KEYS } = require('../utils/config');

function listSimpleProjects() {
  return request({
    url: '/api/uac/current/project/simple/list',
    method: 'GET'
  });
}

function listRecentProjects() {
  return request({
    url: '/api/metrics/current/recentProjects/list',
    method: 'GET'
  });
}

function checkTenantProductExist(productCode = 'batch') {
  return request({
    url: '/api/uac/current/product/checkTenantProductExist',
    method: 'GET',
    params: { productCode }
  });
}

function checkProjectProductExist(projectId, productCode = 'batch') {
  return request({
    url: '/api/uac/current/product/checkProjectProductExist',
    method: 'GET',
    params: { projectId, productCode }
  });
}

function listUserProductFunctions(productCode = 'batch') {
  return request({
    url: '/api/uac/current/function/listUserProductFunctions',
    method: 'GET',
    params: { productCode }
  });
}

function listForUserInProject(projectId, productCode = 'batch') {
  return request({
    url: '/api/uac/current/function/listForUserInProject',
    method: 'GET',
    params: { projectId, productCode }
  });
}

function listUserMenus(projectId, productCode = 'batch') {
  return request({
    url: '/api/uac/current/menu/listUserMenus',
    method: 'GET',
    params: {
      productCode,
      parentId: 0,
      projectId
    }
  });
}

function listWorkspaces(projectId) {
  return request({
    url: '/api/project/current/workspace/list',
    method: 'GET',
    params: {
      projectId,
      _stamp: Date.now()
    },
    withProjectHeaders: true,
    projectId
  });
}

function listProjectMembers(projectId) {
  return request({
    url: '/api/project/current/project/member/list',
    method: 'POST',
    params: {
      _stamp: Date.now()
    },
    data: {
      projectId: String(projectId)
    },
    withProjectHeaders: true,
    projectId
  });
}

/**
 * 进入指定项目的“离线开发”上下文：
 * 按顺序完成租户产品校验 -> 项目产品校验 -> 拉取工作空间、RBAC 权限码与菜单树
 */
async function enterProjectBatchContext(project) {
  if (!project || !project.projectId) {
    throw new Error('Missing project info');
  }
  const projectId = project.projectId;

  const tenantCheck = await checkTenantProductExist('batch');
  if (!tenantCheck || tenantCheck.content !== true) {
    throw new Error('Batch module is not enabled for this tenant');
  }

  const projectCheck = await checkProjectProductExist(projectId, 'batch');
  if (!projectCheck || projectCheck.content !== true) {
    throw new Error(`Batch module is not enabled for ${project.projectName || projectId}`);
  }

  const [wsRes, permRes, menuRes] = await Promise.all([
    listWorkspaces(projectId),
    listForUserInProject(projectId, 'batch'),
    listUserMenus(projectId, 'batch').catch(() => ({ content: [] }))
  ]);

  const workspaces = Array.isArray(wsRes && wsRes.content) ? wsRes.content : [];
  if (!workspaces.length) {
    throw new Error('No available workspace found');
  }

  const activeWorkspace = workspaces[0];
  const permissions = Array.isArray(permRes && permRes.content) ? permRes.content : [];
  const menus = Array.isArray(menuRes && menuRes.content) ? menuRes.content : [];

  wx.setStorageSync(STORAGE_KEYS.CURRENT_PROJECT, project);
  wx.setStorageSync(STORAGE_KEYS.CURRENT_WORKSPACE, activeWorkspace);
  wx.setStorageSync(STORAGE_KEYS.PROJECT_PERMISSIONS, permissions);
  wx.setStorageSync(STORAGE_KEYS.USER_MENUS, menus);

  const app = getApp();
  if (app && app.globalData) {
    app.globalData.currentProject = project;
    app.globalData.currentWorkspace = activeWorkspace;
    app.globalData.projectPermissions = permissions;
    app.globalData.userMenus = menus;
  }

  return {
    project,
    workspace: activeWorkspace,
    workspaces,
    permissions,
    menus
  };
}

/**
 * 查询离线作业目录与任务节点（只读）
 */
function listTaskCatalogs(workspaceId, cataId) {
  const params = {
    workspaceId,
    _stamp: Date.now()
  };
  if (cataId !== undefined && cataId !== null && cataId !== '') {
    params.cataId = cataId;
  }

  return request({
    url: '/api/batch/current/cata/task_catalogs',
    method: 'GET',
    params,
    withProjectHeaders: true
  });
}

/**
 * 将 task_catalogs 返回结果兼容规范化为 { folders, tasks }
 */
function normalizeCatalogResponse(content) {
  const folders = [];
  const tasks = [];

  if (!content) return { folders, tasks };

  const rawList = Array.isArray(content)
    ? content
    : Array.isArray(content.children)
      ? content.children
      : [
          ...(Array.isArray(content.cataList) ? content.cataList : []),
          ...(Array.isArray(content.catalogList) ? content.catalogList : []),
          ...(Array.isArray(content.dirs) ? content.dirs : []),
          ...(Array.isArray(content.folders) ? content.folders : []),
          ...(Array.isArray(content.taskList) ? content.taskList : []),
          ...(Array.isArray(content.tasks) ? content.tasks : [])
        ];

  rawList.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const isTask =
      item.taskId !== undefined ||
      item.type === 'task' ||
      item.nodeType === 'task' ||
      item.isLeaf === true ||
      item.leaf === true;

    if (isTask) {
      tasks.push({
        id: item.taskId || item.id,
        name: item.name || item.taskName || item.title || `Task ${item.taskId || item.id}`,
        taskType: item.taskType || item.typeName || item.bizType || '',
        raw: item
      });
    } else {
      const folderId = item.cataId !== undefined ? item.cataId : item.id;
      folders.push({
        id: folderId,
        name: item.name || item.cataName || item.title || `Dir ${folderId}`,
        raw: item
      });
    }
  });

  return { folders, tasks };
}

/**
 * 查询离线作业详情（只读）
 * 返回体中的 source 字段为 Base64 编码的 SQL/脚本内容
 */
function getTaskDetail(taskId, workspaceId) {
  return request({
    url: '/api/batch/current/task/detail',
    method: 'GET',
    params: {
      taskId,
      workspaceId,
      _stamp: Date.now()
    },
    withProjectHeaders: true
  });
}

module.exports = {
  listSimpleProjects,
  listRecentProjects,
  checkTenantProductExist,
  checkProjectProductExist,
  listUserProductFunctions,
  listForUserInProject,
  listUserMenus,
  listWorkspaces,
  listProjectMembers,
  enterProjectBatchContext,
  listTaskCatalogs,
  normalizeCatalogResponse,
  getTaskDetail
};

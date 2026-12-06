# 数栖平台（Dtwave v5.1.0）登录鉴权与调度接口完整实现文档（Web 版开发指南）

> 本文档整理自实际微信小程序工程的完整抓包与验证结果，可直接提供给 GPT / 开发工程师用于实现 **Web 网页版**（React / Vue / Next.js 等任意前端框架）。

---

## 一、目标系统概况与 Web 端架构关键点

### 1.1 目标服务信息
* **目标地址**：`http://bigdata-dtwave.bghdkj.com`（目前仅 HTTP 80 端口转发到数栖后端；443 端口返回空响应）
* **网络要求**：需在企业内网或连接企业 VPN 环境下访问
* **鉴权机制**：**纯同域 Cookie-Session 鉴权**
  * 核心会话 Cookie 名为 **`dtwave_uac`**
  * **不使用** `Authorization` / `Bearer Token` / JWT 请求头
  * 所有登录与业务接口均依靠同域自动携带（或代理透传）`Cookie: dtwave_uac=...`

### 1.2 从小程序迁移到 Web 网页版的最关键差异（必读）
在微信小程序中，`wx.request` 没有浏览器的同源 CORS 限制，需要代码手动解析/保存 `Set-Cookie` 并拼到 `Header.Cookie`。

而在 **Web 浏览器** 中：
1. 前端（例如 `http://localhost:5173`）**无法直接跨域请求 `http://bigdata-dtwave.bghdkj.com`**（会被浏览器 CORS 策略拦截，且 `HttpOnly` Cookie 无法跨站读写）。
2. **推荐且最简单的解决方案：同源反向代理（开发用 Vite/Webpack Proxy，线上用 Nginx 或 BFF）**。
   * 前端所有请求统一发往同源相对路径 `/api/...`（携带 `credentials: 'include'`）。
   * 代理层把 `/api/...` 原样转发到 `http://bigdata-dtwave.bghdkj.com`，并把响应头的 `Set-Cookie` 域重写为当前 Web 站点域。
   * 浏览器会自动托管 `dtwave_uac` Cookie，**无需前端 JS 手动读写 `Cookie`**，也彻底避免 CORS 问题。

#### Vite 开发代理配置示例（`vite.config.js`）
```js
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: 'http://bigdata-dtwave.bghdkj.com',
        changeOrigin: true,
        cookieDomainRewrite: '' // 将 Set-Cookie 的 Domain 重写为当前本地主机，使浏览器自动保存 dtwave_uac
      }
    }
  }
});
```

#### Nginx 生产部署反向代理示例
```nginx
location /api/ {
    proxy_pass http://bigdata-dtwave.bghdkj.com/api/;
    proxy_set_header Host bigdata-dtwave.bghdkj.com;
    proxy_set_header Origin http://bigdata-dtwave.bghdkj.com;
    proxy_set_header Referer http://bigdata-dtwave.bghdkj.com/operation/index.html?;
    proxy_cookie_domain bigdata-dtwave.bghdkj.com $host;
}
```

---

## 二、完整登录认证流程（4 步串行，缺一不可）

数栖平台采用 **“账户（Account） -> 租户下用户（Tenant + User）”两层模型**。
**关键注意点**：仅调用第 1 步 `account/login` 拿到初始 `dtwave_uac` 还不能直接调用业务接口（会报 `300001006 用户登陆超时`），必须串行执行 **`listUsers` -> `bindUser`** 完成租户上下文绑定。

### 2.1 密码加密规范
* 前端加密方式：`window.__keeper.encryptType === "md5"`、`isMobileEncoded === false`
* **规则**：将用户输入的明文密码按 **UTF-8 编码做标准无盐 MD5**，输出 **32 位小写十六进制字符串**（用户名/手机号保持明文传输）。
* Web 端可使用 `blueimp-md5`、`spark-md5` 或 `crypto-js`（`CryptoJS.MD5(password).toString()`）。

### 2.2 登录 4 步接口明细

#### Step 1：账户密码校验（种下登录 Cookie）
* **接口**：`POST /api/uac/current/account/login`
* **Headers**：
  * `Content-Type: application/json;charset=UTF-8`
  * `Accept: application/json, text/json`
  * `X-Requested-With: XMLHttpRequest`
* **Request Body (JSON)**：
  ```json
  {
    "username": "<账户名或手机号>",
    "password": "<32位小写UTF-8 MD5>"
  }
  ```
  > 可选风控字段：若多次输错密码触发图形验证码，需额外传入 `"captcha": "<验证码>"` 和 `"captchaSig": "<签名>"`。
  > 风控辅助接口：
  > * 查询失败次数：`GET /api/uac/current/account/loginFailTimes?username=<username>`
  > * 获取图形验证码：`GET /api/uac/current/captcha/getCaptchaImage?_t=<timestamp>`
* **Success Response (HTTP 200)**：
  * Response Header 返回 `Set-Cookie: dtwave_uac=...`
  * Response Body：
    ```json
    {
      "requestId": "36c2b4eadfc148629d7c80380169fe02",
      "code": "0",
      "content": true,
      "success": true
    }
    ```

#### Step 2：获取当前账户绑定的租户与用户列表
* **接口**：`GET /api/uac/current/user/listUsers`
* **鉴权**：自动携带 Step 1 写入的 `dtwave_uac` Cookie
* **Success Response (HTTP 200)**：
  ```json
  {
    "requestId": "85ce0d222c584952bba1ad7cf11e6146",
    "code": "0",
    "content": [
      {
        "tenantName": "admin",
        "tenantId": 512635,
        "userSampleList": [
          { "userId": 243743, "userName": "chenzeheng" }
        ]
      }
    ],
    "success": true
  }
  ```
* **前端处理逻辑**：
  1. 将 `content` 展平为 `[{ tenantId, tenantName, userId, userName }, ...]`。
  2. 优先匹配 `localStorage` 中上次记录的 `userId`；若无缓存则默认取第 1 条记录。

#### Step 3：绑定目标租户与用户（必须执行）
* **接口**：`POST /api/uac/current/account/bindUser`
* **Request Body (JSON)**：
  ```json
  {
    "userId": 243743,
    "tenantId": 512635
  }
  ```
  *(注意 `userId` 和 `tenantId` 为数字类型)*
* **Success Response (HTTP 200)**：
  ```json
  {
    "requestId": "...",
    "code": "0",
    "content": true,
    "success": true
  }
  ```
* **作用**：服务端将当前 `dtwave_uac` 会话绑定到具体租户和用户，并可能更新 `Set-Cookie`。

#### Step 4：校验会话并获取当前用户信息
* **接口**：`GET /api/uac/current/account/loginSessionInfo`
* **用途**：
  1. 登录最后一步确认会话有效并拿到 `accountInfoVO`、`userInfoVO`（含 `accountId`、`nickname`、`tenantId`、`tenantName`、`userId`、`userName`、`departmentName`）。
  2. **页面刷新 / 应用初始化时**直接调此接口，若返回有效 `content.userInfoVO` 则直接免登进入主页，否则跳转登录页。

---

## 三、统一请求封装、鉴权请求头与会话超时拦截

### 3.1 通用请求头规范
所有 API 请求建议统一附带以下 Headers：

| Header | Value | 说明 |
| :--- | :--- | :--- |
| `Accept` | `application/json, text/json` | 声明接收 JSON |
| `Content-Type` | `application/json;charset=UTF-8` | JSON 请求体编码 |
| `X-Requested-With` | `XMLHttpRequest` | 标识异步接口请求，防止网关返回 HTML 重定向 |
| `locale` | `zh-CN` | UAC 类接口语言标识 |
| `projectid` | `"6648491576928542"` | 调用 `/api/scheduler/*`、`/api/batch/*`、`/api/project/*` 时建议自动注入当前项目 ID |
| `nsid` | `"6648491576928542"` | 与 `projectid` 同值（命名空间/项目上下文鉴权头） |
| `Cookie` | `dtwave_uac=...` | Web 同源代理模式下由浏览器自动携带（需设置 `credentials: 'include'`） |

### 3.2 全局响应校验与登录失效拦截规则
每次接口响应后按顺序执行以下检查：
1. **登录超时拦截**：
   * 满足以下任一条件即判定为会话失效：
     * HTTP 状态码为 `401` 或 `403`
     * 响应 JSON 中 `String(body.code) === "300001005"` 或 `String(body.code) === "300001006"`（如 `{"code": "300001006", "message": "用户登陆超时", "success": false}`）
   * **动作**：清空前端缓存状态，提示会话过期，统一跳转到 `/login`（需加防抖锁避免并发请求重复跳转）。
2. **非 JSON 响应兜底**：
   * 若响应体不是对象（如空响应或网关返回了 HTML 页面），直接抛错并打印响应前缀，不要当成成功处理。
3. **业务错误判断**：
   * 若 `body.success === false`，抛出 `new Error(body.message || body.errorMsg || 'Request failed')`。

---

## 四、核心业务接口全链路实现（主页功能）

### 4.1 业务常量与映射表（注意全部使用字符串保存大整数！）

> **重要**：以下 `businessId`、`projectId`、`taskId` 均为 16 位长整数，在前端传递和存储时**务必使用字符串**，避免超出 JS 安全整数范围导致精度丢失。

#### 下拉框可选 Flow 与 `businessId` 精准映射表
| 下拉框选项 (`flowName`) | 对应 `businessId` |
| :--- | :--- |
| `FLOW_NRT_120` | `"7185283993871400"` |
| `FLOW_NRT_15` | `"7359229756723773"` |
| `FLOW_NRT_30` | `"6942630011753021"` |
| `FLOW_NRT_30_COCP` | `"8888231352546181"` |
| `FLOW_NRT_30_FRMA` | `"1564037403197440"` |

#### 公共固定参数与 `start` / `end` 开关拼接规则
* `projectId`: `"6648491576928542"`
* `workspaceId`: `"6"`
* `showType`: `"All"`
* `expired`: `false`
* `pageSize`: `10`
* 开关取值：`stage` 为 `"start"`（默认）或 `"end"`
* 目标任务名（查询关键词）：
  ```js
  const keyword = `${flowName}_${stage}`; // 例如 FLOW_NRT_120_start 或 FLOW_NRT_30_end
  ```

---

### 4.2 接口 A：任务信息接口（自动翻页精准匹配 `taskName` 取 `taskId`）

* **接口**：`GET /api/scheduler/current/batch/task/search`
* **请求头**：携带 Cookie + `projectid: "6648491576928542"` + `nsid: "6648491576928542"`
* **Query 参数**：
  * `businessId`: 按 `flowName` 查表获取
  * `showType`: `"All"`
  * `keyword`: `${flowName}_${stage}`
  * `projectId`: `"6648491576928542"`
  * `workspaceId`: `"6"`
  * `expired`: `false`
  * `currentPage`: 从 `1` 开始递增
  * `pageSize`: `10`
* **完整 URL 示例**：
  ```text
  /api/scheduler/current/batch/task/search?businessId=6942630011753021&showType=All&keyword=FLOW_NRT_30_start&projectId=6648491576928542&workspaceId=6&expired=false&currentPage=1&pageSize=10
  ```
* **响应核心结构**：
  ```json
  {
    "requestId": "...",
    "code": "0",
    "content": {
      "pageSize": 10,
      "currentPage": 1,
      "total": 30,
      "list": [
        {
          "taskName": "FLOW_NRT_30_start",
          "taskId": 6942630012046663,
          "..." : "..."
        }
      ]
    },
    "success": true
  }
  ```
* **翻页精准匹配算法**：
  1. 由于后端 `keyword` 是模糊检索，返回 `list` 中可能包含前缀相同的多个任务，且目标任务可能不在第 1 页。
  2. 从 `currentPage = 1` 开始循环请求（设置安全上限 `maxPages = 100`）：
     * 在每页 `content.list` 中严格按 `String(item.taskName || '').trim() === keyword` 精准比对。
     * 命中后立即提取 `taskId = String(item.taskId ?? item.id)` 并停止翻页。
     * 若未命中：当 `list.length === 0`，或 `currentPage >= Math.ceil(total / pageSize)` 时终止循环，返回未找到；否则 `currentPage += 1` 继续翻页。

---

### 4.3 接口 B：任务实例接口（查询当天实例列表 + 最多滑动翻 10 页）

拿到上一步的 `taskId` 后，紧接着调用实例检索接口获取**当天**的实例列表：

* **接口**：`GET /api/scheduler/current/batch/instance/search`
* **请求头**：携带 Cookie + `projectid: "6648491576928542"` + `nsid: "6648491576928542"`
* **Query 参数**：
  * `taskId`: 接口 A 精准匹配得到的 `taskId`
  * `businessId`: 同接口 A（按当前 `flowName` 映射）
  * `projectId`: `"6648491576928542"`
  * `workspaceId`: `"6"`
  * `startTime`: 当天本地日期 `yyyy-MM-dd 00:00:00` 的 Unix 秒级时间戳 `* 1000`
  * `endTime`: 当天本地日期 `yyyy-MM-dd 23:59:59` 的 Unix 秒级时间戳 `* 1000`
  * `currentPage`: 初始为 `1`，滚动触底翻页递增，最大到 `10`
  * `pageSize`: `10`

#### 当天起止时间戳计算函数
```js
function getTodayRangeMs(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const startTime = Math.floor(new Date(y, m, d, 0, 0, 0, 0).getTime() / 1000) * 1000;
  const endTime = Math.floor(new Date(y, m, d, 23, 59, 59, 0).getTime() / 1000) * 1000;
  return { startTime, endTime };
}
// 示例（UTC+8，2026-11-28）：
// startTime = 1795795200000 (2026-11-28 00:00:00)
// endTime   = 1795881599000 (2026-11-28 23:59:59)
```

#### 响应单条实例关键字段（`content.list[]`）
```json
{
  "taskName": "FLOW_NRT_30_start",
  "taskInstance": "T_6942630012046663_202611232332043484_158702_12545",
  "taskId": 6942630012046663,
  "instanceStatus": "SUCCESS",
  "planTime": 1795483800000,
  "startTime": 1795483981000,
  "stopTime": 1795483981000
}
```

#### 前端展示与格式化规则
1. **时间戳格式化**：兼容 10 位秒级（`< 1e12` 时 `* 1000`）与 13 位毫秒级时间戳，统一转为 `yyyy-MM-dd HH:mm:ss`；空值或 `<= 0` 显示 `-`。
2. **Title 行**：`{taskName}` + `PlanTime:{formatTimestamp(planTime)}`
3. **Subtitle 行**：状态圆灯 + 状态文字 + `Start:{formatTimestamp(startTime)}` + `Stop:{formatTimestamp(stopTime)}`
   * 状态映射规则：
     * `instanceStatus === 'WAIT'` -> 显示 **`WAIT`** + **灰色圆灯**（`#9B978E`）
     * `instanceStatus === 'SUCCESS'` -> 显示 **`SUCCESS`** + **绿色圆灯**（`#3D8B5E`）
     * 其他任意状态 -> 显示 **`STOP`** + **红色圆灯**（`#C95248`）
4. **翻页与防竞态**：
   * 列表滚动触底加载 `currentPage + 1`，追加到列表末尾，上限 `MAX_INSTANCE_PAGES = 10`。
   * 切换下拉框或 `start`/`end` 开关时递增一个 `requestSeq` 计数器，丢弃过期的旧异步响应，防止数据错乱。

---

### 4.4 接口 C：重跑下游失败实例（`Rerun DS Failed` 按钮）

展开某条实例的 `more ›` 面板后，点击 **`Rerun DS Failed`** 触发：

* **接口**：`POST /api/scheduler/current/instance/downStreamFailedBatchRetrying`
* **Headers**：
  * `Accept: application/json, text/json`
  * `Content-Type: application/json;charset=UTF-8`
  * `X-Requested-With: XMLHttpRequest`
  * 同域自动携带 `Cookie: dtwave_uac=...`
* **Request Body (JSON)**：
  ```json
  {
    "taskInstance": "T_7152663116298444_202611282332504811_158702_19778"
  }
  ```
  *(取自当前点击实例项的 `taskInstance` 字段)*
* **Success Response (HTTP 200)**：
  ```json
  {
    "requestId": "6054439d095b401f8accdb45c20c9f51",
    "code": "0",
    "content": true,
    "success": true
  }
  ```
* **成功判断条件**：
  ```js
  const isOk =
    res &&
    res.success === true &&
    String(res.code) === '0' &&
    res.content === true;
  ```
  * 命中后弹出成功提示（`Rerun succeeded`），按钮请求期间置为 `loading` + `disabled` 防止重复提交。

---

## 五、Web 端核心参考代码（Fetch 实现模板）

以下模块无框架绑定，可直接放入 Vue 3 / React / Vite 工程使用：

### 5.1 统一请求层（`src/utils/request.js`）
```js
const AUTH_EXPIRED_CODES = ['300001005', '300001006'];

function buildUrl(url, params) {
  if (!params) return url;
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null) qs.append(k, String(v));
  });
  const query = qs.toString();
  return query ? `${url}${url.includes('?') ? '&' : '?'}${query}` : url;
}

export async function request({
  url,
  method = 'GET',
  params,
  data,
  projectId,
  skipAuthRedirect = false,
  onAuthExpired
}) {
  const headers = {
    Accept: 'application/json, text/json',
    'Content-Type': 'application/json;charset=UTF-8',
    'X-Requested-With': 'XMLHttpRequest',
    locale: 'zh-CN'
  };

  if (projectId) {
    headers.projectid = String(projectId);
    headers.nsid = String(projectId);
  }

  const res = await fetch(buildUrl(url, params), {
    method,
    headers,
    credentials: 'include', // 关键：携带并接收同源代理下的 dtwave_uac Cookie
    body: method.toUpperCase() === 'GET' ? undefined : JSON.stringify(data)
  });

  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Non-JSON response (HTTP ${res.status}): ${text.slice(0, 120)}`);
  }

  const expired =
    res.status === 401 ||
    res.status === 403 ||
    (body && AUTH_EXPIRED_CODES.includes(String(body.code)));

  if (expired) {
    if (!skipAuthRedirect && typeof onAuthExpired === 'function') {
      onAuthExpired();
    }
    const err = new Error((body && body.message) || 'Session expired');
    err.isAuthExpired = true;
    throw err;
  }

  if (!res.ok) {
    throw new Error(`Request failed (HTTP ${res.status})`);
  }

  if (!body || typeof body !== 'object') {
    throw new Error(`Non-JSON response (HTTP ${res.status})`);
  }

  if (body.success === false) {
    throw new Error(body.message || body.errorMsg || 'Request failed');
  }

  return body;
}
```

### 5.2 登录服务（`src/services/auth.js`）
```js
import md5 from 'blueimp-md5';
import { request } from '../utils/request';

export async function fullLogin(username, password) {
  const account = username.trim();

  // Step 1: 账户登录（MD5 32位小写）
  await request({
    url: '/api/uac/current/account/login',
    method: 'POST',
    data: { username: account, password: md5(password) },
    skipAuthRedirect: true
  });

  // Step 2: 获取绑定租户用户列表
  const listRes = await request({
    url: '/api/uac/current/user/listUsers',
    method: 'GET',
    skipAuthRedirect: true
  });

  const flatUsers = [];
  (listRes.content || []).forEach((t) => {
    (t.userSampleList || []).forEach((u) => {
      flatUsers.push({
        tenantId: t.tenantId,
        tenantName: t.tenantName,
        userId: u.userId,
        userName: u.userName
      });
    });
  });

  if (!flatUsers.length) {
    throw new Error('No bound tenant user found');
  }

  const target = flatUsers[0];

  // Step 3: 绑定租户与用户
  await request({
    url: '/api/uac/current/account/bindUser',
    method: 'POST',
    data: { userId: Number(target.userId), tenantId: Number(target.tenantId) },
    skipAuthRedirect: true
  });

  // Step 4: 校验并获取会话信息
  const sessionRes = await request({
    url: '/api/uac/current/account/loginSessionInfo',
    method: 'GET',
    skipAuthRedirect: true
  });

  return sessionRes.content;
}
```

### 5.3 调度检索与重跑服务（`src/services/scheduler.js`）
```js
import { request } from '../utils/request';

export const FLOW_BUSINESS_ID_MAP = {
  FLOW_NRT_120: '7185283993871400',
  FLOW_NRT_15: '7359229756723773',
  FLOW_NRT_30: '6942630011753021',
  FLOW_NRT_30_COCP: '8888231352546181',
  FLOW_NRT_30_FRMA: '1564037403197440'
};

export const PROJECT_ID = '6648491576928542';
export const WORKSPACE_ID = '6';

export async function findTaskByExactKeyword(flowName, stage = 'start') {
  const businessId = FLOW_BUSINESS_ID_MAP[flowName];
  const keyword = `${flowName}_${stage}`;
  const pageSize = 10;

  for (let currentPage = 1; currentPage <= 100; currentPage++) {
    const res = await request({
      url: '/api/scheduler/current/batch/task/search',
      method: 'GET',
      projectId: PROJECT_ID,
      params: {
        businessId,
        showType: 'All',
        keyword,
        projectId: PROJECT_ID,
        workspaceId: WORKSPACE_ID,
        expired: false,
        currentPage,
        pageSize
      }
    });

    const content = res.content || {};
    const list = Array.isArray(content.list) ? content.list : [];
    const matched = list.find((item) => String(item.taskName || '').trim() === keyword);
    if (matched) {
      return {
        found: true,
        businessId,
        taskId: String(matched.taskId ?? matched.id),
        task: matched
      };
    }

    const total = Number(content.total ?? content.totalCount ?? 0);
    if (list.length === 0 || (total > 0 && currentPage * pageSize >= total) || list.length < pageSize) {
      break;
    }
  }

  return { found: false, businessId, taskId: '', task: null };
}

export function searchTodayInstances({ businessId, taskId, startTime, endTime, currentPage = 1, pageSize = 10 }) {
  return request({
    url: '/api/scheduler/current/batch/instance/search',
    method: 'GET',
    projectId: PROJECT_ID,
    params: {
      taskId,
      businessId,
      projectId: PROJECT_ID,
      workspaceId: WORKSPACE_ID,
      startTime,
      endTime,
      currentPage,
      pageSize
    }
  });
}

export function rerunDownStreamFailed(taskInstance) {
  return request({
    url: '/api/scheduler/current/instance/downStreamFailedBatchRetrying',
    method: 'POST',
    data: { taskInstance: String(taskInstance) }
  });
}
```

---

## 六、扩展参考：数栖平台其余四层鉴权接口速查

若后续需要在 Web 版中扩展“离线开发 / 控制台 / 按钮权限点”功能，可按以下顺序接入：

| 鉴权层级 | 接口 | 用途 |
| :--- | :--- | :--- |
| 会话校验 | `GET /api/uac/current/account/loginSessionInfo` | 校验当前 Cookie 会话是否有效 |
| 租户产品校验 | `GET /api/uac/current/product/checkTenantProductExist?productCode=batch` | 检查租户是否开通某产品 |
| 项目列表 | `GET /api/uac/current/project/simple/list` | 获取当前用户有权限的项目列表 |
| 项目产品校验 | `GET /api/uac/current/product/checkProjectProductExist?projectId=...&productCode=batch` | 检查项目是否开通该产品 |
| 工作空间 | `GET /api/project/current/workspace/list?projectId=...` | 获取项目对应的 `workspaceId` |
| 项目 RBAC 权限码 | `GET /api/uac/current/function/listForUserInProject?projectId=...&productCode=batch` | 获取细粒度按钮权限码（如 `batch:task_execute[x]`、`batch:instance_retry[x]`） |
| 菜单树 | `GET /api/uac/current/menu/listUserMenus?productCode=batch&parentId=0&projectId=...` | 获取用户可见导航菜单 |

---

## 七、现有 UI 交互与北欧简约视觉规范（供 GPT 还原界面）

* **全英文极简界面**：所有标题、按钮、提示文案均使用简洁英文。
* **配色方案（Nordic Minimalism）**：
  * 页面背景：`#F6F4EF`（燕麦白）
  * 卡片底色：`#FCFBF8` + 细边框 `#E6E1D8` / 分割线 `#DED9CE`
  * 主文字：`#222524`（深炭灰）；次要文字：`#6E6C66`；辅助灰：`#9B978E`
  * 主强调色：`#2F423C`（深松木墨绿，用于 `start`/`end` 选中滑块与 `Rerun DS Failed` 按钮）
  * 登录按钮：浅灰 `#E5E2DC`（边框 `#D6D2C9`，文字 `#222524`）
  * 状态指示灯：`WAIT` 灰 `#9B978E`、`SUCCESS` 绿 `#3D8B5E`、`STOP` 红 `#C95248`
* **页面结构**：
  1. **登录页**：居中猪头线稿 Logo + `Account` / `Password` 输入框 + 浅灰色 `Sign In` 按钮。
  2. **主页**：
     * 顶部居中猪头 Logo
     * 上分割线以上：左侧 Flow 单选下拉框（5 个固定选项）+ 中间 `start` / `end` 滑动分段开关 + 右侧圆形电源退出图标
     * 上下分割线之间：可滚动当天任务实例列表（最多下滑翻 10 页），每条右侧 `more ›` 点击展开：
       * 第 1 行：展示 `taskInstance` 字段
       * 第 2 行：3 个按钮 `Rerun DS Failed`、`Set Success`、`Stop It`
     * `Rerun DS Failed` 成功后弹出带微笑猪头图标的 `Rerun succeeded` 暖白提示卡片。

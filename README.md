# 数栖平台移动助手（微信小程序初始工程）

零外部依赖的微信原生小程序基础工程，已按数栖大数据平台（v5.1.0）实际接口完成：
- **三步登录与密码加密**：UTF-8 标准 32 位小写 MD5 -> `account/login` -> `user/listUsers` -> `account/bindUser` -> `loginSessionInfo`
- **手动 Cookie 会话管理**：自动解析/合并响应头 `Set-Cookie`（及 `res.cookies`）并在后续 `wx.request` 自动附带 `Cookie`
- **四层鉴权与项目上下文**：租户产品校验 -> 项目产品校验 -> `workspaceId` 拉取 -> 项目 RBAC 权限码（`listForUserInProject`），并在业务请求中自动注入 `projectid` 与 `nsid` 请求头
- **只读离线作业查看**：支持浏览离线作业目录、查看作业详情（自动解码 Base64 SQL 源码）与按钮级 RBAC 权限演示

## 快速开始（导入微信开发者工具）

1. 打开 **微信开发者工具**，点击 **导入项目**。
2. 目录选择当前项目根目录：`/Users/henrychen/projects/wechat_mini_pgm`。
3. **AppID** 可直接点击右侧 **测试号**（或填入你已申请的小程序 AppID）。
4. 确认右上角 **详情 -> 本地设置** 已勾选：
   - **不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书**（工程配置文件已默认设为 `urlCheck: false`）。
5. 点击 **编译**，输入你的数栖账号和密码即可登录体验。

## 目录结构

```text
├── app.js / app.json / app.wxss     # 小程序入口、路由、全局样式与 hasPermission() 鉴权方法
├── project.config.json              # 微信开发者工具配置（已关闭本地合法域名校验）
├── utils/
│   ├── config.js                    # BASE_URL 与本地存储键定义
│   ├── md5.js                       # 纯 JS UTF-8 32 位小写 MD5（零依赖）
│   ├── base64.js                    # UTF-8 安全的 Base64 解码（解码作业 SQL）
│   ├── cookie.js                    # 手动 CookieJar（提取 Set-Cookie 与持久化）
│   └── request.js                   # wx.request 封装（Cookie + projectid/nsid + 过期重登拦截）
├── services/
│   ├── auth.js                      # UAC 三步登录、租户切换、会话校验与登出
│   └── batch.js                     # 项目列表、工作空间、RBAC 权限码、作业目录与详情
└── pages/
    ├── login/                       # 登录页（支持会话自动恢复与失败验证码）
    ├── projects/                    # 项目列表与租户切换页
    ├── tasks/                       # 离线作业目录浏览与项目 RBAC 权限码查看
    └── task-detail/                 # 作业详情、Base64 SQL 解码与按钮级 RBAC 演示
```

## 上线 / 体验版说明

由于当前目标地址 `http://bigdata-dtwave.bghdkj.com` 为 HTTP 协议，发布体验版或正式版前建议搭建一层轻量 HTTPS 反向代理或 BFF 服务，然后将 `utils/config.js` 中的 `BASE_URL` 切换为已备案的 HTTPS 域名，并在微信公众平台配置 `request 合法域名`。

# OpenYouTape

一个开源影视网站：**DeWEB 观众端 + 本地管理后台 + TapeRelay 视频存储**。

目前没有业务后端、账号服务器或服务端数据库。“管理后台”是运行在维护者浏览器中的管理应用；Node.js 只用于构建与本机静态服务，真实权限由钱包签名、节点与合约验证。

## 工程结构

```text
OpenYouTape/
├─ README.md                   项目入口与架构说明
├─ docs/
│  └─ backend.md               后端边界与部署拓扑
├─ web/                        npm 工程根目录
│  ├─ apps/
│  │  ├─ deweb/                公开观众端源码与部署说明
│  │  └─ admin/                本地管理后台源码与使用说明
│  ├─ shared/                 片库校验、公开数据投影、SDK 入口
│  ├─ scripts/                构建、语法检查、本机静态服务
│  ├─ tests/                  钱包、前后台、发布隔离及构建测试
│  ├─ dist/                   自动生成，不入库
│  │  ├─ deweb/               仅允许此公开产物部署到 DeWEB
│  │  └─ admin/               本机管理工具及前台预览产物
│  ├─ package.json
│  ├─ package-lock.json
│  ├─ LICENSE
│  └─ THIRD_PARTY.md
└─ research/                   早期协议调研，不参与构建或发布
```

## 快速开始

Node.js 22.12+，npm；远程管理操作需要浏览器钱包。

```sh
cd web
npm ci
npm run dev
```

- 本地后台：http://127.0.0.1:5173/admin.html
- 本地观众预览：http://127.0.0.1:5173/
- 公开构建预览：http://127.0.0.1:5173/release-template/index.html

首次公开构建目录为空，避免误发布 mock 片库。管理端本地预览默认使用演示资料。用后台导出公开 ZIP，或带片库参数构建，才能得到真实公开目录。

## 分别部署与使用

| 部分 | 部署位置 | 文档 |
|---|---|---|
| 观众端 | DeWEB 电路容器，上传公开 ZIP 内容或 `web/dist/deweb/` 内文件 | [DeWEB 部署与使用](web/apps/deweb/README.md) |
| 管理后台 | 维护者本机；不放入公开站点 | [本地管理部署与使用](web/apps/admin/README.md) |
| 业务后端 | 当前不需要，也未实现 | [后端边界说明](docs/backend.md) |
| TapeRelay 节点 | 外部存储与通信基础设施 | 本项目不包含节点服务端部署程序 |

## 数据归属

- 已上架的公开片库：`catalog.json`，发布到 DeWEB。
- 视频：TapeRelay；片库保存清单哈希、电路和节点引用。
- 海报：目前配置外部 HTTPS 链接；字幕管理、多清晰度仍待开发。
- 草稿、下架影片与管理备份：本地浏览器及维护者导出文件。
- 收藏和观看进度：观众浏览器本地。
- 钱包会话：仅在内存，刷新或锁定即清除，不进入构建产物。

不要把管理备份 JSON、`dist/admin`、整个 `web` 目录或 `research` 上传到公开容器。公开目录与完整备份不是同一种文件。

## 验证与限制

在 `web` 运行 `npm run check`；保持本地服务开启后运行 `npm run verify`，浏览器测试需要本机 Microsoft Edge。测试使用隔离上下文，包含模拟钱包权限、前后台交互、ZIP 隔离与带片库参数的构建验证。

自动化不会连接真实用户钱包、上传真实视频或发送主网交易。实际 RPC、节点配额、视频编码和 DeWEB 外壳兼容性仍需持有人验收。

原始代码采用 [MIT](web/LICENSE)，第三方依赖和媒体遵循各自许可，见 [素材说明](web/THIRD_PARTY.md)。

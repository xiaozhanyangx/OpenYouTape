# OpenYouTape Web 工程

项目架构和完整目录见 [根 README](../README.md)。本目录是统一 npm 工程，观众端与本地管理端共享依赖，分别构建，不能混合部署。

## 文档入口

- [DeWEB 观众端部署与使用](apps/deweb/README.md)
- [本地管理后台部署与使用](apps/admin/README.md)
- [当前为何不需要业务后端](../docs/backend.md)
- [第三方依赖与素材](THIRD_PARTY.md)

## 命令

在本目录执行：

| 命令 | 用途 |
|---|---|
| `npm ci` | 按锁文件安装依赖 |
| `npm run dev` | 构建后启动本机管理工具和预览 |
| `npm run serve` | 仅启动已有构建，不覆盖入口配置 |
| `npm run build` | 构建管理端及待配置的公开网页模板 |
| `npm run build -- --circuit 123.2.0` | 构建指向指定电路 catalog 入口的公开网页 |
| `npm run check` | 检查源码、构建脚本及测试语法 |
| `npm run verify` | 钱包权限、前后台、发布隔离和构建回归 |

Node.js 22.12+。浏览器回归测试需本机 Microsoft Edge，先保持 `npm run serve` 开启，再在另一个终端运行测试。测试使用隔离上下文；构建测试结束会恢复待配置的公开模板，勿与正式构建同时运行。

## 输入与产物

源码：`apps/deweb`、`apps/admin`、`shared`。脚本：`scripts`。测试：`tests`。生成目录：`dist`，可重新构建，不入库。

- `dist/deweb/`：公开部署目录，只有五个公开文件。
- `dist/admin/`：本机管理工具与观众预览，不公开部署。
- `backups/`：可选的本地备份目录，已忽略，切勿当作公开资源。

后台导出 JSON 含草稿；TapeRelay 公开片库只含已上架影片。公开 ZIP / `dist/deweb/` 只含网页和 `site-config.json` 固定入口。默认影片、配图和演示视频仍是 mock 素材，真实发布时自行维护内容。

SDK 固定 `0.1.0-test.132`，源码用原生 JS/CSS，esbuild 输出浏览器包。静态服务仅监听 `127.0.0.1:5173`，不接受业务写请求。真实上传、签名、主网发布、节点容量与 DeWEB 外壳播放仍需维护者验收；自动化不操作真实钱包。

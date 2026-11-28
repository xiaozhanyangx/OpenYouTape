# 观众端

此目录是源码。公开部署对象为 `web/dist/deweb/`，无需部署管理后台或 Node.js 服务。

## 使用本地后台部署

1. 按 [后台文档](../admin/README.md) 启动管理工具，连接电路持有人钱包。
2. 上传影片资源、编辑资料并上架。可在“影片管理”点击“更新片库”，同步到 TapeRelay，无需 gas。
3. 打开“网站发布”。部署到 DeWEB 时生成计划，可选择托管发布或逐笔确认。使用静态托管时，下载公开站点 ZIP，解压后在托管平台上传网页文件。

可以在“网站发布 → 站点设置”自定义标题、Logo 和主题色。保存后从“影片管理”更新 TapeRelay 片库，观众刷新即可看到。
4. 打开观众网站，检查片库、影片详情和播放。

日常资料修改只需重新签名更新片库；网站代码升级才重新部署网页。完整管理备份含草稿，不是网页发布包。

## 手动构建网页

在 `web/` 执行，把示例编号换成自己的电路：

```sh
npm ci
npm run build -- --circuit 123.2.0
npm run serve
```

生成目录：

```text
dist/deweb/
├─ index.html
├─ app.js
├─ style.css
├─ sdk.bundle.js
├─ site-config.json
└─ catalog.json（提供快照时生成）
```

`site-config.json` 格式：

```json
{"version":1,"circuit":"123.2.0.tape","pointer":"catalog"}
```

后台生成的发布计划和 ZIP 会附带 `catalog.json`，里面是已上架影片、站点设置及发布时的 TapeRelay 版本。手动构建时，可用 `npm run build -- --catalog /path/to/catalog.json` 复用公开站点 ZIP 中的快照。无参构建生成待配置的模板。检查手动构建结果请使用 `npm run serve`。 [本地观众端预览](http://127.0.0.1:5173/release-template/index.html)

## 片库读取与权限

观众无需账号或钱包。页面先显示和网站一起发布的 `catalog.json`，再读取并验证 TapeRelay 的签名入口。TapeRelay 版本更高时，页面加载并验证新的清单和 JSON，再更新片库。版本相同、较旧或节点暂不可达时，页面继续使用随站发布的片库。旧站点可以直接从 TapeRelay 读取。片库最大 8 MiB，最多 500 部影片。

影片、海报、字幕和不同清晰度通过片库中的文件引用读取。海报检查格式与大小并延迟加载；视频切换恢复位置与倍速；字幕支持选择语言或关闭。不同清晰度需提前转码上传，系统不自动转码。

收藏与观看进度保存在当前浏览器，不跨设备同步。演示素材和填写的 HTTPS 链接依赖外网，实际影片请使用明确授权的素材。

## 更新与回滚

保留管理 JSON 备份和网页 ZIP。恢复影片时导入备份并重新签名更新片库；恢复网页时重新部署保留的网页包。网页发布逐文件逐块写入，非原子事务，中途可能新旧混用；中断后可重新生成计划续传。未包含的旧远程文件不会自动删除。

## 静态站点的搜索和分享预览

部署到独立 HTTPS 站点时，从 `web` 目录运行 `npm run build -- --catalog /path/to/catalog.json --site-url https://your-site.example/`。构建会为快照中的已上架影片生成独立页面和站点地图，并为分享链接配置 YouTape 封面。将 `dist/deweb` 整个目录部署到站点根目录。片库在 TapeRelay 发布后，重新构建站点会把新影片加入站点地图。

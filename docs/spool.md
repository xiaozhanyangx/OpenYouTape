# 可选：经由 Spool 上传 / Optional: upload through Spool

[简体中文](#简体中文) · [English](#english)

## 简体中文

[Spool](https://github.com/miracle352/spool) 是 TapeRelay 的 S3 网关。管理后台可以把视频、海报和字幕经由 Spool 存储，默认的 SDK 上传方式不受影响。

**它带来什么**

- 用任何 S3 工具上传：aws cli、rclone、各语言的 AWS SDK。大批量导入片源时不用开着浏览器。
- 文件照样是 TapeRelay 公开文件（分片 + 清单对象），观众端的读取和播放方式完全不变。
- Spool 会定期核对每台节点上的每个分片，缺了会自动补传。
- 删除时按引用计数释放分片，不会误删其他文件还在用的分片。

**设置**

1. 运行 Spool。建议在自己的电路上运行（文件记在 Spool 所在电路名下，占用该电路的配额）：`TAPERELAY_KEY=trk1_… npx -y github:miracle352/spool serve --backend taperelay`。
2. 新建一个**公开**桶：`aws s3api create-bucket --bucket openyoutape --acl public-read --endpoint-url https://你的网关`。私有桶的文件会被加密，观众无法读取，后台会拒绝。
3. 管理后台 → 存储节点 → Spool 网关：填写网关地址、桶、Access key 和 Secret key，点「检查连接」，勾选后保存。

密钥只保存在当前浏览器（localStorage），不会写进片库或发布的网站。上传完成后，片库里的引用和平常一样是 `{manifest, account, servers}`，`account` 和 `servers` 是 Spool 网关所在的电路和节点。

**目前的限制**：后台的「核对副本」用的是当前登录电路的 SDK 核对；经由 Spool 存储的文件，请在 Spool 控制台查看副本状态。

**测试**：`node web/tests/verify-spool.mjs`（需要一个本地 Spool，见文件开头的说明）上传一个 19 MiB 的视频（分段上传），再按观众端的方式读回并逐字节核对。

## English

[Spool](https://github.com/miracle352/spool) is an S3 gateway for TapeRelay. The admin can store videos, posters and subtitles through it; the default SDK upload is unchanged.

**What it adds**: upload with any S3 tool (aws cli, rclone, the AWS SDKs) for bulk imports; files are still TapeRelay public files (chunks plus a manifest object), so the viewer reads and plays them exactly as before; Spool checks every piece on every node and re-uploads anything missing; deletes are reference-counted, so a piece another file still uses is never released.

**Setup**: run Spool, ideally on your own circuit (files are claimed by the circuit Spool runs on). Create a **public** bucket (`--acl public-read`); private buckets are encrypted and the admin refuses them. Then Admin → Storage → Spool gateway: endpoint, bucket, access key, secret key, "检查连接" (check), enable, save. Keys stay in this browser and never go into the catalog or the published site.

**Limit today**: the admin's replica check uses the signed-in circuit through the SDK; check copies of Spool-stored files in the Spool console.

**Test**: `node web/tests/verify-spool.mjs` against a local Spool (instructions at the top of the file) uploads a 19 MiB video in parts and reads it back the way the viewer does, byte for byte.

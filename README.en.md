![OpenYouTape — open-source decentralized video website](docs/assets/openyoutape-logo.png)

# OpenYouTape

[简体中文](README.md) · English

🎬 **Build your own decentralized cinema. Publish the website on-chain and stream films from distributed storage nodes.**

- [On-chain demo](https://1-2-416.tapekit.org/) · Circuit `1.2.416.tape`
- [Static viewer demo](https://youtape.pages.dev/)
- [Online admin](https://youtape-admin.pages.dev/admin.html) · Sign in with your own circuit and its holder wallet

OpenYouTape uses **TapeRelay distributed storage** for the catalog, videos, posters, and subtitles. The viewer's browser reads and verifies content directly from storage nodes. Publish the viewer to a **DeWEB on-chain container** or a static host. Both deployments can use the same catalog. Maintainers manage content with wallet signatures. Viewers can watch without an account or wallet. [DeWEB](https://tapekit.org/) · [TapeRelay](https://taperelay.com/)

The frontend uses **vanilla JavaScript, HTML, and CSS**. The **TapeRelay and TapeStore SDKs** handle storage and playback. **X Layer contracts and wallet signatures** control publishing permissions. **Node.js and esbuild** run the local tools and build static files. You can operate the site without running a dedicated application server or database.

Decentralization comes from on-chain website publishing, replication across storage nodes, and verification in the browser. The site still relies on TapeRelay nodes for files and RPC providers for chain reads. Availability depends on the nodes that store and serve your files.

## 🎬 How it works

### 🧩 Components

| Component | What it does | Where it runs |
|---|---|---|
| Viewer website | Browse, search, save, and play films | DeWEB container or static hosting |
| Admin dashboard | Add films, manage categories, and publish catalogs and websites | Locally or on static hosting, with circuit-holder wallet sign-in |
| File storage | Store the public JSON catalog, video, posters, and subtitles | TapeRelay nodes |

DeWEB hosts the website. TapeRelay stores the catalog and media files. The admin dashboard lets the maintainer manage both from one place.

### ✨ Features

- **Viewers** can browse featured titles and categories, search the catalog, open film details, stream while downloading, change playback speed and quality, choose subtitles, save films, and resume playback. The detail page starts loading the video manifest and first data block before playback. Watchlists and progress are stored in the current browser.
- **Maintainers** can upload video, posters, and subtitles individually or in batches, manage categories and featured titles, customize the site, and back up the catalog. Publish to DeWEB or download a ZIP for static hosting.

The viewer starts in dark mode and the admin starts in light mode. Both remember the theme selected in the current browser.

### 🔄 How a film reaches the viewer

```mermaid
flowchart TB
    subgraph Local["🛠️ Maintainer's computer"]
        Maintainer["Maintainer"]
        Admin["OpenYouTape admin<br/>Edit films · Upload media · Publish"]
        Wallet["Holder wallet<br/>Identity verification · Signing"]
        Drafts[("Local drafts and working catalog")]
        Maintainer --> Admin
        Wallet -. "Authorization and publishing transactions" .-> Admin
        Admin <-->|"Save and read"| Drafts
    end

    subgraph Chain["🌐 DeWEB · On-chain website"]
        Website["Circuit website<br/>Pages · Player · Catalog configuration"]
    end

    subgraph Storage["📦 TapeRelay · Distributed file storage"]
        Pointer["Signed catalog pointer<br/>Identifies the current catalog JSON"]
        Node1["Storage node A<br/>Catalog · Video · Posters · Subtitles"]
        Node2["Storage node B<br/>Catalog · Video · Posters · Subtitles"]
        Node3["Storage node C<br/>Catalog · Video · Posters · Subtitles"]
    end

    subgraph Audience["🎬 Viewer · No account or wallet required"]
        Browser["Browser<br/>Browse · Verify · Stream"]
        Personal[("Local watchlist and playback progress")]
        Browser <-->|"Save and read"| Personal
    end

    Admin -->|"① Upload catalog and media"| Node1
    Admin -->|"Sign catalog update (no gas)"| Pointer
    Admin -->|"① Upload replica"| Node2
    Admin -->|"① Upload replica"| Node3
    Admin -->|"② Publish or upgrade website (gas)"| Website
    Website -->|"③ Load website and catalog configuration"| Browser
    Pointer -->|"④ Verify signature and find latest catalog"| Browser
    Node1 -->|"⑤ Read and verify catalog and media"| Browser
    Node2 -. "Alternate replica" .-> Browser
    Node3 -. "Alternate replica" .-> Browser

    classDef management fill:#34261c,stroke:#ff7041,color:#fff;
    classDef deweb fill:#183a30,stroke:#76c7a6,color:#fff;
    classDef relay fill:#1c3048,stroke:#80b4ed,color:#fff;
    class Admin,Wallet management;
    class Website deweb;
    class Pointer,Node1,Node2,Node3 relay;
```

For the initial deployment, upload your media and publish the website with a catalog snapshot to DeWEB or a static host. The viewer can display the bundled snapshot immediately. The browser checks the signature and authorization of the TapeRelay catalog pointer and switches to a newer verified version when available. It verifies media using content hashes. After setup, **Update catalog** syncs changes without redeploying the website or paying gas.

### 📦 Where is the data stored?

- **Pages and catalog configuration** live on DeWEB or static hosting. The configuration identifies the website circuit and its `catalog` pointer.
- **Published catalog JSON** lives on TapeRelay. It contains listed films, the site title, a logo reference, and the theme color. The signed `catalog` pointer identifies the current version.
- **Video, posters, and subtitles** are uploaded as public TapeRelay files. The browser can reuse verified posters locally. A static build can also bundle featured posters.
- **Drafts and the working catalog** stay in the maintainer's browser and can be exported as a JSON backup.
- **Watchlists and playback progress** stay in each viewer's browser.

Saving, listing, or unlisting a film first changes the local catalog. Use **Update catalog** to sync those changes for viewers. The dashboard signs the update with your login authorization. Unlisting leaves the TapeRelay files in storage.

### 🗄️ Optional: upload through Spool

The **Storage nodes** page can route uploads through an optional Spool gateway: videos, posters, and subtitles go in over the S3 API, Spool stores them as TapeRelay public files, and viewers play them exactly as before. Turn the switch off to return to the default SDK upload.

- **S3-compatible ingress, not any S3 backend.** Spool must turn files into TapeRelay chunks and manifests and expose `/_spool/public` and `/_spool/object`. Plain AWS S3, MinIO, or R2 cannot serve as the media backend on their own.
- **Keys stay in this browser.** The access key and secret key live in localStorage and are never written to the catalog or the published site. Re-enter them in another browser, and clear site data on shared machines.
- **The bucket must be public.** Spool encrypts objects in a private bucket, so viewers cannot play them; the dashboard refuses such a bucket.
- **Prefer running Spool on the same circuit.** Replica checks and old-object cleanup only cover files owned by the signed-in circuit. With a gateway on another circuit, manage replicas in the Spool console, and note that replaced or unlisted media is not released by the dashboard.
- Bulk imports can also go through aws cli, rclone, or other S3 tools. See [Spool upload notes](docs/spool.md).

### 🔑 Do I need a server, account, or wallet?

Maintainers use the circuit-holder wallet to authorize uploads and publishing. The dashboard never asks for that wallet's private key, recovery phrase, or API key. Viewers can watch without signing in.

You can turn off your computer after publishing. Availability depends on TapeRelay nodes continuing to serve the files. Initial setup, on-chain website publishing, and on-chain configuration changes require gas. Uploading files and signing catalog updates require no gas. Storage pricing, quotas, and renewals depend on the nodes you use.

### ⚖️ How does this compare with a traditional video site?

| Cost | Typical self-hosted setup | OpenYouTape |
|---|---|---|
| Website server and application backend | Rent and maintain servers or managed services | Publish static pages on DeWEB or a static host. The browser talks directly to TapeRelay and chain RPCs |
| Catalog database | Run or pay for a database | Store public JSON on TapeRelay and update it with a signed pointer |
| Admin login | Build and maintain accounts and permissions | Verify the circuit-holder wallet |
| Routine catalog updates | Update server-side data or rebuild the site | Update the signed catalog pointer without gas or a website redeployment |
| Video, posters, and subtitles | Pay for object storage, bandwidth, or a CDN | Use TapeRelay storage and its node plans |
| Viewer data | Store accounts and cross-device viewing history where offered | Keep watchlists and viewing progress in the viewer's browser |

OpenYouTape is intended for individuals and small teams that want to minimize recurring server, backend, and database costs. DeWEB changes still require gas. Actual storage and delivery costs depend on node plans, file sizes, replica counts, and traffic.

## 🚀 Deploy your site

The dashboard currently uses Chinese labels. The steps include those labels so you can find the controls.

### 1️⃣ Install the tools

- Install [Node.js](https://nodejs.org/en/download), LTS version 22.12 or later.
- Install [Git](https://git-scm.com/downloads).
- Install an X Layer-compatible wallet extension, such as OKX Wallet, in Chrome or Edge.

Keep some **OKB on X Layer** in the publishing wallet for setup and on-chain transactions. Your wallet shows the current cost before each transaction.

### 2️⃣ Download and start OpenYouTape

Open Terminal or PowerShell on Windows, or Terminal on macOS. Run each line in order.

```sh
git clone https://github.com/xiaozhanyangx/OpenYouTape.git
cd OpenYouTape/web
npm ci
npm run dev
```

The server is ready when you see:

```text
OpenYouTape: http://127.0.0.1:5173
```

Keep the terminal open and visit the [local dashboard](http://127.0.0.1:5173/admin.html). You can also use the [hosted dashboard](https://youtape-admin.pages.dev/admin.html).

To try the editor without connecting a wallet, click **仅离线编辑草稿** (Edit drafts offline), then open the [local viewer preview](http://127.0.0.1:5173/). The preview runs on your computer.

### 3️⃣ Set up your website circuit

1. Open the [TapeRelay console](https://www.taperelay.com/console/).
2. Connect the wallet that will manage the site and switch to **X Layer**.
3. Choose **一键开通** (One-click setup) and approve the transactions and authorizations shown by the console and wallet.
4. Save your circuit number. It looks like `1.2.0`, which is only an example.

If you already have a circuit, select it in the console and check that its container is active and the storage nodes are configured. For detailed setup instructions, see the [official TapeRelay guide](https://taperelay.com/docs/DEVELOPERS.en).

### 4️⃣ Sign in to the admin dashboard

1. Open the [local dashboard](http://127.0.0.1:5173/admin.html). If you are editing offline, click **重新登录** (Sign in again).
2. Click **连接钱包** (Connect wallet), connect the wallet that holds your circuit, and switch to **X Layer Mainnet (chain ID 196)**.
3. Choose **加载容器 → 查询我的容器** (Load containers → Find my containers), then select yours. To skip scanning, choose **手动输入电路编号** (Enter circuit manually) and enter the circuit number or its full `0x` container address.
4. Click **进入工作台** (Open dashboard) and confirm the signature in your wallet.

A successful login displays the wallet address, circuit number, and **身份和签名已验证** (Identity and signature verified). The login authorization lasts eight hours and survives refreshing the same tab. Sign in again after it expires, after switching wallets, or after locking the session. If your circuit is missing from the search results, enter it manually.

Each circuit has a separate working catalog in the browser. On first login, the dashboard loads that circuit's published catalog. A new circuit starts empty. Drafts from offline mode can be exported as JSON and imported into the intended circuit under **影片管理** (Film management).

- Use **网站发布 → 站点设置** (Website publishing → Site settings) to customize the title, logo, and theme color. Then update the catalog under **影片管理**.
- Use **存储节点** (Storage nodes) to check usage and quotas, open the TapeRelay console, or choose upload nodes. New uploads default to the first two configured nodes.

### 5️⃣ Add a film

1. Open **影片管理** (Film management) and confirm the active circuit at the top.
2. Click **新增影片** (Add film).
3. Enter a title, year, and duration, and choose one or more categories. Use **从本地视频读取** (Read from local video) to detect the duration. You can keep the generated film ID.
4. Add optional credits and a synopsis. The same page also accepts the video, poster, and subtitle files.
5. Click **保存影片** (Save film) if you want to save the details first. Films marked as drafts stay in the dashboard.

### 6️⃣ Upload files and list the film

1. In **影片上传** (Video upload), choose an **MP4 or WebM** file and click **上传视频** (Upload video). Uploading an original source saves the detected duration when available.
2. Select a **JPEG, PNG, or WebP** poster and any subtitles. Queue the uploads together and keep the tab open while they run.
3. Return to **影片管理** (Film management), list the film, and choose **更新片库** (Update catalog) when ready. The video upload also offers a shortcut to update the public catalog. The public catalog includes listed films.
4. Open the [local viewer preview](http://127.0.0.1:5173/) and test playback.

For multiple films, choose **影片管理 → 批量新增** (Film management → Add in bulk). Enter a title and video on each row. Posters and subtitles are optional. Click **批量上传** (Upload in bulk). When at least one film is uploaded successfully, you can update the catalog from the prompt or update it later in Film management.

- **Playback format**. H.264 in an MP4 container is recommended for broad browser compatibility. You can upload separate versions at 1080p, 720p, or 480p to provide a quality selector.
- **Subtitles**. Select the language and upload UTF-8 `.vtt` or `.srt` (up to 2 MiB). SRT is converted to WebVTT.
- **Resource management**. Expand **资源清单** (Resource list) to inspect or remove a film's video, poster, or subtitles. Use **检查并补齐副本** (Check and repair replicas) to restore missing data on a node. Reuploading the same quality or subtitle language replaces its catalog reference.
- **Older encrypted files**. Use **转为公开** (Convert to public) with the original browser's saved key or the old private link. You can also upload the original file again. Update the catalog after conversion or replacement.

### 7️⃣ Publish your website

In **影片管理** (Film management), verify the active X Layer catalog circuit and click **更新片库** (Update catalog). Wait for it to finish, then pick a deployment method.

**Option A · DeWEB**

1. Open **网站发布 → DeWEB 链上部署** (Website publishing → DeWEB deployment). Click **生成发布计划** (Generate plan), then verify the target container, files, and transaction count.
2. For plans with multiple transactions, choose **托管发布（推荐）** (Hosted publishing) or **逐笔确认** (Confirm each transaction). Hosted publishing usually asks the main wallet to grant temporary write permission and fund the temporary wallet with OKB. Keep the original tab open during publishing.
3. After publishing, open **开启公开访问** (Enable public access). If access is closed, review the fee and expiration for 12 months, then confirm with the circuit-holder wallet. The dashboard verifies the resulting expiration on-chain.
4. Open the official gateway from the publish result and test the homepage and video. After hosted publishing completes, click **退回托管余额** (Return hosted balance) in the original tab to return unused OKB to the main wallet.

On-chain publishing and public-access transactions require gas. If publishing is interrupted, check the wallet transactions and regenerate the plan in the original tab. Completed files are skipped, and eligible partially written files resume from their remaining chunks.

**Option B · Static hosting**

1. Open **网站发布 → 静态网站部署** (Website publishing → Static hosting). Verify the catalog circuit and download **公开站点 ZIP** (Public site ZIP).
2. Unzip the files and upload them to Cloudflare Pages or another static hosting provider.
3. Open the hosting provider's URL and verify the homepage and playback.

To package the dashboard too, select **包含管理后台** (Include admin). Deploy `viewer/` and `admin/` to separate domains. Open `/admin.html` on the admin domain and sign in with the circuit-holder wallet.

### 8️⃣ Open and share your website

For static hosting, share its HTTPS URL. For DeWEB, use a compatible gateway or an X Layer-capable DeWEB browser. [Community DeWEB browser](https://tapeout.link/tapekit/)

```text
tape://123.2.0.tape/
```

Replace the example circuit with your own. For circuit `1.2.416.tape`, the official gateway is [1-2-416.tapekit.org](https://1-2-416.tapekit.org/). Third-party X Layer gateways can use the format `https://1-2-416.<gateway-domain>/`.

If the gateway says the Service Worker is installed but has not taken control, reload normally. Use the public URL when sharing. The `127.0.0.1` address is only accessible on your computer.

## 🛠️ Update your site later

Start the local dashboard again from `OpenYouTape/web` with `npm run dev`, or open the hosted dashboard. Connect the holder wallet, select your circuit, make changes, and click **更新片库** (Update catalog). Viewers will see the updated catalog when they refresh. Redeploy the website when upgrading its code or changing its catalog entry configuration.

If upgrading from an older version that only supports direct wallet signatures, redeploy the viewer before updating the catalog with the new dashboard.

On another device or browser, connect the holder wallet and pick the same circuit. The dashboard loads its published catalog. Use **拉取已发布片库** (Pull published catalog) in Film management to add films published from another device. The pull operation keeps local records for matching film IDs. Restore drafts and unlisted records from a JSON backup.

## 💡 Troubleshooting

| Problem | What to check |
|---|---|
| `git`, `node`, or `npm` is missing | Install Git and Node.js, then reopen the terminal |
| PowerShell blocks `npm.ps1` | Run the same commands in Windows Command Prompt |
| Dashboard won't open or port is busy | Check the startup URL and keep the server running. Stop a previous instance with `Ctrl+C` if needed |
| Wallet not detected | Open the dashboard in Chrome or Edge with the wallet extension enabled |
| Wallet is not the circuit holder | Check the circuit number and connect its holder wallet. Use the container address if entering an address manually |
| Discovery file is invalid or storage nodes are missing | Check container setup and node configuration in the TapeRelay console |
| Storage quota is exceeded | Check storage usage and plans for the selected nodes |
| New film is missing | Make sure it is listed, then update the public catalog |
| DeWEB gateway says the site is private | Check **网站发布 → 开启公开访问** (Website publishing → Enable public access) |
| Video does not play | Try a short H.264 MP4 and check network and node availability |
| Admin and viewer show different catalogs | The public viewer shows the published catalog. A circuit-specific preview shows the working catalog in your browser |
| Service Worker has not taken control | Reload normally or reopen the gateway in Chrome or Edge |

## 📚 More documentation

- [Admin guide (Chinese)](web/apps/admin/README.md)
- [Manual DeWEB build and deployment (Chinese)](web/apps/deweb/README.md)
- [Development commands (Chinese)](web/README.md)
- [Backend architecture (Chinese)](docs/backend.md)
- [Optional: upload through Spool (S3 gateway)](docs/spool.md)

The code is available under the [MIT License](web/LICENSE). Third-party assets and dependencies follow their own licenses. [Third-party notices](web/THIRD_PARTY.md)

## ⚠️ Disclaimer

OpenYouTape is an open-source tool for building and managing video websites. Publish only films, clips, posters, subtitles, and other materials that you created, have permission to share, or may lawfully distribute. Do not use this project to host or distribute pirated or infringing material, pornographic content, or other content prohibited by applicable law.

Site operators are responsible for the materials they upload, publish, or share. If a rights holder raises a concern, review it promptly and remove any infringing material. The software's open-source license covers the code. Permission to distribute third-party media is governed by the rights and licenses for that media.

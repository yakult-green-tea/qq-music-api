# QQ Music API 使用文档

QQ Music API 是一个基于 **Koa2 + TypeScript** 的非官方 QQ 音乐 API，支持独立部署，也可以嵌入 Node.js、Electron 和 Serverless 运行环境。

提供扫码登录、歌曲搜索、播放链接、个人音乐库、歌单管理、推荐、电台、歌词及 MV 等功能。

> **适用版本：3.4.0**
>
> - 项目主页：[QQ Music API](../README.md)
> - 接口错误：[错误对照表](./errors.md)
> - 版本兼容：[兼容性政策](./compatibility.md)
> - 更新记录：[CHANGELOG](../CHANGELOG.md)
>
> 本文示例使用虚构的歌曲、歌单和账号标识，请以实际 API 返回的数据为准。

## 目录

- [快速开始](#快速开始)
- [部署与运行环境](#部署与运行环境)
- [配置说明](#配置说明)
- [扫码登录与会话管理](#扫码登录与会话管理)
- [API 接口一览](#api-接口一览)
- [核心功能说明](#核心功能说明)
- [错误处理](#错误处理)
- [旧接口与升级指南](#旧接口与升级指南)
- [项目架构与开发](#项目架构与开发)
- [常见问题](#常见问题)

---

## 快速开始

### 从源码启动

需要 **Node.js 20+** 和 npm。

```bash
git clone https://github.com/yakult-green-tea/qq-music-api.git
cd qq-music-api
npm ci
npm start
```

服务默认运行在：

- API 地址：`http://localhost:3200`
- API Explorer：`http://localhost:3200/explorer`

也可以通过 npm 安装：

```bash
npm install @yakult-green-tea/qq-music-api
node node_modules/@yakult-green-tea/qq-music-api/dist/src/app.js
```

如需固定版本，建议使用对应的 Release Tag，不要直接依赖尚未发布的开发分支。

### API Explorer

项目内置可视化接口调试工具，无需额外安装 Swagger 或其他服务。

支持接口搜索、GET/POST 筛选、参数填写、请求发送、响应查看和当前页面会话的请求日志。

![API Explorer](./explorer-overview.png)

Explorer 根据 `/explorer/metadata` 自动生成接口表单。

设置 `AUTO_OPEN_EXPLORER=true`，服务启动后会尝试自动打开浏览器。

---

## 部署与运行环境

### 支持的运行方式

| 环境 | 接入方式 | 会话模式 |
| --- | --- | --- |
| Node.js | 独立 HTTP 服务 | `stored` |
| Docker | 容器化部署 | `stored` |
| Electron | 嵌入主进程 | `stored` |
| Vercel | Serverless 请求入口 | `sealed` |
| Cloudflare Workers | Serverless 请求入口 | `sealed` |

### Docker 部署

在项目根目录执行：

```bash
npm run build:local-images
npm run run:images
```

默认映射本机 `3200` 端口。

使用 `qq-music-api-state` 命名卷保存设备身份和加密会话，重建容器时应复用相同的卷和 `QQ_SESSION_SECRET`。

未设置密钥时，会话仅保存在内存，重启后需要重新扫码。

自己写启动命令时请加上 `--init`（Compose 用 `init: true`），否则 `docker stop` 要等到超时才会强制结束容器。

镜像基于 Node.js 24 构建，构建命令不会自动上传镜像。

### Serverless 接入

项目提供独立的 Serverless 入口：

```js
import handleRequest from '@yakult-green-tea/qq-music-api/serverless';

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
```

适用于使用标准 Web `Request` / `Response` 的运行时。

宿主负责：

- 提供 `QQ_SESSION_SECRET` 等环境变量。
- 将请求交给 `handleRequest`。
- 按需处理 CORS、OPTIONS 预检及访问控制。
- 使用 MQTT 登录时自行提供 `qqRelay` 中继。

Vercel 使用对应运行时的入口转接到同一处理函数。

### 登录通道支持

| 登录通道 | Node / Docker / Electron | Serverless 无中继 | Serverless 有中继 |
| --- | --- | --- | --- |
| `qq` 手机 QQ | MQTT | ptlogin HTTP | MQTT |
| `wechat` 微信 | 支持 | 支持 | 支持 |
| `qqmusic` QQ 音乐 App | MQTT | 不支持 | MQTT |

**注意：**

- Serverless 无中继时，`qq` 默认使用 QQ 网页登录流程。
- `qqmusic` 使用 MQTT，需要宿主提供长连接中继。
- Cloudflare Workers 可以使用 Durable Object 承载中继。
- 设置 `QQ_PTLOGIN_HTTP_ENABLED=0` 可关闭无中继时的手机 QQ 网页登录。
- 实际支持的通道应以 `GET /login/channels` 返回结果为准。

### Serverless 使用限制

**搜索与播放**

Serverless 请求由部署平台的网络出口发送，可能与用户本地网络得到不同的上游结果。

已观察到以下情况：

- 搜索返回 HTTP `200`，但结果为空。
- 同一账号本地可获取播放链接，Serverless 却返回空链接。
- 部分歌曲在官方客户端可以播放，但通过部署服务无法取链。

这些现象尚不能统一归因于地区、会员或版权限制，也不能保证更换部署方式一定解决。

**会话与设备**

- Serverless 需要稳定的 `QQ_SESSION_SECRET`。
- 更换密钥可能改变派生的设备身份，占用新的登录设备名额。
- Serverless 的 sealed token 无法在登出后立即由服务端撤销。
- 登录会话需要客户端主动续期。

---

## 配置说明

### 常用环境变量

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3200` | HTTP 服务端口 |
| `QQ_SESSION_SECRET` | 未设置 | Serverless 或持久会话的加密密钥 |
| `QQ_SESSION_SECRET_PREVIOUS` | 未设置 | 密钥轮换时读取旧会话 |
| `QQ_AUTH_STATE_PATH` | `.auth-state/qq-device.json` | 设备身份存储路径 |
| `QQ_AUTH_SESSION_PATH` | 内存 | Node 加密会话文件路径 |
| `QQ_PTLOGIN_HTTP_ENABLED` | 开启 | Serverless 无中继时是否启用手机 QQ 网页登录 |
| `QQ_WECHAT_POLL_BUDGET_MS` | `15000` | Node 微信扫码单次检查等待上限，单位毫秒 |
| `QQ_PLAYBACK_HINTS_ENABLED` | 开启 | 是否启用具体播放失败提示及额外查询 |
| `QQ_PLAYBACK_FALLBACK_ENABLED` | 开启 | 登录后取不到完整歌曲时，是否用网页播放器的方式再取一次 |
| `AUTO_OPEN_EXPLORER` | `false` | 启动时自动打开 Explorer |
| `LOG_LEVEL` | `info` | Node 日志级别 |
| `QQ_ENABLE_UPDATE_CHECK` | `false` | 启动时检查 npm 新版本 |
| `QQ_DISABLE_UPDATE_CHECK` | `false` | 强制关闭版本检查 |
| `QQ_UNVERIFIED_WRITES_ENABLED` | 关闭 | 预留的实验写入开关，目前已开放的写入接口不依赖它 |

### 会话安全

账号 POST 写入在会话来自 Cookie 标头、且浏览器发出 `Sec-Fetch-Site: same-site` 或 `cross-site` 时回 `403`，不请求上游。会话来自 `X-QQ-Session` 或 `?cookie=`、未带此标头、以及 `same-origin`／`none` 时保持原有行为。旧写入的正文格式不变；新偏好写入、黑名单新增和取消启用后只收 `application/json`，否则回 `415`。

`GET /logout` 和扫码流程没有这层保护；接受同站其他来源可能触发这些 GET 的风险。偏好写入仅在同一进程内按账号排队，Serverless 多实例之间或与手机 App 同时修改仍可能互相覆盖，这是已接受的风险。

`QQ_SESSION_SECRET` 应使用独立生成的高强度随机密钥，并通过部署平台的密钥管理功能注入。

建议：

- 不要将密钥提交到 Git。
- 不要在日志中记录 Cookie、token 或完整播放链接。
- 长期运行的部署保持密钥稳定。
- 使用文件会话仓库时确保内容加密。
- 多实例部署不要直接共用同一个设备身份文件。

---

## 扫码登录与会话管理

### 登录流程

项目支持手机 QQ、微信及 QQ 音乐 App 扫码，具体通道取决于部署环境。

| 步骤 | 接口 | 说明 |
| --- | --- | --- |
| 1 | `GET /login/channels` | 获取可用通道和会话模式 |
| 2 | `GET /login/qr/key?channel=qq` | 获取二维码标识 `unikey` |
| 3 | `GET /login/qr/create?key=...` | 获取二维码图片 |
| 4 | `GET /login/qr/check?key=...` | 轮询扫码状态 |
| 5 | `GET /login/status` | 查询登录状态 |
| 6 | `POST /login/refresh` | 按需续期 |
| 7 | `GET /logout` | 退出登录 |

`channel` 支持：

- `qq`：手机 QQ 扫码，兼容旧参数 `mobile`。
- `wechat`：微信扫码。
- `qqmusic`：QQ 音乐 App 扫码，使用 App 当前登录的账号。

二维码通过 `data.qrimg` 返回，客户端应按 data URL 的实际 MIME 类型显示，不要固定假设为 PNG。

### 扫码状态码

| 状态码 | 含义 |
| --- | --- |
| `801` | 等待扫码 |
| `802` | 已扫描，等待确认 |
| `803` | 授权成功 |
| `800` | 二维码过期或登录失败 |

`800` 可能代表不同失败原因，需要结合诊断字段判断。

需要取消二维码时，调用 `GET /login/qr/cancel`。

取消、退出登录和过期是三件分开的事：`/login/qr/cancel?key=` 只取消这一个二维码；`/logout` 只退出当前带的会话，不会取消别的正在进行的扫码。手机上已经确认、还在换凭证时被取消的，换完不会发会话。已确认的二维码在有效期过后还会保留 60 秒，轮询照样拿得到 `803`；这段时间里一直没有被轮询领走的登录会被撤销。轮询时遇到意外错误回 `800`、`QR login failed`，并带 `failureStage: qr-poll`、`failureReason: unexpected-error`；只有找不到这个二维码才回 `QR code expired`。

### 登录会话

成功后可以使用以下方式携带会话：

```http
X-QQ-Session: <token>
```

Node 环境也支持 HttpOnly Cookie：

```text
qqmusic_session=<token>
```

请保护好会话 token，不要公开带有会话参数的请求 URL。

### 会话模式与续期

| 项目 | `stored` | `sealed` |
| --- | --- | --- |
| 适用环境 | Node / Docker / Electron | Serverless |
| 凭证存放 | 服务端仓库 | 加密 token |
| 自动续期 | 有请求时自动处理 | 客户端主动请求 |
| token 轮换 | 通常不变 | 可能返回新 token |
| 登出 | 服务端撤销会话 | 清除客户端 token，旧 token 不立即失效 |

两种模式都支持：

```http
POST /login/refresh
```

成功示例：

```json
{
  "code": 200,
  "data": {
    "token": "<session-token>",
    "rotated": true,
    "expiresAt": 1790000000000
  }
}
```

仅在凭证距离到期不足约 6 小时时尝试续期。

对于 Serverless：

- `rotated: true` 时，客户端必须保存新 token。
- 从首次扫码开始，最多续期 30 天。
- 超过期限后需要重新扫码。
- 失败后同一实例内通常会等待 5 分钟再尝试。

对于 Node：

- 有请求进入且符合条件时自动续期。
- 旧会话尚有效时，续期失败不会立即要求重新登录。
- 未包含有效续期材料的凭证无法续期。

### 扫码失败诊断

登录失败时，可关注以下字段：

| 字段 | 作用 |
| --- | --- |
| `failureStage` | 失败发生的步骤 |
| `failureReason` | 网络、超时等固定错误原因 |
| `upstreamCode` | 上游返回的数字码 |
| `upstreamErrorKey` | 已确认的上游错误分类 |
| `failureHint` | 可提供给用户的提示 |
| `retryAfterMs` | 建议等待时间 |
| `primaryFailure` | MQTT 换凭证失败后的原始失败摘要 |
| `fallbackAttempted` | 是否尝试备用验证 |

常见提示包括：

- `login.device-limit`：登录设备达到上限。
- `login.rate-limited`：操作过于频繁。
- `login.wrong-scan-app`：扫码 App 或账号类型不匹配。
- `login.account-restricted`：账号受限。
- `login.rejected`：登录被拒绝。

未确认的上游数字码不会被强行归类。

一般扫码失败会短暂退避约 15 秒；明确触发上游频率限制时约为 30 秒。

---

## API 接口一览

接口按功能分类。需要登录的接口应携带有效会话。

除特别注明外，本节的新式接口在 Node 和 Serverless 均提供相应实现，但实际结果仍取决于会话、部署配置和 QQ 上游响应。

### 登录与用户

| 接口 | 说明 | 登录 |
| --- | --- | --- |
| `/login/channels` | 登录通道与能力声明 | 否 |
| `/login/qr/key` | 获取二维码标识 | 否 |
| `/login/qr/create` | 创建二维码 | 否 |
| `/login/qr/check` | 检查扫码状态 | 否 |
| `/login/qr/cancel` | 取消扫码 | 否 |
| `/login/status` | 查询登录状态 | 是 |
| `/login/refresh` | 会话续期，POST | 是 |
| `/logout` | 退出登录 | 是 |
| `/user/detail` | 用户资料 | 是 |
| `/user/vip` | 会员状态 | 是 |
| `/user/music-gene` | 本人音乐基因 | 是 |

### 搜索与曲库

| 接口 | 说明 | 登录 |
| --- | --- | --- |
| `/search` | 搜索歌曲、专辑、歌单、歌手 | 可选 |
| `/search/hot` | 热搜关键词 | 否 |
| `/search/suggest` | 搜索建议 | 否 |
| `/search/match` | 搜索直接命中的歌曲、歌手、专辑与 MV | 否 |
| `/search/users` | 搜索用户 | 是 |
| `/song/batch` | 批量歌曲详情，POST | 否 |
| `/song/fav-count` | 歌曲收藏数 | 否 |
| `/song/versions` | 歌曲其他版本 | 否 |
| `/song/replacement` | 放不了的歌找可播的其他版本 | 是 |
| `/getSongInfo` | 歌曲资料 | 否 |
| `/getAlbumInfo` | 专辑详情 | 否 |
| `/getLyric` | 歌词与翻译 | 否 |
| `/getMusicPlay/:songmid` | 获取音频播放链接 | 可选* |
| `/song/labels` | 歌曲标签 | 否 |

*Serverless 的播放接口需要有效登录会话。

### 推荐与电台

| 接口 | 说明 | 登录 |
| --- | --- | --- |
| `/user/guess-you-like` | 猜你喜欢 | 是 |
| `/user/recommendation-preferences` | 私人FM／每日30首共用的音乐偏好（只读） | 是 |
| `/user/recommendation-preferences/update` | 修改音乐偏好 | 是 |
| `/user/listening-rank` | 本人听歌排行：日／周／月／年，可选历史日期（只读） | 是 |
| `/user/guess-you-like/modes` | 猜你喜欢单选听歌模式目录（只读） | 是 |
| `/user/guess-you-like/tracks` | 猜你喜欢按模式取一批（不写设置） | 是 |
| `/user/daily-songs` | 每日 30 首 | 是 |
| `/user/personal-fm` | 私人 FM 批次 | 是 |
| `/recommend/feed` | 客户端首页 feed 第 1 页（歌曲与歌单） | 是 |
| `/recommend/playlists` | 推荐歌单 | 可选 |
| `/recommend/radar` | 刷歌模式 | 可选 |
| `/recommend/categories` | 热门歌单分类 | 否 |
| `/recommend/categories/all` | 完整歌单分类 | 否 |
| `/recommend/category-playlists` | 分类歌单 | 否 |
| `/recommend/category-playlists/sorted` | 按指定排序读取分类歌单 | 否 |
| `/recommend/new-songs` | 新歌速递 | 否 |
| `/recommend/new-albums` | 新碟上架 | 否 |
| `/recommend/toplists` | 排行榜列表 | 否 |
| `/recommend/toplist` | 排行榜歌曲 | 否 |
| `/radio/categories` | 匿名电台分类 | 否 |
| `/radio/list` | 账号电台列表 | 是 |
| `/radio/tracks` | 电台歌曲 | 是 |
| `/radio/recommendation-modes` | 普通官方雷达单选 radio ID 选项 | 是 |
| `/radio/recommendation-tracks` | 普通官方雷达批次 | 是 |
| `/song/similar` | 相似歌曲 | 是 |
| `/recommend/autoplay` | 播完自动接歌 | 是 |
| `/recommend/autoplay/similar` | 按一首歌接相似的歌 | 是 |
| `/search/hot/categories` | 按分类的热搜 | 是 |
| `/song/related-playlists` | 包含指定歌曲的相关歌单 | 是 |
| `/song/genre` | 歌曲流派 | 是 |

### 个人音乐库

| 接口 | 说明 |
| --- | --- |
| `/user/playlist` | 自建与收藏歌单 |
| `/user/playlist-detail` | 本人歌单详情，包含不公开歌单 |
| `/user/mvs` | 本人收藏的 MV |
| `/user/recent-plays` | 云端最近播放（只读） |
| `/user/playlist/updates` | 收藏的歌单里哪些有新歌 |
| `/user/sound-power` | 本人的音乐力等级 |
| `/user/business-card` | 当前登录账号的音乐名片 |
| `/user/friend-rank` | 好友听歌日榜（第一页） |
| `/user/singer-rank` | 本人的歌手榜 |
| `/user/medals` | 本人勋章馆的一个分页 |
| `/user/listening-report` | 本人的听歌报告 |
| `/user/liked-songs/categories` | 「我喜欢」的分类 |
| `/user/following/singers` | 本人关注的歌手（第一页） |
| `/user/following/users` | 本人关注的人（第一页） |
| `/user/followers` | 本人的粉丝（第一页） |
| `/user/friends` | 本人的好友（第一页） |
| `POST /user/song/like/batch` | 批量加入或移出「我喜欢」 |
| `/user/liked-songs` | 我喜欢的歌曲 |
| `/user/albums` | 收藏专辑 |
| `/user/cloud` | 音乐云盘 |
| `/user/subscription-status` | 歌曲、歌单及专辑收藏状态 |

以上接口均需要登录。

### 歌单与收藏管理

以下均为需要登录的接口：

| 接口 | 方法 | 说明 |
| --- | --- | --- |
| `/user/playlist/create` | POST | 创建普通歌单 |
| `/user/playlist/rename` | POST | 修改普通歌单名称 |
| `/user/playlist/delete` | POST | 删除普通歌单 |
| `/user/playlist/tracks` | POST | 添加、删除歌单歌曲 |
| `/user/playlist/subscribe` | POST | 收藏或取消收藏歌单 |
| `/user/song/like` | POST | 添加、取消红心 |
| `/user/album/subscribe` | POST | 收藏或取消收藏专辑 |

### 歌手与 MV

| 接口 | 说明 |
| --- | --- |
| `/singer/list` | 歌手列表与分类筛选 |
| `/singer/detail` | 歌手详细资料 |
| `/singer/homepage` | 粉丝数、关注数 |
| `/singer/similar` | 相似歌手 |
| `/singer/songs` | 歌手歌曲 |
| `/singer/mvs` | 歌手 MV |
| `/mv/list` | MV 列表 |
| `/mv/detail` | MV 详情 |
| `/mv/url` | MV 播放链接 |
| `/song/mvs` | 歌曲相关 MV |

以上接口支持匿名访问；`/mv/url` 也可以携带会话获取上游允许的更多画质。

### 评论

| 接口 | 说明 |
| --- | --- |
| `/comment/hot` | 歌曲热门评论 |
| `/comment/new` | 歌曲最新评论 |
| `/comment/count` | 歌曲评论数量 |
| `/comment/list` | 通用资源评论及回复，支持游标 |

以上接口不需要登录。

### 保留的旧曲库接口

为了兼容已有调用方，以下接口继续保留：

| 接口 | 说明 |
| --- | --- |
| `/getSongListDetail` | 歌单详情；旧接口读不到部分公开歌单时会自动改读，回包形状不变 |
| `/getAlbumInfo` | 专辑详情 |
| `/getSingerAlbum` | 歌手专辑 |
| `/getSingerHotsong` | 歌手热门歌曲 |
| `/getSongInfo` | 歌曲资料 |
| `/getMusicPlay` | 播放链接 |
| `/getLyric` | 歌词 |

旧接口并未全部迁移到新的错误响应格式，调用方可能仍需检查 HTTP `200` 响应中的上游业务码。

Serverless 的歌词、专辑、歌手和歌曲详情等旧接口遇到上游 HTTP 失败时会返回 `500`，不再把失败当成没有数据。

---

## 核心功能说明

### 1. 搜索

```http
GET /search?keyword=示例&type=song&page=1&limit=10
```

支持以下类型：

| `type` | 搜索内容 |
| --- | --- |
| `song` | 歌曲，默认 |
| `album` | 专辑 |
| `playlist` | 歌单 |
| `singer` | 歌手 |

`keyword` 最多 60 个字符，`page` 从 1 开始，`limit` 默认 10、最多 20。

搜索成功返回：

```json
{
  "code": 200,
  "type": "song",
  "page": 1,
  "total": 36,
  "more": true,
  "items": []
}
```

**注意：**

- 搜索不到时可以返回 `200` 和空列表。
- 上游拒绝请求时可能返回 `502`，不等于没有搜索结果。
- Serverless 的网络出口可能影响搜索结果。

`/search/match` 用于直接命中歌曲、歌手、专辑、MV 等实体；`/search/suggest` 只返回搜索词建议。

### 2. 播放链接与音质

```http
GET /getMusicPlay/demo-song-mid?quality=best
```

支持的音质：

| 参数 | 说明 |
| --- | --- |
| `m4a` | M4A |
| `128` | 128K |
| `320` | 320K |
| `flac` | FLAC |
| `ape` | APE |
| `best` | 最高可用音质 |

`quality` 默认 `128`。

使用 `quality=best` 时，带有效会话的请求会按照已知文件信息尝试：

`FLAC → 320K → 128K`

获取成功后停止；匿名请求通常直接使用 `128`。

其他常用参数：

- `resType=play`：仅播放结果，默认。
- `resType=all`：完整结果。
- `preview=1`：请求试听文件。拿到链接的条目会带 `"preview": true`；`file.size_try` 大于 0 代表有试听文件，不代表文件大小。
- `mediaId`：指定可信的媒体文件标识。

带会话时，每首向上游要过的歌在 `playUrl` 里多一个可选的 `source`，旧的调用方不认识可以直接忽略：

```json
{ "url": "https://...", "error": false, "source": { "kind": "full", "protocol": "android-vkey", "cdn": "response-sip" } }
```

- `kind`：`full` 完整歌曲、`preview` 试听片段；拿到了链接、但这一条带着失败的结果码时是 `unknown`，链接照样给，能不能播完整首没有把握。
- `protocol`：这次用的取链接办法，`android-vkey`（完整文件）、`web-session-vkey`（App 方式没给完整文件时，改用官方网页播放器的方式拿到的完整文件）或 `preview-rs02`（试听文件）。
- `cdn`：链接的主机是上游回应自带的（`response-sip`）、探测过能用的（`probed`），还是探测都没通、用的默认地址（`unverified-default`，能不能播没有验过）；没有链接时是 `none`。
- `quality`、`codec`：从上游文件名认出的实际音质和格式，认不出就省略。
- `trial.durationMs`：试听条目有可靠的上游时长时才返回，单位毫秒。

上游回应里没有请求的那首歌时，那首会回一条空链接，提示是原因未确认，不再重取；回应里多出来、没有请求过的歌不会出现在结果里。
`source` 不代表音频本身验过，也不带试听片段在原曲里的起止时间。匿名播放没有这个字段。

`best` 不保证取得无损音质，实际结果以账号权限、文件存在情况与上游响应为准。

#### 播放失败说明

上游没有提供播放链接时，响应可能包含：

```json
{
  "url": "",
  "restriction": {
    "key": "url_unavailable",
    "evidence": "observed-response",
    "hint": {
      "key": "playback.reason-unconfirmed",
      "message": "This song can't be played right now. The exact reason isn't confirmed yet."
    }
  }
}
```

`url_unavailable` 仅代表当前请求没有获得链接，**不代表已经确认是会员、地区或版权问题**。

在特定已验证条件下，可能出现：

- `playback.maybe-region-restricted`
- `playback.maybe-membership`
- `playback.maybe-taken-down`
- `playback.preview-missing`
- `playback.preview-unavailable`
- `playback.quality-file-unavailable`

其中 `maybe-*` 只是提示，不是确定结论。

对于符合条件且原因尚未确认的登录态请求，服务可能自动重新取链一次。试听、匿名请求和部分音质不会使用该重试。

设置 `QQ_PLAYBACK_HINTS_ENABLED=0` 可以关闭具体原因提示和对应的额外查询，但不关闭既有的取链逻辑。

登录后取链接时，如果 QQ 明确没给完整文件（结果码 `104003`），服务会改用官方网页播放器的方式，用同一个账号、同一个文件名再要一次；拿到的完整文件 `source.protocol` 是 `web-session-vkey`。同一个会员账号有些歌在手机 App 上放不了、在官方网页上能放完整歌曲，这样就能正常播放。m4a、128、320、flac 会再要，`ape`、试听和匿名请求不会；每种音质最多多要一次，`quality=best` 时 flac、320、128 每一级都可能多一次。设置 `QQ_PLAYBACK_FALLBACK_ENABLED=0` 可以关闭。

#### 播放范围限制

同一个账号、同一首歌在 QQ 音乐 App 里能完整播放，通过本服务仍可能只能试听，或拿不到链接。实际结果取决于上游对本次请求的响应。仅凭链接、HTTP 206 或文件大小，无法确认完整音频已经下载或能在第三方播放器中播完。

#### 加密文件取链接

```http
GET /getEncryptedMusicPlay?songmid=0016l2F430zMux&quality=192
X-QQ-Session: <session>
```

一次请求一首歌，`songmid` 必须是 14 位字母或数字。`quality` 可选 `96`、`192` 或 `flac`，默认 `192`。未登录返回 401。音质不支持、重复参数或带 `preview=1` 时返回 400。普通播放和试听使用 `/getMusicPlay`。

链接仍按歌曲 MID 放在 `data.playUrl` 里。成功条目的 `source` 带 `protocol: "encrypted-evkey"`、`encryption: "encrypted"`、实际音质 `quality`、格式 `codec`（`mgg` 或 `mflac`）和上游的 `ekey`。上游拒绝时，该条目返回空链接和未确认原因，`restriction.codes` 里带上游给的结果码；这条接口不给地区或会员提示。链接和密钥仅供本次获准使用，请勿公开或记录到日志。

其他规则：

- 响应一律带 `Cache-Control: private, no-store`，请不要缓存。
- 检查顺序是先登录、后参数：没带会话或会话无效时回 401；带了有效会话但参数不对时回 400，这时不会向上游发任何请求。
- 每次请求从开始找上游起，最多等 15 秒，超时回 `502`、`errorKey: network.timeout`；上游让跳转的链接不会跟着走。
- 这条接口不会替你续期会话。Node 部署里如果别的请求正在续期，它会等那次结果（仍在 15 秒内）；需要续期时，请照常调用其他接口或 `POST /login/refresh`。
- 调用方中途断开或取消请求时，服务会停止这次还没发出的上游请求。

> [!IMPORTANT]
> 1. 取到加密文件链接或密钥字段，只说明上游返回了这些数据。能否下载完整文件、能否完整播放，需要分别验证。
> 2. 加密音源涉及版权、授权条款和技术保护措施，请在获准的范围内使用。
> 3. 未经授权解密或规避技术保护措施可能有法律风险。
> 4. 本项目不提供解密功能。
> 5. 第三方播放器能否播放取决于其获准使用的播放能力，本项目不作保证。
> 6. 使用未经授权的方式可能导致账号被限制或封禁。

### 3. 歌词

```http
GET /getLyric?songmid=demo-song-mid&trans=1
```

支持：

- 普通 LRC 歌词。
- `isFormat=1`：格式化歌词。
- `trans=1`：尝试补充翻译。

并非所有歌曲都有翻译。缺失翻译不会影响主歌词返回。

### 4. 个人歌单

不同歌单需要使用不同接口：

| 歌单类型 | 推荐接口 |
| --- | --- |
| 我喜欢 | `/user/liked-songs` |
| 本人自建歌单 | `/user/playlist-detail` |
| 本人不公开歌单 | `/user/playlist-detail` |
| 收藏的其他用户歌单 | `/getSongListDetail` |

`/user/playlist` 只允许读取当前登录账号，不支持任意其他用户的个人音乐库。

`/user/playlist-detail` 建议传入 `tid`；也支持当前账号自己的 `dirid`。

如需播放数，可以增加：

```http
GET /user/playlist?playCount=1
```

播放数可能使用最长约 10 分钟的缓存。未能核实的播放数不会填成 `0`；`playCountComplete` 用于判断本次补充数据是否完整。

收藏歌单的续读可使用返回的 `nextFavoriteOffset`，不要在没有续读游标时无限请求。

### 5. 歌单与收藏写入

创建歌单：

```http
POST /user/playlist/create
```

```json
{
  "name": "我的歌单"
}
```

修改歌单名称：

```json
{
  "tid": "70001",
  "name": "新的歌单名称"
}
```

添加歌曲：

```http
POST /user/playlist/tracks
```

```json
{
  "tid": "70001",
  "op": "add",
  "songs": [
    {
      "id": 101,
      "type": 0
    }
  ]
}
```

`op` 支持 `add` 和 `del`，每次 1–100 首，仅支持经过明确确认的普通歌曲类型 `0`。写入成功返回 `{ code: 200, changed: true }`；上游明确报告没有变化时为 `changed: false`，不能据此推断原因。

红心操作：

```http
POST /user/song/like
```

```json
{
  "song": {
    "id": 101,
    "mid": "demoSongMid",
    "type": 0
  },
  "liked": true
}
```

收藏专辑：

```http
POST /user/album/subscribe
```

```json
{
  "id": "demoAlbumMid",
  "subscribed": true
}
```

**所有写入接口都遵循安全原则：**

- 限制操作范围为当前账号有权限的资源。
- 写入不自动重试，避免重复或误操作。
- 对需要确认的操作进行写后读回。
- 状态不明确时，不直接当作成功。
- 失败后应先查询当前状态，再决定是否重试。

歌单创建、删除、改名和普通歌曲增删有各自的验证边界。客户端不能绕过服务端目标校验。

### 6. 会员状态

```http
GET /user/vip
```

`vipLevel` 分为：

| 值 | 含义 |
| --- | --- |
| `super` | 超级会员 |
| `green` | 绿钻会员 |
| `free` | 免费账号 |
| `unknown` | 无法确认 |

`unknown` 不能当作免费账号。

会员等级也不能直接决定歌曲是否可播放，最终仍以实际音源获取结果为准。

### 7. 音乐云盘

```http
GET /user/cloud?offset=0&limit=200
```

需要登录。

响应提供云盘歌曲、文件名、添加时间及分页信息。

`playable: true` 表示可尝试使用歌曲 MID 调用播放接口；`false` 表示当前仅能提供文件资料，不保证能够取到播放链接。

每次 `limit` 默认 200、最多 1000。

### 8. 推荐、电台与排行榜

常用调用：

```http
GET /user/personal-fm?page=1
GET /user/guess-you-like
GET /user/daily-songs
GET /recommend/playlists
GET /recommend/radar?page=1
GET /radio/list
GET /radio/tracks?id=99
GET /recommend/toplists
GET /recommend/toplist?id=26
```

使用说明：

- 猜你喜欢和每日 30 首需要登录。
- 推荐歌单与刷歌模式允许匿名使用，但登录可能影响推荐内容。
- `/radio/list` 和 `/radio/tracks` 需要登录。
- `/radio/categories` 可以匿名读取分类。
- 排行榜支持 `period`、`offset`、`limit` 等参数。
- `/recommend/toplists` 每个榜会给 `period`（当前一期）和 `updateType`。周榜的期别是 `YYYY_WW`（年份和第几周），日榜是 `YYYY-MM-DD`，有的榜没有期别。给 `/recommend/toplist` 带上过去的期别就能读往期，例如 `GET /recommend/toplist?id=26&period=2025_50`；期别格式要照这个榜自己的写法，不带就读最新一期。榜单的数量和分组以返回为准，会随时间变化（2026-11 实测 5 组 46 个，登录与否相同）。
- 新歌、新碟和歌单分类支持各自的地区、分类或分页参数。

推荐列表的 `more` 不一定代表服务提供了连续游标。具体分页方式应按对应接口处理。

`features.recommendations.personalFmModes` 为 `false`：已有取歌接口不代表能处理 mode/submode。猜你喜欢的动态模式是独立能力，不能用此旗标代替；历史和屏蔽的未验能力同样保持关闭。

#### 私人 FM 批次

`GET /user/personal-fm?page=1` 需要可解析的登录会话；Serverless 未配置密钥回 `501`。此路径复用雷达协议，与 `/user/guess-you-like` 的 id 99 分开，不改变原有匿名 `/recommend/radar`。

- `page` 省略时为 1；只接受 1–100 的十进制整数，不接受空串、小数、前导零或越界值，不把越界页压回第 100 页。
- 成功回 `{ code: 200, station: "personal-fm", page, songs, more, nextPage? }`。曲目数量由上游决定，不固定为 5 或 10 首。
- `more: true` 且未到本地上限时给 `nextPage`；第 100 页仍有更多时给 `paginationLimitReached: true`，不提供下一页，也不把它说成上游结束。
- 空批次回 `422`；条目存在但无法解析回 `502`。失败只请求一次，调用方不能假定超时或取消代表上游未消耗批次。
- 服务不保存跨请求的批次位置。调用方按账号与来源隔离页序，预览、并发提交与晚到应答由自己的控制器处理，不能只为卡片封面消耗批次。
- 已用真实账号实测：连读三次第 1 页，每次都是新的一批，彼此没有重复。

#### 首页 feed

`GET /recommend/feed` 需要有效会话；Serverless 未配置密钥回 `501`。只读第 1 页：续页组合实测回 `500020`，所以 `more` 恒为 `false`，不提供翻页。

- 返回 `{ code:200, page:1, more:false, shelves:[{ id, titleTemplate, titleContent, items }] }`。`titleTemplate` 可能带 `{String}` 占位，`titleContent` 是填进去的字（可能是昵称或一首歌名），怎么显示由调用方决定；两者都可能为空。
- `items` 只有两种：`{ type:"song", song }`（歌曲卡只有数字 songid，用 `CgiGetTrackInfo` 一次 20 首补全，`song` 保留上游曲目原样；补不到的略过）和 `{ type:"playlist", playlist:{ id, title, subtitle, cover } }`（只收 `500/3003/513`，`id` 可用歌单详情读）。节目、电台、运营入口、动态日推卡和没验证过的私荐歌单卡都不收。一架里同一首、同一张歌单只出一次；没有可用条目的架子不出。
- 请求只带已实测的精简参数，不送电量、蓝牙、最近播放等手机环境。没有可用架子回 `422`；非零 `retcode` 回 `502` 并保留 `upstreamCode`；结构不对回 `502`。失败不重试。

#### 每日30首历史

`GET /user/daily-songs/history/dates` 返回 `{ code: 200, dates: ["2026-11-01", "2026-10-27"] }`，示例日期为虚构数据。列表保留上游顺序，日期可能不连续；不从本地日历生成缺日，不把 `bSet` 解释为收藏状态。

`GET /user/daily-songs/history?date=2026-10-27` 返回 `{ code: 200, date, songs }`。日期必须是真实的 `YYYY-MM-DD` 日历日期；歌曲从上游 `songlist[].track` 读取，不补到30首。

两条路由只读当前会话本人，Serverless 未配置密钥回 `501`；会话缺失或无法解析回 `401`，无日期或无歌曲回 `422`，结构损坏回 `502`。新上游业务码尚未验证时保留 `502` 与安全的 `upstreamCode`，不猜测为登录失效。每次只发一次上游请求，不自动重试。

历史查询不创建或编辑普通歌单，不提供整份历史收藏。日期怎么产生、保留多久、几点换日还没确认；`features.recommendations.getHistoryDates/getHistorySongs` 保持关闭。

#### 普通官方雷达选项与批次

两条路径都需要有效会话；Serverless 未配置密钥回 `501`。它们与旧 `/radio/list`、`/radio/tracks` 分开，保留旧路径的上游与回包。私人 FM、每日30首、id 99 猜你喜欢不改为这个来源。

- `GET /radio/recommendation-modes` 返回 `{ code:200, selection:"single", modes:[{radioId,title,cover}], coverage:"first-page", complete:false }`。选项来自 `GetRecRadioList`，没有当前选中／永久保存状态；不支持分页，不把首屏当完整目录。
- `GET /radio/recommendation-tracks?id=91001` 返回 `{ code:200, station:"official-radio", radioId, title, songs, extras? }`。编号为虚构示例；`id` 必须为正的安全整数，`99` 仍走 `/user/guess-you-like`。请求上游一批，曲数由上游决定，不保证恰好五首，也不提供猜测的游标或结束标志。
- 单选后请求对应 radio ID 是取歌，不是 `UpdateRadioSceneConfig` 或音乐偏好写入；radio ID 与 id99场景目录／pool、偏好key、风格复合键不能互换。
- 不接受 `page`、`cursor`、`mode`、`submode`、`scene_id`。成功却无内容回 `422`；失败不重试，未知业务码保留 `502`，不会凭新RPC的1000清登录态。
- 已用真实账号实测：读到选项，按选中的 radio ID 取到一批歌。其他 radio ID 没有逐一试过；这两条接口不提供保存设置。

#### 音乐偏好

偏好超过 30 天过期后，仍然可以读取和修改。

`GET /user/recommendation-preferences` 需要有效会话；Serverless 未配置密钥回 `501`。私人 FM 与每日30首的偏好入口打开的是同一个页面，所以这里返回的是账号的一份偏好，不按入口区分。

- 返回 `{ code:200, scope:"account", profiles:[{ key, name, score }] }`。`key` 是偏好项编号（例如熟悉度、各语种），`score` 是 0 到 100 的当前分值；偏好 key 不能当模式目录编号、radio ID 或风格黑名单编号使用。
- 数据来自官方偏好页的首屏数据：只发一次请求、不跟随转址、回包限 1 MB；只认唯一一处明确的数据赋值，不执行页面脚本，不返回页面里的歌曲。目标分值、是否可调、更新时间等字段含义未确认，不对外返回。
- 不接受 `station`、`entry`、`profileKey`、`page`、`cursor`、`id`。没有偏好项回 `422`；页面结构不对回 `502`；转址或其他非 2xx 回 `502`，不清登录态；未知页面码保留 `502` 与 `upstreamCode`。
- 已用真实账号实测读取。偏好对各入口推荐结果的实际影响还没验证。

`POST /user/recommendation-preferences/update`（需要有效会话，不需要实验开关；已用真实账号实测写入，读回一致）：

- 请求 `{ "profiles": [{ "key": "10008", "score": 75 }] }`，1 到 32 项、key 不重复、score 为 0 到 100 的整数，不接受其他字段。
- 先读现值；key 不在账号偏好里回 `400`，不写。所有指定项已是目标值时不写，回 `writeAttempted:false`。否则按现有顺序把整份偏好写一次（只替换指定项），再读偏好页：全部吻合回 `verified:true`、`verification:"confirmed"`，否则 `verified:false`、`verification:"unconfirmed"`，同时返回读回的 `profiles`。
- 写入不重试。写入已发出后的任何失败都带 `writeAttempted:true`、`verified:false`、`retryable:false`，请先读回再决定是否重试。
- 必须使用 `application/json`，否则回 `415`。页面缺少屏蔽旗标时不写；读回也核对未修改项。同一进程内同账号写入排队，其他实例和客户端的并发修改不受保护。

#### 猜你喜欢听歌模式目录

`GET /user/guess-you-like/tracks?pool=1001` 按模式取一批：`pool` 是模式目录条目的 `poolId`（示例编号为虚构），只接受不超过 10 位的正整数。上游请求是 id 99 的 `get_radio_track`，在 `ext.scene_id` 带上这个值，**不写账号的模式设置**。返回 `{ code:200, station:"guess-you-like", poolId, songs }`，没有歌回 `422`；失败不重试，避免多消耗一批。已用真实账号按两种模式各取过一批，两批没有重复；不写设置时上游是否一定按模式给歌，还没确认。

`GET /user/guess-you-like/modes` 需要有效会话；Serverless 未配置密钥回 `501`。只读 id 99 的 RadioConfig 目录，不改变 `/user/guess-you-like` 的取歌行为。

- 返回 `{ code:200, station:"guess-you-like", radioId:99, selection:"single", primaryModes, scenes, recommended, selectedIds }`。三组条目都是 `{ id, name, cover, poolId? }`；`selectedIds` 是上游给出的当前选中项，可以为空。
- `id` 是模式目录编号，`poolId` 只是取歌端的对照值；两者都不能当普通雷达 radio ID、音乐偏好 key 或风格黑名单编号使用。上游的状态、时间、排序字段含义未确认，不对外返回。
- 不接受 `id`、`page`、`cursor`、`mode`、`scene_id`、`pool_id`。目录为空回 `422`；失败不重试，未知业务码保留 `502`，不会凭新RPC的1000清登录态。
- 暂不提供切换模式的写入接口：写入参数还没有可验证的形状。已用真实账号实测读取目录。

#### 听歌排行

`GET /user/listening-rank?range=week` 需要有效会话；Serverless 未配置密钥回 `501`。只读本人在 QQ 音乐「听歌报告」里的歌曲排行，不能读别人的。

- `range` 必填：`day`、`week`、`month`、`year`（分别对应上游的 1、2、3、4）。没有「全部时间」，传 `all` 回 `400`，也不会用年排行冒充。
- `date` 可选，读历史时段：`day`／`week` 用 `YYYYMMDD`，`month` 用 `YYYYMM`，必须是真实日期；`year` 没有样本，不接受 `date`。不给就读当前时段。
- `token` 可选，上游回应里有这个字段、用途还不清楚，所以只原样转交（1–512 个可见 ASCII 字符），不解释它是不是翻页游标。
- 返回 `{ code:200, range, date?, from?, token?, items:[{ track, listenCount }] }`。`track` 是上游的歌曲对象原样交出，由客户端自己正规化；`listenCount` 是该时段的播放次数。
- 没听过歌的时段上游给 `rank:null`，这里回 `200` 和空的 `items`，不是错误。请求里没见过分页字段，也不知道有没有上限；条目超过 500 或格式不对回 `502`。
- 周榜从周一开始；查询过去某周时用该周周一作为 `date`，使用周中日期实测回过上游错误。年榜默认返回上一个完整自然年。不接受 `uin`、`page`、`cursor`、`offset`、`limit`、`type`、`version`，重复的参数回 `400`。失败不重试，未知业务码保留 `502`，不会凭新接口的 1000 清掉登录状态。

**设计取舍与向后兼容（3.3.6 范围说明）**

- 3.3.6 先把听歌排行（`GetRank`）做完；同批抓包里出现的 `GetBar` 等其他听歌报告字段没有证据，本版不做，留给后续版本补充。
- 空榜返回 `200` 加空 `items`，和本组其他只读接口「内容为空回 `422`」不一样：没听过歌的时段是正常状态，不是错误。客户端不要把空 `items` 当失败处理。
- 向后兼容：响应对象今后可能增加字段，`items` 里的每一项也可能增加字段，客户端必须忽略不认识的字段；`range` 今后可能增加取值，不要把现有四个值当成封闭集合。现有字段的名字与含义、`400`／`401`／`502` 的错误语义不会改。
- 没有「全部时间」：传 `all` 回 `400`。需要这个效果的客户端请自己声明是用年排行暂代，不要当成真正的历史总排行。

#### 黑名单首屏与单曲风格选项

写入：`POST /user/blacklist/add` 只选歌曲（正文只有 `songs`）时默认可用，用来做歌曲“不喜欢”；选了歌手、风格或混合选择，以及 `POST /user/blacklist/remove`，默认回 `501 feature.unavailable`，只有可信宿主配置 `QQ_UNVERIFIED_WRITES_ENABLED=1` 才能测试，正文／查询参数不能开启，而且在检查会话前就回 `501`。已用真实账号实测过三类新增与逐项取消；开关不启用下游界面能力。

- 新增正文为 `{ songs?:string[], singers?:string[], songId?:string, styles?:[{id:string,idType:number}] }`。至少选择一项；每类最多20项、合计最多30项，不接受重复项。ID为不超过40位的正十进制字符串；风格按 `id + idType` 区分，不能只按ID去重。
- 选择风格时必须给数字歌曲的 `songId`（安全整数），先读取该曲可选风格；没有候选或选项不匹配就不写。名称来自上游候选，不接收调用方伪造的名称；歌曲、歌手和风格只发送选中分类，不自动关联。风格表示「减少风格推荐」，不保证完全排除。
- 一次写入后，逐个选中分类读首屏。回 `{accepted,verified,verification,writeAttempted,coverage:"first-page",complete:false,results}`；`accepted`只表示写入回包被接受。仅所有目标在对应首屏出现时 `verified:true`、`verification:"confirmed"`；否则保持`unconfirmed`。各项结果区分`present`和`not-seen-in-first-page`，不承诺原子性或回滚，不捏造replacement。
- 取消正文为 `{type:"song"|"singer"|"style",id:string,idType:number}`，仅单类单项。先从当前账号首屏取得完整元数据再写一次；首屏没有该项回`422`且不写，表示未在支持的首屏找到，不证明全表不存在。写后即使首屏不再出现，仍为`verified:false`／`unconfirmed`，不回`removed:true`，直到完整分页另经验证。
- 写入、失败与确认读取都不自动重送。写入已尝试而结果不明时返回`writeAttempted:true`、`verified:false`、`retryable:false`；重新读取确认，不自动重写。未知业务码维持`502`，不扩大清会话的`401`。

`GET /user/blacklist?type=song|singer|style` 读取对应分类的首屏，返回 `{ code: 200, type, items, coverage: "first-page", complete: false }`。条目为 `{ id, idType, name, image, time }`；`time` 保留上游数值，不推断时间单位。风格身分由 `id + idType` 共同确定。

当前只支持首屏；`page` 只能省略或为 `1`，不接受 `cursor`。内部 `Token` 不公开。正常空首屏回 `200` 与空 `items`，仍是 `complete: false`，不能把它解释为整份清单已空。`user` 分类属于其他服务，当前不支持。

`GET /user/blacklist/style-options?songId=90001` 返回 `{ code: 200, styles: [{ id, idType, name, status }] }`。示例编号为虚构数据；`songId` 必须是正的安全整数，不是 mid。某些歌曲没有风格候选，正常返回空数组；`status` 只保留数值，不推断所有取值的意义。

两条路由需要有效会话，不匿名读取；Serverless 缺密钥回 `501`。网络、结构异常和未验证业务码回安全错误，失败不自动重试。它们不新增或取消屏蔽；完整分页和取消后的读回还没验证。

### 9. 批量歌曲详情

```http
POST /song/batch
```

```json
{
  "songs": [
    { "mid": "demoSongA" },
    { "mid": "demoSongB", "id": 90002 }
  ]
}
```

支持每次 1–20 首，返回逐项 `results` 和 `partial` 标记。

- 成功项返回 `song` 与 `info`。
- 失败项返回明确的错误对象。
- 部分成功时整体可以是 `200`。
- 不会将失败项静默替换成 `null`。

### 10. 评论分页

`/comment/list` 支持通用资源评论和回复：

```http
GET /comment/list?id=90001&page=0&limit=25
```

后续页面使用上一页返回的 `nextCursor`：

```http
GET /comment/list?id=90001&page=1&limit=25&cursor=...
```

`nextCursor` 必须保持原样，不要转成数字或自行拼接。

缺少游标时不能保证已经读取全部评论，也不能凭空生成下一页游标。

---

### 11. 歌曲收藏数

```text
GET /song/fav-count?ids=90001,90002,90001
```

不需要登录。`ids` 必填，用逗号分隔 1–20 个正整数 songid，不能传 MID 或超出安全整数范围的数字。同一个 id 只查询一次，响应仍按输入顺序保留重复项。

```json
{
  "code": 200,
  "items": [
    { "id": 90001, "count": 12, "display": "fixture-count" },
    { "id": 90002, "count": null, "display": null },
    { "id": 90001, "count": 12, "display": "fixture-count" }
  ]
}
```

上游未提供某首的计数或展示文字时，对应字段为 `null`；整批都没有数据回 `422`。输入超过 20 项时，即使去重后不超过 20，也回 `400`。

### 12. 用户搜索

```text
GET /search/users?keyword=fixture-user&page=1&limit=10
```

需要有效会话。`keyword` 必填，去掉首尾空格后为 1–60 个字符；`page` 为从 1 开始的正整数，默认 1；`limit` 为 1–20 的整数，默认 10。给了不合法的分页参数回 `400`。

响应为 `{ code: 200, users: [...], total: number | null }`。`users` 保留上游 `item_user` 的原始条目，`total` 取可靠的 `meta.sum`，缺失或格式不可靠时为 `null`。本页没有用户回 `422`，即使总数非零也一样。本接口不改变 `/search` 的类型和排序。

### 13. 歌曲其他版本

```text
GET /song/versions?id=90001
GET /song/versions?mid=fixtureVersionA
```

不需要登录。`id` 是正整数 songid，`mid` 是歌曲 MID，两者必须二选一；同时提供、都不提供或提供空值都回 `400`。MID 最长 64 个字母或数字。

响应为 `{ code: 200, songs: [...] }`，`songs` 保留上游 `versionList` 的原始条目；没有其他版本回 `422`。不同歌曲能返回的版本数量可能不同。

#### 替代歌曲

```text
GET /song/replacement?mid=fixtureVersionA
```

需要有效会话；Serverless 没设 `QQ_SESSION_SECRET` 时回 `501`。`mid` 是原曲 MID，必填，1–64 个字母或数字。

先用当前会话要原曲 128 的链接。拿到了就不找，回 `reason: "original-playable"`；拿不到但原因没确认（不是地区、会员或下架规则），也不找，回 `reason: "reason-unconfirmed"`，因为一次没拿到链接不等于这首放不了。只有命中地区、会员或下架规则时，才读其他版本：跳过原曲，将带这些特征的版本排在后面，最多 3 个合成一次要链接，原因没确认的照 `/getMusicPlay` 的规则再取一次；按排序后顺序，第一个真拿到链接的才算。

响应为 `{ code: 200, original: { mid, playable, hint }, song, label?, reason? }`。`song` 保留上游 `versionList` 的原始条目，找不到时为 `null`，`reason` 是 `no-other-version` 或 `no-playable-version`；`label` 只在版本有副标题时给，不自己编替代原因。回包不带链接，播放照常用 `/getMusicPlay`。读其他版本失败照新路由的错误回 `502`，不重试。

### 14. 本人音乐基因

```text
GET /user/music-gene
```

需要有效会话，没有业务参数，只读取当前登录账号。请求中的账号目标参数不会传给上游。

响应为 `{ code: 200, profile: {...} }`，`profile` 保留上游 `data` 的原始结构，包括数字类型的 `IsVisitAccount`，不转换成布尔值。成功的空对象也原样返回。上游非零业务码回 `502` 并保留 `upstreamCode`，不能仅凭数字把它解释成未登录。

四条接口在 Node 和 Serverless 使用同一套处理。两条需要会话的接口缺失、无效或过期会话回 `401`；Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`。其余上游业务拒绝、格式异常与网络失败沿用现有的安全 `502` 分类；空清单不用 `404` 表示。

### 15. 歌曲流派

```text
GET /song/genre?id=90001
```

需要有效会话。`id` 必填，是正整数 songid，不能传 MID，也不能重复给。

响应为 `{ code: 200, genres: [{ id, name }] }`，只保留上游给的流派编号和名称。很多歌没有流派，这时 `genres` 是空数组，属于正常结果；上游有条目却一条都读不出来回 `502`。流派和 `/song/labels` 的歌曲标签、歌曲详情里的 `genre` 数字不是同一样东西，不要互相换算。

缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 16. 播完自动接歌

```text
GET /recommend/autoplay?songids=90001,90002&limit=20
```

需要有效会话。`songids` 必填，是 1–5 个正整数 songid，用逗号分隔，不能重复，也不能传 MID。`limit` 可选，是 1–50 的整数，只在本接口里截掉后面的歌，不改变发给上游的请求，也不改变顺序。

响应为 `{ code: 200, songs: [...] }`，曲目格式和 `/song/similar` 一样。返回几首由上游决定，实测给 1 首种子也会回 50 首；没有推荐时 `songs` 是空数组，有条目却一首都读不出来回 `502`。它和 `/song/similar` 是两个不同的上游接口，用途也不同：这个是放完后接着放，相似歌曲是找风格相近的歌。

缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码（包括回应里的 `retcode`）、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 17. 收藏的 MV

```text
GET /user/mvs
```

需要有效会话，只读当前登录账号。上游没有分页参数，`page` 只能省略或写 `1`。

响应为 `{ code: 200, mvs: [...], total, more }`。每条 MV 有 `vid`、`mid`、`name`、`cover`、`singers`，上游给了才带 `duration`、`playCount`、`publishDate`、`time`（收藏时间，保留上游数值，不推断单位）。上传者的账号和昵称不返回。`total` 是上游给的总数，读不出来时为 `null`；`more` 只是照抄上游的 `hasmore`，本接口没有下一页可读，不要拿它去翻页。

没有收藏时 `mvs` 是空数组；有条目却一条都读不出来回 `502`。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码（包括回应里的 `code`、`subcode`）、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 18. 云端最近播放

```text
GET /user/recent-plays?type=song
```

需要有效会话，只读当前登录账号的云端播放记录，不会上报播放，也不能删除记录。`type` 可选 `song`（默认）、`album`、`playlist`、`radio`、`mv`，对应官方 App 最近播放里的歌曲、专辑、歌单、音乐雷达和视频分页；其他值回 `400`。

响应为 `{ code: 200, type, items, total }`：

- `song`：`{ song, lastTime, listenCount }`，`song` 的格式和 `/song/similar` 一样。
- `album`：`{ id, mid, name, singerName, lastTime }`。
- `playlist`：`{ id, dirId, name, cover, creator, songCount, lastTime }`。
- `radio`：`{ id, name, cover, radioType, lastTime }`。
- `mv`：`{ vid, name, cover, singers, lastTime }`。

`lastTime` 保留上游数值，不推断单位；数字字段读不出来时省略。上游一次给完、没有分页，`total` 只是这次返回的条数，不代表完整的历史总量。最近播放的设备、歌单创建者的账号和 MV 付费资料不返回。

某一类没有记录时返回空数组；有条目却一条都读不出来回 `502`。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码（包括回应里的 `code`）、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 19. 收藏歌单有更新

```text
GET /user/playlist/updates
```

需要有效会话，没有业务参数。服务先读当前账号收藏歌单的第一页（最多 100 个），再问上游这些歌单里哪些有新歌，两步都只读。

响应为 `{ code: 200, playlists: [...], checked, complete }`。`playlists` 只列有更新的歌单，每条是 `{ id, newSongCount, updateTime, latestSong }`，`latestSong` 为 `{ id, name, singers }`（歌手只有名字），上游没给时省略；数字字段读不出来时也省略。`checked` 是这次实际问过的歌单数。重复的歌单只问一次，最多问 100 个。

以下任一情况 `complete` 为 `false`，不能当成都没更新：收藏超过一页、上游总数大于实际问过的歌单数、有读不出 id 的条目，或上游标了读取失败的歌单。

服务不知道你上次看这些歌单的时间，所以一律按「从来没看过」去问；`newSongCount` 是上游在这个条件下给的数字，确切怎么算的还没有验证，请当作提示，不要当成精确的新歌数量。上游回了没问过的歌单会被丢掉。

没有收藏或没有更新时 `playlists` 是空数组；有条目却一条都读不出来回 `502`。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码（包括回应里的 `code`、`subcode`）、格式异常和网络失败回 `502`，任何一步失败都不会给出部分结果。回应带 `Cache-Control: private, no-store`。

### 20. 相似歌曲接歌

```text
GET /recommend/autoplay/similar?id=90001
```

需要有效会话。`id` 必填，是一个正整数 songid，不能传 MID、多个 id 或重复参数。

响应为 `{ code: 200, songs: [...] }`，曲目格式和 `/song/similar` 一样，实测一次回 3 首。它对应官方 App 里按一首歌接相似歌曲的播放方式，和 `/song/similar`（找风格相近的歌）、`/recommend/autoplay`（放完后接着放）是三个不同的上游接口，结果不能互相替代。

没有相似的歌时 `songs` 是空数组；有条目却一首都读不出来回 `502`。部分歌曲 QQ 会直接拒绝这个接口并返回 `502`，同一首歌用 `/song/similar` 或 `/recommend/autoplay` 仍可能有结果。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码（包括回应里的 `retcode`）、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 21. 按分类的热搜

```text
GET /search/hot/categories
```

需要有效会话，没有业务参数。

响应为 `{ code: 200, categories: [{ key, name, nameEn, hotkeys }] }`，分类照官方 App 的显示顺序排列。`hotkeys` 里每个词的格式和 `/search/hot` 一样：`{ keyword, title?, description? }`。广告、功能入口和推荐词不返回。不同账号看到的分类数可能不一样（实测免费账号 5 个、绿钻账号 6 个），这里只照实际回的给，不代表和会员等级有关。

没有分类时 `categories` 是空数组；分类里一个关键字都读不出来的会跳过，全部都读不出来回 `502`。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 22. 音乐力等级

```text
GET /user/sound-power
```

需要有效会话，没有业务参数，只读当前登录账号。

响应为 `{ code: 200, level, name, icon, value, currentValue, nextValue, reachedMaxLevel, medalCount, todayListenSeconds }`：`level` 是等级数字，`name`、`icon` 是等级称号和图标；`value`、`currentValue`、`nextValue` 是音乐力数值和升级进度；`reachedMaxLevel` 表示是否已经到最高级（不是最高等级的数字）；`medalCount` 是勋章数；`todayListenSeconds` 是今天的听歌秒数（北京时间切日）。读不出来的数字字段会省略，`reachedMaxLevel` 遇到没见过的值也会省略。权益清单、跳转链接、昵称和头像不返回。

没有等级资料回 `502`。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 23. 好友听歌日榜

```text
GET /user/friend-rank
```

需要有效会话，没有业务参数。这是官方 App 里的好友听歌排行，按当天（北京时间）的听歌时长排名，只读第一页，一次最多 60 人。

用 QQ 音乐 App 扫码登录的 QQ 账号可能读不到，QQ 会拒绝并返回 `502`；用手机 QQ 网页扫码登录可以读。

响应为 `{ code: 200, items, myRank, myPlaySeconds, myLikeCount, more }`。`items` 每条是 `{ uin, nick, avatar, playSeconds, likeCount, liked, rank }`：`uin` 是 QQ 给的账号 id，原样返回：微信账号是加密形式，QQ 账号可能直接是 QQ 号，`playSeconds` 是当天听歌秒数，`liked` 表示你是否给对方点过赞，`rank` 是名次。`myRank`、`myPlaySeconds`、`myLikeCount` 是你自己的名次、当天听歌秒数和获赞数。读不出来的数字字段会省略。`more` 在上游标记有更多或结果被截断时为 `true`，本接口没有下一页可读。点赞和隐私设置不提供。

榜上没有人时 `items` 是空数组；有条目却一条都读不出来回 `502`。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码（包括回应里的 `code`）、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 24. 本人的歌手榜

```text
GET /user/singer-rank?range=year
```

需要有效会话，只读当前登录账号。`range` 必填：`year`（今年）、`all`（全部）、`month`（本月）、`last-year`（去年整年），对应官方 App 歌手榜的「年」「总」「月」和往年回顾；其他值回 `400`。

响应为 `{ code: 200, range, singers: [{ mid, name, avatar, rank, change, playCount, share }] }`。`rank` 是名次，`change` 是名次变化（可能是负数），`playCount` 是这段时间听这位歌手的次数，`share` 是占比的数值，原样返回。读不出来的数字字段会省略。实测一次最多 30 位。年龄、流派、BPM 这些其他统计不在这个接口里。

还没有歌手时 `singers` 是空数组；没有歌手资料或有条目却一条都读不出来回 `502`。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 25. 勋章馆

```text
GET /user/medals?tab=listening
```

需要有效会话，只读当前登录账号。`tab` 必填，对应官方 App 勋章馆的分页：`fans`（乐迷）、`listening`（畅听）、`limited`（限定）、`guardian`（珍爱守护）、`books`（书迷）、`friends`（好友）、`blind-box`（幸运盲盒）、`vip`（会员尊享）、`milestones`（里程碑）；其他值回 `400`。

响应为 `{ code: 200, tab, modules: [{ id, name, more, medals }] }`，`medals` 每条是 `{ id?, name, icon, level?, obtainedAt?, isNew? }`。列表里也包括还没拿到的勋章，所以数量会比 App 上显示的「已获得」多；`obtainedAt` 只在有取得时间时才给，按原样返回字符串。部分分页的勋章没有 `id`。`more` 表示这个模块还有没列出来的勋章，本接口不往下读，也没有下一页。跳转链接和提示文字不返回，分页里的子分类以后再看。

分页是空的时 `modules` 是空数组；没有分页资料或有模块却一个都读不出来回 `502`。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 26. 听歌报告

```text
GET /user/listening-report?range=week
GET /user/listening-report?range=year&date=2025
```

需要有效会话，只读当前登录账号。歌曲排行请用 `/user/listening-rank`，这个接口是同一份「听歌报告」里的统计部分。

- `range` 必填：`day`、`week`、`month`、`year`。
- `date` 可选，读过去的时段：`day`／`week` 用 `YYYYMMDD`，`month` 用 `YYYYMM`，`year` 用 `YYYY`，必须是真实日期；不给就读当前时段。

响应为 `{ code: 200, range, date?, availableDates, listenSeconds, listenCount, activeHour, chart, highlights }`：`availableDates` 是有资料的时段；`listenSeconds` 是这段时间的听歌秒数（当天的值和 `/user/friend-rank`、`/user/sound-power` 的当天秒数一致）；`listenCount`、`activeHour` 原样返回；`chart` 按时段排序，每段是 `{ period, items: [{ id, name, value, rank }] }`，`value` 原样返回；`highlights` 是 `{ type, title, subtitle, value }`。读不出来的数字字段会省略。App 上和上一段相比的升降百分比，目前确认不了它的算法，所以不返回。

没听过歌的时段会返回空的 `chart` 和 `highlights`。`chart` 里没有数据的时段，`items` 是空数组。图表格式不对回 `502`。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 27. 「我喜欢」的分类

```text
GET /user/liked-songs/categories
```

需要有效会话，没有业务参数。服务先分页读当前账号的「我喜欢」（每页 100 首，最多 500 首），再把这些歌送去分类，对应官方 App「收藏歌曲」页的建议、时间、歌手、流派四种看法。

响应为 `{ code: 200, groups, checkedSongs, totalSongs, complete }`：

- `groups` 每组是 `{ type, title, failed?, categories }`，`type` 是 `suggest`、`artist`、`period`、`genre`；`categories` 每条是 `{ id?, key, title, songIds }`，`songIds` 是这个分类里的歌曲 songid。
- 歌手组的名称是从同一批歌曲资料里按歌手 id 补上的，补不到就是空字符串，不会去猜。
- `checkedSongs` 是实际送去分类的首数，`totalSongs` 是「我喜欢」的总首数（读不出来时为 `null`）。只有两者相等、而且没有任何一组标了 `failed: true` 时，`complete` 才是 `true`。

「我喜欢」是空的时直接返回空的 `groups`，不再去分类。读歌或分类的回应格式不对回 `502`，任何一步失败都不会给出部分结果。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码（包括回应里的 `code`、`subcode`）和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 28. 关注、粉丝与好友

```text
GET /user/following/singers
GET /user/following/users
GET /user/followers
GET /user/friends
```

需要有效会话，没有业务参数，只读当前登录账号的第一页：关注的歌手、关注的人、粉丝每次最多 20 条，好友最多 50 条。

- 前三个响应为 `{ code: 200, items, total, more, locked? }`，`items` 每条是 `{ mid, encUin, name, desc, avatar, fanCount?, followed? }`：歌手有 `mid`，一般用户有加密后的 `encUin`；`fanCount` 是粉丝数，`followed` 表示你是否已经关注对方。`total` 读不出来时为 `null`。名单因为隐私设置看不到时会回 `locked: true` 和空的 `items`，这和「真的没有人」不一样。
- `/user/friends` 响应为 `{ code: 200, items, more }`，每条是 `{ encUin, name, avatar, followed? }`，好友的会员资料不返回。
- 用 QQ 音乐 App 扫码登录的 QQ 账号可能读不到 `/user/friends`，QQ 会拒绝并返回 `502`；用手机 QQ 网页扫码登录可以读。
- `more` 在上游标记有更多或结果被截断时为 `true`，这几个接口都没有下一页可读。会员图标、勋章、隐私提示文字和自己的资料不返回。

名单是空的时 `items` 是空数组；有条目却一条都读不出来回 `502`。缺少、无效或过期会话回 `401`，Serverless 未配置 `QQ_SESSION_SECRET` 时先回 `501`；上游拒绝凭证回 `401`，其他业务码、格式异常和网络失败回 `502`。回应带 `Cache-Control: private, no-store`。

### 29. 批量加入或移出「我喜欢」

```http
POST /user/song/like/batch
Content-Type: application/json
```

```json
{
  "songs": [{ "id": 90001, "mid": "fixtureSongMid", "type": 0 }],
  "liked": true
}
```

需要有效会话，不需要 `QQ_UNVERIFIED_WRITES_ENABLED`；能力声明 `mutations.likeSongsBatch` 为 `true`。已用 QQ 和微信账号在 Node 与 Serverless 上实测过加入、重复加入和移出。单首的 `/user/song/like` 不变。

- `songs` 是 1–100 首，每首要同时给 `id`（正整数 songid）、`mid` 和 `type: 0`，不能重复，也不能有多余字段；`liked` 为 `true` 是加入、`false` 是移出。只收 `application/json`。
- 服务先核对每首的 id 和 mid 是同一首歌，有一首对不上就整批不写（回 `400`）；再读一次目前的红心状态，只把状态不同的歌写一次，写完再读回确认。
- 成功时回 `{ code: 200, liked, results: [{ id, status }], writeAttempted, accepted?, verified }`：`status` 是 `changed`（写了而且读回确认）或 `unchanged`（写入前读到已经是这个状态，没写）。全部都不用改时不会写入，`writeAttempted` 为 `false`。
- 写入和读回都只送一次，不会自动重送。部分确认或读回对不上时回 `502`，错误正文带 `liked`、逐首 `results`（未确认的为 `unconfirmed`）、`writeAttempted: true`、`accepted: true`、`verified: false`、`verification: "unconfirmed"` 和 `retryable: false`。写入之后出错请重新读状态确认，不要直接重送。

缺少、无效或过期会话回 `401`；核对、读状态或写入时的业务拒绝回 `502`，不会清掉会话（和 `/user/song/like` 一致）。回应带 `Cache-Control: private, no-store`。

### 30. 音乐名片

```text
GET /user/business-card
```

需要有效会话，只读当前登录账号，没有业务参数。响应为 `{ code: 200, nick, avatar, tags, musicTags, favoriteSongs }`。

- `tags`、`musicTags` 的条目格式是 `{ name, icon, type? }`。
- `favoriteSongs` 的条目格式是 `{ id, title, subtitle, cover }`。`id` 保留上游给的字符串格式。
- 没有标签或喜欢的歌曲时，返回对应的空数组。分享二维码地址不返回。

缺少、无效或过期会话回 `401`。Serverless 未配置 `QQ_SESSION_SECRET` 时回 `501`。上游错误或响应格式异常回 `502`。响应带 `Cache-Control: private, no-store`。

## 错误处理

新式接口使用统一错误结构：

```json
{
  "code": 429,
  "kind": "rate-limited",
  "errorKey": "upstream.rate-limited",
  "message": "Too many requests",
  "retryable": false
}
```

### 常见状态码

| HTTP 状态 | 含义 |
| --- | --- |
| `400` | 参数错误 |
| `401` | 未登录、凭证无效 |
| `405` | 写入接口用了 GET，请改用 POST |
| `422` | 上游请求成功，但没有符合要求的数据 |
| `429` | 请求过于频繁 |
| `500` | 旧接口的上游错误，或服务自身出错 |
| `501` | 当前部署缺少必要配置或能力 |
| `502` | 上游失败、网络错误或响应格式异常 |

错误响应可能包含：

- `kind`：错误类型。
- `errorKey`：稳定的错误标识。
- `retryable`：当前错误是否适合重试。
- `upstreamCode`：安全的上游数字码。
- `retryAfterMs`：建议等待时长。
- `failureHint`：可用于客户端展示的提示。

请以 `errorKey` 等结构化字段判断错误，不建议依赖英文 `message` 字符串。

完整说明见 [错误对照表](./errors.md)。

**旧曲库接口例外：** 部分旧路由仍可能使用 HTTP `200` 携带非零上游业务码，不应与新式接口混为一谈。

---

## 旧接口与升级指南

项目正在分阶段退役部分历史路由，以减少重复实现并统一后续维护范围。

### 3.3.4 已移除

以下 9 条接口已移除：

| 旧接口 | 替代接口 |
| --- | --- |
| `/getHotkey` | `/search/hot` |
| `/getSingerList` | `/singer/list` |
| `/getSingerDesc` | `/singer/detail` |
| `/getSingerStarNum` | `/singer/homepage` |
| `/getSimilarSinger` | `/singer/similar` |
| `/getSingerMv` | `/singer/mvs` |
| `/getMv` | `/mv/list` |
| `/getMvByTag` | `/mv/list` |
| `/getMvPlay` | `/mv/detail`、`/mv/url` |

替代接口可能使用不同参数、分页方式和错误响应结构，升级时需要同时检查调用逻辑。

### 3.3.5 已移除

以下 9 条接口已移除，改用对应的替代接口：

| 旧接口 | 替代接口 |
| --- | --- |
| `/getSmartbox` | `/search/match`、`/search/suggest` |
| `/getSongListCategories` | `/recommend/categories/all` |
| `/getSongLists` | `/recommend/category-playlists/sorted` |
| `/batchGetSongInfo` | `/song/batch` |
| `/getRadioLists` | `/radio/categories` |
| `/getComments` | `/comment/list` |
| `/getNewDisks` | `/recommend/new-albums` |
| `/getTopLists` | `/recommend/toplists` |
| `/getRanks` | `/recommend/toplist` |

另外 8 条没有替代接口，已直接移除：

- `/user/getCookie`
- `/user/setCookie`
- `/downloadQQMusic`
- `/getImageUrl`
- `/getRecommend`
- `/getTicketInfo`
- `/getDigitalAlbumLists`
- `/batchGetSongLists`

这 17 条在 `3.3.4` 预告过。Node 现在对它们回 `404`，Serverless 照旧回 `501`。

保留的主要曲库接口与已知下游所需接口不属于上述退役清单。

完整版本规则见 [兼容性政策](./compatibility.md)。

### 迁移注意事项

- 新旧接口的参数名称可能不同。
- 页码和偏移量不能混用。
- 新接口可能采用严格参数校验。
- HTTP 状态和响应结构可能变化。
- 替代接口不保证逐字段兼容旧接口。

建议先完成新接口适配和契约测试，再移除旧调用逻辑。

---

## 项目架构与开发

### 核心架构

```text
Node / Docker / Electron / Serverless
                 │
                 ▼
           HTTP / Web 入口
                 │
                 ▼
              路由层
                 │
                 ▼
           服务与业务逻辑
                 │
        ┌────────┴────────┐
        ▼                 ▼
   协议与上游适配      会话与认证
        │                 │
        └────────┬────────┘
                 ▼
           上游音乐接口
                 │
                 ▼
             响应处理
```

### 主要目录

| 目录 | 职责 |
| --- | --- |
| `src/app.ts` | 独立部署的启动入口 |
| `src/node/` | 嵌入入口、Koa 应用组装及路由挂载 |
| `src/controllers/` | HTTP 参数和响应处理 |
| `src/services/` | 音乐业务与上游数据访问 |
| `src/protocol/` | 协议结构及错误分类 |
| `src/transport/` | HTTP 等传输能力 |
| `src/serverless/` | Web 标准 Serverless 入口 |
| `tests/` | 单元、契约及发布产物测试 |

项目内部使用独立请求配置，避免改写宿主的全局 `axios.defaults`。

### 运行时导出

| 包入口 | 用途 |
| --- | --- |
| `@yakult-green-tea/qq-music-api/node` | 嵌入 Node / Electron，调用后才启动 |
| `@yakult-green-tea/qq-music-api` | Koa 服务，加载即启动；独立部署和原有的嵌入方用 |
| `@yakult-green-tea/qq-music-api/serverless` | 标准 Web 请求处理函数 |
| `@yakult-green-tea/qq-music-api/mqtt` | MQTT 协议及监听组件 |

Node 主入口载入时会启动服务，并导出 `server` 句柄。同一进程应避免重复载入。

### 嵌入 Node 或 Electron

```js
import { startQQMusicApi } from '@yakult-green-tea/qq-music-api/node';

const api = await startQQMusicApi({
  deviceStatePath: '/path/to/qq-device.json',
  sessionRepository, // 自己实现的加密仓库
  onLoginFailure: ({ kind, stage }) => {
    console.warn('QQ 登录失败', kind, stage);
  },
});

console.log(`http://127.0.0.1:${api.port}`);
await api.close();
```

也可以用 `require` 加载。加载这个入口不会启动服务；`startQQMusicApi()` 等端口绑定成功才返回，绑不上就抛错。每次调用都是独立的实例，关掉之后可以再开。

| 选项 | 默认 | 说明 |
| --- | --- | --- |
| `port` | `0` | `0` 由系统挑一个空闲端口，实际端口看返回的 `port`；不读 `PORT` |
| `host` | `127.0.0.1` | 默认只有本机能连；要给局域网用再改 |
| `deviceStatePath` | 照 `QQ_AUTH_STATE_PATH` | 设备标识文件的路径，`null` 只放内存。请固定一个位置，换了会被当成新设备 |
| `sessionRepository` | 只放内存 | 保存登录会话：`{ kind, load(), save(sessions) }`，都是同步的。内容含登录凭证，必须加密保存 |
| `unverifiedWritesEnabled` | `false` | 开放还没验证过的写入接口；不读 `QQ_UNVERIFIED_WRITES_ENABLED` |
| `onLoginFailure` | 无 | 登录失败时收到阶段和原始错误，用来写诊断 |
| `onAuthEvent` | 无 | 收到 `qq-auth.*` 日志事件，不受 `LOG_LEVEL` 影响 |

返回 `{ port, server, close() }`。`close()` 停止监听、断开现有连接并停止扫码；已确认但尚未领取的登录会撤销，已经交付的登录仍有效。关闭后旧实例不再写入会话仓库，不必等正在进行的续期结束；可以重复调用。直接调用 `server.close()` 也会停止扫码、停止旁听并释放会话仓库。

需要注意：

- 其他环境变量（播放提示、取链备援、微信轮询时间、`LOG_LEVEL`）照旧生效。
- 多个实例不能共用同一个会话仓库，也不能共用同一个会话文件，根入口和 `./node` 之间也一样；程序只能检查同一个仓库对象，无法识别不同对象指向同一文件。
- 多开时每个实例都要单独指定 `deviceStatePath`；不指定时会使用同一个默认设备文件。
- 浏览器的 Cookie 不区分端口。同一浏览器连接同一主机的多个实例时，登录 Cookie 会互相覆盖，请自行携带 token。
- `onLoginFailure` 的 `error` 可能带着请求头和 Cookie，只挑需要的字段记录，不要整个保存或发出去。
- 同一进程的多个实例共用日志，`onAuthEvent` 会收到彼此的事件。
- 同一进程不要再混用 `./serverless`：两者共用旧曲库接口的传输设置，后用的会影响先用的。
- 扫码结束或取消后，和 QQ 的登录连接最多可能要 30 秒才完全断开。独立脚本在 `close()` 之后可能要等一会儿才自己退出；端口会马上释放，也不影响重新启动。
- Electron 应在主进程管理会话凭证，渲染进程不应接触 QQ 原始 Cookie 或登录凭证。

### 开发命令

| 命令 | 功能 |
| --- | --- |
| `npm start` | 从 TypeScript 源码启动 |
| `npm run build` | TypeScript 类型检查 |
| `npm run lint` | 静态检查 |
| `npm test` | Jest 测试 |
| `npm run test:contracts` | 下游、Serverless 等契约测试 |
| `npm run build:js` | 构建 CommonJS、ESM 及类型产物 |
| `npm run start:dist` | 启动编译后的服务 |

离线测试通过不代表所有 QQ 真账号、部署平台和地区环境都已经完成实际验收。

开发规范参见 [CONTRIBUTING.md](../CONTRIBUTING.md)，发布流程参见 [RELEASING.md](../RELEASING.md)。

---

## 常见问题

### 为什么 Serverless 只有微信登录？

先检查：

```http
GET /login/channels
```

可能原因：

- 未配置 `qqRelay`，因此不提供 QQ 音乐 App 的 MQTT 登录。
- 已关闭 `QQ_PTLOGIN_HTTP_ENABLED`，手机 QQ 网页登录不可用。
- 缺少必要的会话密钥。

Serverless 无中继时，默认应支持 `qq` 网页登录和 `wechat`；实际仍以能力查询结果为准。

### 扫码后一直等待确认？

请检查 `/login/qr/check` 返回的状态、`failureStage` 及相关诊断字段。

Node 微信扫码单次检查可能等待最长约 15 秒，客户端超时设置不能过短。

已扫描 `802` 不等于登录成功，只有取得会话并返回 `803` 才算完成。

### 登录提示设备已满？

QQ 可能返回登录设备名额相关错误，例如已登记的 `20279`。

可以在 QQ 音乐 App 的设备管理中清理不再使用的设备，然后重新扫码。

不要反复删除设备身份文件或频繁更换 Serverless 密钥。

### 为什么有会员仍拿不到播放链接？

播放结果不仅取决于会员等级，还可能受歌曲文件、凭证状态、网络出口及上游授权结果影响。

先确认：

1. 使用的会话是否有效。
2. 请求的音质是否有对应文件。
3. 较低音质是否可以取链。
4. 同一账号在不同网络出口是否有差异。

无法确认原因时，应显示 `url_unavailable`，不要直接判定账号不是会员或歌曲已下架。

### 为什么搜索返回空列表？

`200` 加空列表有时是确实没有搜索结果，也可能与上游对请求来源的处理有关。

建议使用同一关键词在本地 Node 和 Serverless 环境对照测试，观察响应及脱敏日志。

### 写入失败后可以直接重试吗？

不建议。

创建、删除、改名、加歌和收藏等写入有可能已经被上游执行，但确认步骤失败。

应先读取当前资源状态，确定操作是否生效，再决定下一步。

### 如何查看当前支持哪些功能？

```http
GET /login/channels
```

主要字段：

- `data.channels`：当前可用的登录通道。
- `data.sessionMode`：`stored` 或 `sealed`。
- `data.configured`：当前会话配置是否完成。
- `data.features`：后端声明的功能与方法。

`features` 表示后端已实现相应能力，不保证当前账号具备权限或上游一定返回数据。

部分尚未实现的方法会明确返回 `false`，例如 `getChorusRanges`、`getReplacement`、`reportPlayback` 及部分推荐历史/反馈能力。

---

## 安全与反馈

本项目为社区维护的非官方实现，与腾讯及 QQ 音乐没有隶属、授权或合作关系。

使用时请遵守相关平台条款及内容授权要求。

提交 Issue 时，建议提供：

- 项目版本与运行环境。
- 调用的接口及必要参数。
- 可复现步骤。
- HTTP 状态、`errorKey` 及脱敏诊断信息。

**请勿公开 Cookie、二维码标识、会话 token、设备身份文件、账号标识、完整播放链接或未脱敏的 HAR。**

欢迎通过 [GitHub Issues](https://github.com/yakult-green-tea/qq-music-api/issues) 反馈问题。

授权及来源说明：[LICENSE](../LICENSE) · [ATTRIBUTION](../ATTRIBUTION.md)

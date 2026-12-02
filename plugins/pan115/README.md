# 115网盘（pan115）

把 115 网盘当曲库：一个文件夹 = 一张专辑，文件夹里的音频文件 = 曲目。曲目走 115 的下载直链播放，不转存、不下载到本地。

版本 1.0.4，需要 MyGo Music ≥ 0.1.20。

## 登录

115 网页版接口全靠 Cookie，插件提供两种方式：

1. 在插件页点「登录 115 网盘」，弹出 `https://115.com/`，手机扫码登录，插件等 `UID`、`CID`、`SEID` 三个 Cookie 到齐后自动取走，窗口关闭。
2. 设置里填「115 Cookie」：浏览器登录 115.com，开发者工具任选一个 `webapi.115.com` 请求，复制整段 `Cookie` 头粘进去。

Cookie 登录失效时插件抛 `signIn`，App 会提示重新登录；换账号或退出时清空设置里的 Cookie 即可。

## 结构

- 首页：根目录下的文件夹和音频文件；根目录由设置项「根目录 CID」决定，留空/`0` 是网盘根；`cid` 就在 115 网页版「全部文件」的地址里：`https://115.com/storage/allfiles?cid=<数字>&mode=wangpan`。
- 我的网盘：`dir:<cid>:<页>`，每页 1000 项，文件夹与音频混排；知道的父目录会给出「上一级」。
- 专辑：按 `cid` 整夹拉取（`limit=1000`）后在本地筛出音频，不再用 `type=3`（实测该分类参数不按 cid 生效）；若该文件夹本身没有音频、音频都在子文件夹里，会自动扫一层子目录。
- 单曲：目录里直接点一个音频文件，按单曲专辑打开。
- 每首曲目显示「格式 · 时长 · 大小 · 上传日期」：格式取文件扩展名（MP3/M4A/FLAC/WAV/OGG/APE/WMA），时长取 `files` 接口返回的 `audio_play_long`（秒），换算成毫秒交给播放器。
- 搜索：`files/search` 在根目录范围内搜，每页 30 条；接口不给结果时回退到看过的本地索引。
- 订阅、喜欢、最近收听都存在插件自己的存储里。

## 接口（从 115-plus-desktop 与 115 网页版提取）

[lvzhenbo/115-plus-desktop](https://github.com/lvzhenbo/115-plus-desktop) 是 115 开放平台（`https://open.115.com/`）的第三方客户端，Tauri 2 + Vue 3。它那套接口是 OAuth：

| 用途 | 接口 | 鉴权 |
| --- | --- | --- |
| 设备码 / 扫码 | `passportapi.115.com/open/authDeviceCode`、`qrcodeapi.115.com/get/status/` | AppID + PKCE |
| 换 token | `passportapi.115.com/open/deviceCodeToToken`、`/open/refreshToken` | AppID/AppKey |
| 列目录 | `proapi.115.com/open/ufile/files` | `Authorization: Bearer <access_token>` |
| 文件详情 | `proapi.115.com/open/folder/get_info` | 同上 |
| 下载地址 | `proapi.115.com/open/ufile/downurl` | 同上 |
| 视频播放地址 | `proapi.115.com/open/video/play` | 同上 |
| 账号信息 | `proapi.115.com/open/user/info` | 同上 |

问题在 AppID：仓库里 `.env` 是空的 `VITE_APP_ID=`，CI 从 `secrets.APP_ID` 注入，普通用户拿不到，开放平台这条路对插件不成立。

所以插件改走同一后端、普通账号就能用的网页版接口（`webapi.115.com`，Cookie 鉴权）：

| 用途 | 接口 | 关键参数 |
| --- | --- | --- |
| 列目录 | `GET /files` | `cid`、`offset`、`limit`、`show_dir`、`format=json`；`fc=0` 是文件夹、`fc=1` 是文件 |
| 下载直链 | `GET /files/download` | `pickcode`，`file_url` 在返回的**顶层**，没有 `data` 包裹 |
| 搜索 | `GET /files/search` | `search_value`、`cid`、`offset`、`limit` |
| 账号 | `GET /user/info` | 只要 Cookie |

返回里 `state:false` 且 `errno:990001`（或 `40140125`）就是登录失效；插件会清掉本地 Cookie 并抛 `signIn`。

## 已知限制

- `file_url` 是带时效的签名地址，插件缓存 20 分钟，过期后自动重新申请；播放中途过期会断，重新点一次即可。
- 115 的搜索结果和「音乐」分类过滤都只覆盖当前根目录，想搜整个网盘请把根目录设成 0。
- 网盘里的 `m4a` 如果是 HE-AAC，部分播放器能拉到文件却没声音，这是文件编码问题，插件不做转码；遇到就把原文件换成 mp3 或先自行转码。
- **CDN 反盗链**：`cdnfhnfile.115.com` 的 `file_url` 除了账号 Cookie，还要一条 `/files/download` 响应里 `Set-Cookie` 下来的路径级令牌（`domain=115.com`、`path=/<40 位 hash>/`、约 2 小时）。缺它就一律 `403 {"message":"no cookie value"}`；1.0.3 起插件会把这条令牌连同账号 Cookie 一起带给播放器，直链可正常 200 拉流。
- 令牌按路径绑定且有时效，插件随直链一起缓存 20 分钟，过期重新申请即可。
- `files/music`、`files/audio` 这类在线播放接口在第三方请求下也返回 `403 no cookie`，暂不采用。
- 非会员下载有速度限制，卡顿属于账号权限，不是插件问题。

## 免责声明

本插件是 MyGo Music 的第三方音源，与 MyGo Music 官方、与 115 科技（115网盘 / 115生活）及其关联公司无隶属或授权关系，不是官方客户端或官方插件。

- 只用**你自己的 115 账号 Cookie** 调 115 网页版公开接口，在线播放**你自己有权限访问的文件**；不托管、不转存、不分发，不含下载、导出、批量抓取。
- 登录态与直链令牌只存在本机插件数据目录（`%APPDATA%\MyGo Music\plugin-data\pan115\`），不上传、不汇总、无埋点。
- 115 的接口与风控随时可能变化，插件可能随时失效，不承诺可用性；用非官方方式访问账号存在限速、风控、封号的客观风险。
- 使用产生的任何后果由**使用者自行承担**；网盘内文件版权归上传者及权利人所有，请勿传播或公开播放无授权内容。

本插件已独立为 **[hhym/mygo-music-115-plugin](https://github.com/hhym/mygo-music-115-plugin)**，完整条款见该仓库根目录 [DISCLAIMER.md](https://github.com/hhym/mygo-music-115-plugin/blob/main/DISCLAIMER.md)。

# 115网盘（pan115）

把 115 网盘当曲库：一个文件夹 = 一张专辑，文件夹里的音频文件 = 曲目。曲目走 115 的下载直链播放，不转存、不下载到本地。

版本 1.0.1，需要 MyGo Music ≥ 0.1.20。

## 登录

115 网页版接口全靠 Cookie，插件提供两种方式：

1. 在插件页点「登录 115 网盘」，弹出 `https://115.com/`，手机扫码登录，插件等 `UID`、`CID`、`SEID` 三个 Cookie 到齐后自动取走，窗口关闭。
2. 设置里填「115 Cookie」：浏览器登录 115.com，开发者工具任选一个 `webapi.115.com` 请求，复制整段 `Cookie` 头粘进去。

Cookie 登录失效时插件抛 `signIn`，App 会提示重新登录；换账号或退出时清空设置里的 Cookie 即可。

## 结构

- 首页：根目录下的文件夹和音频文件；根目录由设置项「根目录 CID」决定，留空/`0` 是网盘根；`cid` 就在 115 网页版「全部文件」的地址里：`https://115.com/storage/allfiles?cid=<数字>&mode=wangpan`。
- 我的网盘：`dir:<cid>:<页>`，每页 100 项，文件夹与音频混排；知道的父目录会给出「上一级」。
- 专辑：文件夹页按 115 的「音乐」分类取音频（`type=3`），每页 100 首，可继续加载。
- 单曲：目录里直接点一个音频文件，按单曲专辑打开。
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
| 列目录 | `GET /files` | `cid`、`offset`、`limit`、`show_dir`、`type=3`（只列音频）、`format=json` |
| 下载直链 | `GET /files/download` | `pickcode`，返回 `data.file_url` |
| 搜索 | `GET /files/search` | `search_value`、`cid`、`offset`、`limit` |
| 账号 | `GET /user/info` | 只要 Cookie |

返回里 `state:false` 且 `errno:990001`（或 `40140125`）就是登录失效；插件会清掉本地 Cookie 并抛 `signIn`。

## 已知限制

- `file_url` 是带时效的签名地址，插件缓存 20 分钟，过期后自动重新申请；播放中途过期会断，重新点一次即可。
- 115 的搜索结果和「音乐」分类过滤都只覆盖当前根目录，想搜整个网盘请把根目录设成 0。
- 网盘里的 `m4a` 如果是 HE-AAC，部分播放器能拉到文件却没声音，这是文件编码问题，插件不做转码；遇到就把原文件换成 mp3 或先自行转码。
- 非会员下载有速度限制，115 客户端之外的直链同样受限，卡顿属于账号权限，不是插件问题。
- 需要能访问 `webapi.115.com` 的网络；云主机/海外出口可能被 115 拦，国内家宽正常。

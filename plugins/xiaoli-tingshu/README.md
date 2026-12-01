# 小梨听书 · MyGo Music 插件

从安卓 APK「小梨听书纯净版」（`com.shnh.chengziqipao`，橙子气泡）里逆出来的接口，做成的 MyGo Music 音源插件。书当播客（Podcast）听，一回目就是一条音轨。

## 逆向出来的路径

包内两个基址，均写在 `defpackage/l54.java`：`x4()` 是音频/书库基址，`z4()` 是小说基址。默认值如下，可被 SharedPreferences `welfare_config_cache` 的 `AudioApi` / `NovelApi` 覆盖。

音频与书库：`https://audio-api.03fun.com`（服务自报 `audio-book-worker`）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/health` | `{"ok":true,"service":"audio-book-worker"}` |
| GET | `/api/categories` | 14 个分类，字段 `id/name/slug` |
| GET | `/api/books?page=&pageSize=` | 书单，`{items,page,pageSize,hasMore}`；`pageSize` 可到 50 |
| GET | `/api/books?category=<名称>` | 按分类；分类内书目有限，`hasMore=false` |
| GET | `/api/books?keyword=<词>` | 搜索（没有 `/api/search`，搜索走 `keyword`） |
| GET | `/api/books/{id}` | 详情，`episodes[]` 含 `id/title/audio_url/source_page_url/sort_order/media_type` |
| GET | `/api/books/{id}/cover` | 封面（WebP，200×200） |
| GET | `/api/episodes/{id}/resolve` | 取流：`{mediaUrl,mediaType,headers}`，常给站内媒体代理 |
| GET | `/api/episodes/{id}/resolve?refresh=true` | 重新签一条，常给源站直链 |
| GET | `/api/media/proxy?url=<编码后的源地址>` | 媒体代理 |
| GET | `/api/proxy/yuetingba-audio?tingId=&efi=&creationTime=&bookId=` | 悦听吧专用签名代理 |

书目来源有三家：`ting55`、`ting15`、`yuetingba`（字段 `source_id`）。`episodes[].audio_url` 大面积为空，App 也是靠上面的 `resolve` 现取，所以插件同样在播放时现取。

小说/阅读（App 的「看书」链路，本插件未用）：`https://novel.funnovel.top`

`/api/categories`、`/api/books?category=&page=&pageSize=`、`/api/books/{id}`、`/api/chapters/{id}/content`、`/api/search?q=`、`/api/image?url=`、`/api/proxy?target=`。App 自己的阅读器把章节正文交给系统 `TextToSpeech` 朗读——APK 里没有在线 TTS，这就是它被叫「听书」的原因。

## 插件怎么用

- 首页：推荐书 + 分类入口 + 几个分类的书架。
- 「有声书」：全部书目，点进去是回目列表，一页 60 回，可翻页。
- 搜索：书名/作者，歌曲页会把命中书的回目铺出来。
- 取流：`stream` 调 `/api/episodes/{id}/resolve`，把 `mediaUrl` 和源站要求的 `Referer/UA` 一并交给播放器；失败再调 `?refresh=true`。

## 已知限制

- 各源站 CDN 的可用性差别很大：`ting15` 的回目基本都能通过站内代理取到；`ting55` 的直链对境外 IP 常 403/503，部分书目源文件已 404；`yuetingba` 的签名代理在当前网络下连不上。插件照 App 的取法走，网络环境不同结果会不同。
- 封面只有 200×200，是接口能给的最大尺寸。
- 没有登录、收藏、评论接口；插件只做目录与播放。

## 安装

把整个 `xiaoli-tingshu-plugin` 目录放进 MyGo Music 的 plugins 目录，或在「设置 → 插件 → +」里选这个目录的 zip。

## 测试

```bash
node --experimental-vm-modules tests/plugin.mjs   # 假数据，走完首页/分类/书页/搜索/取流
node --experimental-vm-modules tests/live.mjs     # 对真接口联调（需要能访问 audio-api.03fun.com）
```

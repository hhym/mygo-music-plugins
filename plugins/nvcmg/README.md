# 玫瑰听书网 · MyGo Music 插件

`nvcmg.com`（玫瑰听书网）的有声小说、评书、相声收听插件。

## 站点结构

| 页面 | 地址 |
| --- | --- |
| 首页（焦点轮播 + 推荐/排行榜） | `https://nvcmg.com/` |
| 栏目列表 | `/mg/<栏目ID>.html`，第 N 页 `/mg/<栏目ID>-<N>.html` |
| 书籍详情（封面/演播/简介/全部分集） | `/mp3/<书籍ID>.html` |
| 单集播放页（直链明文写在 `var now="…"`） | `/play/<播放ID>-<源>-<集>.html` |

书籍 ID 与播放 ID 不同（书籍 ID 通常是 `120` 加播放 ID），分集编号以详情页的分集链接为准，
播放时回到播放页取直链。

## 能做什么

- 首页：焦点推荐、推荐有声小说、今日收听排行榜、悬疑 / 百家讲坛 / 商业财经 / 健康养生书单
- 栏目：14 个分类（悬疑、言情、武侠、评书、相声小品、百家讲坛、历史、军事、商业财经、健康养生、四位评书名家专辑）
- 书籍页：封面、演播者、类型、简介、全部分集（一次拉全，App 内分页展示）
- 播放：解析播放页取音频直链；站内音频是喜马拉雅 CDN 的 `-aacv2-48K.m4a`（HE-AAC v2），
  很多播放器拉到文件却没有声音，所以默认用 `ffmpeg` 把它转成 MP3（64k 单声道）播放，
  优先跑播放器自带的 ffmpeg；转码结果缓存在插件数据目录的 `nvcmg-<槽位>.mp3` 里，同一集第二次点开是秒播
- 书架订阅、喜欢、最近收听存在插件本地存储

## 环境要求

- 默认转码播放：
  1. 播放器自带 ffmpeg（`host.ffmpegPath`）优先，不用再装系统版；内置 ffmpeg 起不来时，再回落 PATH、常见目录与 `<数据目录>/ffmpeg/ffmpeg.exe`，也可在插件设置的「ffmpeg 路径」里填绝对路径。
  2. 在 App 的插件页，本插件卡片上点一次「允许程序 / Allow Programs」，插件才被允许调用本机程序。
  缺任意一件，播放时会给出对应的提示。

## 已知限制

- 站点自带的搜索接口（`/search.php`、`index.php?m=vod-search`）已失效或只回首页，插件不提供搜索入口。
- 站点对机房 IP 段（如云服务器）返回 Cloudflare 520，家庭宽带正常；插件本身在客户端运行不受影响。

## 开发说明

- `plugin.json` 里 `permissions.network` 覆盖：`nvcmg.com`（页面）、`imagev2.xmcdn.com`（封面）、
  `aod.cos.tx.xmcdn.com`（音频）、`img.pingshu5.net`（部分老书封面，HTTP/HTTPS 均可）。
- `index.js` 只依赖 `fetch` 与 `host.storage`，转码时用 `host.spawn` 起 `ffmpeg`（见 `permissions.process`）。
- 设置项：`transcode`（默认 1，转码播放；填 0 直接播放原始 m4a）、`ffmpegPath`（留空先用播放器自带的 ffmpeg）。
- 单集约 10 分钟的音频，转码耗时约 8–20 秒，只在第一次播放某一集时等待。

## 1.0.2

- 优先用播放器自带的 ffmpeg：`host.ffmpegPath` 有值就直接跑它，不再只挨个试 `PATH`、`C:\ffmpeg\bin`、`C:\Program Files\ffmpeg\bin`；兜底再加 `<数据目录>/ffmpeg/ffmpeg.exe`
- 转码候选的报错分两类保留：ffmpeg 真跑起来但转码失败（带它自己的 stderr）优先于「找不到 / 被拒」；不再让后面一个不存在的硬编码路径把前面真正的 ffmpeg 报错盖掉

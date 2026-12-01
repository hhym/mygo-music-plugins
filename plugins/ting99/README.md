# 99听书网 · MyGo Music 插件

给 [MyGo Music](https://github.com/egoist/mygo-music)（葫芦音乐 / 千千静听同源内核）写的听书插件，数据来自 [www.ting99.com](https://www.ting99.com)（99听书网）。

无需账号，打开即用。

## 功能

- 首页「最近更新」专辑卡片（封面、书名、播讲）
- 分类 24 个：玄幻、言情、都市、恐怖、惊悚、推理、武侠、历史、军事、穿越、科幻、网游、评书、戏曲、笑话、儿童、财经、广播、诗歌、文学、相声小品、粤语、百家讲坛、经典
- 搜索：`POST /search.php`，`searchword=<关键词>`
- 专辑：`/mp3/<id>.html`，含书名、封面、播讲与全部章节
- 章节播放：`/play/<id>-0-<集号>.html`
- 喜欢、最近播放

## 站点路径

```
首页      GET  /
分类      GET  /fenlei/<N>.html   （1-16、28-35）
搜索      POST /search.php
          searchword=<关键词>
专辑      GET  /mp3/<id>.html
章节      GET  /play/<id>-0-<index>.html
音频      播放页里的 xmcdn m4a 地址
```

分类编号不是连续的：1-16 是玄幻到儿童，28-35 才是财经到经典。0.2.0 已按站点真实编号修正，`/fenlei/17.html` 这类空分类不会再出现。

## 0.2.1 更新

- 转码默认关闭，直接播放源 m4a；设置里填 `1` 才启用 ffmpeg。
- 转码失败或找不到 ffmpeg 时自动回退源地址，修复「本段需要 ffmpeg 转码：ffmpeg: exec...」导致无法播放。

## 0.2.0 更新

- 修正 24 个分类的编号：财经 28、广播 29、诗歌 30、文学 31、相声小品 32、粤语 33、百家讲坛 34、经典 35。
- 首页去掉分类卡片区，只保留「最近更新」专辑；分类从左侧导航进入。
- 分类页只解析 `div.clist` 主列表，排除侧栏人气榜与字母索引，每页 20 张专辑卡片。
- 专辑章节只在播放列表 `<ul class="compress">` 内解析，排除侧栏推荐与上下集导航。
- 章节标题会剔除站点附加在 `title` 里的 m4a 直链，避免出现「第344集http://audio...」。
- 书名去掉「文/作者」后缀，封面、播讲继续从专辑页读取。
- 音频直链统一把 `http://*.xmcdn.com` 升级为 HTTPS。

## 播放

音频直链在喜马拉雅 CDN（`audio.xmcdn.com`、`aod.cos.tx.xmcdn.com` 等）的 m4a。0.2.1 起默认**直接播放源 m4a**，不依赖本机 `ffmpeg`；只有遇到 HE-AAC 无声时，才在设置里把「转码播放」填 `1` 用 ffmpeg 转 AAC-LC。即使开启转码但找不到 ffmpeg，也会自动回退到源地址，不再抛出“本段需要 ffmpeg 转码”。

2026-12-01 复核：中国境内本地网络访问首页、专辑页、播放页均返回 200；示例《首席医官》播放页 `var now` 为 `http://audio.xmcdn.com/group11/M05/57/27/wKgDa1XafiyA1uqtAMtP7BgtM7E504.m4a`。海外云主机访问除首页外的路径仍会间歇返回 Cloudflare `520`，插件按 5 次退避重试，源站恢复后无需改代码。

## 权限

`ting99.com`、`www.ting99.com`，以及 `*.xmcdn.com`；插件声明了 `ffmpeg` 进程权限用于转码。

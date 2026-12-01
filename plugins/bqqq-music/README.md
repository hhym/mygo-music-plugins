# 轻轻音乐网（bqqq-music）

MyGo Music 插件，站点：https://www.bqqq.cc/。站点页面是静态壳，搜索、歌曲详情、播放地址、歌词与歌单都走公开接口，插件直接调用这些接口，不解析播放器页里的加密脚本。

- 插件 ID：`bqqq-music`
- 显示名：轻轻音乐网
- 版本：`1.0.1`
- 播放方式：`stream`
- 曲库来源：网易云音乐（站点接口转发）

## 接口

```text
https://puduoduo.top/api.php?act=searchmusic&word=<关键词>&limit=50
https://puduoduo.top/api.php?act=songdetail&id=<歌曲 id>
https://puduoduo.top/api.php?act=musicurl&id=<歌曲 id>&quality=standard|higher|exhigh|lossless
https://puduoduo.top/api.php?act=lyric&id=<歌曲 id>
https://puduoduo.top/api.php?act=playlist&id=<歌单 id>
```

`musicurl` 返回 `*.music.126.net` 的 MP3/FLAC 直链，实测 `Range` 回 206，可拖进度。插件会按播放器请求的音质尝试：`lossless` → `exhigh` → `standard`，拿不到就降级。

## 页面

- 首页：热歌榜 12 首、飙升榜 12 首、新歌速递 12 首、五个分类歌单入口
- `charts`：热歌 / 飙升 / 日语 / 欧美 / 摇滚五个榜单，各预览 8 首
- `chart:<id>`：某个榜单，按 60 首分页
- `latest`：首页「新歌速递」全部条目
- 搜索：接口一次最多 50 条，本地按歌名/歌手直接返回
- 歌词：优先取接口返回的 LRC
- 喜欢 / 最近播放：本地保存在插件存储里

## 榜单

站点导航的五个歌单 id：

| 站点入口 | 歌单 id | 接口返回名称 |
| --- | --- | --- |
| 华语 | `3778678` | 热歌榜 |
| 流行 | `19723756` | 飙升榜 |
| 日语 | `5059644681` | 网易云日语榜 |
| 欧美 | `2809513713` | 网易云欧美热歌榜 |
| 摇滚 | `5059633707` | 网易云摇滚榜 |

## 已知取舍

- 站点没有公开的歌手、专辑、歌单搜索接口，所以插件不提供歌手页/专辑页；榜单与搜索是主链路。
- 搜索接口只支持 `limit`，不支持翻页，插件只返回首批 50 条。
- 音频由网易云 CDN 提供，少数版权受限或地区受限歌曲会返回空地址，插件会提示「暂时没有可用的音频」，不伪造链接。
- 首页「新歌速递」依赖 `www.bqqq.cc` 首页 HTML；如果首页被 Cloudflare 拦截，首页仍会保留榜单部分。

## 安装

把 `bqqq-music` 整个目录放进宿主的 `plugins/` 后重启：

- Windows：`%USERPROFILE%\.hulu-music\plugins\bqqq-music\`
- macOS / Linux：`~/.hulu-music/plugins/bqqq-music/`

也可以直接用仓库 `dist/bqqq-music-1.0.0.zip` 安装。

## 1.0.1 修复

- 首页「新歌速递」和 `latest` 页在解析出歌曲后，并发调用 `songdetail` 补齐封面；此前这些条目只有歌名/歌手，列表封面为空。
- 单首详情失败只留空该首封面，不影响整页。

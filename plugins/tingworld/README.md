# 听世界（tingworld.com）— MyGo Music 插件

MyGo Music 的听书插件，对接 <https://www.tingworld.com> 的有声小说、评书、相声、百家讲坛。

## 站点结构（插件已适配）

| 用途 | 地址 |
| --- | --- |
| 首页 | `/` |
| 分类第 1 页 | `/world/<栏目ID>.html` |
| 分类第 N 页 | `/world/<栏目ID>-<N>.html` |
| 书籍详情 | `/ting/<书籍ID>.html` |
| 单集播放 | `/play/<播放ID>-<源>-<集>.html`（集从 0 起） |
| 搜索 | `/search.php?searchword=<关键词>`，翻页加 `&page=N` |

栏目 ID：2111 言情、2112 武侠、2113 悬疑、2114 历史、2115 军事、2116 评书、2117 相声小品、2118 百家讲坛、2119 商业财经、21110 健康养生。

注意：书籍 ID 与播放 ID 不是同一个（书籍 ID 通常是 `11` + 播放 ID，例如 `119842` ↔ `9842`）。插件按详情页里的分集 `/play/` 链接取播放 ID，不靠前缀推算。

## 音频格式与转码

音频来自喜马拉雅 CDN（`aod.cos.tx.xmcdn.com`），同一本书里 `.mp3`、普通 `.m4a`、`-aacv2-48K.m4a` 三种混着出现。用 ffprobe 抽查：普通 `.m4a` 的 profile 同样是 **HE-AAC**，能正常下载（HTTP 206）但部分播放器解不出声音，表现就是「点了播放没反应」。

插件设置「转码播放」：

- 留空（默认）：所有非 mp3 音频都转 MP3（单声道 22.05 kHz、48 kbps），产物缓存在插件数据目录里，8 个槽位复用。实测普通 `.m4a` 也是 HE-AAC，不转码在 MyGo 里多半没声音。打开一本书时会先在后台把第 1 集转好，点播放基本是秒开；其它集首次播放要等十几秒（约 57 倍速转码）。
- `auto`：只对文件名带 `-aacv2` 的链接转码。
- `0`：全部直接播放原始文件。

另外，站点有少部分书的音频在 CDN 上已失效（实测有的返回 403、有的 404）。这种情况播放前会被检测出来并直接提示「音频源已失效」，换一集或换一本书即可。

转码需要客户端允许插件启动外部程序（插件卡片上的「允许程序」），并且本机有 ffmpeg（PATH 或设置里填完整路径）。

## 安装

把 `tingworld/` 整个文件夹放进：

- Windows：`%APPDATA%\MyGo Music\plugins\tingworld`
- macOS：`~/Library/Application Support/MyGo Music/plugins/tingworld`

重启 MyGo Music 即可在插件页看到「听世界」。插件调用本机 ffmpeg 需要用户在插件卡片上点「允许程序」。

## 支持的接口

`home` / `browse`（cat、search、categories）/ `show` / `album` / `stream` / `search` / `subscribeShow` / `shows` / `like` / `isLiked` / `liked` / `played` / `recent`。

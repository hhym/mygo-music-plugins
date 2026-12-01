# 我听评书网 · MyGo Music 插件

给 [MyGo Music](https://github.com/egoist/mygo-music)（葫芦音乐 / 千千静听同源内核）写的评书插件，数据来自 [www.qmtsw.com](https://www.qmtsw.com)（我听评书网）。

- 插件 ID：`qmtsw`
- 版本：`0.2.0`
- 播放方式：`stream`

无需账号，打开即用。

## 功能

- 首页最新推荐
- 分类：`/book/<N>.html`
- 搜索
- 专辑：`/show/<id>.html`，含书名、封面、播讲与全部章节
- 章节播放：`/play/<id>-...html`，音频地址从 `FonHen_JieMa` 解码或明文 `var now` 读取
- 喜欢、最近播放

## 站点路径

```
首页      GET  /
分类      GET  /book/<N>.html
专辑      GET  /show/<id>.html
章节      GET  /play/<id>-<...>.html
音频      播放页 var now = FonHen_JieMa("...") 解码，
          或 var now = "https://...m4a"
```

## 播放

0.2.0 默认**直接播放**播放页 `var now` 给出的 `audio.xmcdn.com` m4a 直链，不再强制本机装 ffmpeg：

```text
https://www.qmtsw.com/play/5003-0-0.html
  var now = "http://audio.xmcdn.com/group11/M04/5B/C4/wKgDa1XkbuiRpU4HAJS7_MGC080254.m4a"
```

插件会把 `http://` 换成 `https://`，实测同路径 `Range: bytes=0-2047` 返回 `206 Partial Content`、`audio/mp4`，文件是 AAC-LC，应用可直接解。部分老章节可能是 HE-AAC；真遇到无声/只有杂音，再把设置里的「转码播放」填 `1`，插件会用本机 ffmpeg 转成 AAC-LC。`ffmpeg` 支持 PATH、常见安装目录和 `/snap/bin/ffmpeg`，设置里也可填绝对路径。

2026-12-01 本机实测：`/show/5003.html` 解析出《黄金瞳（郭益达）》884 集，第一集播放页取到上面这条直链，音频大小 9,747,452 字节。云主机出口访问 `www.qmtsw.com` 仍可能回 `520`，属于站点/CDN 的区域限制；本机网络正常时不受影响。

## 权限

`www.qmtsw.com`、`qmtsw.com`、`*.xmcdn.com`、`img.21lizhi.com`；插件仍声明 `ffmpeg` 进程权限，但只在设置里把「转码播放」填 `1` 时才使用。

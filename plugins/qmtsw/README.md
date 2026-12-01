# 我听评书网 · MyGo Music 插件

给 [MyGo Music](https://github.com/egoist/mygo-music)（葫芦音乐 / 千千静听同源内核）写的评书插件，数据来自 [www.qmtsw.com](https://www.qmtsw.com)（我听评书网）。

- 插件 ID：`qmtsw`
- 版本：`0.2.1`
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

0.2.1 **默认用本机 ffmpeg 转码**：qmtsw 的 m4a 实测是 **HE-AAC（SBR）**，MyGo 的 `go-aac` 解码器不支持，会报：

```text
go-aac/pcm: unsupported stream: SBR (HE-AAC): explicit object type 5 over 2
```

0.2.0 默认直连时，应用拿到 HE-AAC 后解码初始化失败，缓存目录只留下 0 字节 `.part`，表现就是“缓存之后不能播放”。补 `size` 也救不了 HE-AAC，必须转成 AAC-LC。

0.2.1 的处理：

- 默认 `ffmpeg -c:a aac -b:a 64k -movflags +faststart` 转成 AAC-LC，再交给应用播放
- 转码文件写到插件数据目录的 `qmtsw-<slot>.m4a`，8 个槽位轮换
- 设置 `transcode` 填 `0` 才走直连；直连会补 `size`（HEAD 的 `Content-Length`，失败时用 `Range: bytes=0-0` 的 `Content-Range`），仅适合 AAC-LC 章节
- `ffmpeg` 支持 PATH、常见安装目录和 `/snap/bin/ffmpeg`，设置里也可填绝对路径

实测样本：

```text
https://www.qmtsw.com/play/5003-0-0.html
  http://audio.xmcdn.com/group11/M04/5B/C4/wKgDa1XkbuiRpU4HAJS7_MGC080254.m4a
  → https, 9,747,452 字节, codec_name=aac, profile=HE-AAC
  → ffmpeg 转 AAC-LC 后，MyGo openStream 读取正常（44100Hz）
```

2026-12-01 本机（Windows，ffmpeg 9.0.2）实测：`/show/5003.html` 解析出《黄金瞳（郭益达）》884 集。云主机出口访问 `www.qmtsw.com` 仍可能回 `520`，属于站点/CDN 的区域限制；本机网络正常时不受影响。

## 权限

`www.qmtsw.com`、`qmtsw.com`、`*.xmcdn.com`、`img.21lizhi.com`；插件声明 `ffmpeg` 进程权限，0.2.1 默认就会使用。

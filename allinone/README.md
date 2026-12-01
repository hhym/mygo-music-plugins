# MyGo 聚合音源 · 一个插件装完所有源

把 [mygo-music-plugins](https://github.com/hhym/mygo-music-plugins) 里的 67 个单站插件合成一个插件，结构照 `mygo-music-hulumusic-plugin`：一份 `plugin.json`、一个 `index.js`、没有构建。

- 插件 id：`allinone-music`
- 版本：1.0.15（`minAppVersion` 0.1.20）
- 播放方式：`stream`

## 怎么用

侧栏四项就是四个分类，点进去是该分类下的源；进某个源就是它原来的首页，曲目、歌单、专辑、搜索全按源自己的逻辑走。

track / 页面的 id 统一编成 `<源 id>:<源内 id>`，聚合层拆前缀分发；每个源的 `host.storage`、`host.setting` 都加了前缀，收藏与历史互不串味。

## 源清单（67 个）

### 音乐（32 个）

- **世纪音乐** `4c44-music` — 世纪音乐（www.4c44.com）的歌曲、榜单、歌单与动态歌词。
- **5nd音乐** `5nd-music` — 5nd音乐网的歌曲、榜单、歌手与专辑，带动态歌词。
- **凤梨音乐** `flmp3-music` — 凤梨音乐网（flmp3.pro）的歌曲、音乐合集与在线试听，带歌词。
- **优折美音乐** `uzz-music` — 优折美在线音乐播放器（m.uzz.me）的音源，网易云曲库的搜索、歌单与试听。
- **汽车音乐网** `carsmp3-music` — 汽车音乐网（www.carsmp3.com）的无损车载专辑目录，附网易云匹配试听。
- **闪闪音乐** `33ve` — 
- **5sing** `5sing` — 
- **动感酷音乐** `dgcol` — 
- **GD音乐台** `gdstudio` — 
- **好听轻音乐** `htqyy` — 
- **米乐迪音乐** `imelody` — 
- **米粒音乐** `milimusic` — 
- **无名音乐** `mvmp3` — 
- **小蜜蜂音乐** `xmfwav` — 
- **VY音乐** `yyvy` — 
- **听听网** `tingting` — 
- **九天音乐** `nine-sky` — 
- **布谷音乐** `buguyy-music` — 布谷音乐的热歌、新歌与搜索，320kbps mp3 直接播放，带 LRC 歌词。
- **一起听歌吧** `jusic-room` — 只读跟随 Jusic 听歌房（happy.alang.run）：房间正在播放和待播队列同步到这，能直接播；搜索可浏览房间里的曲目。
- **糖豆音乐** `tangdou` — 
- **广场舞地盘** `gcwdp` — 广场舞地盘的舞曲库、最新舞曲、交谊舞曲与轻音乐，站内试听地址现取现播。
- **IN音乐网** `inmp3` — IN音乐网（inmp3.com）的热门歌曲、分类榜单、搜索与在线试听。
- **放屁网** `fangpiw` — 放屁网（fangpiw.com）的热门珍藏、搜索与 MP3 试听片段。
- **7082音乐网** `music7082` — 7082音乐网（www.7082.cn）的原创音乐、分类、排行榜、搜索与 MP3 在线播放。
- **无忧音乐网** `ting05` — 无忧音乐网（ting05.com）的音乐首页、分类、搜索、歌曲详情与 m4a 在线播放。
- **番茄音乐** `fanqie-music` — 
- **大米饭** `damifan-music` — 大米饭的推荐、随机、标签、歌单与搜索，曲库上万首，320kbps mp3 直接播放。
- **24bit无损音乐** `24bit` — 
- **MvBox点歌台** `mvbox-plugin` — MvBox点歌台（space.mvbox.cn）的可播放曲库：1654 首原创/伴奏，按 73 位歌手分组，支持搜索与 CDN 直链播放。
- **轻轻音乐网** `bqqq-music` — 轻轻音乐网（www.bqqq.cc）的 MP3 在线试听：网易云热搜歌曲、五个歌曲榜单、首页新歌速递、歌词与直接播放。
- **115网盘** `pan115` — 把 115 网盘当曲库：文件夹是专辑，音频文件是曲目；网页扫码登录，目录浏览，115 直链播放。
- **玫瑰听书网** `nvcmg` — 

### DJ音乐（5 个）

- **DJ024电音** `dj024-music` — 沈阳DJ024电音传媒（www.dj024.com）的DJ舞曲、串烧与现场，带独家试听。
- **36DJ舞曲** `36dj-music` — 36DJ舞曲网（www.36dj.com）的DJ舞曲、串烧与车载大碟，含中文、英文、慢摇分类与人气榜。
- **清风DJ音乐网** `vvdj-music` — 清风DJ音乐网（www.vvdj.com）的DJ舞曲、串烧、慢歌连版、华语/外语Remix，带歌单、榜单和制作人主页，m4a 可拖动播放。
- **水晶DJ网** `40dj-music` — 水晶DJ网（www.40dj.com）的抖音DJ、中文/Electro/House 舞曲与 DJ 歌单，带最新上传、分类、搜索和在线播放。
- **嗨瑶音乐 92KK** `kk92` — 

### 听书（28 个）

- **猫耳FM** `missevan-music` — 猫耳FM（missevan.com）的广播剧、音乐音单与声音搜索，音单里的曲目可试听；可选按节目名到蜻蜓FM 找同名音频。
- **听书网** `tingshuwang-music` — 听书网（www.tingshuwang.cc）的有声小说：玄幻武侠、都市言情、恐怖悬疑等分类，按书籍收听全本章节。
- **恋听网** `ting55` — 
- **275听书** `i275` — 
- **听FM电台** `tingfm` — 
- **悦听吧** `yuetingba` — 
- **85听书网** `85ting` — 
- **环球听书** `hqkomics` — 
- **更快听书** `gkbasic` — 
- **爱上听书** `kmbas` — 
- **59听书** `ting59` — 
- **三九听书** `sanjiuwang` — 
- **瓜播听书** `guabo` — 
- **伊薇听书** `eweizhi` — 
- **一一听书** `eyihu` — 
- **我爱听书** `ipangxie` — 
- **幻听听书** `q062` — 
- **听友听书** `tingyou` — 
- **石头听书** `shitou` — 
- **易听书网** `yitingshu` — 易听书网（yitingshu.com）的有声小说、分类、搜索、专辑与章节播放。
- **99听书网** `ting99` — 99听书网（ting99.com）的有声小说、分类、搜索、专辑与章节播放；已修正分类编号与专辑章节标题。
- **天方听书** `tingbook` — 
- **听世界** `tingworld` — 
- **小梨听书** `xiaoli-tingshu` — 
- **听书吧** `tsba` — 
- **好看听书网** `tongdianhua` — 
- **囧贼听书** `jiongzei` — 
- **懒人听书** `lrts` — 

### 评书（2 个）

- **单田芳评书网** `pingshu5` — 
- **我听评书网** `qmtsw` — 我听评书网（qmtsw.com）的评书分类、搜索、专辑章节与在线播放。

## 已知取舍

- 首页只取 4 个代表源各一段，其余源都在分类页里，不再逐个拉首页，免得一进来就发几十个请求。
- 搜索按并发池同时打多个源（限并发，单源超时即放弃），结果是各源命中的合并，`album.name` 里标了来源。
- 只有部分源带专辑 / 歌手 / 歌单接口，对应页面按源能力显示，缺的源点了会提示没有。
- 需要 ffmpeg 转码的那几个源（HE-AAC、Layer II、HLS）依赖 `permissions.process`，聚合后统一在插件设置里配置。

## 重新生成

```bash
node tools/build-allinone.mjs
```

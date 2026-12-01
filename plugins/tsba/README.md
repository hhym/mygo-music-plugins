# 听书吧 · MyGo Music 插件

听书吧（<https://www.xaliheng.com/>）的有声小说 / 评书插件，版本 `1.0.0`，插件 ID `tsba`。

## 功能

- 首页：收听热门等专辑卡片，最多 40 张
- 分类：言情、武侠、悬疑、历史、军事、评书、相声小品、百家讲坛、商业财经、健康养生，支持翻页
- 专辑详情：完整章节列表（`ul.ul-36`），支持上千集的长篇
- 搜索：站内 `search.php` 直接搜索，专辑 / 单曲两种结果
- 播放：读取播放页 `var now` 的喜马拉雅 m4a 直链，`Range` 可回 206
- 喜欢、播放历史

## 规则

- 首页 / 分类卡片：`/haiya/<id>.html`，标题取 `title` 或卡片里的 `f-bold`
- 详情：`/haiya/<id>.html`，封面在 `div.img-100`，章节容器 `ul.ul-36`
- 播放：`/play/<pid>-0-<i>.html`，音频在 `var now="…"`
- 分类：`/i/<tid>.html`，分页 `/i/<tid>-<n>.html`
- 搜索：`/search.php?searchword=<关键词>&page=<n>`

插件按 MyGo Music 的 `plugin.json` + `index.js` 规则编写，`playback` 为 `stream`，所有页面请求都带站点 Referer。

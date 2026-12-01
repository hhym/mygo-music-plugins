# 爱上听书 插件

站点：https://kmbas.com

有声小说站，书 = 专辑、集 = 曲目，音频直链在喜马拉雅 CDN（`aod.cos.tx.xmcdn.com` 的 m4a，`Range` 回 206）。

- 首页 / 分类：专辑卡片 `<a href="/mp3/<id>.html" title="书名">`，封面来自 `<mip-img src|data-original>`；分类页 `/<分类前缀>/<tid>.html`，分页 `-<n>.html`
- 详情 `/mp3/<id>.html`：`<h3 class="title">` 为书名，`stui-content__thumb` 的 `<mip-img>` 为封面；章节只取 `ul.stui-content__playlist`，排除页面顶部「立即播放」按钮和空标题项
- 播放页 `/play/<pid>-0-<i>.html`：页面里的 `var now="…"` 就是当前集地址；没有 `var now` 时再从 `mip-iframe` 的 `url=` 参数取 m4a
- 章节排序：插件设置「章节排序」可选升序 / 降序；专辑章节列表和「播放」按钮都会按这个顺序。排序优先读章节名里的第 N 章 / 回 / 集，读不到再按页面顺序兜底
- 搜索：站内 `search.php` 弹「系统安全验证」图形验证码，插件不去猜验证码，改为扫首页和分类页前几页建本地专辑索引（缓存 30 分钟）再匹配

界面：首页与分类页输出 `albums` 专辑卡片；进入专辑后展示完整章节列表。

与 环球听书 / 更快听书 / 瓜播听书 / 爱上听书 等站同一套模板，只换域名与详情路径前缀。

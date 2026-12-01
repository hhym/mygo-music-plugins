# 懒人听书（lrts）

`https://www.lanrentingshu.com/` 的 MyGo Music 插件。站点前端是 Nuxt/Vue 单页应用，插件直接走同域 `/api/`，不解析 HTML。

## 功能

- 首页「为你推荐」：`/api/home/webHomePage`
- 分类：有声小说、相声评书、曲艺戏曲、儿童、文学、成功、人文、生活、财经、健康、历史
- 排行榜：热播榜、新书榜、热搜榜、好评榜、收藏榜、完结榜、免费榜、会员榜
- 书籍详情与章节目录：`/api/book/detail` + `/api/book/resource`
- 播放：`/api/gateway/getListenPath` 返回 m4a 直链，支持 Range 续播
- 搜索：站点搜索接口（需要登录）
- 左侧「收听记录」「我的收藏」：登录后展示最近收听与收藏的书籍
- 微信扫码登录：原生微信开放平台二维码，不依赖站点自己的登录弹窗

## 登录说明

点「账号 → 登录」后会显示微信二维码：

1. 插件请求 `thirdPartyOAuthAuthorizeUrl` 拿微信 `authorizeUrl`；
2. 打开授权页，从 HTML 里取 `uuid`，把 `https://open.weixin.qq.com/connect/confirm?uuid=...` 作为二维码；
3. 轮询 `long.open.weixin.qq.com/connect/l/qrconnect`，扫完并在手机上确认后拿 `wx_code`；
4. 把 code 交给 `/api/user/thirdPartyOAuthLogin`，读取响应的 `Set-Cookie` 并保存。

如果扫码失败，也可以在插件设置里粘贴浏览器中 `lanrentingshu.com` 的 Cookie。

## 已知限制

- 播放、搜索、收听记录、收藏都需要登录；未登录时插件会提示扫码。
- 书籍章节每页最多 50 条，插件会自动翻页取全目录。
- 节目/专辑（非书籍）暂未作为独立条目接入，搜索与分类以书籍为主。
- 音频直链由站点/CDN 下发，若某集下架或变为付费内容，播放会提示「没有可播放的地址」。

## 接口速查

| 用途 | 接口 |
| --- | --- |
| 首页 | `GET /api/home/webHomePage?deviceId=` |
| 分类 id 列表 | `GET /api/category/getResourceList?entityType=1&entityId=<id>&pageNum=1&dsize=20&labelIds=10001&showFilters=0` |
| 榜单分组 | `GET /api/ranking/groupList?groupId=0&groupType=1` |
| 榜单内容 | `GET /api/ranking/resList?rankId=<id>&rangeType=0&pageSize=100` |
| 分类书籍 | `GET /api/category/getResourceList?entityType=0&entityId=0&pageNum=0&dsize=20&labelIds=&showFilters=0&bookIds=<JSON>` |
| 书籍详情 | `GET /api/book/detail?id=<bookId>&type=1` |
| 章节 | `GET /api/book/resource?bookId=<bookId>&pageNum=<n>&pageSize=50&sortType=0&isUp=0` |
| 播放 | `GET /api/gateway/getListenPath?entityType=1&entityId=<bookId>&trackId=<tmeId>&section=<n>&resId=<sectionId>&opType=0&quality=1` |
| 搜索 | `GET /api/search/searchBookAlbum?keyword=&searchId=&sort=1&pageNum=&pageSize=` |
| 用户 | `GET /api/user/getUserInfo` |
| 收藏列表 | `POST /api/collection/getCollectionBooks` |
| 收听记录 | `GET /api/collection/getRecentListenBooks?srcType=101` |
| 微信授权地址 | `POST /api/user/thirdPartyOAuthAuthorizeUrl` |
| 微信登录 | `POST /api/user/thirdPartyOAuthLogin` |

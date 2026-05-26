# Douyin Collection Reference

| 项目 | 内容 |
|------|------|
| 文档版本 | v1.1.0 |
| 最近更新时间 | 2026-05-19T22:43:09+08:00 |

Use this reference for Douyin account homepage URLs.

## Priority

1. Ask the user to scan the login QR code when Douyin blocks the works list.
2. Reuse the browser session after manual login.
3. If the React page shows blank content or service error, do not treat that as a final backend failure.
4. Use page-context `fetch` for the works list when the browser session already contains platform cookies/signature parameters.
5. Open detail pages or use page-context comment APIs for comments when possible.

## Known Pitfalls

1. Douyin PC often requires login before showing works.
2. `Escape` may close only the top identity prompt while leaving the underlying login QR prompt active.
3. The page can report `服务异常` while `aweme/v1/web/aweme/post/` still returns complete data in the browser context.
4. `play_count` can be `0` under restricted states. Do not report it as a reliable v1 metric.
5. Mobile `m.douyin.com` can use different user ID formats and is not the default v1 route.
6. Minified React errors can hide visible content while APIs still work.

## Access Gate Handling

Before collecting account data, detect whether the current page is a correct account homepage or an access gate.

1. If the page contains QR login UI, save a viewport screenshot and emit `ACTION_REQUIRED` with `action: "SCAN_QR"`.
2. If the page requires CAPTCHA, identity verification, or permission verification but has no QR code, save a screenshot and emit `ACCESS_BLOCKED`.
3. If the page shows service errors, blocked access, or an unknown non-account page, save a screenshot and emit `ACCESS_BLOCKED`.
4. Do not attempt automatic login, CAPTCHA solving, signature generation, or automation fingerprint hiding.

## Required Account Fields

| Output field | Douyin source hint |
|--------------|--------------------|
| `displayName` | profile header nickname |
| `platformUserId` | 抖音号 |
| `followerCount` | 粉丝 |
| `likedCount` | 获赞 |
| `followingCount` | 关注 |
| `bio` | profile signature |

## Required Content Fields

| Output field | Douyin source hint |
|--------------|--------------------|
| `title` | `desc` or `item_title` |
| `contentId` | `aweme_id` |
| `publishTime` | `create_time` converted to ISO |
| `likeCount` | `statistics.digg_count` |
| `commentCount` | `statistics.comment_count` |
| `collectCount` | `statistics.collect_count` |
| `shareCount` | `statistics.share_count` |
| `topComments` | comment list, sorted by comment like count |

`publishTime`, `likeCount`, `commentCount`, `collectCount`, and `shareCount` are required for every collected video. If a field is unavailable, write a field-level reason such as `需要登录`, `接口受限`, `页面未渲染`, or `字段被平台脱敏`.

Top 5 comments are best effort. If comment like counts are unavailable but comments are visible, keep page order and state that the rank is page order.

## Page-Context API Boundary

The collector may call page APIs only from the already-open browser context, for example the works-list endpoint used by the Douyin page. Do not print, persist, or expose the cookies, msToken, verifyFp, or request signature fields that make the request possible.

If an API returns data but omits a field, mark the field missing or restricted. Do not infer play count from other metrics.

## Missing Data Rules

If comments or metrics are not visible, record one of:

1. `需要登录`
2. `接口受限`
3. `页面未渲染`
4. `评论关闭`
5. `字段被平台脱敏`

Never convert missing data to `0`.

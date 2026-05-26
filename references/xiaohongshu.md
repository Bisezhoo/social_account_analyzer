# Xiaohongshu Collection Reference

| 项目 | 内容 |
|------|------|
| 文档版本 | v1.1.0 |
| 最近更新时间 | 2026-05-19T22:43:09+08:00 |

Use this reference for Xiaohongshu account homepage URLs.

## Priority

1. Account homepage state and visible DOM.
2. `window.__INITIAL_STATE__` when available.
3. Note detail page state for publish time, interaction metrics, and comments.
4. DOM/accessibility text as fallback.
5. Note ID first-eight-character hex timestamp as low-confidence fallback only.

## Known Pitfalls

1. Login overlays can block the note list on first open. Ask the user to scan manually, then continue.
2. Screenshots may be readable to a human but unavailable to the model. Use page text, DOM, and page state.
3. Playwright snapshot refs such as `ref=e170` are dynamic and must not be reused after refresh.
4. Homepage note cards often omit publish time. Open note detail pages to confirm time.
5. Note list is lazy-loaded. Scroll until 10 unique notes are collected or the list stops growing.
6. Cover image and title may share the same href. De-duplicate by note ID or URL.
7. Some detail URLs may show 404 or temporary unavailable pages. Prefer already embedded state data when that happens.

## Access Gate Handling

Before collecting account data, detect whether the current page is a correct account homepage or an access gate.

1. If the page contains QR login UI, save a viewport screenshot and emit `ACTION_REQUIRED` with `action: "SCAN_QR"`.
2. If the page requires CAPTCHA, identity verification, or permission verification but has no QR code, save a screenshot and emit `ACCESS_BLOCKED`.
3. If the page shows a login overlay, blocked access, 404, or an unknown non-account page, save a screenshot and emit `ACCESS_BLOCKED` unless reliable embedded account state is still available.
4. Do not attempt automatic login, CAPTCHA solving, signature generation, or automation fingerprint hiding.

## Required Account Fields

| Output field | Xiaohongshu source hint |
|--------------|-------------------------|
| `displayName` | profile header nickname |
| `platformUserId` | 小红书号 |
| `followerCount` | 粉丝 |
| `likedCount` | 获赞与收藏 or 获赞 |
| `followingCount` | 关注 |
| `bio` | profile description/signature |

## Required Content Fields

| Output field | Xiaohongshu source hint |
|--------------|-------------------------|
| `title` | note title or first text line |
| `contentId` | `noteId` from URL or state |
| `publishTime` | detail page `time` or `lastUpdateTime`; low-confidence hex fallback only when missing |
| `likeCount` | interaction like count |
| `commentCount` | interaction comment count |
| `collectCount` | interaction collect count |
| `shareCount` | interaction share count |
| `topComments` | visible/detail comment data when available |

`publishTime`, `likeCount`, `commentCount`, `collectCount`, and `shareCount` are required for every collected note. If a field is unavailable, write a field-level reason such as `需要登录`, `接口受限`, `页面未渲染`, `字段被平台脱敏`, or `详情页不可访问`.

Top 5 comments are best effort. If comment like counts are unavailable but comments are visible, keep page order and state that the rank is page order.

## Missing Data Rules

If comments or metrics are not visible, record one of:

1. `需要登录`
2. `页面未渲染`
3. `接口受限`
4. `评论关闭`
5. `详情页不可访问`

Never convert missing data to `0`.

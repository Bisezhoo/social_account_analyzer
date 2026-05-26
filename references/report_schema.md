# Report Schema Reference

| 项目 | 内容 |
|------|------|
| 文档版本 | v1.1.0 |
| 最近更新时间 | 2026-05-19T22:43:09+08:00 |

The report is the primary artifact. Output Markdown first; keep JSON only as intermediate structured data.

## Account Fields

| Field | Required | Meaning |
|-------|----------|---------|
| `displayName` | yes | 昵称/账号名 |
| `platformUserId` | yes | 抖音号/小红书号 |
| `followerCount` | yes | 粉丝数 |
| `likedCount` | yes | 获赞，小红书可按平台原文说明为获赞与收藏 |
| `followingCount` | yes | 关注数 |
| `bio` | yes | 个性签名/简介 |

## Content Fields

Collect up to the latest 10 public notes/videos.

| Field | Required | Meaning |
|-------|----------|---------|
| `title` | yes | 标题，无标题时用正文摘要或作品描述 |
| `contentId` | yes | 小红书 `noteId` 或抖音 `awemeId` |
| `publishTime` | yes | 发布时间，缺失时说明原因 |
| `likeCount` | yes | 点赞数 |
| `commentCount` | yes | 评论数 |
| `collectCount` | yes | 收藏数 |
| `shareCount` | yes | 分享数 |
| `topComments` | best effort | 点赞数前 5 的评论 |

`publishTime`, `likeCount`, `commentCount`, `collectCount`, and `shareCount` are required per content item. Missing required fields must be displayed with a field-level reason for the specific note/video, for example `不可见（接口受限）`.

Top 5 comments are best effort. If unavailable, state the reason under the corresponding content item without blocking the report.

## Comment Fields

| Field | Required | Meaning |
|-------|----------|---------|
| `rank` | yes | 排名 |
| `text` | yes | 评论内容 |
| `likeCount` | best effort | 评论点赞数 |
| `author` | best effort | 评论用户 |
| `time` | best effort | 评论时间 |
| `status` | yes | `collected`, `需要登录`, `接口受限`, `页面未渲染`, `评论关闭`, `missing` |

## Markdown Structure

```markdown
# 账号数据分析报告

## 1. 采集说明

## 2. 账号基础数据

## 3. 最新 10 条内容明细

## 4. 单条内容评论 Top 5

## 5. 数据质量说明
```

## Data Quality Rules

1. Missing values are written as `不可见` or explained in the data quality section.
2. Platform-limited values are never silently converted to `0`.
3. Each report must state login state: `匿名`, `用户扫码登录`, or `复用登录态`.
4. Each report must mention if fewer than 10 contents were available.
5. Any page-context API result must be described as business data only; authentication material must not appear in the report.
6. Screenshots are access-state artifacts only and must not be treated as the source of account metrics.

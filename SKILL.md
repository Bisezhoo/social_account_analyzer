---
name: social_account_analyzer
description: Use when analyzing a user-provided Xiaohongshu or Douyin public account page with Playwright, including optional manual QR-code login, preserving the browser page after collection, collecting account profile fields, latest 10 notes/videos, top 5 liked comments per content item, and producing a Markdown report.
metadata: {"openclaw":{"requires":{"bins":["node"]}}}
---

# Social Account Analyzer

| 项目 | 内容 |
|------|------|
| 文档版本 | v1.1.0 |
| 最近更新时间 | 2026-05-19T22:43:09+08:00 |

Use this skill when the user provides a Xiaohongshu or Douyin account homepage URL and wants an account data analysis report.

The primary output is a Markdown report. Do not treat screenshots as the data source of truth.

## Scope

Analyze only public account homepages and public content detail pages.

Collect:

1. Account profile data: nickname/account name, Douyin ID or Xiaohongshu ID, follower count, liked count, following count, bio.
2. Latest 10 public notes/videos: title, ID, publish time, like count, comment count, collect count, share count.
3. Top 5 comments by like count for each collected note/video when visible or available through the page session.

## Safety Boundary

Do not:

1. Auto-login.
2. Bypass CAPTCHA, risk control, or identity verification.
3. Enter creator/admin/shop/ad/private-message backends.
4. Print or save cookies, tokens, sessions, msToken, verifyFp, or signed headers.
5. Mark unavailable metrics as `0`; record the missing reason instead.
6. Hide, spoof, or tamper with browser automation fingerprints.

Rate pacing is for low-frequency, stable collection only. It is not an anti-detection or risk-control bypass mechanism.

## Required References

Before running a platform-specific analysis, read:

1. `{baseDir}/references/report_schema.md`
2. `{baseDir}/references/xiaohongshu.md` for Xiaohongshu URLs
3. `{baseDir}/references/douyin.md` for Douyin URLs

## Workflow

1. Confirm the user provided a Xiaohongshu or Douyin account homepage URL.
2. Start the Playwright collector:

```bash
node {baseDir}/scripts/analyze_profile.mjs --url "<account-url>" --keep-open
```

3. If the browser shows a login or QR-code prompt, ask the user to scan manually in the opened page.
4. After the user completes login, continue collection.
5. Let the script output the Markdown report path.
6. Keep the browser page open after collection so the login session can be reused.
7. Summarize the generated Markdown file path and any collection warnings for the user.

If the user refuses login, continue anonymously where possible and mark missing fields in the report.

## OpenClaw / WeChat Workflow

When this skill is invoked through WeChat via OpenClaw, use JSONL event mode:

```bash
node {baseDir}/scripts/analyze_profile.mjs --url "<account-url>" --keep-open --event-mode jsonl
```

OpenClaw is responsible for:

1. Keeping the collector process alive.
2. Reading one JSON object per stdout line.
3. Sending `screenshotPath` images to the WeChat user.
4. Mapping user replies such as `已登录` or `继续` to `continue\n` on the collector stdin.
5. Returning `reportPath` content to the WeChat user when `REPORT_READY` is emitted.

The collector can emit:

1. `ACTION_REQUIRED` with `action: "SCAN_QR"` when the page contains a QR login or permission-verification prompt.
2. `ACCESS_BLOCKED` when the page is a verification, blocked, or error page without a QR code that the user can handle.
3. `REPORT_READY` when the Markdown report is generated.
4. `COLLECTION_FAILED` for non-recoverable collection failures.

Screenshots are artifacts for manual login/error handling only. They are not data sources for account metrics.

## Data Rules

Use page state, detail pages, DOM/accessibility text, and page-context APIs in that order. Record field source and confidence whenever the data is not directly visible.

For duplicate links, de-duplicate by content ID first, then URL. Do not rely on Playwright snapshot `ref` values because they are dynamic.

For comments, collect top 5 by like count. If the platform does not expose comment like counts, keep the platform order and state that the rank is page order rather than like order.

For each collected note/video, `publishTime`, `likeCount`, `commentCount`, `collectCount`, and `shareCount` are required data. If any required field cannot be collected, record a field-level missing reason for that specific content item. Top 5 comments are best effort and must include a reason when unavailable.

## Completion Checklist

Before answering the user:

1. Confirm the Markdown report exists.
2. Confirm the report includes the account profile fields.
3. Confirm the report includes latest content rows or explains why there are fewer than 10.
4. Confirm missing comments or metrics have explicit reasons.
5. Confirm the browser page was not intentionally closed.

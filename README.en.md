# social_account_analyzer

| Item | Value |
|------|-------|
| Document version | v1.0.0 |
| Last updated | 2026-05-26T00:00:00+08:00 |

`social_account_analyzer` is an OpenClaw/Codex skill for collecting public Xiaohongshu and Douyin account homepage data. It opens the account page with Playwright, collects account profile fields, recent public content, visible comments, and writes a Markdown analysis report.

## Scope

Supported:

1. Public Xiaohongshu account homepages.
2. Public Douyin account homepages.
3. Account profile data: display name, platform account ID, follower count, liked count, following count, and bio.
4. Latest 10 public notes/videos: title, content ID, publish time, like count, comment count, collect count, and share count.
5. Visible Top 5 comments per content item: sorted by comment like count when available; otherwise page order is used with an explicit note.
6. Markdown report output.
7. Login, QR-code, verification, and access-blocked screenshots with structured JSONL events.

Not supported:

1. Automatic login.
2. CAPTCHA solving, risk-control bypass, or permission-verification bypass.
3. Creator/admin/shop/ad/private-message backends or any non-public management page.
4. Printing or saving cookies, tokens, `msToken`, `verifyFp`, request signatures, or other sensitive session material.
5. Silently converting missing or restricted metrics to `0`.

The pacing controls are for low-frequency stable collection only. They are not a detection or risk-control bypass mechanism.

## Repository Layout

```text
.
├── SKILL.md
├── README.md
├── README.en.md
├── references/
│   ├── douyin.md
│   ├── report_schema.md
│   └── xiaohongshu.md
├── scripts/
│   └── analyze_profile.mjs
└── tests/
    └── analyze_profile.test.mjs
```

## Required References

Before running a platform-specific collection, read:

1. `references/report_schema.md`
2. Xiaohongshu collection: `references/xiaohongshu.md`
3. Douyin collection: `references/douyin.md`

These files define field sources, missing-data handling, report structure, and platform-specific pitfalls.

## Basic Usage

```bash
node scripts/analyze_profile.mjs --url "<Xiaohongshu or Douyin account homepage URL>" --keep-open
```

Default behavior:

1. Starts a visible Chromium browser.
2. Uses a persistent browser profile so manual login state can be reused.
3. Keeps the browser page open after collection.
4. Writes the Markdown report under `outputs/social-account-analysis/`.

To close the browser after collection:

```bash
node scripts/analyze_profile.mjs --url "<account homepage URL>" --close-when-done
```

## OpenClaw / WeChat Usage

For OpenClaw callers, enable JSONL event mode:

```bash
node scripts/analyze_profile.mjs --url "<account homepage URL>" --keep-open --event-mode jsonl
```

In JSONL mode:

1. stdout emits one JSON object per line for streaming parsers.
2. Ordinary logs are written to stderr to keep stdout protocol-safe.
3. When a QR login page appears, the script emits an `ACTION_REQUIRED` event with `screenshotPath`.
4. OpenClaw should send that screenshot to the WeChat user.
5. After the user finishes scanning, OpenClaw should write one resume line to the script stdin.
6. When the report is ready, the script emits a `REPORT_READY` event with `reportPath`.

Main events:

| Event | Meaning |
|-------|---------|
| `ACTION_REQUIRED` | Manual QR scan or user confirmation is required |
| `ACCESS_BLOCKED` | The page is blocked by verification, permission, or access limits |
| `REPORT_READY` | The Markdown report has been generated |
| `COLLECTION_FAILED` | Collection failed with a non-recoverable error |

## Common Options

| Option | Default | Description |
|--------|---------|-------------|
| `--url` | none | Required Xiaohongshu or Douyin account homepage URL |
| `--limit` | `10` | Maximum content items to collect, capped at 10 |
| `--output-dir` | `outputs/social-account-analysis` | Report output directory |
| `--profile-dir` | platform default profile directory | Persistent Playwright browser profile |
| `--event-mode` | `text` | Event output mode: `text` or `jsonl` |
| `--gate-screenshot-dir` | `<output-dir>/gates` | Screenshot directory for login, verification, and blocked pages |
| `--gate-max-retries` | `2` | Maximum account-page rechecks after manual QR login |
| `--gate-timeout-ms` | `600000` | Timeout while waiting for manual login confirmation |
| `--pace-min-ms` | `1200` | Minimum wait before page-level operations; must be at least 1000 |
| `--pace-max-ms` | `3500` | Maximum wait before page-level operations |
| `--disable-pace` | disabled | Local testing only; disables pacing |
| `--no-wait-login` | disabled | Does not wait for manual login on QR pages |
| `--close-when-done` | disabled | Closes the browser after collection |
| `--keep-open` | enabled | Keeps the browser open after collection |

## Report Rules

The Markdown report is the primary artifact. JSON is only an intermediate structure.

Report structure:

```markdown
# 账号数据分析报告

## 1. 采集说明
## 2. 账号基础数据
## 3. 最新 10 条内容明细
## 4. 单条内容评论 Top 5
## 5. 数据质量说明
```

For every content item, `publishTime`, `likeCount`, `commentCount`, `collectCount`, and `shareCount` are required fields. If a field cannot be collected, the report must show a field-level reason, for example:

```text
不可见（接口受限）
不可见（详情页不可访问）
不可见（字段被平台脱敏）
```

Top 5 comments are best effort. Missing comments should be explained under the corresponding content item and must not block report generation.

## Tests and Checks

```bash
node --test tests/analyze_profile.test.mjs
node --check scripts/analyze_profile.mjs
```

The tests cover:

1. CLI argument parsing.
2. Pacing option validation.
3. Login, verification, and access-blocked page detection.
4. Sensitive-field filtering in JSONL events.
5. Field-level missing reasons in Markdown output.

## Safety Boundary

When developing or using this skill:

1. Collect only public account homepages and public content detail pages.
2. Let the user complete login manually in the browser or from the QR-code screenshot.
3. Do not automate CAPTCHA, identity verification, or permission verification.
4. Do not read, print, save, or return sensitive session material.
5. Do not treat screenshots as the data source for account metrics.
6. Do not fill restricted fields with `0`; always explain the missing reason.


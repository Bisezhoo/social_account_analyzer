# social_account_analyzer

| 项目 | 内容 |
|------|------|
| 文档版本 | v1.0.0 |
| 最近更新时间 | 2026-05-26T00:00:00+08:00 |

`social_account_analyzer` 是一个用于采集小红书和抖音公开账号主页数据的 OpenClaw/Codex skill。它通过 Playwright 打开账号主页，采集账号基础信息、最新公开内容、可见评论，并输出 Markdown 分析报告。

## 能力范围

当前支持：

1. 小红书公开账号主页。
2. 抖音公开账号主页。
3. 账号基础数据：昵称/账号名、平台账号 ID、粉丝数、获赞数、关注数、简介。
4. 最新 10 条公开笔记/视频：标题、内容 ID、发布时间、点赞数、评论数、收藏数、分享数。
5. 每条内容可见评论 Top 5：优先按评论点赞数排序；不可得时按页面顺序并说明原因。
6. Markdown 报告输出。
7. 登录、二维码、权限验证、访问受限等页面状态截图与 JSONL 事件输出。

不支持：

1. 自动登录。
2. 破解验证码、绕过风控、绕过权限验证。
3. 进入创作者后台、店铺后台、广告后台、私信或任何非公开管理页面。
4. 输出或保存 cookies、tokens、`msToken`、`verifyFp`、签名参数等敏感会话材料。
5. 把缺失或受限指标静默写成 `0`。

访问节奏控制只用于低频、稳定采集，不是规避平台检测或风控的机制。

## 目录结构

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

## 使用前阅读

执行平台采集前，应先阅读：

1. `references/report_schema.md`
2. 小红书采集：`references/xiaohongshu.md`
3. 抖音采集：`references/douyin.md`

这些文件定义了字段来源、缺失值处理、报告结构和平台级注意事项。

## 基本用法

```bash
node scripts/analyze_profile.mjs --url "<小红书或抖音账号主页 URL>" --keep-open
```

脚本默认行为：

1. 启动可见 Chromium 浏览器。
2. 使用持久化浏览器 profile，以便复用用户手动登录态。
3. 默认保持浏览器页面打开。
4. 输出 Markdown 报告到 `outputs/social-account-analysis/`。

如果希望采集完成后关闭浏览器：

```bash
node scripts/analyze_profile.mjs --url "<账号主页 URL>" --close-when-done
```

## OpenClaw / 微信调用方式

OpenClaw 调用时建议启用 JSONL 事件模式：

```bash
node scripts/analyze_profile.mjs --url "<账号主页 URL>" --keep-open --event-mode jsonl
```

JSONL 模式下：

1. stdout 每行输出一个 JSON 事件，便于 OpenClaw 流式解析。
2. 普通日志写入 stderr，避免污染事件协议。
3. 如果出现扫码登录页，脚本输出 `ACTION_REQUIRED` 事件，并附带 `screenshotPath`。
4. OpenClaw 应把截图发送给微信用户。
5. 用户完成扫码后，OpenClaw 向脚本 stdin 写入一行继续信号。
6. 报告生成后，脚本输出 `REPORT_READY` 事件，并附带 `reportPath`。

主要事件：

| 事件 | 含义 |
|------|------|
| `ACTION_REQUIRED` | 需要用户手动扫码或确认 |
| `ACCESS_BLOCKED` | 页面被验证、权限或访问限制阻断 |
| `REPORT_READY` | Markdown 报告已生成 |
| `COLLECTION_FAILED` | 采集出现不可恢复失败 |

## 常用参数

| 参数 | 默认值 | 说明 |
|------|--------|------|
| `--url` | 无 | 必填，小红书或抖音账号主页 URL |
| `--limit` | `10` | 最多采集内容条数，上限为 10 |
| `--output-dir` | `outputs/social-account-analysis` | 报告输出目录 |
| `--profile-dir` | 平台默认 profile 目录 | Playwright 持久化浏览器 profile |
| `--event-mode` | `text` | 事件输出模式：`text` 或 `jsonl` |
| `--gate-screenshot-dir` | `<output-dir>/gates` | 登录/验证/受限页面截图目录 |
| `--gate-max-retries` | `2` | 扫码后重新检测账号页的最大重试次数 |
| `--gate-timeout-ms` | `600000` | 等待用户扫码确认的超时时间 |
| `--pace-min-ms` | `1200` | 页面级操作最小等待时间，必须大于等于 1000 |
| `--pace-max-ms` | `3500` | 页面级操作最大等待时间 |
| `--disable-pace` | 未启用 | 本地测试用，关闭访问节奏控制 |
| `--no-wait-login` | 未启用 | 遇到扫码页时不等待用户登录 |
| `--close-when-done` | 未启用 | 采集结束后关闭浏览器 |
| `--keep-open` | 启用 | 采集结束后保持浏览器打开 |

## 报告规则

报告是主要产物，JSON 只作为中间结构使用。

报告结构：

```markdown
# 账号数据分析报告

## 1. 采集说明
## 2. 账号基础数据
## 3. 最新 10 条内容明细
## 4. 单条内容评论 Top 5
## 5. 数据质量说明
```

每条内容的 `publishTime`、`likeCount`、`commentCount`、`collectCount`、`shareCount` 是必要字段。无法采集时，报告必须展示字段级原因，例如：

```text
不可见（接口受限）
不可见（详情页不可访问）
不可见（字段被平台脱敏）
```

Top 5 评论是尽量采集项。无法采集时，应在对应内容下说明原因，不阻断报告生成。

## 测试与校验

```bash
node --test tests/analyze_profile.test.mjs
node --check scripts/analyze_profile.mjs
```

测试覆盖：

1. CLI 参数解析。
2. 访问节奏参数校验。
3. 登录/验证/受限页面识别。
4. JSONL 事件敏感字段过滤。
5. Markdown 字段级缺失原因展示。

## 安全边界

开发和使用本 skill 时必须遵守：

1. 只采集公开账号主页和公开内容详情页。
2. 需要登录时，由用户在浏览器或二维码截图中手动完成。
3. 不尝试自动化处理 CAPTCHA、身份验证或权限验证。
4. 不读取、打印、保存或回传会话敏感材料。
5. 不把截图当作账号指标的数据来源。
6. 不把受限字段填成 `0`；必须说明缺失原因。


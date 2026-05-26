# 社交账号访问验证与数据完整性代码走读

| 项目 | 内容 |
|------|------|
| 文档版本 | v1.0.0 |
| 最近更新时间 | 2026-05-19T22:44:33+08:00 |
| 对应 spec | `docs/superpowers/specs/2026-05-19-social-account-access-gate-design.md` |
| 对应 plan | `docs/superpowers/plans/2026-05-19-social-account-access-gate-implementation.md` |

## 1. 改动范围

本次改动围绕 `scripts/analyze_profile.mjs` 的采集入口做外科手术式增强：

1. 增加访问节奏控制，默认每次页面级操作前等待 `1200-3500ms` 的随机间隔。
2. 增加登录、二维码、权限验证、访问受限等 access gate 判断。
3. 增加 OpenClaw JSONL 事件协议，支持把二维码/错误截图交给微信调用链处理。
4. 强化内容必要字段展示：发布时间和点赞、评论、收藏、分享四维互动数据必须有值或字段级缺失原因。
5. 增加 `node:test` 单元测试，覆盖新增的可测试边界。

## 2. 主流程走读

`main()` 仍然是唯一 CLI 入口。流程变为：

1. `parseArgs()` 解析原有参数和新增参数。
2. `createPaceController()` 创建节奏控制器。
3. Playwright 使用持久化 profile 启动浏览器，并设置基础中文语言环境。
4. `page.goto()` 前调用 `pace.wait()`。
5. 页面打开后调用 `handleAccessGate()`：
   - `READY`：继续采集。
   - `SCAN_QR_REQUIRED`：截图，输出 `ACTION_REQUIRED`，等待 stdin 继续信号。
   - `VERIFICATION_REQUIRED`、`ACCESS_BLOCKED`、`UNKNOWN_GATE`：截图，输出 `ACCESS_BLOCKED`，终止采集。
6. `collectProfileReport()` 继续复用原报告采集流程。
7. 报告写入后通过 `emitStructuredEvent()` 输出 `REPORT_READY`。

## 3. Access Gate 设计

`readAccessGateSnapshot()` 只从页面读取业务判断所需的安全信息：

1. 当前 URL。
2. 页面标题。
3. 页面正文。
4. 是否存在二维码候选元素。

`detectAccessGateFromSnapshot()` 是纯函数，便于单元测试。它不会读取 cookie、token、签名参数，也不会尝试绕过验证码或风控。

二维码场景下，`captureGateScreenshot()` 只保存当前视口截图。截图路径通过事件返回给 OpenClaw，由 OpenClaw 负责把图片发送给微信用户。

## 4. OpenClaw 事件协议

`emitStructuredEvent()` 支持两种模式：

1. `text`：默认 CLI 友好输出，兼容人工终端使用。
2. `jsonl`：stdout 每行一个 JSON 对象，方便 OpenClaw 流式解析。

事件清洗会过滤敏感键名，例如 `cookie`、`token`、`authorization`、`msToken`、`verifyFp` 和 `signature`。普通调试信息在 JSONL 模式下写到 stderr，避免污染 stdout 协议。

## 5. 数据完整性

内容必要字段由 `REQUIRED_CONTENT_FIELDS` 统一定义：

1. `publishTime`
2. `likeCount`
3. `commentCount`
4. `collectCount`
5. `shareCount`

`applyContentFieldStatuses()` 为缺失字段补充字段级原因。Markdown 明细表会显示 `不可见（原因）`，数据质量说明会列出 `内容 N 字段：原因`，避免把必要字段缺失藏在笼统说明里。

Top 5 评论仍然是尽量采集项；没有评论时，对应内容的评论表会显示缺失原因，但不阻断报告生成。

## 6. 测试覆盖

新增 `tests/analyze_profile.test.mjs`，覆盖：

1. 新 CLI 参数解析。
2. 非法 `--event-mode` 拒绝。
3. 访问节奏随机等待。
4. 二维码 gate 判断。
5. 无二维码验证页判断。
6. 正常账号页判断。
7. JSONL 事件敏感字段过滤。
8. Markdown 字段级缺失原因展示。

验证命令：

```bash
node --test tests/analyze_profile.test.mjs
node --check scripts/analyze_profile.mjs
node scripts/analyze_profile.mjs
rg -n "TB[D]|TO[D]O|FIXM[E]|待[定]" docs SKILL.md references tests scripts
```

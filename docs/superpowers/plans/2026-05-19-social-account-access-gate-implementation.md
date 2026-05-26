# 社交账号访问验证与数据完整性 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 为 `social_account_analyzer` 增加合规访问节奏控制、登录/权限页截图事件、OpenClaw JSONL 事件协议，并强化内容发布时间与四维互动数据的必要字段缺失说明。

**Architecture:** 保持 `scripts/analyze_profile.mjs` 单文件实现，新增可测试的纯函数和轻量编排函数，不引入新框架。CLI 默认文本模式兼容现有用法，`--event-mode jsonl` 面向 OpenClaw 长任务解析。

**Tech Stack:** Node.js ESM、Playwright、`node:test`、`node:assert/strict`、Markdown 文档。

---

## 文件结构

| 文件 | 变更 |
|------|------|
| `tests/analyze_profile.test.mjs` | 新增单元测试，覆盖参数解析、节奏控制、gate 判断、JSONL 事件、报告必要字段缺失原因 |
| `scripts/analyze_profile.mjs` | 新增访问节奏、访问状态识别、截图事件、stdin 继续、字段级缺失原因 |
| `SKILL.md` | 更新 OpenClaw + 微信调用链、截图事件、安全边界 |
| `references/douyin.md` | 更新抖音登录/权限 gate 和必要字段规则 |
| `references/xiaohongshu.md` | 更新小红书登录/权限 gate 和必要字段规则 |
| `references/report_schema.md` | 强化发布时间与四维互动数据为必要字段、评论为尽量采集字段 |
| `docs/superpowers/specs/2026-05-19-social-account-access-gate-design.md` | 更新执行计划状态 |

## 执行计划

| 序号 | 任务 | 状态 | 备注 |
|------|------|------|------|
| 1 | 编写失败测试 | ✅ 已完成 | `node --test tests/analyze_profile.test.mjs` 已按预期失败，缺少新增导出函数 |
| 2 | 实现参数解析、节奏控制和 gate 纯函数 | ✅ 已完成 | `node --test tests/analyze_profile.test.mjs` 通过 |
| 3 | 接入主采集流程、截图事件和 stdin 继续机制 | ✅ 已完成 | 已接入 `handleAccessGate()`、截图、JSONL 和 stdin 继续 |
| 4 | 强化报告字段级缺失原因 | ✅ 已完成 | Markdown 明细和数据质量说明均输出字段级原因 |
| 5 | 更新 skill 与 reference 文档 | ✅ 已完成 | 已更新 `SKILL.md` 与三个 reference 文档 |
| 6 | 运行测试与基础 CLI 校验 | ✅ 已完成 | `node --test`、`node --check`、CLI 缺参校验和占位符扫描均完成 |

### Task 1: 编写失败测试

**Files:**
- Create: `tests/analyze_profile.test.mjs`

- [x] **Step 1: 新增测试文件**

写入以下测试，先引用即将新增的导出函数：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPaceController,
  detectAccessGateFromSnapshot,
  emitStructuredEvent,
  parseArgs,
  renderMarkdownReport
} from '../scripts/analyze_profile.mjs';
```

- [x] **Step 2: 运行测试确认失败**

Run: `node --test tests/analyze_profile.test.mjs`

Expected: FAIL，原因是 `createPaceController`、`detectAccessGateFromSnapshot`、`emitStructuredEvent` 或 `parseArgs` 尚未导出。

### Task 2: 实现参数解析、节奏控制和 gate 纯函数

**Files:**
- Modify: `scripts/analyze_profile.mjs`
- Test: `tests/analyze_profile.test.mjs`

- [x] **Step 1: 导出 `parseArgs()` 并支持新增参数**

新增参数：

```text
--event-mode text|jsonl
--gate-screenshot-dir <dir>
--gate-max-retries <0-5>
--gate-timeout-ms <milliseconds>
--pace-min-ms <milliseconds>
--pace-max-ms <milliseconds>
--disable-pace
```

- [x] **Step 2: 新增 `createPaceController()`**

行为：

```js
const pace = createPaceController({
  minMs: 1200,
  maxMs: 3500,
  disabled: false,
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: Math.random
});
await pace.wait('page.goto');
```

- [x] **Step 3: 新增 `detectAccessGateFromSnapshot()`**

行为：

```js
detectAccessGateFromSnapshot({
  platform: 'douyin',
  url: 'https://www.douyin.com/user/xxx',
  title: '登录',
  text: '扫码登录 抖音',
  hasQrCandidate: true
});
```

返回：

```js
{ status: 'SCAN_QR_REQUIRED', reason: '页面需要扫码登录' }
```

- [x] **Step 4: 运行测试确认通过**

Run: `node --test tests/analyze_profile.test.mjs`

Expected: PASS。

### Task 3: 接入主采集流程、截图事件和 stdin 继续机制

**Files:**
- Modify: `scripts/analyze_profile.mjs`
- Test: `tests/analyze_profile.test.mjs`

- [x] **Step 1: 新增 `readAccessGateSnapshot(page, platform)`**

从页面读取：

```js
{
  platform,
  url: window.location.href,
  title: document.title,
  text: document.body?.innerText ?? '',
  hasQrCandidate: Boolean(...)
}
```

- [x] **Step 2: 新增 `captureGateScreenshot(page, options, status)`**

保存视口截图到 `gateScreenshotDir`，文件名包含平台、状态和时间戳。

- [x] **Step 3: 新增 `emitStructuredEvent(options, event)`**

`jsonl` 模式输出 JSON 到 stdout；`text` 模式输出人类可读文本。

- [x] **Step 4: 新增 `waitForResume(options)`**

CLI 和 OpenClaw 共用 stdin 继续机制，收到任意一行输入后继续；超时则返回失败。

- [x] **Step 5: 在 `main()` 中接入 gate 流程**

`page.goto()` 后先执行 `handleAccessGate()`。只有 `READY` 才继续采集。

### Task 4: 强化报告字段级缺失原因

**Files:**
- Modify: `scripts/analyze_profile.mjs`
- Test: `tests/analyze_profile.test.mjs`

- [x] **Step 1: 新增 `fieldStatuses` 输出**

为每条内容补充必要字段状态：

```js
fieldStatuses: {
  publishTime: '详情页不可访问',
  likeCount: '接口受限',
  commentCount: '接口受限',
  collectCount: '字段被平台脱敏',
  shareCount: '字段被平台脱敏'
}
```

- [x] **Step 2: 更新 Markdown 报告**

内容明细表中的缺失字段显示为 `不可见（原因）`，数据质量说明列出具体内容和字段。

- [x] **Step 3: 保持 Top 5 评论 best effort**

评论不可采集时，在对应内容下写明 `需要登录`、`接口受限`、`评论关闭` 或 `页面未渲染`。

### Task 5: 更新文档

**Files:**
- Modify: `SKILL.md`
- Modify: `references/douyin.md`
- Modify: `references/xiaohongshu.md`
- Modify: `references/report_schema.md`
- Modify: `docs/superpowers/specs/2026-05-19-social-account-access-gate-design.md`

- [x] **Step 1: 更新 skill 工作流**

加入 `--event-mode jsonl`、截图事件和 OpenClaw 微信链路。

- [x] **Step 2: 更新平台参考**

补充 gate 处理、必要字段和评论降级规则。

- [x] **Step 3: 更新执行计划状态**

完成后把 spec 中对应任务标记为 `✅ 已完成`，备注写明验证命令。

### Task 6: 验证

**Files:**
- Test: `tests/analyze_profile.test.mjs`
- Check: `scripts/analyze_profile.mjs`

- [x] **Step 1: 运行单元测试**

Run: `node --test tests/analyze_profile.test.mjs`

Expected: PASS。

- [x] **Step 2: 运行 CLI 参数校验**

Run: `node scripts/analyze_profile.mjs`

Expected: 退出码非零，输出 `缺少必需参数：--url <小红书或抖音账号主页 URL>`。

- [x] **Step 3: 检查文档占位符**

Run: `rg -n "TB[D]|TO[D]O|FIXM[E]|待[定]" docs SKILL.md references`

Expected: 无输出。

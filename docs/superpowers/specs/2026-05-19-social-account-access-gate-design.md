# 社交账号采集访问节奏与登录验证事件设计

| 项目 | 内容 |
|------|------|
| 文档版本 | v1.0.2 |
| 最近更新时间 | 2026-05-19T22:44:33+08:00 |
| 适用 skill | `social_account_analyzer` |
| 相关脚本 | `scripts/analyze_profile.mjs` |
| 当前状态 | ✅ 计划已完成 |

## 1. 背景

当前 `social_account_analyzer` 通过 Playwright 打开小红书或抖音公开账号主页，采集账号基础信息、最新公开内容和可见评论，并输出 Markdown 报告。

抖音和小红书在登录、权限验证、访问受限等场景下会返回非账号主页内容。当前脚本只通过终端提示用户扫码登录，不具备结构化截图事件输出能力；在微信经 OpenClaw 调用 skill 的链路中，调用者无法直接看到浏览器页面，也无法拿到二维码截图。

本设计目标是在不绕过平台验证、不规避风控的前提下，为脚本增加：

1. 合规的低频访问节奏控制。
2. 登录/权限验证页识别与截图留证。
3. 面向 OpenClaw 的 JSONL 事件协议，由 OpenClaw 把截图发送给微信用户，并把用户确认传回脚本继续执行。

## 2. 合规与安全边界

本 skill 只分析公开账号主页和公开内容详情页。以下能力不做：

1. 不自动登录。
2. 不识别或破解验证码。
3. 不绕过 CAPTCHA、风控、权限验证或平台访问限制。
4. 不隐藏、篡改或伪装 Playwright 自动化指纹。
5. 不保存、打印、回传 cookies、tokens、`msToken`、`verifyFp`、签名参数或其他会话敏感材料。
6. 不进入创作者后台、店铺后台、广告后台、私信或任何非公开管理页面。
7. 不把不可见或受限字段写成 `0`，必须记录缺失原因。

访问节奏控制的目的仅是降低高频访问对平台和账号的影响，提高采集链路稳定性；不承诺、也不设计“避免被识别为自动化操作”的规避能力。

## 3. 成功标准

1. 正常账号页可以继续生成现有 Markdown 报告。
2. 每次页面级操作之间至少间隔 1 秒，并带随机抖动，避免固定节奏。
3. 遇到登录页、权限验证页、验证码页、访问受限页时，先判断是否存在二维码。
4. 如果存在二维码，脚本保存截图并输出结构化事件，OpenClaw 可把截图转发给微信用户扫码。
5. 如果不存在二维码，脚本保存截图并输出错误事件，OpenClaw 可把错误截图和原因发给微信用户。
6. 用户在微信回复“已登录”后，OpenClaw 可以通知脚本继续检测并采集。
7. JSONL 事件中只包含业务状态、截图路径、报告路径和缺失原因，不包含敏感会话信息。
8. 默认 CLI 文本模式保持兼容；新增 OpenClaw 事件模式不破坏原有调用方式。
9. 每条已采集笔记/视频的发布时间和完整互动四维数据必须作为必要数据采集；确实无法采集时，必须在报告中说明对应字段的缺失原因。
10. 每条内容的 Top 5 评论为尽量采集数据；无法采集时，报告中说明原因，但不阻断整份报告输出。

## 4. 使用链路

### 4.1 正常采集链路

1. 微信用户向 OpenClaw 发送小红书或抖音账号主页 URL。
2. OpenClaw 启动脚本：

   ```bash
   node scripts/analyze_profile.mjs --url "<account-url>" --keep-open --event-mode jsonl
   ```

3. 脚本打开页面，执行访问节奏控制和访问状态检测。
4. 如果页面是正确账号主页，脚本继续采集并输出报告事件：

   ```json
   {"type":"REPORT_READY","reportPath":"outputs/social-account-analysis/xiaohongshu-account-20260519-223101.md","warnings":[]}
   ```

5. OpenClaw 读取报告路径，把报告内容或文件发送给微信用户。

### 4.2 二维码登录链路

1. 脚本检测到当前页面是登录/权限验证页。
2. 脚本分析页面内容和 DOM，发现二维码图片、二维码 canvas 或明确的扫码登录区域。
3. 脚本保存当前页面截图到：

   ```text
   outputs/social-account-analysis/gates/<platform>-scan-qr-<timestamp>.png
   ```

4. 脚本输出 JSONL 事件：

   ```json
   {"type":"ACTION_REQUIRED","action":"SCAN_QR","platform":"douyin","screenshotPath":"outputs/social-account-analysis/gates/douyin-scan-qr-20260519-223101.png","message":"请使用对应平台 App 扫码登录，完成后回复：已登录"}
   ```

5. OpenClaw 把 `screenshotPath` 对应图片发给微信用户。
6. 微信用户完成扫码后回复“已登录”。
7. OpenClaw 向脚本 `stdin` 写入一行继续信号，例如：

   ```text
   continue
   ```

8. 脚本重新检测页面状态。如果已进入正确账号页，继续采集；否则按当前页面状态再次输出二维码事件或错误事件。

### 4.3 无二维码的验证或受限链路

1. 脚本检测到登录、权限验证、验证码、访问受限、服务异常等非正确账号页。
2. 页面中没有二维码或扫码登录区域。
3. 脚本保存当前页面截图：

   ```text
   outputs/social-account-analysis/gates/<platform>-access-blocked-<timestamp>.png
   ```

4. 脚本输出错误事件并结束：

   ```json
   {"type":"ACCESS_BLOCKED","platform":"xiaohongshu","screenshotPath":"outputs/social-account-analysis/gates/xiaohongshu-access-blocked-20260519-223101.png","message":"页面处于权限验证或访问受限状态，且未发现可由用户扫码处理的二维码，无法继续采集。"}
   ```

5. OpenClaw 把截图和错误说明发给微信用户。

## 5. 架构设计

### 5.1 脚本内部模块

在 `scripts/analyze_profile.mjs` 内保持单文件实现，避免为当前规模引入额外目录和复杂抽象。新增逻辑按函数分组：

| 模块 | 职责 |
|------|------|
| `PaceController` | 统一控制页面操作间隔，保证最小间隔和随机抖动 |
| `detectAccessGate(page, platform)` | 判断页面是否为正常账号页、二维码登录页、无二维码验证页或访问受限页 |
| `captureGateScreenshot(page, gate)` | 保存登录/验证/受限页截图 |
| `emitEvent(options, event)` | 根据 `--event-mode` 输出 JSONL 或文本提示 |
| `waitForResume(options)` | 在需要用户扫码时等待 OpenClaw 或 CLI 用户确认 |
| `handleAccessGate(page, platform, options)` | 编排检测、截图、事件输出、继续等待和重试 |

保持现有 `collectProfileReport()`、`renderMarkdownReport()`、`buildOutputPath()` 的报告主流程不变。

### 5.2 OpenClaw 边界

OpenClaw 负责微信适配，不写入 skill 脚本：

1. 启动长任务并保持进程运行。
2. 读取脚本 stdout 的 JSONL 事件。
3. 解析 `screenshotPath` 并把本地图片发送成微信图片消息。
4. 识别微信用户回复“已登录”、“继续”等确认文本。
5. 向脚本 stdin 写入 `continue\n`。
6. 读取 `REPORT_READY` 事件并把报告返回给微信用户。

skill 不直接调用微信 webhook，不保存微信用户身份，不处理微信重试策略。

## 6. 访问节奏控制

### 6.1 默认策略

新增 CLI 参数：

| 参数 | 默认值 | 规则 |
|------|--------|------|
| `--pace-min-ms` | `1200` | 必须大于等于 `1000` |
| `--pace-max-ms` | `3500` | 必须大于等于 `--pace-min-ms` |
| `--disable-pace` | 不启用 | 仅用于本地测试，不建议生产采集使用 |

所有页面级外部操作前调用统一节奏控制，包括：

1. `page.goto()`
2. 页面状态 `page.evaluate()`
3. DOM 内容提取
4. 页面内公开接口 `fetch()`
5. 详情页跳转
6. 截图前的页面稳定等待

节奏规则：

1. 串行执行，不做并发采集。
2. 两次页面级操作之间至少间隔 `paceMinMs`。
3. 每次等待时间在 `[paceMinMs, paceMaxMs]` 范围内随机生成。
4. 等待时间不输出到报告，避免污染业务数据。

### 6.2 请求头策略

脚本使用 Playwright 正常浏览器上下文，不设计反检测伪装：

1. 可设置与用户环境一致的基础语言配置，例如 `locale: "zh-CN"` 和 `Accept-Language: "zh-CN,zh;q=0.9"`。
2. 不手工伪造复杂浏览器指纹。
3. 不自定义平台签名、风控参数或隐蔽 headers。
4. 不读取、打印或持久化会话敏感字段。

## 7. 内容数据完整性要求

### 7.1 必要字段

对每条进入报告的笔记/视频，以下字段是必要数据：

| 字段 | 含义 | 缺失处理 |
|------|------|----------|
| `publishTime` | 发布时间 | 必须采集；如页面、状态数据和详情页均不可得，写明缺失原因 |
| `likeCount` | 点赞数 | 必须采集；如被平台隐藏或接口受限，写明缺失原因 |
| `commentCount` | 评论数 | 必须采集；如被平台隐藏或接口受限，写明缺失原因 |
| `collectCount` | 收藏数 | 必须采集；如平台不展示或接口受限，写明缺失原因 |
| `shareCount` | 分享数 | 必须采集；如平台不展示或接口受限，写明缺失原因 |

四维互动数据指 `likeCount`、`commentCount`、`collectCount`、`shareCount`。脚本不得把缺失值转换为 `0`，也不得只在数据质量总说明中笼统写“不可见”；必须能定位到具体内容和具体字段。

### 7.2 采集优先级

必要字段按以下顺序采集：

1. 页面状态数据，例如小红书 `window.__INITIAL_STATE__` 或抖音页面上下文接口返回。
2. 内容详情页可见 DOM。
3. 账号主页可见 DOM。
4. 平台可解释的低置信度兜底，例如小红书 noteId 时间戳推断，仅可用于 `publishTime`，并必须标记来源和置信度。
5. 若以上路径都不可得，写入字段级缺失原因，例如 `需要登录`、`接口受限`、`页面未渲染`、`字段被平台脱敏`、`详情页不可访问`。

### 7.3 Top 5 评论

评论 Top 5 属于尽量采集数据：

1. 能拿到评论点赞数时，按评论点赞数降序输出前 5 条。
2. 拿不到评论点赞数但页面有评论列表时，按页面顺序输出前 5 条，并标记排序依据为页面顺序。
3. 评论不可见、评论关闭、登录受限或接口受限时，在对应内容下写明原因。
4. 评论采集失败不阻断账号基础数据和内容必要字段报告输出。

## 8. 访问状态识别

### 8.1 状态枚举

| 状态 | 含义 | 后续动作 |
|------|------|----------|
| `READY` | 正确账号主页或可继续采集 | 进入采集流程 |
| `SCAN_QR_REQUIRED` | 需要扫码，页面包含二维码 | 截图、输出 `ACTION_REQUIRED`、等待继续 |
| `VERIFICATION_REQUIRED` | 需要验证码或身份验证，但无二维码 | 截图、输出 `ACCESS_BLOCKED`、结束 |
| `ACCESS_BLOCKED` | 访问受限、服务异常、页面不可用 | 截图、输出 `ACCESS_BLOCKED`、结束 |
| `UNKNOWN_GATE` | 非预期页面，无法确认是否账号页 | 截图、输出 `ACCESS_BLOCKED`、结束 |

### 8.2 判断依据

优先级从高到低：

1. URL、页面标题、页面正文是否符合账号主页特征。
2. 页面正文是否包含登录、扫码、验证码、身份验证、访问受限、服务异常等关键词。
3. DOM 中是否存在二维码候选元素：
   - `canvas`
   - 含 `qr`、`qrcode`、`二维码` 语义的图片或容器
   - 明确的“扫码登录”文本附近图片
4. 平台参考文档中已知的登录遮罩和受限页面特征。

判断结果必须保守：如果无法确认是正确账号页，不继续生成业务报告，避免输出错误数据。

## 9. 事件协议

### 9.1 CLI 参数

| 参数 | 默认值 | 含义 |
|------|--------|------|
| `--event-mode` | `text` | `text` 为当前人类可读输出；`jsonl` 为 OpenClaw 结构化事件 |
| `--gate-screenshot-dir` | `${outputDir}/gates` | 登录/验证/受限截图目录 |
| `--gate-max-retries` | `2` | 扫码后最多重新检测次数 |
| `--gate-timeout-ms` | `600000` | 等待用户扫码确认的最长时间；`0` 表示不超时 |

参数校验：

1. `--event-mode` 只允许 `text` 或 `jsonl`。
2. `--gate-max-retries` 必须是 `0-5` 的整数。
3. `--gate-timeout-ms` 必须是大于等于 `0` 的整数。
4. `--gate-screenshot-dir` 默认必须位于 `outputDir` 下；如允许自定义绝对路径，需要在文档和调用方中显式确认。

### 9.2 JSONL 事件

`--event-mode jsonl` 下，stdout 每行输出一个 JSON 对象，便于 OpenClaw 流式解析。普通调试日志输出到 stderr。

#### `ACTION_REQUIRED`

```json
{
  "type": "ACTION_REQUIRED",
  "action": "SCAN_QR",
  "platform": "douyin",
  "screenshotPath": "outputs/social-account-analysis/gates/douyin-scan-qr-20260519-223101.png",
  "message": "请使用对应平台 App 扫码登录，完成后回复：已登录"
}
```

#### `ACCESS_BLOCKED`

```json
{
  "type": "ACCESS_BLOCKED",
  "platform": "xiaohongshu",
  "screenshotPath": "outputs/social-account-analysis/gates/xiaohongshu-access-blocked-20260519-223101.png",
  "message": "页面处于权限验证或访问受限状态，无法继续采集。"
}
```

#### `REPORT_READY`

```json
{
  "type": "REPORT_READY",
  "platform": "xiaohongshu",
  "reportPath": "outputs/social-account-analysis/xiaohongshu-account-20260519-223101.md",
  "warnings": ["最新内容不足 10 条，已按实际采集数量输出。"]
}
```

#### `COLLECTION_FAILED`

```json
{
  "type": "COLLECTION_FAILED",
  "platform": "douyin",
  "message": "采集失败：页面状态无法确认。",
  "screenshotPath": "outputs/social-account-analysis/gates/douyin-unknown-gate-20260519-223101.png"
}
```

## 10. 截图规则

1. 截图只用于用户人工处理登录/验证页和错误留证，不作为业务数据来源。
2. 截图路径不包含原始账号 URL 中的敏感查询参数。
3. 文件名使用平台、状态和时间戳组合。
4. 默认保存当前视口截图，不强制全页截图，减少捕获无关信息。
5. 截图事件只输出文件路径，不输出图片 base64，避免 stdout 过大。
6. OpenClaw 发送微信图片后，可按自身 artifact 生命周期管理截图文件；skill 不自动删除文件。

## 11. 错误处理

1. 扫码后重新检测仍处于二维码页：再次输出 `ACTION_REQUIRED`，直到达到 `--gate-max-retries`。
2. 达到最大重试次数后：截图并输出 `ACCESS_BLOCKED`。
3. 等待扫码确认超时：截图并输出 `ACCESS_BLOCKED`，消息说明超时。
4. 截图失败：输出错误事件，但不包含截图路径。
5. JSONL 事件序列化失败：脚本输出到 stderr 并以非零退出码结束。
6. 报告生成失败：输出 `COLLECTION_FAILED` 并保留浏览器页面，便于排查。

## 12. 测试设计

新增或调整测试时优先使用 Node.js 内置 `node:test` 和 `assert`，避免引入额外测试框架。

| 用例 | 验证点 |
|------|--------|
| 参数解析 | `--event-mode`、`--pace-min-ms`、`--pace-max-ms`、`--gate-timeout-ms` 合法和非法输入 |
| 节奏控制 | 注入固定随机数和时钟后，等待时间始终大于等于 1 秒且落在配置区间 |
| 二维码识别 | 模拟包含“扫码登录”和二维码元素的页面，返回 `SCAN_QR_REQUIRED` |
| 无二维码验证页 | 模拟包含“验证码/身份验证/访问受限”但无二维码的页面，返回 `ACCESS_BLOCKED` |
| 事件输出 | JSONL 模式输出字段完整，不包含 cookies、token、签名参数 |
| 兼容模式 | 默认 `text` 模式仍输出人类可读提示 |
| 必要字段完整性 | 每条内容的发布时间和四维互动数据必须有值或字段级缺失原因 |
| 评论降级 | Top 5 评论不可采集时，按内容写明原因但不阻断报告输出 |
| 报告兼容 | 正常账号页仍能生成 Markdown 报告，缺失字段不写成 `0` |

## 13. 文档更新范围

实现时需要同步更新：

1. `SKILL.md`
   - 增加 OpenClaw + 微信调用链说明。
   - 增加登录/权限页截图事件说明。
   - 强化不绕过验证、不做自动化规避的安全边界。
2. `references/douyin.md`
   - 增加抖音二维码登录/服务异常的 gate 处理规则。
3. `references/xiaohongshu.md`
   - 增加小红书登录遮罩、权限验证和二维码截图规则。
4. `references/report_schema.md`
   - 说明截图不是报告数据来源，只作为访问状态 artifact。
   - 强化发布时间和四维互动数据为必要字段，Top 5 评论为尽量采集字段。

## 14. 执行计划

| 序号 | 任务 | 状态 | 备注 |
|------|------|------|------|
| 1 | 评审并确认本 spec | ✅ 已完成 | 用户回复“执行”后进入实现 |
| 2 | 为参数解析、事件输出、gate 判断、节奏控制和必要字段完整性设计测试 | ✅ 已完成 | 已新增 `tests/analyze_profile.test.mjs` |
| 3 | 实现访问节奏控制 | ✅ 已完成 | 默认 `1200-3500ms` 随机节奏 |
| 4 | 实现登录/权限页 gate 检测与截图 | ✅ 已完成 | 只做人工处理辅助，不做绕过 |
| 5 | 实现 JSONL 事件协议与 stdin 继续机制 | ✅ 已完成 | 面向 OpenClaw 长任务 |
| 6 | 更新 `SKILL.md` 和 `references` 文档 | ✅ 已完成 | 保持文档与代码同步 |
| 7 | 运行测试和基础脚本校验 | ✅ 已完成 | `node --test`、`node --check`、CLI 缺参校验和占位符扫描通过 |

## 15. 待确认问题

1. OpenClaw 是否已经支持长任务进程的 stdin 写入；如果不支持，需要先在 OpenClaw 侧补 job/session resume 能力。
2. OpenClaw 是否要求 stdout 只能输出 JSONL；如果是，脚本在 `--event-mode jsonl` 下必须把普通日志全部切到 stderr。
3. 微信侧用户确认文案是否固定为“已登录”，还是需要支持“继续”“登录完成”等同义词。

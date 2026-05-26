#!/usr/bin/env node

import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import readline from 'node:readline/promises';

const DEFAULT_LIMIT = 10;
const DEFAULT_OUTPUT_DIR = 'outputs/social-account-analysis';
const DEFAULT_PACE_MIN_MS = 1200;
const DEFAULT_PACE_MAX_MS = 3500;
const DEFAULT_GATE_TIMEOUT_MS = 600000;
const DEFAULT_GATE_MAX_RETRIES = 2;
const REQUIRED_CONTENT_FIELDS = [
  'publishTime',
  'likeCount',
  'commentCount',
  'collectCount',
  'shareCount'
];
const SENSITIVE_EVENT_KEYS = new Set([
  'cookie',
  'cookies',
  'token',
  'tokens',
  'authorization',
  'msToken',
  'verifyFp',
  'signature'
]);

export function detectPlatform(inputUrl) {
  try {
    const { hostname } = new URL(inputUrl);
    const host = hostname.toLowerCase();
    if (host.includes('xiaohongshu.com') || host.includes('xhslink.com')) {
      return 'xiaohongshu';
    }
    if (host.includes('douyin.com')) {
      return 'douyin';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export function normalizeMetric(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/,/g, '')
    .replace(/\s+/g, '');

  if (!normalized || /^(暂无|无|-|--)$/.test(normalized)) {
    return null;
  }

  const match = normalized.match(/([0-9]+(?:\.[0-9]+)?)(亿|万|w|k)?/);
  if (!match) {
    return null;
  }

  const number = Number.parseFloat(match[1]);
  if (!Number.isFinite(number)) {
    return null;
  }

  const unit = match[2] ?? '';
  const factor = {
    亿: 100000000,
    万: 10000,
    w: 10000,
    k: 1000
  }[unit] ?? 1;

  return Math.round(number * factor);
}

export function sortTopComments(comments = [], limit = 5) {
  return comments
    .map((comment) => ({
      ...comment,
      likeCount: normalizeMetric(comment.likeCount) ?? 0
    }))
    .sort((left, right) => right.likeCount - left.likeCount)
    .slice(0, limit)
    .map((comment, index) => ({
      rank: index + 1,
      ...comment
    }));
}

export function decodeXhsNoteIdTimestamp(noteId) {
  if (typeof noteId !== 'string' || !/^[0-9a-fA-F]{8}/.test(noteId)) {
    return { iso: null, source: 'missing', confidence: 'none' };
  }

  const seconds = Number.parseInt(noteId.slice(0, 8), 16);
  const earliestReasonable = 946684800;
  const latestReasonable = 4102444800;
  if (!Number.isFinite(seconds) || seconds < earliestReasonable || seconds > latestReasonable) {
    return { iso: null, source: 'missing', confidence: 'none' };
  }

  return {
    iso: new Date(seconds * 1000).toISOString(),
    source: 'inferred',
    confidence: 'low'
  };
}

export function mergeUniqueContents(contents = []) {
  const seen = new Set();
  const merged = [];

  for (const content of contents) {
    const id = normalizeString(content.contentId);
    const url = normalizeString(content.url);
    const key = id ? `id:${id}` : url ? `url:${url}` : '';
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(content);
  }

  return merged;
}

export function buildOutputPath({
  outputDir = 'outputs/social-account-analysis',
  platform,
  accountName,
  timestamp = new Date().toISOString()
}) {
  const safePlatform = sanitizeFilePart(platform || 'unknown');
  const safeAccount = sanitizeFilePart(accountName || 'unknown-account');
  const safeTimestamp = formatTimestampForFile(timestamp);
  return path.posix.join(outputDir, `${safePlatform}-${safeAccount}-${safeTimestamp}.md`);
}

export function renderMarkdownReport(report) {
  const contents = (report.contents ?? []).slice(0, DEFAULT_LIMIT);
  const account = report.account ?? {};
  const quality = report.quality ?? {};

  const lines = [
    '# 账号数据分析报告',
    '',
    '## 1. 采集说明',
    '',
    '| 项目 | 内容 |',
    '|------|------|',
    `| 平台 | ${escapeTable(report.platform ?? '未知')} |`,
    `| 账号 URL | ${escapeTable(report.accountUrl ?? '未知')} |`,
    `| 采集时间 | ${escapeTable(report.collectedAt ?? '未知')} |`,
    `| 登录状态 | ${escapeTable(formatLoginState(report.loginState))} |`,
    '| 采集范围 | 最新 10 条公开内容 |',
    '',
    '## 2. 账号基础数据',
    '',
    '| 指标 | 数据 |',
    '|------|------|',
    `| 昵称/账号名 | ${escapeTable(displayValue(account.displayName))} |`,
    `| 抖音号/小红书号 | ${escapeTable(displayValue(account.platformUserId))} |`,
    `| 粉丝数 | ${escapeTable(displayValue(account.followerCount))} |`,
    `| 获赞 | ${escapeTable(displayValue(account.likedCount))} |`,
    `| 关注数 | ${escapeTable(displayValue(account.followingCount))} |`,
    `| 个性签名/简介 | ${escapeTable(displayValue(account.bio))} |`,
    '',
    '## 3. 最新 10 条内容明细',
    '',
    '| 序号 | 标题 | ID | 发布时间 | 点赞 | 评论 | 收藏 | 分享 |',
    '|------|------|----|----------|-----:|-----:|-----:|-----:|'
  ];

  if (contents.length === 0) {
    lines.push('| - | 未采集到公开内容 | - | - | - | - | - | - |');
  } else {
    contents.forEach((content, index) => {
      lines.push([
        index + 1,
        escapeTable(displayValue(content.title)),
        escapeTable(displayValue(content.contentId)),
        escapeTable(displayContentField(content, 'publishTime')),
        displayContentField(content, 'likeCount'),
        displayContentField(content, 'commentCount'),
        displayContentField(content, 'collectCount'),
        displayContentField(content, 'shareCount')
      ].join(' | ').replace(/^/, '| ').replace(/$/, ' |'));
    });
  }

  lines.push('', '## 4. 单条内容评论 Top 5', '');
  if (contents.length === 0) {
    lines.push('未采集到可分析内容。', '');
  } else {
    contents.forEach((content, index) => {
      const comments = sortTopComments(content.topComments ?? [], 5);
      lines.push(`### 内容 ${index + 1}：${content.title ? escapeMarkdown(content.title) : '未命名内容'}`);
      lines.push('');
      lines.push('| 排名 | 评论内容 | 点赞数 | 评论用户 | 时间 | 数据状态 |');
      lines.push('|------|----------|-------:|----------|------|----------|');
      if (comments.length === 0) {
        lines.push(`| - | 未采集到评论 | - | - | - | ${escapeTable(content.commentMissingReason ?? 'missing')} |`);
      } else {
        comments.forEach((comment) => {
          lines.push([
            comment.rank,
            escapeTable(displayValue(comment.text)),
            displayValue(comment.likeCount),
            escapeTable(displayValue(comment.author)),
            escapeTable(displayValue(comment.time)),
            escapeTable(displayValue(comment.status))
          ].join(' | ').replace(/^/, '| ').replace(/$/, ' |'));
        });
      }
      lines.push('');
    });
  }

  lines.push('## 5. 数据质量说明', '');
  const requiredMissingDetails = collectContentFieldMissingDetails(contents);
  lines.push(`- 字段来源：${escapeMarkdown(formatSources(report))}`);
  lines.push(`- 缺失字段：${escapeMarkdown(formatList(quality.missingFields))}`);
  lines.push(`- 必要字段缺失明细：${escapeMarkdown(formatList(requiredMissingDetails))}`);
  lines.push(`- 平台限制：${escapeMarkdown(formatList(quality.warnings))}`);
  lines.push(`- 登录状态说明：${escapeMarkdown(formatLoginState(report.loginState))}`);
  lines.push('');

  return lines.join('\n');
}

async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (!options.url) {
    throw new Error('缺少必需参数：--url <小红书或抖音账号主页 URL>');
  }

  const platform = detectPlatform(options.url);
  if (platform === 'unknown') {
    throw new Error('当前只支持小红书和抖音账号主页 URL');
  }

  const { chromium } = await import('playwright');
  const profileDir = options.profileDir
    ?? process.env.SOCIAL_ACCOUNT_PROFILE_DIR
    ?? path.join(os.homedir(), '.openclaw-social-account-browser', platform);
  const pace = createPaceController({
    minMs: options.paceMinMs,
    maxMs: options.paceMaxMs,
    disabled: options.disablePace
  });

  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    viewport: { width: 1440, height: 1000 },
    locale: 'zh-CN',
    extraHTTPHeaders: {
      'Accept-Language': 'zh-CN,zh;q=0.9'
    }
  });

  const page = context.pages()[0] ?? await context.newPage();
  await pace.wait('page.goto');
  await page.goto(options.url, { waitUntil: 'domcontentloaded', timeout: 60000 });

  const loginState = await handleAccessGate(page, platform, options, pace);
  await pace.wait('collectProfileReport');
  const rawReport = await collectProfileReport(page, {
    platform,
    accountUrl: options.url,
    loginState,
    limit: options.limit
  });

  const markdown = renderMarkdownReport(rawReport);
  const outputPath = buildOutputPath({
    outputDir: options.outputDir,
    platform,
    accountName: rawReport.account?.displayName || rawReport.account?.platformUserId || platform,
    timestamp: rawReport.collectedAt
  });
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, markdown, 'utf8');
  emitStructuredEvent(options, {
    type: 'REPORT_READY',
    platform,
    reportPath: outputPath,
    warnings: rawReport.quality?.warnings ?? []
  });

  if (options.keepOpen) {
    writeInfo(options, 'Browser page is intentionally kept open. Stop the process when you no longer need the page.');
    await new Promise(() => {});
  }

  await context.close();
}

export function parseArgs(argv) {
  const options = {
    limit: DEFAULT_LIMIT,
    outputDir: DEFAULT_OUTPUT_DIR,
    keepOpen: true,
    waitLogin: true,
    eventMode: 'text',
    gateMaxRetries: DEFAULT_GATE_MAX_RETRIES,
    gateTimeoutMs: DEFAULT_GATE_TIMEOUT_MS,
    paceMinMs: DEFAULT_PACE_MIN_MS,
    paceMaxMs: DEFAULT_PACE_MAX_MS,
    disablePace: false
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--url') {
      options.url = argv[++index];
    } else if (arg === '--limit') {
      options.limit = Number.parseInt(argv[++index], 10);
    } else if (arg === '--output-dir') {
      options.outputDir = argv[++index];
    } else if (arg === '--profile-dir') {
      options.profileDir = argv[++index];
    } else if (arg === '--event-mode') {
      options.eventMode = argv[++index];
    } else if (arg === '--gate-screenshot-dir') {
      options.gateScreenshotDir = argv[++index];
    } else if (arg === '--gate-max-retries') {
      options.gateMaxRetries = Number.parseInt(argv[++index], 10);
    } else if (arg === '--gate-timeout-ms') {
      options.gateTimeoutMs = Number.parseInt(argv[++index], 10);
    } else if (arg === '--pace-min-ms') {
      options.paceMinMs = Number.parseInt(argv[++index], 10);
    } else if (arg === '--pace-max-ms') {
      options.paceMaxMs = Number.parseInt(argv[++index], 10);
    } else if (arg === '--disable-pace') {
      options.disablePace = true;
    } else if (arg === '--no-wait-login') {
      options.waitLogin = false;
    } else if (arg === '--close-when-done') {
      options.keepOpen = false;
    } else if (arg === '--keep-open') {
      options.keepOpen = true;
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }

  if (!Number.isFinite(options.limit) || options.limit <= 0) {
    options.limit = DEFAULT_LIMIT;
  }
  options.limit = Math.min(options.limit, DEFAULT_LIMIT);
  if (!['text', 'jsonl'].includes(options.eventMode)) {
    throw new Error('--event-mode 只支持 text 或 jsonl');
  }
  if (!Number.isInteger(options.gateMaxRetries) || options.gateMaxRetries < 0 || options.gateMaxRetries > 5) {
    throw new Error('--gate-max-retries 必须是 0-5 的整数');
  }
  if (!Number.isInteger(options.gateTimeoutMs) || options.gateTimeoutMs < 0) {
    throw new Error('--gate-timeout-ms 必须是大于等于 0 的整数');
  }
  if (!Number.isInteger(options.paceMinMs) || options.paceMinMs < 1000) {
    throw new Error('--pace-min-ms 必须是大于等于 1000 的整数');
  }
  if (!Number.isInteger(options.paceMaxMs) || options.paceMaxMs < options.paceMinMs) {
    throw new Error('--pace-max-ms 必须是大于等于 --pace-min-ms 的整数');
  }
  options.gateScreenshotDir ??= path.join(options.outputDir, 'gates');
  return options;
}

export function createPaceController({
  minMs = DEFAULT_PACE_MIN_MS,
  maxMs = DEFAULT_PACE_MAX_MS,
  disabled = false,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random = Math.random
} = {}) {
  return {
    async wait() {
      if (disabled) {
        return 0;
      }
      const span = Math.max(0, maxMs - minMs);
      const delay = minMs + Math.round(span * random());
      await sleep(delay);
      now();
      return delay;
    }
  };
}

export function detectAccessGateFromSnapshot(snapshot) {
  const text = normalizeString(snapshot.text);
  const title = normalizeString(snapshot.title);
  const combined = `${title}\n${text}`;
  const hasQrCandidate = Boolean(snapshot.hasQrCandidate);
  const hasGateText = /登录|扫码|二维码|验证码|身份验证|安全验证|权限验证/.test(combined);
  const hasBlockedText = /访问受限|服务异常|系统繁忙|操作过于频繁|请稍后再试|无法访问|页面不存在|404/.test(combined);
  const hasVerificationText = /验证码|身份验证|安全验证|权限验证|verify|captcha/i.test(combined);
  const hasAccountText = snapshot.platform === 'douyin'
    ? /抖音号|粉丝|获赞|关注/.test(combined)
    : /小红书号|粉丝|获赞与收藏|获赞|关注|笔记/.test(combined);

  if (hasQrCandidate && hasGateText) {
    return {
      status: 'SCAN_QR_REQUIRED',
      action: 'SCAN_QR',
      reason: '页面需要扫码登录'
    };
  }
  if (hasVerificationText) {
    return {
      status: 'VERIFICATION_REQUIRED',
      reason: '页面需要验证码或身份验证'
    };
  }
  if (hasBlockedText) {
    return {
      status: 'ACCESS_BLOCKED',
      reason: '页面访问受限或服务异常'
    };
  }
  if (hasAccountText) {
    return {
      status: 'READY',
      reason: '页面包含账号主页特征'
    };
  }
  if (!combined.trim()) {
    return {
      status: 'UNKNOWN_GATE',
      reason: '页面内容为空，无法确认是否为账号主页'
    };
  }
  return {
    status: 'UNKNOWN_GATE',
    reason: '页面内容不符合账号主页特征'
  };
}

export function emitStructuredEvent(options, event) {
  const writer = options.writeStdout ?? ((line) => process.stdout.write(`${line}\n`));
  const sanitized = sanitizeEvent(event);
  if (options.eventMode === 'jsonl') {
    writer(JSON.stringify(sanitized));
    return;
  }
  const parts = [
    sanitized.type,
    sanitized.message,
    sanitized.screenshotPath ? `截图：${sanitized.screenshotPath}` : '',
    sanitized.reportPath ? `报告：${sanitized.reportPath}` : ''
  ].filter(Boolean);
  writer(parts.join(' | '));
}

function sanitizeEvent(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeEvent(entry));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !SENSITIVE_EVENT_KEYS.has(key))
      .map(([key, entry]) => [key, sanitizeEvent(entry)])
  );
}

function writeInfo(options, message) {
  if (options.eventMode === 'jsonl') {
    process.stderr.write(`${message}\n`);
    return;
  }
  process.stdout.write(`${message}\n`);
}

async function handleAccessGate(page, platform, options, pace) {
  let loginState = 'anonymous';
  for (let attempt = 0; attempt <= options.gateMaxRetries; attempt += 1) {
    await pace.wait('readAccessGateSnapshot');
    const snapshot = await readAccessGateSnapshot(page, platform);
    const gate = detectAccessGateFromSnapshot(snapshot);
    if (gate.status === 'READY') {
      return loginState;
    }

    const screenshotPath = await captureGateScreenshot(page, options, platform, gate.status);
    if (gate.status === 'SCAN_QR_REQUIRED' && options.waitLogin) {
      emitStructuredEvent(options, {
        type: 'ACTION_REQUIRED',
        action: 'SCAN_QR',
        platform,
        screenshotPath,
        message: '请使用对应平台 App 扫码登录，完成后回复：已登录'
      });
      const resumed = await waitForResume(options);
      if (!resumed) {
        emitStructuredEvent(options, {
          type: 'ACCESS_BLOCKED',
          platform,
          screenshotPath,
          message: '等待用户扫码确认超时，无法继续采集。'
        });
        throw new Error('等待用户扫码确认超时，无法继续采集。');
      }
      loginState = 'manual-login';
      continue;
    }

    emitStructuredEvent(options, {
      type: 'ACCESS_BLOCKED',
      platform,
      screenshotPath,
      message: `${gate.reason}，无法继续采集。`
    });
    throw new Error(`${gate.reason}，无法继续采集。`);
  }
  const screenshotPath = await captureGateScreenshot(page, options, platform, 'access-blocked');
  emitStructuredEvent(options, {
    type: 'ACCESS_BLOCKED',
    platform,
    screenshotPath,
    message: '达到扫码重试上限，页面仍未进入正确账号主页，无法继续采集。'
  });
  throw new Error('达到扫码重试上限，页面仍未进入正确账号主页，无法继续采集。');
}

async function readAccessGateSnapshot(page, platform) {
  return page.evaluate((currentPlatform) => {
    const text = document.body?.innerText ?? '';
    const qrCandidates = Array.from(document.querySelectorAll('canvas,img,[class],[id],[aria-label]'));
    const hasQrCandidate = qrCandidates.some((element) => {
      const attrs = [
        element.getAttribute('class'),
        element.getAttribute('id'),
        element.getAttribute('alt'),
        element.getAttribute('aria-label'),
        element.getAttribute('src')
      ].filter(Boolean).join(' ');
      return /qr|qrcode|二维码|扫码/i.test(attrs);
    }) || /扫码登录|二维码/.test(text);
    return {
      platform: currentPlatform,
      url: window.location.href,
      title: document.title,
      text,
      hasQrCandidate
    };
  }, platform);
}

async function captureGateScreenshot(page, options, platform, status) {
  await mkdir(options.gateScreenshotDir, { recursive: true });
  const filename = `${sanitizeFilePart(platform)}-${sanitizeFilePart(status)}-${formatTimestampForFile(formatCurrentShanghaiTime())}.png`;
  const screenshotPath = path.join(options.gateScreenshotDir, filename);
  try {
    await page.screenshot({ path: screenshotPath, fullPage: false });
    return screenshotPath;
  } catch {
    return null;
  }
}

async function waitForResume(options) {
  const rl = readline.createInterface({ input: process.stdin, output: options.eventMode === 'jsonl' ? process.stderr : process.stdout });
  try {
    const question = options.eventMode === 'jsonl' ? '' : '确认已完成扫码登录后按 Enter：';
    if (options.gateTimeoutMs === 0) {
      await rl.question(question);
      return true;
    }
    const timeout = new Promise((resolve) => {
      setTimeout(() => resolve(false), options.gateTimeoutMs);
    });
    const answer = rl.question(question).then(() => true);
    return await Promise.race([answer, timeout]);
  } finally {
    rl.close();
  }
}

async function collectProfileReport(page, { platform, accountUrl, loginState, limit }) {
  const collectedAt = formatCurrentShanghaiTime();
  const pageData = await readPageData(page);
  const account = extractAccount(pageData.text, platform);
  const domContents = await extractDomContents(page, platform);
  const apiContents = platform === 'douyin' ? await fetchDouyinContents(page, accountUrl) : [];
  const contents = mergeUniqueContents([...apiContents, ...domContents]).slice(0, limit);

  for (const content of contents) {
    if (platform === 'xiaohongshu' && !content.publishTime) {
      const decoded = decodeXhsNoteIdTimestamp(content.contentId);
      if (decoded.iso) {
        content.publishTime = decoded.iso;
        content.sources = { ...(content.sources ?? {}), publishTime: decoded.source };
      }
    }
    applyContentFieldStatuses(content, platform);
    content.topComments = content.topComments ?? [];
  }

  return {
    platform,
    accountUrl,
    collectedAt,
    loginState,
    account,
    contents,
    quality: {
      missingFields: collectMissingFields(account, contents),
      warnings: buildWarnings(platform, contents)
    }
  };
}

async function readPageData(page) {
  return page.evaluate(() => {
    const candidates = [
      '__INITIAL_STATE__',
      '__INITIAL_DATA__',
      'RENDER_DATA',
      '__STORE__'
    ];
    const state = {};
    for (const key of candidates) {
      if (Object.prototype.hasOwnProperty.call(window, key)) {
        state[key] = window[key];
      }
    }
    return {
      text: document.body?.innerText ?? '',
      state
    };
  });
}

function extractAccount(text, platform) {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const displayName = lines[0] ?? '';
  const idLabel = platform === 'douyin' ? '抖音号' : '小红书号';
  const platformUserId = matchAfterLabel(text, idLabel) ?? matchAfterLabel(text, '号') ?? '';

  return {
    displayName,
    platformUserId,
    followerCount: findMetricNearLabels(text, ['粉丝']),
    likedCount: findMetricNearLabels(text, ['获赞与收藏', '获赞', '赞']),
    followingCount: findMetricNearLabels(text, ['关注']),
    bio: extractBio(lines, platformUserId)
  };
}

async function extractDomContents(page, platform) {
  const items = await page.evaluate((currentPlatform) => {
    const anchors = Array.from(document.querySelectorAll('a[href]'));
    const patterns = currentPlatform === 'xiaohongshu'
      ? ['/explore/', '/discovery/item/', '/search_result/']
      : ['/video/', '/note/', '/user/'];

    return anchors
      .map((anchor) => {
        const href = anchor.href;
        const text = (anchor.innerText || anchor.getAttribute('aria-label') || '').trim();
        return { href, text };
      })
      .filter((item) => patterns.some((pattern) => item.href.includes(pattern)))
      .map((item) => ({
        title: item.text.split('\n').find(Boolean) || '',
        contentId: extractContentIdFromUrl(item.href, currentPlatform),
        url: item.href,
        publishTime: null,
        likeCount: null,
        commentCount: null,
        collectCount: null,
        shareCount: null,
        topComments: [],
        sources: { metrics: 'dom' }
      }));
  }, platform);

  return mergeUniqueContents(items);
}

async function fetchDouyinContents(page, accountUrl) {
  const secUserId = extractDouyinSecUserId(accountUrl);
  if (!secUserId) {
    return [];
  }

  try {
    return await page.evaluate(async (id) => {
      const params = new URLSearchParams({
        device_platform: 'webapp',
        aid: '6383',
        channel: 'channel_pc_web',
        sec_user_id: id,
        max_cursor: '0',
        count: '18',
        publish_video_strategy_type: '2',
        pc_client_type: '1'
      });
      const response = await fetch(`/aweme/v1/web/aweme/post/?${params.toString()}`, {
        credentials: 'include'
      });
      if (!response.ok) {
        return [];
      }
      const payload = await response.json();
      return (payload.aweme_list ?? []).map((aweme) => ({
        title: aweme.desc || aweme.item_title || '',
        contentId: aweme.aweme_id || '',
        url: `https://www.douyin.com/video/${aweme.aweme_id}`,
        publishTime: aweme.create_time ? new Date(aweme.create_time * 1000).toISOString() : null,
        likeCount: aweme.statistics?.digg_count ?? null,
        commentCount: aweme.statistics?.comment_count ?? null,
        collectCount: aweme.statistics?.collect_count ?? null,
        shareCount: aweme.statistics?.share_count ?? null,
        topComments: [],
        sources: {
          publishTime: 'page_api',
          metrics: 'page_api',
          comments: 'missing'
        }
      }));
    }, secUserId);
  } catch {
    return [];
  }
}

function collectMissingFields(account, contents) {
  const missing = [];
  for (const [key, label] of [
    ['displayName', '账号昵称'],
    ['platformUserId', '平台账号 ID'],
    ['followerCount', '粉丝数'],
    ['likedCount', '获赞'],
    ['followingCount', '关注数'],
    ['bio', '个性签名/简介']
  ]) {
    if (account[key] === null || account[key] === undefined || account[key] === '') {
      missing.push(label);
    }
  }
  contents.forEach((content, index) => {
    for (const field of REQUIRED_CONTENT_FIELDS) {
      if (isMissingRequiredValue(content[field])) {
        const reason = content.fieldStatuses?.[field] ?? '字段不可见';
        missing.push(`内容 ${index + 1} ${field}：${reason}`);
      }
    }
    if (!content.topComments || content.topComments.length === 0) {
      missing.push(`内容 ${index + 1} 评论 Top 5：${content.commentMissingReason ?? 'missing'}`);
    }
  });
  return missing;
}

function buildWarnings(platform, contents) {
  const warnings = [];
  if (platform === 'douyin') {
    warnings.push('抖音 play_count 可能返回 0 或被脱敏，v1 不纳入核心报告。');
  }
  if (contents.length < DEFAULT_LIMIT) {
    warnings.push(`最新内容不足 ${DEFAULT_LIMIT} 条，已按实际采集数量输出。`);
  }
  return warnings;
}

function extractDouyinSecUserId(accountUrl) {
  try {
    const url = new URL(accountUrl);
    const parts = url.pathname.split('/').filter(Boolean);
    const userIndex = parts.indexOf('user');
    return userIndex >= 0 ? parts[userIndex + 1] : '';
  } catch {
    return '';
  }
}

function extractContentIdFromUrl(url, platform) {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (platform === 'douyin') {
      const videoIndex = parts.indexOf('video');
      return videoIndex >= 0 ? parts[videoIndex + 1] ?? '' : '';
    }
    return parts.at(-1) ?? '';
  } catch {
    return '';
  }
}

function matchAfterLabel(text, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = text.match(new RegExp(`${escaped}[:：]?\\s*([^\\n\\s]+)`));
  return match?.[1] ?? null;
}

function findMetricNearLabels(text, labels) {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const after = text.match(new RegExp(`${escaped}\\s*([0-9.,万亿wkWK]+)`));
    if (after) {
      return normalizeMetric(after[1]);
    }
    const before = text.match(new RegExp(`([0-9.,万亿wkWK]+)\\s*${escaped}`));
    if (before) {
      return normalizeMetric(before[1]);
    }
  }
  return null;
}

function extractBio(lines, platformUserId) {
  const filtered = lines.filter((line) => {
    if (!line || line === platformUserId) {
      return false;
    }
    return !/(粉丝|获赞|关注|小红书号|抖音号|IP属地|私信|关注)/.test(line);
  });
  return filtered.slice(1, 3).join(' ').trim();
}

function normalizeString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function sanitizeFilePart(value) {
  return String(value)
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'unknown';
}

function formatTimestampForFile(timestamp) {
  const direct = String(timestamp).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (direct) {
    return `${direct[1]}${direct[2]}${direct[3]}-${direct[4]}${direct[5]}${direct[6]}`;
  }
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return 'unknown-time';
  }
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z').slice(0, 15);
}

function formatCurrentShanghaiTime() {
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  return `${formatter.format(new Date()).replace(' ', 'T')}+08:00`;
}

function formatLoginState(loginState) {
  return {
    anonymous: '匿名',
    'manual-login': '用户扫码登录',
    'reused-session': '复用登录态'
  }[loginState] ?? displayValue(loginState);
}

function displayValue(value) {
  if (value === null || value === undefined || value === '') {
    return '不可见';
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? value.join('、') : '无';
  }
  return String(value);
}

function displayContentField(content, field) {
  const value = content[field];
  if (!isMissingRequiredValue(value)) {
    return displayValue(value);
  }
  const reason = content.fieldStatuses?.[field];
  return reason ? `不可见（${reason}）` : '不可见';
}

function isMissingRequiredValue(value) {
  return value === null || value === undefined || value === '';
}

function applyContentFieldStatuses(content, platform) {
  content.fieldStatuses = { ...(content.fieldStatuses ?? {}) };
  for (const field of REQUIRED_CONTENT_FIELDS) {
    if (!isMissingRequiredValue(content[field]) || content.fieldStatuses[field]) {
      continue;
    }
    content.fieldStatuses[field] = inferRequiredFieldMissingReason(content, platform, field);
  }
  if (!content.topComments || content.topComments.length === 0) {
    content.commentMissingReason ??= inferCommentMissingReason(content);
  }
}

function inferRequiredFieldMissingReason(content, platform, field) {
  if (field === 'publishTime') {
    return platform === 'xiaohongshu' ? '详情页不可访问' : '字段被平台脱敏';
  }
  if (content.sources?.metrics === 'dom') {
    return '页面未渲染';
  }
  if (content.sources?.metrics === 'page_api') {
    return '接口受限';
  }
  return platform === 'douyin' ? '接口受限' : '字段被平台脱敏';
}

function inferCommentMissingReason(content) {
  if (content.sources?.comments === 'missing') {
    return '接口受限';
  }
  return '页面未渲染';
}

function collectContentFieldMissingDetails(contents = []) {
  return contents.flatMap((content, index) => (
    REQUIRED_CONTENT_FIELDS
      .filter((field) => isMissingRequiredValue(content[field]))
      .map((field) => `内容 ${index + 1} ${field}：${content.fieldStatuses?.[field] ?? '字段不可见'}`)
  ));
}

function formatList(values) {
  return Array.isArray(values) && values.length > 0 ? values.join('；') : '无';
}

function formatSources(report) {
  const sources = new Set();
  for (const content of report.contents ?? []) {
    for (const source of Object.values(content.sources ?? {})) {
      sources.add(source);
    }
  }
  return sources.size > 0 ? Array.from(sources).join('、') : '页面可见数据和脚本归一化结果';
}

function escapeTable(value) {
  return displayValue(value).replace(/\|/g, '\\|').replace(/\n/g, '<br>');
}

function escapeMarkdown(value) {
  return displayValue(value).replace(/\n/g, ' ');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

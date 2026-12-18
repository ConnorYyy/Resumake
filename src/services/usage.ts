/**
 * 匿名的功能使用计数。
 *
 * 只上报事件名和入口渠道，**不包含**任何简历内容、表单字段、照片、Cookie
 * 或用户标识。实现上把两者放进请求路径发给自己的 Worker
 * （见 worker/index.ts），由 Cloudflare 的边缘统计记录，数据留在站主自己的账号内。
 *
 * 渠道在浏览器里就从 document.referrer 归成固定标签（chatgpt / google / direct …），
 * 完整来源地址和 URL 都不会离开本机。这样既能算出「哪个入口带来了编辑和导出」，
 * 又不需要在服务端存任何会话或身份。
 *
 * 导出事件额外带一个随机的会话 ID（只存在当前标签页，关闭即失效），
 * 用于区分「导出次数」和「导出用户数」，同样不含任何简历内容。
 *
 * 统计永远不能影响用户操作，因此这里全部静默处理：
 * 失败、被拦截、离线，都不抛错也不提示。
 */

const ENDPOINT = '/api/event/';

export type UsageEvent =
  | 'editor_open'
  | 'export'
  | 'export_done'
  | 'ai_use'
  | 'ai_error'
  | 'landing_error'
  | 'preview_view'
  | 'download_html'
  | 'ai_success'
  | 'feedback_sent'
  | 'draft_stage'
  | 'draft_stage_error';

/** 入口渠道，必须与 worker/index.ts 的 ALLOWED_EVENT_CHANNELS 保持一致。 */
export type UsageChannel =
  | 'direct'
  | 'internal'
  | 'chatgpt'
  | 'perplexity'
  | 'claude'
  | 'copilot'
  | 'gemini'
  | 'google'
  | 'bing'
  | 'duckduckgo'
  | 'yandex'
  | 'wechat'
  | 'x'
  | 'linkedin'
  | 'reddit'
  | 'facebook'
  | 'other';

/**
 * referrer 主机 → 渠道。只列真正会带来访问的来源；
 * 匹配按域名后缀进行，所以 www./m./l. 等子域会自动命中。
 */
const CHANNEL_HOSTS: ReadonlyArray<readonly [UsageChannel, readonly string[]]> = [
  ['chatgpt', ['chatgpt.com', 'chat.openai.com']],
  ['perplexity', ['perplexity.ai']],
  ['claude', ['claude.ai']],
  ['copilot', ['copilot.microsoft.com']],
  ['gemini', ['gemini.google.com']],
  ['bing', ['bing.com']],
  ['duckduckgo', ['duckduckgo.com']],
  ['yandex', ['yandex.com', 'yandex.ru', 'ya.ru']],
  ['wechat', ['weixin.qq.com', 'wechat.com']],
  ['x', ['x.com', 'twitter.com', 't.co']],
  ['linkedin', ['linkedin.com', 'lnkd.in']],
  ['reddit', ['reddit.com', 'redd.it']],
  ['facebook', ['facebook.com', 'fb.com', 'instagram.com']],
];

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** google.com / www.google.co.uk / google.com.hk / google.de … */
function isGoogleHost(host: string): boolean {
  return /(?:^|\.)google\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host);
}

/**
 * 把 referrer 归类成固定渠道标签。
 *
 * 纯函数，便于测试；不会发起任何网络请求。
 * - 没有 referrer：微信内置浏览器会剥掉它，所以先看 UA；
 * - 同站跳转归为 internal，不计入外链渠道；
 * - 其余未知来源归为 other。
 */
export function classifyChannel(referrer: string, userAgent: string, selfHost: string): UsageChannel {
  let host = '';
  try {
    host = referrer ? new URL(referrer).hostname.toLowerCase() : '';
  } catch {
    host = '';
  }

  if (!host) {
    return /MicroMessenger|WeChat/i.test(userAgent) ? 'wechat' : 'direct';
  }

  if (hostMatches(host, selfHost.toLowerCase())) return 'internal';

  // 先匹配具体产品（gemini.google.com 要归到 gemini，而不是 google）
  for (const [channel, domains] of CHANNEL_HOSTS) {
    if (domains.some((domain) => hostMatches(host, domain))) return channel;
  }

  if (isGoogleHost(host)) return 'google';

  return 'other';
}

/**
 * 首次接触渠道的会话内记忆键。
 *
 * 用户从 ChatGPT 落地后点进编辑器，此时 document.referrer 已经是本站，
 * 直接归类会得到 internal，渠道就丢了。所以在落地页把首次来源写进
 * sessionStorage（仅本标签页、关闭即清），后续事件继续沿用。
 * 里面只有固定标签，没有 URL、没有用户标识。
 */
const CHANNEL_KEY = 'resumake.channel';

/**
 * 会话级匿名 ID。
 *
 * 只存在当前标签页的 sessionStorage，关闭标签页即失效；不含姓名、邮箱或
 * 任何简历内容。导出事件会带上它，用来把「同一次访问里的多次导出」归到
 * 一起，从而区分「21 次导出」和「几个用户导出」。
 */
const SESSION_KEY = 'resumake.session';
const SESSION_RE = /^[0-9a-f]{12}$/;

/** 生成 12 位小写十六进制随机串（48 bit）。 */
export function createSessionId(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function sessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing && SESSION_RE.test(existing)) return existing;
    const id = createSessionId();
    sessionStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    // 存不了 sessionStorage 时仍返回一个临时 ID，只是无法跨页复用
    return createSessionId();
  }
}

function isUsageChannel(value: string): value is UsageChannel {
  return (
    value === 'direct' ||
    value === 'internal' ||
    value === 'chatgpt' ||
    value === 'perplexity' ||
    value === 'claude' ||
    value === 'copilot' ||
    value === 'gemini' ||
    value === 'google' ||
    value === 'bing' ||
    value === 'duckduckgo' ||
    value === 'yandex' ||
    value === 'wechat' ||
    value === 'x' ||
    value === 'linkedin' ||
    value === 'reddit' ||
    value === 'facebook' ||
    value === 'other'
  );
}

function readStoredChannel(): UsageChannel | null {
  try {
    const value = sessionStorage.getItem(CHANNEL_KEY);
    return value && isUsageChannel(value) ? value : null;
  } catch {
    return null;
  }
}

function writeStoredChannel(channel: UsageChannel): void {
  try {
    sessionStorage.setItem(CHANNEL_KEY, channel);
  } catch {
    /* 存不了就退回单次归类，不影响统计 */
  }
}

/**
 * 结合首次来源计算本次事件的渠道。
 *
 * - 外链 referrer（chatgpt / google …）以当前 referrer 为准，并覆盖记忆；
 * - 直接访问或站内跳转沿用本会话记住的渠道；
 * - 都没有时保持 direct / internal。
 *
 * 纯函数，方便测试。
 */
export function resolveChannel(fromReferrer: UsageChannel, stored: string | null): UsageChannel {
  const remembered = stored && isUsageChannel(stored) ? stored : null;
  if (fromReferrer === 'internal' || fromReferrer === 'direct') {
    return remembered ?? fromReferrer;
  }
  return fromReferrer;
}

/** 在落地页和事件里调用：算出首次接触渠道并记住它。 */
export function rememberChannel(): UsageChannel {
  const fromReferrer = classifyChannel(
    typeof document === 'undefined' ? '' : document.referrer,
    typeof navigator === 'undefined' ? '' : navigator.userAgent,
    typeof location === 'undefined' ? '' : location.hostname,
  );
  const channel = resolveChannel(fromReferrer, readStoredChannel());

  // internal 没有记忆价值，不覆盖已有渠道
  if (channel !== 'internal') writeStoredChannel(channel);
  return channel;
}

/**
 * 外部来源标签（?src=reddit / ?src=producthunt / ?src=wechat …）。
 *
 * 只保留小写字母、数字、下划线和连字符，最长 24 位，避免任意字符串进入
 * 事件路径。存在 sessionStorage 里，从落地页带到编辑器。
 */
const SOURCE_KEY = 'resumake.src';

export function sanitizeSource(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
}

export function rememberSource(): string {
  try {
    const fromUrl = sanitizeSource(new URLSearchParams(location.search).get('src') ?? '');
    if (fromUrl) {
      sessionStorage.setItem(SOURCE_KEY, fromUrl);
      return fromUrl;
    }
    const stored = sessionStorage.getItem(SOURCE_KEY);
    return stored ? sanitizeSource(stored) : '';
  } catch {
    return '';
  }
}

/**
 * 自动化环境识别。
 *
 * 站点上线后一直有云厂商的无头浏览器（Puppeteer 类）每天定时打开首页和编辑器，
 * 它们会执行 JS，因此也会触发 editor_open —— 让「编辑器打开」这个数字失真。
 * navigator.webdriver 是浏览器对自动化驱动的标准标记，真人浏览器不会为 true，
 * 所以用它把这类流量排除掉（同时也排除 UA 里带 HeadlessChrome 的客户端）。
 */
function isAutomatedClient(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (navigator.webdriver) return true;
  return /HeadlessChrome|PhantomJS|Puppeteer|Playwright/i.test(navigator.userAgent);
}

export function trackUsage(event: UsageEvent): void {
  // 本地开发时没有这个接口，直接跳过，避免控制台出现无意义的 404
  if (!import.meta.env.PROD) return;

  // 无头浏览器 / 自动化脚本的"使用"不是真人使用，不计入
  if (isAutomatedClient()) return;

  try {
    const base = `${ENDPOINT}${event}/${rememberChannel()}`;
    // 只给导出事件加会话 ID：路径基数最低，又能把同一次访问里的多次导出归并
    const withSession = event === 'export' || event === 'export_done';
    let url = withSession ? `${base}/${sessionId()}` : base;
    const source = rememberSource();
    if (source) url += `/s-${source}`;

    if (typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(url)) {
      // sendBeacon 在页面卸载时也能送达，且不会阻塞主线程
      return;
    }

    void fetch(url, { method: 'POST', keepalive: true }).catch(() => undefined);
  } catch {
    /* 统计失败不影响使用 */
  }
}

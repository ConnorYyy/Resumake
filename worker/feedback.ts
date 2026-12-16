/**
 * 用户意见收集。
 *
 * 站点没有数据库：反馈通过 Cloudflare Email Service 直接发到站主邮箱，
 * 服务端不落盘。只转发用户主动填写的文字、可选邮箱和来源页面，
 * 不附带 IP、User-Agent 或任何简历内容。
 *
 * 免费版 Cloudflare 只能发到账号内已验证的 destination address，
 * 对应 wrangler.toml 里的 FEEDBACK_EMAIL 绑定。
 */

const DESTINATION = 'connoryang222@gmail.com';
const FROM = 'feedback@send.resumake.online';

/** 与 wrangler.toml 的 send_email 绑定对应，仅声明用到的方法。 */
export interface FeedbackEmailBinding {
  send(message: {
    to: string;
    from: { email: string; name: string };
    subject: string;
    text: string;
    replyTo?: string;
  }): Promise<{ messageId: string }>;
}

/** 与 wrangler.toml 的 FEEDBACK_RATE_LIMITER 绑定对应。 */
export interface FeedbackRateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface FeedbackEnv {
  FEEDBACK_EMAIL?: FeedbackEmailBinding;
  FEEDBACK_RATE_LIMITER?: FeedbackRateLimiter;
}

const MAX_BODY_BYTES = 16_384;
const MAX_MESSAGE = 2_000;
const MIN_MESSAGE = 10;
const MAX_EMAIL = 254;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function html(body: string, status = 200): Response {
  return new Response(`<!doctype html><meta charset="utf-8"><title>Resumake</title>${body}`, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** 只保留路径，去掉查询串和片段；不是站内路径就丢弃。 */
function cleanPage(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().slice(0, 200);
  if (!trimmed.startsWith('/')) return '';
  return trimmed.split(/[?#]/)[0];
}

/** 统一换行、去掉首尾空白，并限制长度。 */
function cleanMessage(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').trim().slice(0, MAX_MESSAGE + 1);
}

async function readFields(
  request: Request,
): Promise<{ fields: Record<string, unknown> } | { status: number; error: string }> {
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) return { status: 413, error: 'too_large' };

  let body: string;
  try {
    body = await request.text();
  } catch {
    return { status: 400, error: 'bad_body' };
  }
  if (body.length > MAX_BODY_BYTES) return { status: 413, error: 'too_large' };

  if (type === 'application/json') {
    try {
      const parsed: unknown = JSON.parse(body);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { status: 400, error: 'bad_body' };
      }
      return { fields: parsed as Record<string, unknown> };
    } catch {
      return { status: 400, error: 'bad_json' };
    }
  }

  if (type === 'application/x-www-form-urlencoded') {
    return { fields: Object.fromEntries(new URLSearchParams(body)) };
  }

  return { status: 415, error: 'unsupported_content_type' };
}

export async function handleFeedback(request: Request, env: FeedbackEnv): Promise<Response> {
  const parsed = await readFields(request);
  if ('error' in parsed) return json({ error: parsed.error }, parsed.status);

  const fields = parsed.fields;

  // 机器人常会填隐藏字段：假装成功，不发送、不写日志
  if (typeof fields.website === 'string' && fields.website.trim() !== '') {
    return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  }

  const message = cleanMessage(fields.message);
  const length = [...message].length;
  if (length < MIN_MESSAGE) return json({ error: 'message_too_short' }, 400);
  if (length > MAX_MESSAGE) return json({ error: 'message_too_long' }, 400);

  const rawEmail = typeof fields.email === 'string' ? fields.email.trim() : '';
  if (rawEmail && (rawEmail.length > MAX_EMAIL || !EMAIL_RE.test(rawEmail))) {
    return json({ error: 'invalid_email' }, 400);
  }

  const page = cleanPage(fields.page);
  const locale = typeof fields.locale === 'string' && fields.locale.toLowerCase().startsWith('zh') ? 'zh' : 'en';

  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (env.FEEDBACK_RATE_LIMITER) {
    try {
      const { success } = await env.FEEDBACK_RATE_LIMITER.limit({ key: `feedback:${ip}` });
      if (!success) return json({ error: 'rate_limited' }, 429);
    } catch {
      // 限流器故障不应让反馈入口完全不可用
    }
  }

  if (!env.FEEDBACK_EMAIL) {
    return json({ error: 'feedback_unavailable' }, 503);
  }

  const firstLine = message.replace(/\s+/g, ' ').slice(0, 60);
  const text = [
    'New feedback from resumake.online',
    '',
    message,
    '',
    '---',
    `Page: ${page || 'unknown'}`,
    `Language: ${locale}`,
    `Reply to: ${rawEmail || 'not provided'}`,
    `Sent: ${new Date().toISOString()}`,
  ].join('\n');

  try {
    await env.FEEDBACK_EMAIL.send({
      to: DESTINATION,
      from: { email: FROM, name: 'Resumake feedback' },
      replyTo: rawEmail || undefined,
      subject: `[Resumake feedback] ${firstLine}`,
      text,
    });
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
    console.error('feedback send failed', code);
    return json({ error: 'feedback_failed' }, 503);
  }

  // 没有 JS 的表单提交：返回一个可读的感谢页，而不是空白 204
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type === 'application/x-www-form-urlencoded') {
    return html(
      locale === 'zh'
        ? '<h1>谢谢，反馈已发送。</h1><p><a href="/zh/">返回首页</a></p>'
        : '<h1>Thanks — your feedback has been sent.</h1><p><a href="/">Back to home</a></p>',
    );
  }

  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}

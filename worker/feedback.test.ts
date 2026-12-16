import { describe, expect, it } from 'vitest';
import { handleFeedback, type FeedbackEmailBinding, type FeedbackEnv } from './feedback';

type Sent = Parameters<FeedbackEmailBinding['send']>[0];

const makeEnv = (options: { rateLimit?: boolean; withEmail?: boolean } = {}) => {
  const sent: Sent[] = [];
  const env: FeedbackEnv = {
    FEEDBACK_RATE_LIMITER: {
      async limit() {
        return { success: options.rateLimit ?? true };
      },
    },
  };
  if (options.withEmail !== false) {
    env.FEEDBACK_EMAIL = {
      async send(message) {
        sent.push(message);
        return { messageId: 'test' };
      },
    };
  }
  return { env, sent };
};

const postJson = (body: unknown) =>
  new Request('https://resumake.online/api/feedback', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
    body: JSON.stringify(body),
  });

const valid = {
  message: 'The export button did not respond on Safari 15. Please check it.',
  email: 'user@example.com',
  page: '/app/',
  locale: 'en',
};

describe('反馈接口', () => {
  it('合法反馈会发送邮件并返回 204', async () => {
    const { env, sent } = makeEnv();
    const res = await handleFeedback(postJson(valid), env);

    expect(res.status).toBe(204);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('connoryang222@gmail.com');
    expect(sent[0].from.email).toBe('feedback@send.resumake.online');
    expect(sent[0].replyTo).toBe('user@example.com');
    expect(sent[0].text).toContain(valid.message);
    expect(sent[0].text).toContain('Page: /app/');
    expect(sent[0].subject).toContain('[Resumake feedback]');
  });

  it('拒绝过短的留言', async () => {
    const { env, sent } = makeEnv();
    const res = await handleFeedback(postJson({ ...valid, message: '太短' }), env);
    expect(res.status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('拒绝格式不对的邮箱', async () => {
    const { env, sent } = makeEnv();
    const res = await handleFeedback(postJson({ ...valid, email: 'not-an-email' }), env);
    expect(res.status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('蜜罐被填写时静默丢弃', async () => {
    const { env, sent } = makeEnv();
    const res = await handleFeedback(postJson({ ...valid, website: 'https://spam.example' }), env);
    expect(res.status).toBe(204);
    expect(sent).toHaveLength(0);
  });

  it('触发限流时返回 429 且不发送', async () => {
    const { env, sent } = makeEnv({ rateLimit: false });
    const res = await handleFeedback(postJson(valid), env);
    expect(res.status).toBe(429);
    expect(sent).toHaveLength(0);
  });

  it('没有邮件绑定时返回 503', async () => {
    const { env } = makeEnv({ withEmail: false });
    const res = await handleFeedback(postJson(valid), env);
    expect(res.status).toBe(503);
  });

  it('支持无 JS 的表单提交并返回感谢页', async () => {
    const { env, sent } = makeEnv();
    const body = new URLSearchParams({
      message: valid.message,
      email: '',
      page: '/zh/',
      locale: 'zh',
    }).toString();
    const res = await handleFeedback(
      new Request('https://resumake.online/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
      }),
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('谢谢');
    expect(sent).toHaveLength(1);
    expect(sent[0].replyTo).toBeUndefined();
  });

  it('拒绝过大的请求体', async () => {
    const { env, sent } = makeEnv();
    const res = await handleFeedback(postJson({ ...valid, message: 'x'.repeat(17_000) }), env);
    expect(res.status).toBe(413);
    expect(sent).toHaveLength(0);
  });

  it('拒绝不支持的 content-type', async () => {
    const { env } = makeEnv();
    const res = await handleFeedback(
      new Request('https://resumake.online/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: 'hello',
      }),
      env,
    );
    expect(res.status).toBe(415);
  });
});

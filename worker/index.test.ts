import { describe, expect, it } from 'vitest';
import worker, { type Env } from './index';

const makeEnv = () => {
  const calls: string[] = [];
  const env = {
    ASSETS: {
      async fetch(request: Request) {
        calls.push(new URL(request.url).pathname);
        return new Response('asset', { status: 200 });
      },
    },
  } as unknown as Env;
  return { env, calls };
};

const get = (path: string) => new Request(`https://resumake.online${path}`);

describe('worker 路由', () => {
  it('已合并的旧页面 301 到保留页', async () => {
    const { env, calls } = makeEnv();
    const res = await worker.fetch(get('/resume-builder-without-email/'), env);
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://resumake.online/resume-builder-no-sign-up/');
    expect(calls).toEqual([]);
  });

  it('没有尾斜杠的旧地址也重定向', async () => {
    const { env } = makeEnv();
    const res = await worker.fetch(get('/resume-builder-without-email'), env);
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://resumake.online/resume-builder-no-sign-up/');
  });

  it('重定向保留查询串', async () => {
    const { env } = makeEnv();
    const res = await worker.fetch(get('/resume-builder-without-email/?from=old'), env);
    expect(res.headers.get('location')).toBe('https://resumake.online/resume-builder-no-sign-up/?from=old');
  });

  it('末尾带点或大写的旧地址也重定向', async () => {
    const { env } = makeEnv();
    const dotted = await worker.fetch(get('/resume-builder-without-email.'), env);
    expect(dotted.status).toBe(301);
    const upper = await worker.fetch(get('/RESUME-BUILDER-WITHOUT-EMAIL'), env);
    expect(upper.status).toBe(301);
  });

  it('保留页本身不重定向', async () => {
    const { env, calls } = makeEnv();
    const res = await worker.fetch(get('/resume-builder-no-sign-up/'), env);
    expect(res.status).toBe(200);
    expect(calls).toEqual(['/resume-builder-no-sign-up/']);
  });

  it('未知事件名落回静态资源', async () => {
    const { env, calls } = makeEnv();
    const res = await worker.fetch(new Request('https://resumake.online/api/event/whatever', { method: 'POST' }), env);
    expect(res.status).toBe(200);
    expect(calls).toEqual(['/api/event/whatever']);
  });

  it('白名单事件返回 204 且不计入静态资源', async () => {
    const { env, calls } = makeEnv();
    const res = await worker.fetch(new Request('https://resumake.online/api/event/export', { method: 'POST' }), env);
    expect(res.status).toBe(204);
    expect(calls).toEqual([]);
  });

  it('新增的匿名事件也在白名单内', async () => {
    const { env, calls } = makeEnv();
    for (const name of ['export_done', 'ai_use', 'ai_error', 'landing_error']) {
      const res = await worker.fetch(
        new Request(`https://resumake.online/api/event/${name}`, { method: 'POST' }),
        env,
      );
      expect(res.status).toBe(204);
    }
    expect(calls).toEqual([]);
  });

  it('新增的手动暂存事件也在白名单内', async () => {
    const { env, calls } = makeEnv();
    for (const name of ['draft_stage', 'draft_stage_error']) {
      const res = await worker.fetch(
        new Request(`https://resumake.online/api/event/${name}`, { method: 'POST' }),
        env,
      );
      expect(res.status).toBe(204);
    }
    expect(calls).toEqual([]);
  });

  it('带渠道后缀的事件返回 204', async () => {
    const { env, calls } = makeEnv();
    for (const channel of ['direct', 'chatgpt', 'google', 'wechat', 'internal']) {
      const res = await worker.fetch(
        new Request(`https://resumake.online/api/event/editor_open/${channel}`, { method: 'POST' }),
        env,
      );
      expect(res.status).toBe(204);
    }
    expect(calls).toEqual([]);
  });

  it('导出事件带合法会话 ID 时返回 204', async () => {
    const { env, calls } = makeEnv();
    const res = await worker.fetch(
      new Request('https://resumake.online/api/event/export/chatgpt/0123456789ab', { method: 'POST' }),
      env,
    );
    expect(res.status).toBe(204);
    expect(calls).toEqual([]);
  });

  it('会话 ID 格式不对时落回静态资源', async () => {
    const { env, calls } = makeEnv();
    for (const bad of ['0123456789AB', 'abc', '0123456789ab0']) {
      const res = await worker.fetch(
        new Request(`https://resumake.online/api/event/export/chatgpt/${bad}`, { method: 'POST' }),
        env,
      );
      expect(res.status).toBe(200);
    }
    expect(calls).toHaveLength(3);
  });

  it('反馈路由在缺少邮件绑定时返回 503', async () => {
    const { env, calls } = makeEnv();
    const res = await worker.fetch(
      new Request('https://resumake.online/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'This is a long enough feedback message.' }),
      }),
      env,
    );
    expect(res.status).toBe(503);
    expect(calls).toEqual([]);
  });

  it('反馈接口只接受 POST', async () => {
    const { env, calls } = makeEnv();
    const res = await worker.fetch(get('/api/feedback'), env);
    expect(res.status).toBe(405);
    expect(calls).toEqual([]);
  });

  it('渠道不在白名单时落回静态资源', async () => {
    const { env, calls } = makeEnv();
    const res = await worker.fetch(
      new Request('https://resumake.online/api/event/export/evil-channel', { method: 'POST' }),
      env,
    );
    expect(res.status).toBe(200);
    expect(calls).toEqual(['/api/event/export/evil-channel']);
  });

  it('多余路径段不会被计入统计', async () => {
    const { env, calls } = makeEnv();
    const res = await worker.fetch(
      new Request('https://resumake.online/api/event/export/chatgpt/extra', { method: 'POST' }),
      env,
    );
    expect(res.status).toBe(200);
    expect(calls).toEqual(['/api/event/export/chatgpt/extra']);
  });

  it('允许渠道和来源标签，导出事件可同时带会话 ID', async () => {
    const { env, calls } = makeEnv();
    const paths = [
      '/api/event/editor_open/direct/s-reddit',
      '/api/event/export/chatgpt/0123456789ab/s-producthunt',
      '/api/event/export_done/chatgpt/0123456789ab',
      '/api/event/preview_view/direct/s-wechat',
      '/api/event/feedback_sent/direct/s-newsletter',
    ];
    for (const path of paths) {
      const res = await worker.fetch(new Request(`https://resumake.online${path}`, { method: 'POST' }), env);
      expect(res.status, path).toBe(204);
    }
    expect(calls).toEqual([]);
  });

  it('来源标签不合法或位置不对时落回静态资源', async () => {
    const { env, calls } = makeEnv();
    const paths = [
      '/api/event/editor_open/direct/s-Reddit',
      '/api/event/editor_open/direct/s-reddit/0123456789ab',
      '/api/event/editor_open/direct/reddit',
      '/api/event/export/chatgpt/s-reddit/0123456789ab',
    ];
    for (const path of paths) {
      const res = await worker.fetch(new Request(`https://resumake.online${path}`, { method: 'POST' }), env);
      expect(res.status, path).toBe(200);
    }
    expect(calls).toHaveLength(4);
  });

  it('来源或会话 ID 缺少渠道，或会话 ID 用在非导出事件时落回静态资源', async () => {
    const { env, calls } = makeEnv();
    const paths = [
      '/api/event/editor_open//s-reddit',
      '/api/event/editor_open//0123456789ab',
      '/api/event/editor_open/direct/0123456789ab',
      '/api/event/ai_success/direct/0123456789ab',
    ];
    for (const path of paths) {
      const res = await worker.fetch(new Request(`https://resumake.online${path}`, { method: 'POST' }), env);
      expect(res.status, path).toBe(200);
    }
    expect(calls).toHaveLength(4);
  });
});

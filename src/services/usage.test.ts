import { describe, expect, it } from 'vitest';
import { classifyChannel, createSessionId, resolveChannel, sanitizeSource } from './usage';

const SELF = 'resumake.online';
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

describe('classifyChannel', () => {
  it('没有 referrer 时归为直接访问', () => {
    expect(classifyChannel('', CHROME_UA, SELF)).toBe('direct');
  });

  it('微信内置浏览器会剥掉 referrer，靠 UA 识别', () => {
    const wechatUa = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 MicroMessenger/8.0.47';
    expect(classifyChannel('', wechatUa, SELF)).toBe('wechat');
  });

  it('识别 AI 助手入口', () => {
    expect(classifyChannel('https://chatgpt.com/', CHROME_UA, SELF)).toBe('chatgpt');
    expect(classifyChannel('https://chat.openai.com/c/abc', CHROME_UA, SELF)).toBe('chatgpt');
    expect(classifyChannel('https://www.perplexity.ai/search?q=x', CHROME_UA, SELF)).toBe('perplexity');
    expect(classifyChannel('https://claude.ai/chat/1', CHROME_UA, SELF)).toBe('claude');
    expect(classifyChannel('https://copilot.microsoft.com/chats', CHROME_UA, SELF)).toBe('copilot');
    expect(classifyChannel('https://gemini.google.com/app', CHROME_UA, SELF)).toBe('gemini');
  });

  it('识别搜索引擎，包括各国域名', () => {
    expect(classifyChannel('https://www.google.com/search?q=x', CHROME_UA, SELF)).toBe('google');
    expect(classifyChannel('https://www.google.co.uk/search?q=x', CHROME_UA, SELF)).toBe('google');
    expect(classifyChannel('https://www.google.com.hk/', CHROME_UA, SELF)).toBe('google');
    expect(classifyChannel('https://www.bing.com/search?q=x', CHROME_UA, SELF)).toBe('bing');
    expect(classifyChannel('https://duckduckgo.com/', CHROME_UA, SELF)).toBe('duckduckgo');
    expect(classifyChannel('https://yandex.ru/search', CHROME_UA, SELF)).toBe('yandex');
  });

  it('识别社交与内容平台', () => {
    expect(classifyChannel('https://t.co/abc', CHROME_UA, SELF)).toBe('x');
    expect(classifyChannel('https://www.linkedin.com/feed/', CHROME_UA, SELF)).toBe('linkedin');
    expect(classifyChannel('https://www.reddit.com/r/resumes/', CHROME_UA, SELF)).toBe('reddit');
    expect(classifyChannel('https://l.instagram.com/', CHROME_UA, SELF)).toBe('facebook');
    expect(classifyChannel('https://weixin.qq.com/', CHROME_UA, SELF)).toBe('wechat');
  });

  it('同站跳转归为 internal', () => {
    expect(classifyChannel('https://resumake.online/zh/', CHROME_UA, SELF)).toBe('internal');
    expect(classifyChannel('https://www.resumake.online/', CHROME_UA, SELF)).toBe('internal');
  });

  it('未知外链归为 other，坏 URL 不抛错', () => {
    expect(classifyChannel('https://example.com/post', CHROME_UA, SELF)).toBe('other');
    expect(classifyChannel('not a url', CHROME_UA, SELF)).toBe('direct');
  });

  it('不会把相似域名误判成已知渠道', () => {
    expect(classifyChannel('https://notgoogle.com/', CHROME_UA, SELF)).toBe('other');
    expect(classifyChannel('https://chatgpt.com.evil.example/', CHROME_UA, SELF)).toBe('other');
  });
});

describe('sanitizeSource', () => {
  it('只保留小写字母数字下划线和连字符', () => {
    expect(sanitizeSource(' Reddit ')).toBe('reddit');
    expect(sanitizeSource('Product-Hunt_2026')).toBe('product-hunt_2026');
    expect(sanitizeSource('a/b?c=1')).toBe('abc1');
  });

  it('限制最大长度并处理空值', () => {
    expect(sanitizeSource('')).toBe('');
    expect(sanitizeSource('x'.repeat(40))).toHaveLength(24);
  });
});

describe('createSessionId', () => {
  it('生成 12 位小写十六进制 ID', () => {
    for (let i = 0; i < 20; i++) {
      expect(createSessionId()).toMatch(/^[0-9a-f]{12}$/);
    }
  });
});

describe('resolveChannel（会话内首次接触）', () => {
  it('外链 referrer 覆盖旧记忆', () => {
    expect(resolveChannel('chatgpt', 'google')).toBe('chatgpt');
  });

  it('站内跳转沿用首次接触渠道', () => {
    expect(resolveChannel('internal', 'chatgpt')).toBe('chatgpt');
    expect(resolveChannel('internal', 'google')).toBe('google');
  });

  it('直接访问也沿用本会话记住的渠道', () => {
    expect(resolveChannel('direct', 'chatgpt')).toBe('chatgpt');
  });

  it('没有记忆时保持 direct / internal', () => {
    expect(resolveChannel('direct', null)).toBe('direct');
    expect(resolveChannel('internal', null)).toBe('internal');
  });

  it('忽略被篡改的记忆值', () => {
    expect(resolveChannel('direct', 'evil-channel')).toBe('direct');
    expect(resolveChannel('internal', '')).toBe('internal');
  });
});

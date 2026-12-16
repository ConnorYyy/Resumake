import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectPrintBrowser } from './browser';

const stub = (userAgent: string, platform = 'Win32', maxTouchPoints = 0) => {
  vi.stubGlobal('navigator', { userAgent, platform, maxTouchPoints });
};

afterEach(() => vi.unstubAllGlobals());

describe('detectPrintBrowser', () => {
  it('识别 macOS Safari', () => {
    stub(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.2 Safari/605.1.15',
      'MacIntel',
    );
    expect(detectPrintBrowser()).toBe('safari');
  });

  it('识别 Chrome / Edge / Opera', () => {
    stub('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36');
    expect(detectPrintBrowser()).toBe('chromium');

    stub(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0',
    );
    expect(detectPrintBrowser()).toBe('chromium');

    stub(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 OPR/120.0.0.0',
    );
    expect(detectPrintBrowser()).toBe('chromium');
  });

  it('识别 Firefox', () => {
    stub('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0');
    expect(detectPrintBrowser()).toBe('firefox');
  });

  it('识别 iPhone / iPad，包括 iPadOS 的 MacIntel 伪装', () => {
    stub(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1',
      'iPhone',
      5,
    );
    expect(detectPrintBrowser()).toBe('ios');

    stub(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      'MacIntel',
      5,
    );
    expect(detectPrintBrowser()).toBe('ios');
  });

  it('iOS 上的 Chrome / Firefox 也走系统打印面板', () => {
    stub(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/128.0 Mobile/15E148 Safari/604.1',
      'iPhone',
      5,
    );
    expect(detectPrintBrowser()).toBe('ios');

    stub(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/128.0 Mobile/15E148 Safari/605.1.15',
      'iPhone',
      5,
    );
    expect(detectPrintBrowser()).toBe('ios');
  });

  it('未知浏览器回退到 other', () => {
    stub('SomeCustomBrowser/1.0');
    expect(detectPrintBrowser()).toBe('other');
  });
});

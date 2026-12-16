/**
 * 导出 PDF 依赖浏览器原生的打印对话框。
 * 桌面 Chrome / Safari / Edge 都正常，但常见 App 内置 WebView 往往没有
 * `window.print()`，或者点了没有任何反应。这里做能力探测，交给 App.vue
 * 决定是直接打印还是给出降级方案。
 */

const IN_APP_BROWSER =
  /MicroMessenger|Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|Line\/|KAKAOTALK|Snapchat|Pinterest/i;

export function isInAppBrowser(): boolean {
  return typeof navigator !== 'undefined' && IN_APP_BROWSER.test(navigator.userAgent);
}

export function canPrint(): boolean {
  return typeof window !== 'undefined' && typeof window.print === 'function';
}

/**
 * 打印对话框因浏览器而异：Safari 叫 "PDF → Save as PDF"，
 * Chrome/Edge 叫 "Destination → Save as PDF"，iPhone 则藏在分享菜单里。
 * 导出说明按这个结果切换，避免给 Safari 用户看 Chrome 的按钮名。
 */
export type PrintBrowser = 'safari' | 'ios' | 'chromium' | 'firefox' | 'other';

export function detectPrintBrowser(): PrintBrowser {
  if (typeof navigator === 'undefined') return 'other';

  const ua = navigator.userAgent;
  const iOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1);

  // iOS 上所有浏览器都用系统的打印面板，按 iPhone/iPad 处理
  if (iOS) return 'ios';
  if (/Firefox|FxiOS/i.test(ua)) return 'firefox';
  if (/Chrome|CriOS|Chromium|Edg|OPR/i.test(ua)) return 'chromium';
  if (/Safari/i.test(ua)) return 'safari';

  return 'other';
}

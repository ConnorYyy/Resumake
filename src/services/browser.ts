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

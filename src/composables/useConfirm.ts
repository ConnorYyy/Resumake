import { readonly, ref } from 'vue';

/**
 * 统一的确认/提示框。
 *
 * 替换各组件里的原生 confirm()/alert()：原生对话框样式割裂、移动端尤其明显，
 * 而且无法复用应用里的 modal 样式。调用方 await 结果，宿主在 App.vue 渲染。
 */

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** 只有“知道了”，没有取消按钮 */
  alertOnly?: boolean;
}

interface ConfirmState extends ConfirmOptions {
  open: true;
}

const state = ref<ConfirmState | null>(null);
let resolver: ((value: boolean) => void) | null = null;

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  // 连续触发时，前一个按取消处理，避免 Promise 永远挂着
  resolver?.(false);
  return new Promise((resolve) => {
    resolver = resolve;
    state.value = { open: true, ...options };
  });
}

export function alertDialog(message: string, title?: string): Promise<void> {
  return confirmDialog({ message, title, alertOnly: true }).then(() => undefined);
}

export function resolveConfirm(value: boolean): void {
  state.value = null;
  const done = resolver;
  resolver = null;
  done?.(value);
}

export function useConfirmState() {
  return { state: readonly(state) };
}

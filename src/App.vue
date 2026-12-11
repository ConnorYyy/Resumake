<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue';
import Toolbar from './components/Toolbar.vue';
import FormPanel from './components/FormPanel.vue';
import Preview from './components/Preview.vue';

/** Monaco 体积较大，只有切到“高级编辑”时才加载 */
const CodePanel = defineAsyncComponent(() => import('./components/CodePanel.vue'));
import { useResumeStore, type EditorMode } from './stores/resume';
import { useI18n } from './i18n';
import { SUPPORT_ENABLED, SUPPORT_URL } from './config/support';
import { readLastPromptAt, shouldPromptSupport, writeLastPromptAt } from './services/support';
import { trackUsage } from './services/usage';
import { exportHtml } from './services/io';
import { canPrint, isInAppBrowser } from './services/browser';
import { useToast, showToast } from './composables/useToast';
import { resolveConfirm, useConfirmState } from './composables/useConfirm';

const store = useResumeStore();
const { t } = useI18n();
const preview = ref<InstanceType<typeof Preview>>();
const showPrintDialog = ref(false);
const showPrintFallback = ref(false);
const showThanks = ref(false);
const { toasts } = useToast();
const { state: confirmState } = useConfirmState();

const modes: { value: EditorMode; label: string }[] = [
  { value: 'form', label: 'mode.form' },
  { value: 'code', label: 'mode.code' },
];

const saveText = computed(() => {
  switch (store.saveStatus) {
    case 'saving':
      return t('save.saving');
    case 'saved':
      return t('save.saved', { time: new Date(store.savedAt ?? Date.now()).toLocaleTimeString(store.doc.meta.locale) });
    case 'error':
      return t('save.error');
    default:
      return t('save.idle');
  }
});

watchEffect(() => {
  document.documentElement.lang = store.doc.meta.locale;
  document.title = t('app.title');
});

function openPrint() {
  // App 内置 WebView 里 window.print() 往往无效，直接给降级方案
  if (isInAppBrowser() || !canPrint()) {
    showPrintFallback.value = true;
    return;
  }
  showPrintDialog.value = true;
}

function confirmPrint() {
  showPrintDialog.value = false;
  // 匿名计数：用户确认导出（只发送事件名，不含任何简历内容）
  trackUsage('export');
  if (preview.value?.print() === false) {
    showPrintFallback.value = true;
  }
}

function downloadHtml() {
  const name = exportHtml(store.doc, store.composed.srcdoc);
  showToast(t('toast.downloaded', { name }));
  showPrintFallback.value = false;
}

/** 打印对话框关闭后，按冷却期提示一次赞助（不阻塞导出） */
function onPrintClosed() {
  trackUsage('export_done');
  if (!SUPPORT_ENABLED) return;
  const now = Date.now();
  if (!shouldPromptSupport(readLastPromptAt(), now)) return;
  writeLastPromptAt(now);
  showThanks.value = true;
}

/** 在输入框和代码编辑器里让浏览器自己的撤销生效，其余位置用简历级的撤销/重做 */
function isEditable(target: EventTarget | null): boolean {
  const el = target as Element | null;
  if (typeof el?.closest !== 'function') return false;
  return el.closest('input, textarea, select, [contenteditable="true"], .monaco-editor') !== null;
}

function onKeydown(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  if (isEditable(event.target)) return;
  event.preventDefault();
  if (key === 'y' || event.shiftKey) store.redo();
  else store.undo();
}

onMounted(() => {
  store.init();
  window.addEventListener('keydown', onKeydown);
  // 匿名计数：编辑器真正挂载（只发送事件名）
  trackUsage('editor_open');
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div class="app">
    <h1 class="sr-only">{{ t('app.heading') }}</h1>

    <div v-if="!store.loaded" class="app-splash">
      <img src="/logo.svg" alt="Resumake logo" />
      <span>{{ t('app.loading') }}</span>
    </div>

    <Toolbar @print="openPrint" />

    <main class="workspace">
      <section class="editor">
        <div class="mode-tabs">
          <button
            v-for="m in modes"
            :key="m.value"
            :class="{ active: store.mode === m.value }"
            @click="store.setMode(m.value)"
          >
            {{ t(m.label) }}
          </button>
        </div>
        <div class="editor-body">
          <FormPanel v-if="store.mode === 'form'" />
          <CodePanel v-else />
        </div>
      </section>

      <section class="preview-wrap">
        <Preview ref="preview" @print-closed="onPrintClosed" />
      </section>
    </main>

    <footer class="statusbar">
      <span class="foot-brand">
        <img src="/logo.svg" alt="" width="16" height="16" />
        Resumake
      </span>
      <span>{{ saveText }}</span>
      <span>{{ t('status.pages', { n: store.pageCount }) }}</span>
      <span v-if="store.cssWarnings.length" class="warn">{{ t('status.cssWarnings', { n: store.cssWarnings.length }) }}</span>
      <span class="foot-links">
        <a href="/templates/">Templates</a>
        <a href="/ats-friendly-resume-builder/">ATS guide</a>
        <a href="/private-resume-builder/">Privacy</a>
        <a href="/zh/">中文</a>
      </span>
    </footer>

    <div v-if="showPrintDialog" class="modal-mask" @click.self="showPrintDialog = false">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="print-title">
        <h2 id="print-title">{{ t('print.title') }}</h2>
        <ul>
          <li class="tip-strong">{{ t('print.header') }}</li>
          <li>{{ t('print.paper', { paper: store.doc.meta.paperSize }) }}</li>
          <li>{{ t('print.margin') }}</li>
          <li>{{ t('print.target') }}</li>
          <li>{{ t('print.background') }}</li>
          <li>{{ t('print.links') }}</li>
          <li>{{ t('print.pages') }}</li>
        </ul>
        <div v-if="store.pageCount > 1" class="print-fit">
          <span>{{ t('print.multiPage', { pages: store.pageCount }) }}</span>
          <button class="ghost" type="button" @click="preview?.fitToOnePage()">{{ t('print.fitNow') }}</button>
        </div>
        <div v-if="SUPPORT_ENABLED" class="support-note">
          <span>{{ t('support.preNote') }}</span>
          <a class="bmc" :href="SUPPORT_URL" target="_blank" rel="noopener noreferrer">☕ {{ t('support.button') }}</a>
        </div>
        <div class="modal-actions">
          <button class="ghost" @click="showPrintDialog = false">{{ t('print.cancel') }}</button>
          <button class="primary" @click="confirmPrint">{{ t('print.open') }}</button>
        </div>
      </div>
    </div>

    <div v-if="showPrintFallback" class="modal-mask" @click.self="showPrintFallback = false">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="print-fallback-title">
        <h2 id="print-fallback-title">{{ t('print.fallbackTitle') }}</h2>
        <p>{{ t('print.fallbackBody') }}</p>
        <div class="modal-actions">
          <button class="ghost" @click="showPrintFallback = false">{{ t('print.close') }}</button>
          <button class="primary" @click="downloadHtml">{{ t('print.downloadHtml') }}</button>
        </div>
      </div>
    </div>

    <div v-if="showThanks" class="modal-mask" @click.self="showThanks = false">
      <div class="modal thanks" role="dialog" aria-modal="true" aria-labelledby="thanks-title">
        <h2 id="thanks-title">{{ t('support.thanksTitle') }}</h2>
        <p>{{ t('support.thanksBody') }}</p>
        <div class="modal-actions">
          <button class="ghost" @click="showThanks = false">{{ t('support.later') }}</button>
          <a class="bmc" :href="SUPPORT_URL" target="_blank" rel="noopener noreferrer" @click="showThanks = false">
            ☕ {{ t('support.button') }}
          </a>
        </div>
      </div>
    </div>

    <div v-if="confirmState" class="modal-mask" @click.self="resolveConfirm(false)">
      <div class="modal confirm-modal" role="dialog" aria-modal="true">
        <h2 v-if="confirmState.title">{{ confirmState.title }}</h2>
        <p>{{ confirmState.message }}</p>
        <div class="modal-actions">
          <button v-if="!confirmState.alertOnly" class="ghost" @click="resolveConfirm(false)">
            {{ confirmState.cancelLabel || t('confirm.cancel') }}
          </button>
          <button class="primary" :class="{ danger: confirmState.danger }" @click="resolveConfirm(true)">
            {{ confirmState.confirmLabel || t('confirm.ok') }}
          </button>
        </div>
      </div>
    </div>

    <!-- 轻提示：切换语言 / 模板、压缩到一页等操作的反馈 -->
    <div class="toasts" aria-live="polite">
      <div v-for="toast in toasts" :key="toast.id" class="toast">{{ toast.text }}</div>
    </div>
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100vh;
}

.workspace {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(360px, 42%) 1fr;
  gap: 12px;
  padding: 12px;
}

.editor {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.mode-tabs {
  display: flex;
  gap: 4px;
  padding-bottom: 8px;
}

.mode-tabs button {
  padding: 6px 16px;
  border: 1px solid #d2d2d7;
  background: #fff;
  border-radius: 6px;
  cursor: pointer;
}

.mode-tabs button.active {
  background: #1d1d1f;
  border-color: #1d1d1f;
  color: #fff;
}

.editor-body {
  flex: 1;
  min-height: 0;
}

.preview-wrap {
  min-height: 0;
  min-width: 0;
}

.print-fit {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 10px 0;
  padding: 8px 10px;
  background: #fff7e6;
  border-radius: 8px;
  font-size: 13px;
  color: #8a5a00;
}

.modal p {
  margin: 0 0 12px;
  line-height: 1.6;
}

.modal .primary.danger {
  background: #d70015;
  border-color: #d70015;
}

.statusbar {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 8px 20px;
  font-size: 12px;
  color: #6e6e73;
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: saturate(180%) blur(20px);
  -webkit-backdrop-filter: saturate(180%) blur(20px);
  border-top: 1px solid rgba(0, 0, 0, 0.08);
}

.foot-brand {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  color: #1d1d1f;
}

.foot-brand img {
  display: block;
  border-radius: 4px;
}

.statusbar .warn {
  color: #b45309;
}

/* 页脚静态链接：给爬虫一条从编辑器走回内容页的路径，同时在窄屏隐藏避免拥挤 */
.foot-links {
  display: flex;
  gap: 14px;
  margin-left: auto;
}

.foot-links a {
  color: #6e6e73;
  text-decoration: none;
}

.foot-links a:hover {
  color: #1d1d1f;
  text-decoration: underline;
}

@media (max-width: 880px) {
  .foot-links {
    display: none;
  }
}

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10;
}

.modal {
  width: min(480px, 92vw);
  background: #fff;
  border-radius: 10px;
  padding: 20px 22px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
}

.modal h2 {
  margin: 0 0 10px;
  font-size: 18px;
}

.modal ul {
  margin: 0;
  padding-left: 18px;
  font-size: 14px;
  color: #424245;
  line-height: 1.8;
}

/* 最容易被忽略、但直接影响导出结果的一条 */
.modal ul .tip-strong {
  margin: 0 0 8px -6px;
  padding: 6px 10px;
  border-radius: 8px;
  background: #fff7e6;
  color: #8a4b00;
  font-weight: 600;
  list-style: none;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}

.modal-actions button {
  padding: 6px 14px;
  border-radius: 6px;
  cursor: pointer;
  border: 1px solid #d2d2d7;
  background: #fff;
}

.modal-actions .primary {
  background: #0071e3;
  border-color: #0071e3;
  color: #fff;
}

.support-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 14px;
  padding: 10px 12px;
  background: #f5f5f7;
  border-radius: 10px;
  font-size: 13px;
  color: #6e6e73;
}

.thanks p {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: #424245;
}

.bmc {
  display: inline-flex;
  align-items: center;
  padding: 6px 14px;
  border-radius: 980px;
  background: #ffdd00;
  color: #000000;
  font-weight: 600;
  font-size: 13px;
  text-decoration: none;
  white-space: nowrap;
}

.bmc:hover {
  background: #ffea4d;
}

@media (max-width: 900px) {
  .workspace {
    grid-template-columns: 1fr;
    overflow-y: auto;
  }

  .app {
    height: auto;
    min-height: 100vh;
  }

  .editor-body {
    min-height: 60vh;
  }

  .preview-wrap {
    height: 70vh;
  }
}

/* 轻提示 */
.toasts {
  position: fixed;
  left: 50%;
  bottom: 28px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 60;
  pointer-events: none;
}

.toast {
  padding: 9px 16px;
  border-radius: 999px;
  background: rgba(29, 29, 31, 0.92);
  color: #fff;
  font-size: 13px;
  line-height: 1.4;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
  animation: toast-in 0.18s ease both;
}

@keyframes toast-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
</style>

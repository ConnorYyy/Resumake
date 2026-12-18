<script setup lang="ts">
import { computed, ref } from 'vue';
import { useResumeStore } from '../stores/resume';
import { TEMPLATES } from '../templates';
import { FONT_SCALE_OPTIONS } from '../data/schema';
import { validateResumeFile } from '../engine/validate';
import { DATE_FORMATS, formatDate } from '../engine/date';
import { exportHtml, exportJson, readJsonFile } from '../services/io';
import { trackUsage } from '../services/usage';
import { useI18n } from '../i18n';
import { showToast } from '../composables/useToast';
import { alertDialog, confirmDialog } from '../composables/useConfirm';
import ThemePicker from './ThemePicker.vue';
import type { DateFormat, Locale, MarginPreset, PaperSize } from '../types';

const emit = defineEmits<{ print: [] }>();
const store = useResumeStore();
const { t } = useI18n();
const fileInput = ref<HTMLInputElement>();
const templateOpen = ref(false);

const currentTemplateName = computed(() => {
  const tpl = TEMPLATES.find((item) => item.id === store.doc.meta.templateId);
  return tpl ? t(tpl.name) : '';
});

const dateFormatOptions = computed(() =>
  DATE_FORMATS[store.doc.meta.locale].map((format) => ({
    value: format,
    label: formatDate('2020-07', store.doc.meta.locale, format),
  })),
);

const fontScaleOptions = FONT_SCALE_OPTIONS;

async function selectTemplate(id: string) {
  templateOpen.value = false;
  if (id === store.doc.meta.templateId) return;
  if (store.isDetached && !(await confirmDialog({ message: t('confirm.switchTemplate'), danger: true }))) {
    return;
  }
  store.setTemplate(id);

  const nameKey = TEMPLATES.find((tpl) => tpl.id === id)?.name;
  // 等预览重新测量后再报页数，否则拿到的是切换前的值
  setTimeout(() => {
    showToast(t('toast.template', { name: nameKey ? t(nameKey) : id, pages: store.pageCount }));
  }, 700);
}

function onLocale(event: Event) {
  store.setLocale((event.target as HTMLSelectElement).value as Locale);
  showToast(t('toast.locale'));
}

function onDateFormat(event: Event) {
  store.setDateFormat((event.target as HTMLSelectElement).value as DateFormat);
}

function onFontScale(event: Event) {
  store.setFontScale(Number((event.target as HTMLSelectElement).value) / 100);
}

function onPaper(event: Event) {
  store.setPaper((event.target as HTMLSelectElement).value as PaperSize);
}

function onMargin(event: Event) {
  store.setMargin((event.target as HTMLSelectElement).value as MarginPreset);
}

async function loadSample() {
  if (await confirmDialog({ message: t('confirm.loadSample') })) store.loadSample();
}

async function clearAll() {
  if (await confirmDialog({ message: t('confirm.clear'), danger: true })) store.clearAll();
}

async function stageNow() {
  const ok = await store.saveNow();
  trackUsage(ok ? 'draft_stage' : 'draft_stage_error');
  showToast(ok ? t('toast.staged') : t('toast.stageFailed'));
}

function saveJson() {
  const name = exportJson(store.doc);
  showToast(t('toast.downloaded', { name }));
}

function saveHtml() {
  const name = exportHtml(store.doc, store.composed.srcdoc);
  showToast(t('toast.downloaded', { name }));
}

function openImport() {
  fileInput.value?.click();
}

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const raw = await readJsonFile(file);
    const result = validateResumeFile(raw, store.doc.meta.locale);
    if (!result.ok) {
      await alertDialog(t('alert.importFailed', { reason: result.error }), t('alert.importFailedTitle'));
      return;
    }
    if (await confirmDialog({ message: t('confirm.import'), danger: true })) store.replaceDoc(result.doc);
  } catch (err) {
    const reason = err instanceof SyntaxError ? t('error.invalidJson') : err instanceof Error ? err.message : t('error.unknown');
    await alertDialog(t('alert.importFailed', { reason }), t('alert.importFailedTitle'));
  }
}
</script>

<template>
  <header class="toolbar">
    <a class="brand" href="/" :title="t('toolbar.backHome')">
      <img class="logo" src="/logo.svg" :alt="t('toolbar.logoAlt')" width="28" height="28" />
      <span>Resumake</span>
    </a>

    <div class="settings">
      <div class="field template-field">
        <span class="field-label">{{ t('toolbar.template') }}</span>
        <button
          type="button"
          class="template-trigger"
          :aria-expanded="templateOpen"
          aria-haspopup="listbox"
          @click="templateOpen = !templateOpen"
        >
          <img :src="`/templates/${store.doc.meta.templateId}.webp`" alt="" width="20" height="26" />
          <span>{{ currentTemplateName }}</span>
          <span class="caret" aria-hidden="true">▾</span>
        </button>
        <div v-if="templateOpen" class="template-backdrop" @click="templateOpen = false" />
        <div v-if="templateOpen" class="template-menu" role="listbox" :aria-label="t('toolbar.template')">
          <button
            v-for="tpl in TEMPLATES"
            :key="tpl.id"
            type="button"
            class="template-card"
            :class="{ active: tpl.id === store.doc.meta.templateId }"
            role="option"
            :aria-selected="tpl.id === store.doc.meta.templateId"
            @click="selectTemplate(tpl.id)"
          >
            <img :src="`/templates/${tpl.id}.webp`" alt="" loading="lazy" />
            <span>{{ t(tpl.name) }}</span>
          </button>
        </div>
      </div>
      <label>
        {{ t('toolbar.language') }}
        <select :value="store.doc.meta.locale" @change="onLocale">
          <option value="zh-CN">{{ t('lang.zh') }}</option>
          <option value="en-US">{{ t('lang.en') }}</option>
        </select>
      </label>
      <label>
        {{ t('toolbar.dateFormat') }}
        <select :value="store.doc.meta.dateFormat" @change="onDateFormat">
          <option v-for="opt in dateFormatOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
      </label>
      <label>
        {{ t('toolbar.paper') }}
        <select :value="store.doc.meta.paperSize" @change="onPaper">
          <option value="A4">A4</option>
          <option value="Letter">Letter</option>
        </select>
      </label>
      <label>
        {{ t('toolbar.margin') }}
        <select :value="store.doc.meta.margin" @change="onMargin">
          <option value="narrow">{{ t('margin.narrow') }}</option>
          <option value="normal">{{ t('margin.normal') }}</option>
          <option value="wide">{{ t('margin.wide') }}</option>
        </select>
      </label>
      <label>
        {{ t('toolbar.fontSize') }}
        <select :value="String(Math.round(store.doc.meta.fontScale * 100))" @change="onFontScale">
          <option v-for="size in fontScaleOptions" :key="size" :value="String(size)">{{ size }}%</option>
        </select>
      </label>
      <div class="field">
        <span>{{ t('toolbar.themeColor') }}</span>
        <ThemePicker />
      </div>
    </div>

    <div class="actions">
      <button
        class="icon"
        :disabled="!store.canUndo"
        :title="t('toolbar.undo')"
        :aria-label="t('toolbar.undo')"
        @click="store.undo()"
      >
        ↶
      </button>
      <button
        class="icon"
        :disabled="!store.canRedo"
        :title="t('toolbar.redo')"
        :aria-label="t('toolbar.redo')"
        @click="store.redo()"
      >
        ↷
      </button>
      <button class="ghost stage" @click="stageNow">{{ t('toolbar.stage') }}</button>
      <button class="ghost" @click="loadSample">{{ t('toolbar.sample') }}</button>
      <button class="ghost" @click="clearAll">{{ t('toolbar.clear') }}</button>
      <button class="ghost" @click="openImport">{{ t('toolbar.importJson') }}</button>
      <button class="ghost" @click="saveJson">{{ t('toolbar.exportJson') }}</button>
      <button class="ghost" @click="saveHtml">{{ t('toolbar.exportHtml') }}</button>
      <button class="primary" @click="emit('print')">{{ t('toolbar.exportPdf') }}</button>
      <input ref="fileInput" type="file" accept="application/json,.json" hidden @change="onImportFile" />
    </div>
  </header>
</template>

<style scoped>
.toolbar {
  position: relative;
  z-index: 20;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px 16px;
  padding: 10px 20px;
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: saturate(180%) blur(20px);
  -webkit-backdrop-filter: saturate(180%) blur(20px);
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: 18px;
  color: #1d1d1f;
  text-decoration: none;
}

.logo {
  display: block;
  width: 28px;
  height: 28px;
}

.settings {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.settings label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: #424245;
}

.field {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: #424245;
}

.template-field {
  position: relative;
}

.field-label {
  white-space: nowrap;
}

.template-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px 3px 4px;
  border: 1px solid #d2d2d7;
  border-radius: 8px;
  background: #fff;
  color: #1d1d1f;
  font: inherit;
  cursor: pointer;
}

.template-trigger img {
  display: block;
  width: 20px;
  height: 26px;
  object-fit: cover;
  border-radius: 3px;
  background: #f5f5f7;
}

.template-trigger .caret {
  color: #86868b;
  font-size: 11px;
}

.template-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
}

.template-menu {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: 50;
  display: flex;
  gap: 10px;
  padding: 10px;
  background: #fff;
  border: 1px solid #d2d2d7;
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
}

.template-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 92px;
  padding: 6px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: #424245;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.template-card:hover {
  background: #f5f5f7;
}

.template-card.active {
  border-color: #0071e3;
  background: #f0f7ff;
  color: #0071e3;
}

.template-card img {
  display: block;
  width: 100%;
  aspect-ratio: 3 / 4;
  object-fit: cover;
  border: 1px solid #e5e5ea;
  border-radius: 5px;
  background: #fff;
}

select {
  padding: 4px 6px;
  border: 1px solid #d2d2d7;
  border-radius: 6px;
  font: inherit;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.actions button {
  padding: 6px 14px;
  border-radius: 980px;
  font-size: 13px;
  cursor: pointer;
  border: 1px solid #d2d2d7;
  background: #fff;
}

.actions .icon {
  padding: 6px 10px;
  line-height: 1;
}

.actions button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.actions .primary {
  background: #0071e3;
  border-color: #0071e3;
  color: #fff;
  font-weight: 600;
}

/* 暂存按钮高亮：浅蓝底 + 蓝色描边，与导出的实心主按钮区分开 */
.actions .stage {
  background: linear-gradient(135deg, #eaf4ff, #d8e9ff);
  border-color: #0071e3;
  color: #0059b3;
  font-weight: 600;
  box-shadow: 0 0 0 2px rgba(0, 113, 227, 0.14);
}

.actions .stage:hover {
  background: linear-gradient(135deg, #dcecff, #c4dfff);
  box-shadow: 0 0 0 2px rgba(0, 113, 227, 0.24);
}

@media (max-width: 820px) {
  .toolbar {
    padding: 8px 12px;
    gap: 8px;
    /* 移动端去掉毛玻璃，避免滚动卡顿，同时让 fixed 下拉菜单相对视口定位 */
    background: #fff;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  .brand {
    font-size: 16px;
  }

  /* 设置项横排滚动，避免在手机上占掉大半屏高度 */
  .settings {
    width: 100%;
    flex-wrap: nowrap;
    overflow-x: auto;
    gap: 8px;
    padding-bottom: 4px;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .settings::-webkit-scrollbar {
    display: none;
  }

  .settings label,
  .settings .field {
    flex: 0 0 auto;
    font-size: 14px;
  }

  .settings select {
    min-height: 40px;
    font-size: 16px;
    padding: 6px 8px;
  }

  /* 操作按钮改为单行横向滚动，并把“暂存 / 导出 PDF”提到最前面可见 */
  .actions {
    width: 100%;
    flex-wrap: nowrap;
    overflow-x: auto;
    padding-bottom: 2px;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .actions::-webkit-scrollbar {
    display: none;
  }

  .actions button {
    flex: 0 0 auto;
    min-height: 44px;
    padding: 6px 14px;
    font-size: 14px;
    white-space: nowrap;
  }

  .actions .stage {
    order: -2;
  }

  .actions .primary {
    order: -1;
  }

  .template-menu {
    position: fixed;
    left: 12px;
    right: 12px;
    bottom: calc(12px + env(safe-area-inset-bottom));
    top: auto;
    justify-content: center;
    flex-wrap: wrap;
    max-height: 70vh;
    overflow-y: auto;
    z-index: 60;
  }
}
</style>

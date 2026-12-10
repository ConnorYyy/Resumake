<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from '../i18n';

type Editor = import('monaco-editor').editor.IStandaloneCodeEditor;

const props = defineProps<{ modelValue: string; language: 'html' | 'css' }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const { t } = useI18n();
const container = ref<HTMLDivElement>();
const loadError = ref(false);
let editor: Editor | null = null;

/**
 * Monaco 内部用到了正则 lookbehind，Safari < 16.4 会直接抛错。
 * 先探测能力，避免把旧浏览器上可预期的降级当成未捕获异常上报 Sentry。
 */
function canUseMonaco(): boolean {
  try {
    new RegExp('(?<=.)');
    return true;
  } catch {
    return false;
  }
}

onMounted(async () => {
  if (!canUseMonaco()) {
    loadError.value = true;
    return;
  }

  try {
    const { monaco } = await import('../editor/monaco');
    if (!container.value) return;
    editor = monaco.editor.create(container.value, {
      value: props.modelValue,
      language: props.language,
      theme: 'vs',
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      wordWrap: 'on',
      scrollBeyondLastLine: false,
      tabSize: 2,
    });
    editor.onDidChangeModelContent(() => {
      if (!editor) return;
      const value = editor.getValue();
      // Monaco 初始化或程序化 setValue 也会触发 change。若内容与当前 prop 相同，
      // 说明不是用户输入，不能回写 customHtml，否则外部更新会被误判为用户编辑。
      if (value === props.modelValue) return;
      emit('update:modelValue', value);
    });
  } catch {
    // 旧浏览器/加载失败：降级为提示，代码面板其余按钮仍可用
    loadError.value = true;
  }
});

watch(
  () => props.modelValue,
  (value) => {
    if (editor && editor.getValue() !== value) editor.setValue(value);
  },
);

function insertText(text: string) {
  if (!editor) return;
  const selection = editor.getSelection();
  if (!selection) return;
  editor.executeEdits('insert-text', [{ range: selection, text, forceMoveMarkers: true }]);
  editor.focus();
}

defineExpose({ insertText });

onBeforeUnmount(() => {
  editor?.dispose();
  editor = null;
});
</script>

<template>
  <div v-show="!loadError" ref="container" class="code-editor"></div>
  <p v-if="loadError" class="code-editor-fallback">{{ t('code.unsupported') }}</p>
</template>

<style scoped>
.code-editor {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.code-editor-fallback {
  margin: 0;
  padding: 12px;
  color: #6e6e73;
  font-size: 13px;
  line-height: 1.6;
}
</style>

import * as monaco from 'monaco-editor';
import EditorWorker from './workers/editor.worker?worker';
import HtmlWorker from './workers/html.worker?worker';
import CssWorker from './workers/css.worker?worker';

(globalThis as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker(_workerId: string, label: string): Worker {
    if (label === 'html') return new HtmlWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker();
    return new EditorWorker();
  },
};

export { monaco };

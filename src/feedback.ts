/**
 * 意见反馈页的提交逻辑。
 *
 * 原生表单也能提交（action=/api/feedback），这里只负责无刷新体验、
 * 前端长度校验和错误文案。失败时不会清空用户已经写的内容。
 */

import { trackUsage } from './services/usage';

const COPY = {
  en: {
    sending: 'Sending…',
    success: 'Thanks — your feedback has been sent.',
    tooShort: 'Please write at least 10 characters.',
    tooLong: 'Please keep it under 2,000 characters.',
    rateLimited: 'Too many messages in a short time. Please try again in a minute.',
    unavailable: 'Feedback is temporarily unavailable. Please try again later.',
    failed: 'Could not send. Please try again.',
  },
  zh: {
    sending: '发送中…',
    success: '谢谢，反馈已发送。',
    tooShort: '请至少写 10 个字。',
    tooLong: '请控制在 2000 字以内。',
    rateLimited: '短时间提交太多，请过一分钟再试。',
    unavailable: '反馈入口暂时不可用，请稍后再试。',
    failed: '发送失败，请稍后再试。',
  },
} as const;

type Lang = keyof typeof COPY;
type StatusState = 'ok' | 'error' | '';

const form = document.querySelector<HTMLFormElement>('#feedback-form');
const statusEl = document.querySelector<HTMLElement>('#feedback-status');

if (form && statusEl) {
  const statusNode = statusEl;
  const lang: Lang = document.documentElement.lang.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  const copy = COPY[lang];
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const pageInput = form.querySelector<HTMLInputElement>('input[name="page"]');
  const localeInput = form.querySelector<HTMLInputElement>('input[name="locale"]');

  // 入口链接会带 ?from=/app/ 之类的来源页；没有就用同站 referrer
  const from = new URLSearchParams(location.search).get('from') ?? '';
  const sourcePath = from.startsWith('/')
    ? from.split(/[?#]/)[0]
    : document.referrer.startsWith(location.origin)
      ? new URL(document.referrer).pathname
      : '';
  if (pageInput) pageInput.value = sourcePath;
  if (localeInput) localeInput.value = lang;

  let busy = false;

  function setStatus(state: StatusState, text = ''): void {
    statusNode.dataset.state = state;
    statusNode.textContent = text;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;

    const data = new FormData(form);
    const message = String(data.get('message') ?? '').trim();
    const email = String(data.get('email') ?? '').trim();
    const website = String(data.get('website') ?? '').trim();

    const length = [...message].length;
    if (length < 10) {
      setStatus('error', copy.tooShort);
      form.querySelector<HTMLTextAreaElement>('textarea')?.focus();
      return;
    }
    if (length > 2000) {
      setStatus('error', copy.tooLong);
      return;
    }
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    busy = true;
    const originalLabel = button?.textContent ?? '';
    if (button) {
      button.disabled = true;
      button.textContent = copy.sending;
    }
    setStatus('', '');

    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          message,
          email,
          page: pageInput?.value ?? '',
          locale: lang,
          website,
        }),
      });

      if (response.ok) {
        trackUsage('feedback_sent');
        form.reset();
        if (pageInput) pageInput.value = sourcePath;
        if (localeInput) localeInput.value = lang;
        setStatus('ok', copy.success);
        return;
      }

      if (response.status === 429) {
        setStatus('error', copy.rateLimited);
      } else if (response.status === 503) {
        setStatus('error', copy.unavailable);
      } else {
        setStatus('error', copy.failed);
      }
    } catch {
      setStatus('error', copy.failed);
    } finally {
      busy = false;
      if (button) {
        button.disabled = false;
        button.textContent = originalLabel;
      }
    }
  });
}

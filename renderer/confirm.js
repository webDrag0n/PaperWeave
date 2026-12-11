import { t } from './i18n.js';

let activeResolve = null;
let previousFocus = null;
let bound = false;

function finish(value) {
  if (!activeResolve) return;
  const resolve = activeResolve;
  activeResolve = null;
  const modal = document.querySelector('#confirmModal');
  modal.classList.add('hidden');
  if (previousFocus && previousFocus.isConnected) previousFocus.focus();
  previousFocus = null;
  resolve(value);
}

function bind() {
  if (bound) return;
  bound = true;
  const modal = document.querySelector('#confirmModal');
  modal.querySelector('#confirmCancel').addEventListener('click', () => finish(false));
  modal.querySelector('#confirmGo').addEventListener('click', () => finish(true));
  modal.addEventListener('click', event => { if (event.target === modal) finish(false); });
  modal.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
    if (event.key !== 'Tab') return;
    const first = modal.querySelector('#confirmCancel');
    const last = modal.querySelector('#confirmGo');
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
}

export function confirmDialog({ title, message, confirmText, cancelText, danger = true }) {
  const modal = document.querySelector('#confirmModal');
  if (!modal) return Promise.resolve(false);
  bind();
  if (activeResolve) finish(false);
  previousFocus = document.activeElement;
  modal.querySelector('#confirmTitle').textContent = title || t('确认操作');
  modal.querySelector('#confirmMessage').textContent = message || '';
  const go = modal.querySelector('#confirmGo');
  const cancel = modal.querySelector('#confirmCancel');
  go.textContent = confirmText || t('确定');
  cancel.textContent = cancelText || t('取消');
  go.classList.toggle('btn-danger', danger);
  go.classList.toggle('btn-primary', !danger);
  modal.classList.toggle('confirm-danger', danger);
  modal.classList.remove('hidden');
  cancel.focus();
  return new Promise(resolve => { activeResolve = resolve; });
}

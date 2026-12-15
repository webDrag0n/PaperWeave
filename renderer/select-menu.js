import { icon } from './icons.js';

const SELECT_ICONS = {
  sortSelect: 'sort-desc',
  notesKindFilter: 'filter-3-line',
  notesLibraryFilter: 'archive-stack-line',
  notesSort: 'sort-desc',
  graphMinRating: 'star-line',
  graphYearSelect: 'calendar-line',
  refOutSort: 'sort-desc',
  refInSort: 'sort-desc',
};

function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

let nextId = 0;

class SelectMenu {
  constructor(select, instances) {
    this.select = select;
    this.instances = instances;
    this.id = `pw-select-menu-${++nextId}`;
    this.activeIndex = -1;
    this.sync = this.sync.bind(this);
    this.close = this.close.bind(this);
    this.onDocumentClick = event => {
      if (!this.wrapper.contains(event.target) && !this.menu.contains(event.target)) this.close();
    };
    this.onScroll = event => {
      if (!this.menu.contains(event.target)) this.close();
    };
    const layout = getComputedStyle(select);
    this.layout = { width: layout.width, minWidth: layout.minWidth, maxWidth: layout.maxWidth, flex: layout.flex };
    this.wrapper = document.createElement('div');
    this.wrapper.className = `pw-select${select.id ? ` pw-select-${select.id}` : ''}${select.classList.contains('pw-select-icon-only') ? ' pw-select-icon-only' : ''}`;
    select.parentNode.insertBefore(this.wrapper, select);
    this.wrapper.appendChild(select);
    this.oldTabIndex = select.getAttribute('tabindex');
    this.oldAriaHidden = select.getAttribute('aria-hidden');
    select.classList.add('pw-select-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    this.trigger = document.createElement('button');
    this.trigger.type = 'button';
    this.trigger.className = 'pw-select-trigger';
    this.trigger.setAttribute('aria-haspopup', 'listbox');
    this.trigger.setAttribute('aria-controls', this.id);
    this.trigger.setAttribute('aria-expanded', 'false');
    this.wrapper.appendChild(this.trigger);
    this.menu = document.createElement('div');
    this.menu.id = this.id;
    this.menu.className = 'pw-select-menu hidden';
    this.menu.setAttribute('role', 'listbox');
    document.body.appendChild(this.menu);
    this.trigger.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (this.menu.classList.contains('hidden')) this.open();
      else this.close();
    });
    this.trigger.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      this.open(event.key === 'ArrowUp' ? this.select.options.length - 1 : this.select.selectedIndex);
    });
    this.menu.addEventListener('click', event => {
      event.stopPropagation();
      const option = event.target.closest('[data-index]');
      if (option) this.choose(Number(option.dataset.index));
    });
    this.menu.addEventListener('keydown', event => this.onMenuKeydown(event));
    document.addEventListener('click', this.onDocumentClick);
    window.addEventListener('resize', this.close);
    document.addEventListener('scroll', this.onScroll, true);
    select.addEventListener('change', this.sync);
    this.observer = new MutationObserver(this.sync);
    this.observer.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'title', 'aria-label'] });
    const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    Object.defineProperty(select, 'value', {
      configurable: true,
      get() { return descriptor.get.call(this); },
      set(value) {
        descriptor.set.call(this, value);
        this.dispatchEvent(new Event('pw-select-sync'));
      },
    });
    select.addEventListener('pw-select-sync', this.sync);
    this.sync();
  }

  sync() {
    this.wrapper.style.width = this.layout.width === 'auto' ? '' : this.layout.width;
    this.wrapper.style.minWidth = this.layout.minWidth;
    this.wrapper.style.maxWidth = this.layout.maxWidth;
    this.wrapper.style.flex = this.layout.flex;
    const selected = this.select.selectedOptions[0];
    const title = this.select.getAttribute('aria-label') || this.select.title || (selected ? selected.label : '');
    const leading = SELECT_ICONS[this.select.id];
    this.trigger.innerHTML = `${leading ? icon(leading, 'pw-select-leading') : ''}<span class="pw-select-value">${esc(selected ? selected.label : '')}</span>${icon('arrow-down-s-line', 'pw-select-arrow')}`;
    this.trigger.title = title;
    this.trigger.setAttribute('aria-label', title);
    this.trigger.disabled = this.select.disabled;
    this.menu.innerHTML = [...this.select.options].map((option, index) => {
      const selected = index === this.select.selectedIndex;
      return `<button type="button" id="${this.id}-option-${index}" role="option" aria-selected="${selected}" class="pw-select-option${selected ? ' selected' : ''}" data-index="${index}" tabindex="-1"${option.disabled ? ' disabled' : ''}>
        <span class="pw-select-check">${selected ? icon('check-line') : ''}</span><span class="pw-select-option-label">${esc(option.label)}</span>
      </button>`;
    }).join('');
    if (!this.menu.classList.contains('hidden')) this.position();
  }

  open(preferredIndex = null) {
    if (this.select.disabled || !this.select.options.length) return;
    for (const instance of this.instances) if (instance !== this) instance.close();
    this.sync();
    this.menu.classList.remove('hidden');
    this.trigger.setAttribute('aria-expanded', 'true');
    this.position();
    const selected = this.select.selectedIndex >= 0 ? this.select.selectedIndex : 0;
    this.activate(preferredIndex === null || preferredIndex < 0 ? selected : preferredIndex, true);
  }

  close() {
    this.menu.classList.add('hidden');
    this.trigger.setAttribute('aria-expanded', 'false');
  }

  position() {
    const rect = this.trigger.getBoundingClientRect();
    this.menu.style.width = (this.wrapper.classList.contains('pw-select-icon-only') ? Math.min(190, window.innerWidth - 16) : Math.max(rect.width, Math.min(320, window.innerWidth - 16))) + 'px';
    this.menu.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - this.menu.offsetWidth - 8)) + 'px';
    const height = Math.min(280, this.menu.scrollHeight);
    const below = rect.bottom + 6;
    const above = rect.top - height - 6;
    const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, above);
    this.menu.style.top = Math.min(top, window.innerHeight - height - 8) + 'px';
  }

  activate(index, focus = false) {
    const buttons = [...this.menu.querySelectorAll('.pw-select-option')];
    if (!buttons.length) return;
    this.activeIndex = Math.max(0, Math.min(index, buttons.length - 1));
    buttons.forEach((button, i) => { button.tabIndex = i === this.activeIndex ? 0 : -1; });
    const active = buttons[this.activeIndex];
    this.menu.setAttribute('aria-activedescendant', active.id);
    if (focus) {
      active.focus({ preventScroll: true });
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  onMenuKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      this.trigger.focus();
      return;
    }
    if (event.key === 'Tab') { this.close(); return; }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.choose(this.activeIndex);
      return;
    }
    const moves = { ArrowDown: this.activeIndex + 1, ArrowUp: this.activeIndex - 1, Home: 0, End: this.select.options.length - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    this.activate(moves[event.key], true);
  }

  choose(index) {
    const option = this.select.options[index];
    if (!option || option.disabled) return;
    this.select.value = option.value;
    this.select.dispatchEvent(new Event('input', { bubbles: true }));
    this.select.dispatchEvent(new Event('change', { bubbles: true }));
    this.close();
    this.trigger.focus();
  }

  destroy() {
    this.close();
    this.observer.disconnect();
    this.select.removeEventListener('change', this.sync);
    this.select.removeEventListener('pw-select-sync', this.sync);
    document.removeEventListener('click', this.onDocumentClick);
    window.removeEventListener('resize', this.close);
    document.removeEventListener('scroll', this.onScroll, true);
    delete this.select.value;
    this.wrapper.replaceWith(this.select);
    this.select.classList.remove('pw-select-native');
    if (this.oldTabIndex === null) this.select.removeAttribute('tabindex');
    else this.select.setAttribute('tabindex', this.oldTabIndex);
    if (this.oldAriaHidden === null) this.select.removeAttribute('aria-hidden');
    else this.select.setAttribute('aria-hidden', this.oldAriaHidden);
    this.menu.remove();
    this.instances.delete(this);
  }
}

export function initSelectMenus() {
  const instances = new Set();
  const enhanced = new WeakSet();
  const scan = () => {
    document.querySelectorAll('select').forEach(select => {
      if (enhanced.has(select) || select.multiple || select.size > 1) return;
      enhanced.add(select);
      instances.add(new SelectMenu(select, instances));
    });
    for (const instance of instances) if (!instance.select.isConnected) instance.destroy();
  };
  const observer = new MutationObserver(scan);
  observer.observe(document.body, { childList: true, subtree: true });
  scan();
  return observer;
}

// A small code editor: line numbers, Tab to indent, Enter keeps indentation, Ctrl+Enter runs.

import { el } from '../ui.js';

export function editor({ value = '', placeholder = '', onChange, onRun } = {}) {
  const gutter = el('div', { class: 'ed-gutter' });
  const area = el('textarea', { class: 'ed-area', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', placeholder, wrap: 'off' });
  const box = el('div', { class: 'ed' }, gutter, area);
  area.value = value;
  let lines = 0;
  const paint = () => {
    const n = area.value.split('\n').length;
    if (n !== lines) {
      lines = n;
      gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
    }
    gutter.scrollTop = area.scrollTop;
  };
  const edit = (text, start, end) => {
    area.setRangeText(text, start, end, 'end');
    area.dispatchEvent(new Event('input'));
  };
  area.addEventListener('input', () => (paint(), onChange?.(area.value)));
  area.addEventListener('scroll', () => (gutter.scrollTop = area.scrollTop));
  area.addEventListener('keydown', (e) => {
    const { selectionStart: s, selectionEnd: t, value: v } = area;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      onRun?.();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      if (s === t && !e.shiftKey) return edit('  ', s, t);
      const block = v.slice(lineStart, t);
      const next = e.shiftKey ? block.replace(/^ {1,2}/gm, '') : block.replace(/^/gm, '  ');
      area.setRangeText(next, lineStart, t, 'select');
      area.dispatchEvent(new Event('input'));
    } else if (e.key === 'Enter') {
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      const indent = v.slice(lineStart, s).match(/^\s*/)[0];
      const opener = /[{[(:]\s*$/.test(v.slice(lineStart, s)) || /<[a-z][^>/]*>\s*$/i.test(v.slice(lineStart, s));
      e.preventDefault();
      edit(`\n${indent}${opener ? '  ' : ''}`, s, t);
    } else if (e.key === '}' || e.key === ']' || e.key === ')') {
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      if (/^\s+$/.test(v.slice(lineStart, s)) && s - lineStart >= 2) {
        e.preventDefault();
        edit(e.key, s - 2, t);
      }
    }
  });
  paint();
  return {
    el: box,
    get value() {
      return area.value;
    },
    set value(v) {
      area.value = v;
      paint();
    },
    focus: () => area.focus(),
    area,
  };
}

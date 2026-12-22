// Profile: sign in or create an account, then edit how you look to others and manage the account.

import { el, icon, ICONS, dialog } from '../ui.js';
import { avatar, empty, imageFile, swap } from './common.js';

const ACCENTS = ['#7aa2ff', '#3ddc97', '#ffb21f', '#ff5d8f', '#b48cff', '#4fd8ff', '#ff6b6b', '#f2f0ea'];
const BANNERS = [
  ['#3a2f6b', '#7a4fd8'],
  ['#0f3b4f', '#2fa6c9'],
  ['#4a1f2f', '#d8577a'],
  ['#1d3b2a', '#3ddc97'],
  ['#4a3510', '#ffb21f'],
  ['#1b1b24', '#4a4a5e'],
];
const gradient = (banner) => {
  const c = (banner || '').split(',').filter(Boolean);
  return c.length ? `linear-gradient(120deg, ${c.join(', ')}${c.length === 1 ? `, ${c[0]}` : ''})` : 'linear-gradient(120deg, #23222e, #3a3950)';
};

export function mount(view, ctx) {
  const { api, toast } = ctx;
  const root = el('div', { class: 'app profile' });
  const body = el('div', { class: 'app-body' });
  root.append(body);
  view.append(root);
  const off = api.onChange(() => render());

  function render() {
    ctx.setTitle(api.me ? api.me.name : 'Sign in');
    if (!api.ready) return swap(body, empty('No app server', 'Accounts, chat and AI live on your app server. Add its address in Settings → Connection.'));
    swap(body, api.signedIn ? profilePage() : authCard());
  }

  function authCard() {
    let mode = 'login';
    const user = el('input', { class: 'field', placeholder: 'Username', autocomplete: 'username', spellcheck: 'false' });
    const pass = el('input', { class: 'field', placeholder: 'Password', type: 'password', autocomplete: 'current-password' });
    const msg = el('div', { class: 'auth-msg' });
    const submit = el('button', { class: 'button primary' }, 'Sign in');
    const seg = el(
      'div',
      { class: 'seg auth-seg' },
      el('button', { type: 'button', class: 'on', onclick: () => setMode('login') }, 'Sign in'),
      el('button', { type: 'button', onclick: () => setMode('signup') }, 'Create account'),
    );
    const form = el(
      'form',
      { class: 'auth-card' },
      el('div', { class: 'auth-mark' }, icon(ICONS.sparkle)),
      el('h2', {}, 'Your Tachyon account'),
      el('p', { class: 'muted' }, 'Sync your settings, chat with friends, and use Tachyon AI.'),
      seg,
      user,
      pass,
      msg,
      submit,
    );
    function setMode(m) {
      mode = m;
      seg.children[0].classList.toggle('on', m === 'login');
      seg.children[1].classList.toggle('on', m === 'signup');
      slide(seg);
      submit.textContent = m === 'login' ? 'Sign in' : 'Create account';
      pass.autocomplete = m === 'login' ? 'current-password' : 'new-password';
      pass.placeholder = m === 'login' ? 'Password' : 'Password (8+ characters)';
      msg.textContent = '';
    }
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submit.disabled = true;
      msg.textContent = '';
      try {
        const p = mode === 'login' ? await api.login(user.value.trim(), pass.value) : await api.signup(user.value.trim(), pass.value);
        toast(mode === 'login' ? `Welcome back, ${p.name}` : `Welcome to Tachyon, ${p.name}`);
      } catch (err) {
        msg.textContent = err.message;
        form.classList.remove('shake');
        void form.offsetWidth;
        form.classList.add('shake');
      }
      submit.disabled = false;
    });
    requestAnimationFrame(() => (slide(seg), user.focus()));
    return el('div', { class: 'auth-wrap' }, form);
  }

  function profilePage() {
    const me = api.me;
    const draft = { name: me.name, pronouns: me.pronouns || '', status: me.status || '', bio: me.bio || '', accent: me.accent || '', banner: me.banner || '', avatar: me.avatar || '' };
    const banner = el('div', { class: 'p-banner', style: `background:${gradient(draft.banner)}` });
    const face = el('button', { class: 'p-avatar', title: 'Change picture' }, avatar({ ...me, ...draft }, 104), el('span', { class: 'p-avatar-edit' }, icon(ICONS.edit)));
    const picker = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true });
    face.onclick = () => picker.click();
    picker.onchange = async () => {
      const f = picker.files?.[0];
      if (!f) return;
      draft.avatar = await imageFile(f, 256);
      paint();
    };
    const name = el('h2', { class: 'p-name' });
    const handle = el('div', { class: 'p-handle' });
    const status = el('div', { class: 'p-status' });
    const bio = el('div', { class: 'p-bio' });
    const paint = () => {
      banner.style.background = gradient(draft.banner);
      face.firstChild.replaceWith(avatar({ ...me, ...draft }, 104));
      name.textContent = draft.name || me.username;
      handle.textContent = `@${me.username}${draft.pronouns ? ` · ${draft.pronouns}` : ''}`;
      status.textContent = draft.status;
      status.hidden = !draft.status;
      bio.textContent = draft.bio;
      root.style.setProperty('--pa', draft.accent || 'var(--ink)');
      for (const b of accents.children) b.classList.toggle('on', b.dataset.c === draft.accent);
      for (const b of banners.children) b.classList.toggle('on', b.dataset.b === draft.banner);
    };
    const input = (k, label, max, multi) => {
      const f = el(multi ? 'textarea' : 'input', { class: 'field', maxlength: String(max), rows: multi ? '3' : null, placeholder: label });
      f.value = draft[k];
      f.addEventListener('input', () => ((draft[k] = f.value), paint()));
      return el('label', { class: 'p-field' }, el('span', {}, label), f);
    };
    const accents = el('div', { class: 'swatches' }, ...ACCENTS.map((c) => el('button', { 'data-c': c, style: `background:${c}`, title: c, onclick: () => ((draft.accent = c), paint()) })));
    const banners = el('div', { class: 'p-banners' }, ...BANNERS.map((b) => el('button', { 'data-b': b.join(','), style: `background:${gradient(b.join(','))}`, onclick: () => ((draft.banner = b.join(',')), paint()) })));
    const save = el('button', { class: 'button primary' }, 'Save profile');
    save.onclick = async () => {
      save.disabled = true;
      try {
        await api.saveProfile(draft);
        toast('Profile saved');
      } catch (e) {
        toast(e.message);
      }
      save.disabled = false;
    };
    const card = el(
      'div',
      { class: 'p-card' },
      banner,
      el('div', { class: 'p-head' }, face, picker, el('div', { class: 'p-who' }, name, handle, status)),
      bio,
    );
    const editor = el(
      'div',
      { class: 'p-edit stagger' },
      el('h3', {}, 'Profile'),
      input('name', 'Display name', 32),
      input('pronouns', 'Pronouns', 24),
      input('status', 'Status', 80),
      input('bio', 'About you', 300, true),
      el('div', { class: 'p-field' }, el('span', {}, 'Accent'), accents),
      el('div', { class: 'p-field' }, el('span', {}, 'Banner'), banners),
      el('div', { class: 'p-actions' }, save),
      el('h3', {}, 'Account'),
      el(
        'div',
        { class: 'p-actions' },
        el('button', { class: 'button', onclick: changePassword }, 'Change password'),
        el('button', { class: 'button', onclick: () => api.logout().then(() => toast('Signed out')) }, 'Sign out'),
        el('button', { class: 'button danger', onclick: deleteAccount }, 'Delete account'),
      ),
    );
    [...editor.children].forEach((c, i) => c.style.setProperty('--i', i));
    requestAnimationFrame(paint);
    return el('div', { class: 'p-page' }, card, editor);
  }

  function changePassword() {
    dialog((close) => {
      const current = el('input', { type: 'password', placeholder: 'Current password', autocomplete: 'current-password' });
      const next = el('input', { type: 'password', placeholder: 'New password (8+ characters)', autocomplete: 'new-password' });
      const form = el('form', { class: 'form' }, el('h3', {}, 'Change password'), el('label', {}, el('span', {}, 'Current'), current), el('label', {}, el('span', {}, 'New'), next), el('div', { class: 'actions' }, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'button', onclick: close }, 'Cancel'), el('button', { class: 'button primary' }, 'Change')));
      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const r = await api.post('/api/auth/password', { current: current.value, next: next.value });
          api.setSession(r.token, api.me);
          close();
          toast('Password changed. Other devices were signed out.');
        } catch (err) {
          toast(err.message);
        }
      };
      setTimeout(() => current.focus(), 60);
      return form;
    });
  }

  function deleteAccount() {
    dialog((close) => {
      const pass = el('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password' });
      const form = el('form', { class: 'form' }, el('h3', {}, 'Delete your account?'), el('p', { class: 'muted' }, 'Your profile, messages and synced data are removed for good.'), el('label', {}, el('span', {}, 'Password'), pass), el('div', { class: 'actions' }, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'button', onclick: close }, 'Cancel'), el('button', { class: 'button danger' }, 'Delete')));
      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api.post('/api/auth/delete', { password: pass.value });
          close();
          api.setSession('', null);
          toast('Account deleted');
        } catch (err) {
          toast(err.message);
        }
      };
      setTimeout(() => pass.focus(), 60);
      return form;
    });
  }

  function slide(seg) {
    const on = seg.querySelector('.on');
    seg.style.setProperty('--ind-x', `${on.offsetLeft}px`);
    seg.style.setProperty('--ind-y', `${on.offsetTop}px`);
    seg.style.setProperty('--ind-w', `${on.offsetWidth}px`);
    seg.style.setProperty('--ind-h', `${on.offsetHeight}px`);
    seg.style.setProperty('--ind-o', '1');
  }

  render();
  if (api.signedIn) api.refresh();
  return { destroy: off };
}

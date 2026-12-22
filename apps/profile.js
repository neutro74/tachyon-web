// Profile: sign in or create an account, then edit how you look to others and manage the account.

import { el, icon, ICONS, dialog } from '../ui.js';
import { avatar, empty, isImage, media, pickImage, swap } from './common.js';

const ACCENTS = ['#7aa2ff', '#3ddc97', '#ffb21f', '#ff5d8f', '#b48cff', '#4fd8ff', '#ff6b6b', '#f2f0ea'];
const BANNERS = ['#5b4bb7', '#1f7a9c', '#b0466a', '#2f8a5e', '#b8862a', '#3a3a4a'];
const bannerStyle = (banner) => (isImage(banner) ? `center / cover no-repeat url("${media(banner)}")` : (banner || '').split(',')[0] || '#2d2c3a');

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
    const banner = el('div', { class: 'p-banner' });
    const face = el('button', { class: 'p-avatar', title: 'Change picture' }, avatar({ ...me, ...draft }, 104), el('span', { class: 'p-avatar-edit' }, icon(ICONS.edit)));
    const upload = (k, opts) => {
      const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true });
      input.onchange = async () => {
        const f = input.files?.[0];
        input.value = '';
        if (!f) return;
        try {
          draft[k] = await pickImage(f, opts);
          paint();
          toast('Looks good. Save to keep it.');
        } catch (e) {
          toast(e.message);
        }
      };
      return input;
    };
    const avatarFile = upload('avatar', { maxW: 512, maxH: 512, limit: 2_000_000 });
    const bannerFile = upload('banner', { maxW: 1800, maxH: 600, limit: 4_000_000 });
    face.onclick = () => avatarFile.click();
    banner.onclick = () => bannerFile.click();
    banner.title = 'Change banner';
    const name = el('h2', { class: 'p-name' });
    const handle = el('div', { class: 'p-handle' });
    const status = el('div', { class: 'p-status' });
    const bio = el('div', { class: 'p-bio' });
    const paint = () => {
      banner.style.background = bannerStyle(draft.banner);
      removeAvatar.hidden = !draft.avatar;
      removeBanner.hidden = !isImage(draft.banner);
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
    const banners = el('div', { class: 'p-banners' }, ...BANNERS.map((b) => el('button', { 'data-b': b, style: `background:${b}`, title: b, onclick: () => ((draft.banner = b), paint()) })));
    const removeAvatar = el('button', { class: 'button', onclick: () => ((draft.avatar = ''), paint()) }, 'Remove');
    const removeBanner = el('button', { class: 'button', onclick: () => ((draft.banner = ''), paint()) }, 'Remove');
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
      el('div', { class: 'p-head' }, face, avatarFile, bannerFile, el('div', { class: 'p-who' }, name, handle, status)),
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
      el('div', { class: 'p-field' }, el('span', {}, 'Picture'), el('div', { class: 'p-actions' }, el('button', { class: 'button', onclick: () => avatarFile.click() }, 'Upload image'), removeAvatar), el('span', { class: 'p-hint' }, 'PNG, JPEG, WebP or GIF (animated GIFs stay animated), up to 2 MB.')),
      el('div', { class: 'p-field' }, el('span', {}, 'Banner'), el('div', { class: 'p-actions' }, el('button', { class: 'button', onclick: () => bannerFile.click() }, 'Upload image'), removeBanner), banners, el('span', { class: 'p-hint' }, 'An image or GIF up to 4 MB, or a colour.')),
      el('div', { class: 'p-field' }, el('span', {}, 'Accent'), accents),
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

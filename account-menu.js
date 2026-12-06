import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabase = createClient(
  'https://jukkbhcgriohapmlmdfo.supabase.co',
  'sb_publishable_aEXip-ChEGGAzZzGexKdjQ_YbLzRHOh'
);

const appBase = `${window.location.origin}/zasedak/`;

export function addAccountMenu(client = supabase) {
  const host = document.querySelector('.topbar-right, .directory-user-area');
  const email = document.querySelector('#user-email');
  if (!host || !email || document.querySelector('#user-menu')) return;

  const style = document.createElement('style');
  style.textContent = `
    .user-menu{position:relative;display:flex;align-items:center}
    .user-menu-trigger{display:flex;align-items:center;gap:10px;max-width:min(340px,42vw);padding:8px 11px;border:1px solid var(--line,#e9ebe6);border-radius:12px;background:#fff;color:var(--ink,#202a35);font:600 13px var(--font,'DM Sans',sans-serif);cursor:pointer}
    .user-menu-trigger:hover,.user-menu-trigger[aria-expanded="true"]{border-color:#cbd8ce;background:#fbfcfa}
    .user-menu-trigger:focus-visible,.user-menu-link:focus-visible,.user-menu-action:focus-visible{outline:3px solid #a9cbb5;outline-offset:2px}
    .user-menu-trigger #user-email{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .user-menu-chevron{width:8px;height:8px;flex:none;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg) translateY(-2px);transition:transform .15s ease}
    .user-menu-trigger[aria-expanded="true"] .user-menu-chevron{transform:rotate(225deg) translate(-2px,-1px)}
    .user-menu-panel{position:absolute;z-index:20;top:calc(100% + 9px);right:0;width:220px;padding:7px;border:1px solid var(--line,#e9ebe6);border-radius:14px;background:#fff;box-shadow:0 14px 36px #202a351f}
    .user-menu-panel[hidden]{display:none}
    .user-menu-link,.user-menu-action{display:flex;width:100%;align-items:center;padding:11px 12px;border:0;border-radius:9px;background:transparent;color:var(--ink,#202a35);font:500 14px var(--font,'DM Sans',sans-serif);text-align:left;text-decoration:none;cursor:pointer}
    .user-menu-link:hover,.user-menu-action:hover{background:#f4f7f3;color:#32624f}
    .user-menu-action-danger{color:#a33e3e}
    .user-menu-action-danger:hover{background:#fff4f2;color:#8e3030}
    .user-menu-separator{height:1px;margin:5px 4px;background:var(--line,#e9ebe6)}
    .account-dialog{width:min(440px,calc(100% - 32px));padding:0;border:1px solid var(--line,#e9ebe6);border-radius:18px;color:var(--ink,#202a35);box-shadow:0 20px 60px #202a3530}
    .account-dialog::backdrop{background:#202a3555;backdrop-filter:blur(2px)}
    .account-dialog-content{padding:26px;font-family:var(--font,'DM Sans',sans-serif)}
    .account-dialog h2{margin:0 0 8px;font:700 22px var(--display,'Manrope',sans-serif)}
    .account-dialog p{color:var(--muted,#8a9297);font-size:14px;line-height:1.5}
    .account-dialog label{display:block;margin:20px 0 7px;font-size:13px;font-weight:600}
    .account-dialog input{width:100%;padding:12px;border:1px solid var(--line,#e9ebe6);border-radius:10px;font:inherit}
    .account-dialog input[readonly]{background:#f6f7f3;color:#69756d}
    .account-dialog-status{min-height:18px;margin:12px 0 0;font-size:13px}
    .account-dialog-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:22px}
    .account-dialog-actions button{padding:10px 14px;border:1px solid var(--line,#e9ebe6);border-radius:10px;background:#fff;color:var(--ink,#202a35);font:600 13px var(--font,'DM Sans',sans-serif);cursor:pointer}
    .account-dialog-actions button[type="submit"]{border-color:#417a63;background:#417a63;color:#fff}
    .account-dialog-actions .account-global-sign-out{margin-right:auto;border-color:#f3d4d0;color:#a33e36}
    .directory-user-area{display:flex;align-items:center}
    @media(max-width:600px){.user-menu-trigger{max-width:48vw;padding:7px 9px;gap:8px}.user-menu-trigger #user-email{font-size:12px}.user-menu-panel{width:210px}}
  `;
  document.head.append(style);

  const wrapper = document.createElement('div');
  wrapper.className = 'user-menu';
  wrapper.id = 'user-menu';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'user-menu-trigger';
  trigger.setAttribute('aria-haspopup', 'true');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', 'user-menu-panel');
  trigger.setAttribute('aria-label', 'Otevřít uživatelské menu');
  const chevron = document.createElement('span');
  chevron.className = 'user-menu-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  trigger.append(email, chevron);

  const panel = document.createElement('nav');
  panel.className = 'user-menu-panel';
  panel.id = 'user-menu-panel';
  panel.setAttribute('aria-label', 'Uživatelské menu');
  panel.hidden = true;
  panel.innerHTML = `<button type="button" class="user-menu-action" data-open-account>Můj účet</button><a class="user-menu-link" href="${appBase}">Zasedáky</a><a class="user-menu-link" href="${appBase}seznamy/">Seznam žáků</a><a class="user-menu-link" href="${appBase}ucebny/">Učebny</a><a class="user-menu-link" href="${appBase}sablony/" data-admin-link hidden>Šablony</a><a class="user-menu-link" href="${appBase}admin/" data-admin-link hidden>Admin</a><span class="user-menu-separator" aria-hidden="true"></span><button type="button" class="user-menu-action user-menu-action-danger" data-sign-out>Odhlásit se</button>`;
  wrapper.append(trigger, panel);
  host.append(wrapper);

  const dialog = document.createElement('dialog');
  dialog.className = 'account-dialog';
  dialog.setAttribute('aria-labelledby', 'account-dialog-title');
  dialog.innerHTML = '<form class="account-dialog-content" id="account-form"><h2 id="account-dialog-title">Můj účet</h2><label for="account-email">E-mail</label><input id="account-email" type="email" readonly><label for="account-created">Účet vytvořen</label><input id="account-created" type="text" readonly><label for="account-display-name">Zobrazované jméno</label><input id="account-display-name" type="text" maxlength="60" autocomplete="nickname" placeholder="Například Jana Nováková"><div class="account-dialog-actions"><button type="button" id="save-display-name">Uložit jméno</button></div><label for="account-password">Nové heslo</label><input id="account-password" type="password" minlength="8" autocomplete="new-password" required placeholder="Alespoň 8 znaků"><div id="account-dialog-status" class="account-dialog-status" role="status" aria-live="polite"></div><div class="account-dialog-actions"><button type="button" class="account-global-sign-out" id="global-sign-out">Odhlásit ze všech zařízení</button><button type="button" data-close-account>Zavřít</button><button type="submit">Změnit heslo</button></div></form>';
  document.body.append(dialog);

  const adminLinks = panel.querySelectorAll('[data-admin-link]');
  let accountUser = null;
  client.auth.getUser().then(({ data, error }) => {
    if (error) throw error;
    accountUser = data.user;
    if (accountUser) setDisplayName(accountUser);
  }).catch(error => showToast(error.message || 'Údaje účtu se nepodařilo načíst.', true));

  client.from('profiles').select('role').maybeSingle().then(({ data, error }) => {
    adminLinks.forEach(link => { link.hidden = Boolean(error) || data?.role !== 'admin'; });
  });

  function closeMenu() {
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }
  function setDisplayName(user) {
    const displayName = user.user_metadata?.display_name?.trim();
    email.textContent = displayName || user.email || '';
    email.title = displayName ? (user.email || '') : '';
  }
  trigger.addEventListener('click', () => {
    const isOpen = trigger.getAttribute('aria-expanded') === 'true';
    trigger.setAttribute('aria-expanded', String(!isOpen));
    panel.hidden = isOpen;
  });
  panel.addEventListener('click', async event => {
    if (event.target.closest('a')) closeMenu();
    if (event.target.closest('[data-open-account]')) {
      closeMenu();
      dialog.querySelector('#account-dialog-status').textContent = '';
      dialog.querySelector('#account-password').value = '';
      dialog.showModal();
      const { data, error } = await client.auth.getUser();
      if (error) {
        dialog.querySelector('#account-dialog-status').textContent = error.message || 'Údaje účtu se nepodařilo načíst.';
        return;
      }
      accountUser = data.user;
      if (!accountUser) {
        dialog.querySelector('#account-dialog-status').textContent = 'Přihlášení vypršelo. Přihlaste se znovu.';
        return;
      }
      dialog.querySelector('#account-email').value = accountUser.email || '';
      dialog.querySelector('#account-created').value = accountUser.created_at
        ? new Date(accountUser.created_at).toLocaleDateString('cs-CZ')
        : '—';
      dialog.querySelector('#account-display-name').value = accountUser.user_metadata?.display_name || '';
      setDisplayName(accountUser);
      dialog.querySelector('#account-display-name').focus();
    }
    if (event.target.closest('[data-sign-out]')) {
      closeMenu();
      const { error } = await client.auth.signOut();
      if (error) showToast(error.message, true);
      else window.location.reload();
    }
  });
  document.addEventListener('click', event => {
    if (!wrapper.contains(event.target)) closeMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      closeMenu();
      trigger.focus();
    }
  });
  dialog.querySelector('[data-close-account]').addEventListener('click', () => dialog.close());
  dialog.querySelector('#save-display-name').addEventListener('click', async event => {
    const button = event.currentTarget;
    const input = dialog.querySelector('#account-display-name');
    const displayName = input.value.trim();
    const status = dialog.querySelector('#account-dialog-status');
    if (displayName.length > 60) {
      status.textContent = 'Zobrazované jméno může mít nejvýše 60 znaků.';
      return;
    }
    if (!accountUser) {
      status.textContent = 'Přihlášení vypršelo. Přihlaste se znovu.';
      return;
    }
    button.disabled = true;
    status.textContent = '';
    try {
      const userMetadata = { ...(accountUser.user_metadata || {}), display_name:displayName || null };
      const { data, error } = await client.auth.updateUser({ data:userMetadata });
      if (error) throw error;
      accountUser = data.user;
      setDisplayName(accountUser);
      status.textContent = 'Zobrazované jméno bylo uloženo.';
      showToast('Zobrazované jméno bylo uloženo.');
    } catch (error) {
      status.textContent = error.message || 'Zobrazované jméno se nepodařilo uložit.';
      showToast(status.textContent, true);
    } finally {
      button.disabled = false;
    }
  });
  dialog.querySelector('#global-sign-out').addEventListener('click', async event => {
    if (!window.confirm('Opravdu odhlásit tento účet ze všech zařízení?')) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const { error } = await client.auth.signOut({ scope:'global' });
      if (error) throw error;
      window.location.reload();
    } catch (error) {
      dialog.querySelector('#account-dialog-status').textContent = error.message || 'Odhlášení ze všech zařízení se nepodařilo.';
      showToast(error.message || 'Odhlášení ze všech zařízení se nepodařilo.', true);
      button.disabled = false;
    }
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  dialog.querySelector('#account-form').addEventListener('submit', async event => {
    event.preventDefault();
    const submit = dialog.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const { error } = await client.auth.updateUser({ password: dialog.querySelector('#account-password').value });
      if (error) throw error;
      dialog.close();
      dialog.querySelector('#account-form').reset();
      showToast('Heslo bylo změněno.');
    } catch (error) {
      showToast(error.message || 'Heslo se nepodařilo změnit.', true);
    } finally {
      submit.disabled = false;
    }
  });
}

function showToast(message, isError = false) {
  const toast = document.querySelector('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('visible');
  window.setTimeout(() => toast.classList.remove('visible'), 3500);
}

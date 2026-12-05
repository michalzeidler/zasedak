import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { clampDeskPosition, createDeskId, findOpenDeskPosition, fitLayoutToBounds, getPointerOffset, normalizeLayout, pointerToNormalizedPosition } from './desk-layout.mjs';

const supabase = createClient('https://jukkbhcgriohapmlmdfo.supabase.co', 'sb_publishable_aEXip-ChEGGAzZzGexKdjQ_YbLzRHOh');
const $ = selector => document.querySelector(selector);
const page = document.body.dataset.page;
const status = $('#page-status');
const content = $('#directory-content');
const seatingRestrictionOptions = [
  { value: 'first_row', label: '1. řada' },
  { value: 'first_three_rows', label: '1.–3. řada' }
];
let templatesAccessRevoked = false;
let templates = [];
let templateEditor = null;
const studentColorOptions = [
  { value: '', label: 'Bez barvy' },
  { value: 'red', label: 'Červená' },
  { value: 'orange', label: 'Oranžová' },
  { value: 'yellow', label: 'Žlutá' },
  { value: 'green', label: 'Zelená' },
  { value: 'blue', label: 'Modrá' },
  { value: 'purple', label: 'Fialová' },
  { value: 'pink', label: 'Růžová' }
];

function esc(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
}
function showError(message) {
  if (status) { status.textContent = message; status.classList.add('error'); }
}
function showToast(message, isError = false) {
  const toast = $('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('visible');
  setTimeout(() => toast.classList.remove('visible'), 3500);
}

function positionPickerPopover(popover, picker) {
  const rect = picker.getBoundingClientRect();
  const width = Math.min(380, window.innerWidth - 24);
  popover.hidden = false;
  popover.style.setProperty('position', 'fixed', 'important');
  popover.style.setProperty('width', `${width}px`, 'important');
  popover.style.setProperty('max-width', 'calc(100vw - 24px)', 'important');
  popover.style.setProperty('max-height', 'min(72vh, 620px)', 'important');
  popover.style.setProperty('overflow-y', 'auto', 'important');
  popover.style.setProperty('transform', 'none', 'important');
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
  popover.style.setProperty('left', `${left}px`, 'important');
  popover.style.setProperty('right', 'auto', 'important');
  popover.style.setProperty('top', '12px', 'important');
  const popoverHeight = popover.getBoundingClientRect().height;
  const below = rect.bottom + 4;
  const top = below + popoverHeight <= window.innerHeight - 12 ? below : Math.max(12, rect.top - popoverHeight - 4);
  popover.style.setProperty('top', `${top}px`, 'important');
  const options = popover.querySelector('.student-rule-options');
  if (options) options.style.maxHeight = 'min(58vh, 480px)';
}

function templateValuesFromForm() {
  const name = $('#template-name').value.trim();
  const rows = Number($('#template-rows').value);
  const desksPerRow = Number($('#template-columns').value);
  if (!name || name.length > 80) throw new Error('Zadejte název šablony do 80 znaků.');
  if (!templateEditor || !templateEditor.layout.some(Boolean)) throw new Error('Šablona musí obsahovat alespoň jednu lavici.');
  return { name, rows, desks_per_row:desksPerRow, layout:templateEditor.layout.filter(Boolean) };
}

async function loadTemplates() {
  const { data, error } = await supabase.from('seating_templates').select('id,name,rows,desks_per_row,layout,updated_at').order('name');
  if (error) throw error;
  templates = data || [];
  renderTemplateLibrary();
}

function renderTemplateLibrary() {
  const library = $('#template-library');
  library.innerHTML = templates.length ? templates.map(template => `<details class="template-card"><summary><span>${esc(template.name)}</span><small>${template.desks_per_row} × ${template.rows} · ${normalizeLayout(template.layout).filter(Boolean).length} lavic</small></summary><div class="template-card-actions"><button type="button" class="button button-soft" data-template-edit="${esc(template.id)}">Upravit</button><button type="button" class="button button-danger" data-template-delete="${esc(template.id)}">Smazat</button></div><div class="template-mini-layout" style="--template-columns:${template.desks_per_row}">${normalizeLayout(template.layout).map((desk,index)=>desk?`<span class="template-mini-desk" aria-hidden="true" style="left:${desk.x*100}%;top:${desk.y*100}%;width:min(80px,${90/template.desks_per_row}%);aspect-ratio:3.2;--desk-rotation:${desk.rotation}deg"><i class="template-mini-seat"></i><i class="template-mini-seat"></i></span>`:'').join('')}</div></details>`).join('') : '<div class="directory-empty">Zatím zde nejsou žádné šablony. Vytvořte první tlačítkem „Nová šablona“.</div>';
  library.querySelectorAll('[data-template-edit]').forEach(button => button.addEventListener('click', () => {
    const template = templates.find(item => item.id === button.dataset.templateEdit);
    if (template) openTemplateEditor(template);
  }));
  library.querySelectorAll('[data-template-delete]').forEach(button => button.addEventListener('click', async () => {
    const template = templates.find(item => item.id === button.dataset.templateDelete);
    if (!template || !window.confirm(`Smazat šablonu „${template.name}“? Již vytvořených tříd se změna nedotkne.`)) return;
    button.disabled = true;
    try {
      const { data, error } = await supabase.from('seating_templates').delete().eq('id', template.id).select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Šablonu se nepodařilo smazat.');
      await loadTemplates();
      showToast('Šablona byla smazána.');
    } catch (error) { showToast(error.message || 'Šablonu se nepodařilo smazat.', true); button.disabled = false; }
  }));
}

function openTemplateEditor(template = null) {
  const rows = template?.rows || 5, columns = template?.desks_per_row || 3;
  templateEditor = {
    id:template?.id || null,
    layout:template ? normalizeLayout(template.layout) : [],
    selectedDeskId:null
  };
  $('#template-name').value = template?.name || '';
  $('#template-rows').value = String(rows);
  $('#template-columns').value = String(columns);
  $('#template-editor-title').textContent = template ? `Upravit šablonu „${template.name}“` : 'Nová šablona';
  $('#template-save').textContent = template ? 'Uložit změny šablony' : 'Uložit jako šablonu';
  $('#template-editor').hidden = false;
  renderTemplateEditor();
  $('#template-editor').scrollIntoView({ behavior:'smooth', block:'start' });
  $('#template-name').focus();
}

function renderTemplateEditor() {
  if (!templateEditor) return;
  const canvas = $('#template-canvas');
  const rows = Number($('#template-rows').value), columns = Number($('#template-columns').value);
  const fittedLayout = fitLayoutToBounds(templateEditor.layout, rows, columns);
  if (templateEditor.layout.some(Boolean)) {
    canvas.style.width = `${fittedLayout.widthRatio * 100}%`;
    canvas.style.height = 'auto';
    canvas.style.aspectRatio = `${fittedLayout.widthRatio} / ${fittedLayout.heightRatio}`;
  } else {
    canvas.style.width = '100%';
    canvas.style.height = `${Math.max(360, Math.min(620, 520 * rows / columns))}px`;
    canvas.style.aspectRatio = '';
  }
  canvas.innerHTML = templateEditor.layout.some(Boolean) ? templateEditor.layout.map((desk,index) => {
    if (!desk) return '';
    const position = fittedLayout.positions.find(item => item.index === index);
    return `<button type="button" class="layout-desk is-editing ${templateEditor.selectedDeskId === desk.id ? 'is-selected' : ''}" data-template-desk="${esc(desk.id)}" data-template-index="${index}" style="left:${position.x}%;top:${position.y}%;width:${position.width}%;--desk-rotation:${desk.rotation}deg" aria-label="Lavice ${index+1}, přetáhněte pro přesun"><span class="desk-top"><span class="desk-seats" aria-hidden="true"><span class="seat empty template-seat"><span class="seat-plus">＋</span></span><span class="seat empty template-seat"><span class="seat-plus">＋</span></span></span></span><span class="desk-leg template-desk-leg" aria-hidden="true"></span><span class="template-desk-label">Lavice ${index+1}</span></button>`;
  }).join('') : '<p class="template-canvas-empty">Přidejte první lavici pomocí tlačítka nad plochou.</p>';
  canvas.querySelectorAll('[data-template-desk]').forEach(node => {
    node.addEventListener('click', event => { event.stopPropagation(); templateEditor.selectedDeskId = node.dataset.templateDesk; renderTemplateEditor(); });
    node.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      templateEditor.selectedDeskId = node.dataset.templateDesk;
      node.classList.add('is-selected');
      $('#template-rotate').disabled = false;
      $('#template-remove').disabled = templateEditor.layout.filter(Boolean).length <= 1;
      const canvasRect = canvas.getBoundingClientRect();
      const bounds = {
        left:canvasRect.left + canvas.clientLeft,
        top:canvasRect.top + canvas.clientTop,
        width:canvas.clientWidth,
        height:canvas.clientHeight
      };
      const offset = getPointerOffset(event.clientX, event.clientY, node.getBoundingClientRect());
      node.setPointerCapture(event.pointerId);
      const update = pointer => {
        const desk = templateEditor.layout.find(item => item?.id === node.dataset.templateDesk);
        if (!desk) return;
        const { x, y } = pointerToNormalizedPosition(pointer.clientX, pointer.clientY, offset, bounds);
        desk.x = clampDeskPosition(fittedLayout.minX + x * fittedLayout.widthRatio);
        desk.y = clampDeskPosition((fittedLayout.minY + y * fittedLayout.heightRatio) / fittedLayout.verticalScale);
        node.style.left = `${x*100}%`;
        node.style.top = `${y*100}%`;
      };
      const finish = () => {
        node.removeEventListener('pointermove', update);
        node.removeEventListener('pointerup', finish);
        node.removeEventListener('pointercancel', finish);
        renderTemplateEditor();
      };
      node.addEventListener('pointermove', update);
      node.addEventListener('pointerup', finish, { once:true });
      node.addEventListener('pointercancel', finish, { once:true });
    });
  });
  $('#template-desk-count').textContent = `${templateEditor.layout.filter(Boolean).length} / 64 lavic`;
  $('#template-rotate').disabled = !templateEditor.selectedDeskId;
  $('#template-remove').disabled = !templateEditor.selectedDeskId;
}

async function renderTemplates() {
  $('#templates-status').textContent = 'Načítám šablony…';
  try {
    await loadTemplates();
    if (templatesAccessRevoked) return;
    $('#templates-status').textContent = '';
  } catch (error) {
    $('#templates-status').textContent = `${error.message || 'Šablony se nepodařilo načíst.'} Zkontrolujte migraci seating_templates v Supabase.`;
    $('#templates-status').classList.add('error');
  }
}

function bindTemplateEditor() {
  if (!$('#template-form')) return;
  $('#new-template').addEventListener('click', () => openTemplateEditor());
  $('#cancel-template-edit').addEventListener('click', () => { templateEditor = null; $('#template-editor').hidden = true; });
  $('#template-rows').addEventListener('change', renderTemplateEditor);
  $('#template-columns').addEventListener('change', renderTemplateEditor);
  $('#template-add-desk').addEventListener('click', () => {
    if (!templateEditor) return;
    if (templateEditor.layout.filter(Boolean).length >= 64) return showToast('Šablona může obsahovat nejvýše 64 lavic.', true);
    const desk = { id:createDeskId(), ...findOpenDeskPosition(templateEditor.layout) };
    const hole = templateEditor.layout.findIndex(item => !item);
    if (hole < 0) templateEditor.layout.push(desk);
    else templateEditor.layout[hole] = desk;
    templateEditor.selectedDeskId = desk.id;
    renderTemplateEditor();
  });
  $('#template-rotate').addEventListener('click', () => {
    const desk = templateEditor?.layout.find(item => item?.id === templateEditor.selectedDeskId);
    if (desk) { desk.rotation = (desk.rotation + 90) % 360; renderTemplateEditor(); }
  });
  $('#template-remove').addEventListener('click', () => {
    if (!templateEditor || templateEditor.layout.filter(Boolean).length <= 1) return showToast('Šablona musí obsahovat alespoň jednu lavici.', true);
    const index = templateEditor.layout.findIndex(item => item?.id === templateEditor.selectedDeskId);
    if (index >= 0) templateEditor.layout.splice(index, 1);
    templateEditor.selectedDeskId = null;
    renderTemplateEditor();
  });
  $('#template-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#template-save');
    button.disabled = true;
    try {
      const values = templateValuesFromForm();
      const query = templateEditor.id
        ? supabase.from('seating_templates').update({ ...values, updated_at:new Date().toISOString() }).eq('id', templateEditor.id)
        : supabase.from('seating_templates').insert(values);
      const { data, error } = await query.select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Šablonu se nepodařilo uložit. Zkontrolujte přístup administrátora.');
      templateEditor = null;
      $('#template-editor').hidden = true;
      await loadTemplates();
      showToast('Šablona byla uložena.');
    } catch (error) { showToast(error.message || 'Šablonu se nepodařilo uložit.', true); }
    finally { button.disabled = false; }
  });
}

function addMenu() {
  const email = $('#user-email');
  const host = $('.topbar-right') || $('.directory-user-area');
  if (!email || !host || $('#user-menu')) return;
  const style = document.createElement('style');
  style.textContent = '.user-menu{position:relative}.user-menu-trigger{display:flex;align-items:center;gap:9px;min-height:38px;padding:8px 11px;border:1px solid var(--line,#e9ebe6);border-radius:12px;background:#fff;color:var(--ink,#202a35);cursor:pointer}.user-menu-panel{position:absolute;z-index:40;top:calc(100% + 8px);right:0;width:220px;padding:7px;border:1px solid var(--line,#e9ebe6);border-radius:14px;background:#fff;box-shadow:0 14px 36px #202a351f}.user-menu-panel[hidden]{display:none}.user-menu-link,.user-menu-action{display:flex;width:100%;align-items:center;padding:11px 12px;border:0;border-radius:9px;background:transparent;color:var(--ink,#202a35);font:500 14px var(--font,"DM Sans",sans-serif);text-decoration:none;cursor:pointer}.user-menu-link:hover,.user-menu-action:hover{background:#f4f7f3}';
  document.head.append(style);
  const wrapper = document.createElement('div'); wrapper.className = 'user-menu'; wrapper.id = 'user-menu';
  const trigger = document.createElement('button'); trigger.type = 'button'; trigger.className = 'user-menu-trigger'; trigger.setAttribute('aria-expanded', 'false'); trigger.append(email);
  const panel = document.createElement('nav'); panel.className = 'user-menu-panel'; panel.hidden = true;
  const base = `${window.location.origin}/zasedak/`;
  panel.innerHTML = `<a class="user-menu-link" href="${base}">Zasedáky</a><a class="user-menu-link" href="${base}seznamy/">Seznam žáků</a><a class="user-menu-link" href="${base}ucebny/">Učebny</a><a class="user-menu-link" href="${base}sablony/" data-admin-link hidden>Šablony</a><a class="user-menu-link" href="${base}admin/" data-admin-link hidden>Admin</a><button type="button" class="user-menu-action" data-sign-out>Odhlásit se</button>`;
  wrapper.append(trigger, panel); host.append(wrapper);
  trigger.addEventListener('click', () => { const open = trigger.getAttribute('aria-expanded') === 'true'; trigger.setAttribute('aria-expanded', String(!open)); panel.hidden = open; });
  document.addEventListener('click', event => { if (!wrapper.contains(event.target)) { panel.hidden = true; trigger.setAttribute('aria-expanded', 'false'); } });
  panel.addEventListener('click', async event => {
    if (event.target.closest('[data-sign-out]')) {
      const { error } = await supabase.auth.signOut();
      if (error) showToast(error.message, true); else window.location.replace('../');
    }
  });
  supabase.from('profiles').select('role').maybeSingle().then(({ data, error }) => {
    panel.querySelectorAll('[data-admin-link]').forEach(link => { link.hidden = Boolean(error) || data?.role !== 'admin'; });
  });
}

async function init() {
  const { data: sessionData, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!sessionData.session) { window.location.replace('../'); return; }
  const email = $('#user-email');
  if (email) email.textContent = sessionData.session.user.email || '';
  addMenu();
  if (page === 'templates') {
    const userId = sessionData.session.user.id;
    supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || (event === 'SIGNED_IN' && session?.user?.id !== userId)) {
        templatesAccessRevoked = true;
        $('#templates-content').hidden = true;
        window.location.replace('../');
      }
    });
    const { data: profile, error: profileError } = await supabase.from('profiles').select('role').eq('id', userId).maybeSingle();
    if (templatesAccessRevoked) return;
    if (profileError) throw profileError;
    if (profile?.role !== 'admin') { showError('Tato stránka je přístupná pouze administrátorům.'); return; }
    bindTemplateEditor();
    await renderTemplates();
    if (templatesAccessRevoked) return;
    $('#templates-content').hidden = false;
  } else if (page === 'students') await renderStudents(); else await renderClassrooms();
  if (status && !status.classList.contains('error')) status.textContent = '';
}

async function renderStudents() {
  const { data: rooms, error: roomError } = await supabase.from('classes').select('id,name').order('created_at');
  if (roomError) throw roomError;
  const { data: students, error: studentError } = await supabase.from('students').select('*').order('sort_order');
  if (studentError) throw studentError;
  const colorsAvailable = !(students || []).some(student => !Object.hasOwn(student, 'color'));
  if (!colorsAvailable) showError('Barvy žáků nejsou dostupné. Nejprve spusťte migraci student_colors v Supabase.');
  const byClass = new Map();
  for (const student of students || []) {
    if (!byClass.has(student.class_id)) byClass.set(student.class_id, []);
    byClass.get(student.class_id).push(student);
  }
  const classes = (rooms || []).map(room => ({ ...room, students: (byClass.get(room.id) || []).sort((a,b) => a.name.localeCompare(b.name, 'cs')) }));
  if (!classes.length) { content.innerHTML = '<div class="directory-empty">Zatím nemáte žádné učebny ani žáky.</div>'; return; }
  content.innerHTML = `<div class="student-class-tiles">${classes.map(room => `<button type="button" class="student-class-tile" data-class-id="${esc(room.id)}"><span class="student-class-tile-icon">▦</span><span class="student-class-tile-name">${esc(room.name)}</span><span class="student-class-tile-count">${room.students.length} žáků</span></button>`).join('')}</div><section id="student-class-detail" class="student-class-detail" hidden></section>`;
  const detail = $('#student-class-detail');

  content.querySelectorAll('.student-class-tile').forEach(tile => tile.addEventListener('click', async () => {
    const room = classes.find(item => item.id === tile.dataset.classId);
    if (!room) return;
    content.querySelectorAll('.student-class-tile').forEach(button => button.classList.toggle('selected', button === tile));
    const { data: rules, error } = await supabase.from('student_seating_exclusions').select('student_id,excluded_student_id').eq('class_id', room.id);
    if (error) { showError(error.message); return; }
    const ruleMap = new Map();
    for (const rule of rules || []) {
      if (!ruleMap.has(rule.student_id)) ruleMap.set(rule.student_id, new Set());
      ruleMap.get(rule.student_id).add(rule.excluded_student_id);
    }
    const restrictionMap = new Map(room.students.map(student => [student.id, new Set(
      seatingRestrictionOptions.filter(option => student.seating_restrictions?.includes(option.value)).slice(0, 1).map(option => option.value)
    )]));
    detail.hidden = false;
    detail.innerHTML = `<div class="student-table-heading"><div><div class="eyebrow">SEZNAM TŘÍDY</div><h2>${esc(room.name)}</h2></div><button type="button" class="student-table-back">Zpět na třídy</button></div>${room.students.length ? `<div class="student-table-scroll"><table class="student-rules-table"><thead><tr><th>Jméno žáka</th><th>Nemá sedět s</th><th>Omezení</th></tr></thead><tbody>${room.students.map(student => { const selected = ruleMap.get(student.id) || new Set(); const names = room.students.filter(other => other.id !== student.id && selected.has(other.id)).map(other => other.name); const restrictions = seatingRestrictionOptions.filter(option => restrictionMap.get(student.id).has(option.value)).map(option => option.label); const colorLabel = studentColorOptions.find(option => option.value === (student.color || ''))?.label || 'Bez barvy'; return `<tr><th scope="row"><button type="button" class="student-color-picker" data-student-id="${esc(student.id)}" data-student-color="${esc(student.color || '')}" aria-label="${esc(`${student.name}: změnit barvu, ${colorLabel}`)}" ${colorsAvailable ? '' : 'disabled'}><span class="student-color-swatch" aria-hidden="true"></span><span>${esc(student.name)}</span></button></th><td><button type="button" class="student-rule-picker" data-student-id="${esc(student.id)}"><span class="student-rule-value">${names.length ? esc(names.join(', ')) : 'Vybrat žáky'}</span><span>⌄</span></button></td><td><button type="button" class="student-restriction-picker student-rule-picker" data-student-id="${esc(student.id)}"><span class="student-rule-value">${restrictions.length ? esc(restrictions.join(', ')) : 'Vybrat omezení'}</span><span>⌄</span></button></td></tr>`; }).join('')}</tbody></table></div><div id="student-rule-popover" class="student-rule-popover" hidden></div><div id="student-restriction-popover" class="student-rule-popover" hidden></div><div id="student-color-popover" class="student-rule-popover" hidden></div>` : '<div class="directory-empty">V této třídě zatím nejsou žádní žáci.</div>'}`;
    detail.querySelector('.student-table-back').addEventListener('click', () => { detail.hidden = true; content.querySelectorAll('.student-class-tile').forEach(button => button.classList.remove('selected')); });

    const popover = $('#student-rule-popover');
    detail.querySelectorAll('.student-rule-picker:not(.student-restriction-picker)').forEach(picker => picker.addEventListener('click', event => {
      event.stopPropagation();
      const currentId = picker.dataset.studentId;
      const eligible = room.students.filter(other => other.id !== currentId);
      const selected = ruleMap.get(currentId) || new Set();
      if (!popover.hidden && popover.dataset.studentId === currentId) { popover.hidden = true; return; }
      $('#student-restriction-popover').hidden = true;
      $('#student-color-popover').hidden = true;
      popover.dataset.studentId = currentId;
      popover.innerHTML = `<div class="student-rule-popover-title">Nemá sedět s</div><div class="student-rule-options">${eligible.map(other => `<label class="student-rule-option"><input type="checkbox" value="${esc(other.id)}" ${selected.has(other.id) ? 'checked' : ''}><span>${esc(other.name)}</span></label>`).join('') || '<span class="student-rule-empty">Ve třídě není další žák.</span>'}</div><button type="button" class="student-rule-done">Hotovo</button>`;

      positionPickerPopover(popover, picker);

      popover.querySelectorAll('input').forEach(input => input.addEventListener('change', async () => {
        const checked = input.checked;
        input.disabled = true;
        try {
          const result = checked
            ? await supabase.from('student_seating_exclusions').insert({ class_id:room.id, student_id:currentId, excluded_student_id:input.value })
            : await supabase.from('student_seating_exclusions').delete().eq('class_id', room.id).eq('student_id', currentId).eq('excluded_student_id', input.value);
          if (result.error) throw result.error;
          if (checked) selected.add(input.value); else selected.delete(input.value);
          ruleMap.set(currentId, selected);
          const names = eligible.filter(other => selected.has(other.id)).map(other => other.name);
          picker.querySelector('.student-rule-value').textContent = names.length ? names.join(', ') : 'Vybrat žáky';
          showToast('Pravidlo bylo uloženo.');
        } catch (error) {
          input.checked = !checked;
          showToast(error.message || 'Pravidlo se nepodařilo uložit.', true);
        } finally {
          input.disabled = false;
        }
      }));
      popover.querySelector('.student-rule-done').addEventListener('click', () => { popover.hidden = true; });
    }));
    const restrictionPopover = $('#student-restriction-popover');
    detail.querySelectorAll('.student-restriction-picker').forEach(picker => picker.addEventListener('click', event => {
      event.stopPropagation();
      const currentId = picker.dataset.studentId;
      const selected = restrictionMap.get(currentId);
      if (!restrictionPopover.hidden && restrictionPopover.dataset.studentId === currentId) { restrictionPopover.hidden = true; return; }
      popover.hidden = true;
      $('#student-color-popover').hidden = true;
      restrictionPopover.dataset.studentId = currentId;
      restrictionPopover.innerHTML = `<div class="student-rule-popover-title">Omezení</div><div class="student-rule-options">${seatingRestrictionOptions.map(option => `<label class="student-rule-option"><input type="checkbox" value="${option.value}" ${selected.has(option.value) ? 'checked' : ''}><span>${option.label}</span></label>`).join('')}</div><button type="button" class="student-rule-done">Hotovo</button>`;
      positionPickerPopover(restrictionPopover, picker);

      restrictionPopover.querySelectorAll('input').forEach(input => input.addEventListener('change', async () => {
        const inputs = [...restrictionPopover.querySelectorAll('input')];
        const next = input.checked ? [input.value] : [];
        inputs.forEach(option => { option.checked = next.includes(option.value); });
        const controls = [...content.querySelectorAll('button'), ...restrictionPopover.querySelectorAll('input')].filter(control => !control.disabled);
        controls.forEach(control => { control.disabled = true; });
        try {
          const { error } = await supabase.from('students').update({ seating_restrictions: next }).eq('id', currentId);
          if (error) throw error;
          selected.clear();
          next.forEach(value => selected.add(value));
          room.students.find(student => student.id === currentId).seating_restrictions = next;
          const labels = seatingRestrictionOptions.filter(option => selected.has(option.value)).map(option => option.label);
          picker.querySelector('.student-rule-value').textContent = labels.length ? labels.join(', ') : 'Vybrat omezení';
          showToast('Omezení bylo uloženo.');
        } catch (error) {
          inputs.forEach(option => { option.checked = selected.has(option.value); });
          showToast(error.message || 'Omezení se nepodařilo uložit.', true);
        } finally {
          controls.forEach(control => { control.disabled = false; });
        }
      }));
      restrictionPopover.querySelector('.student-rule-done').addEventListener('click', () => { restrictionPopover.hidden = true; });
    }));
    const colorPopover = $('#student-color-popover');
    detail.querySelectorAll('.student-color-picker').forEach(picker => picker.addEventListener('click', event => {
      event.stopPropagation();
      const student = room.students.find(item => item.id === picker.dataset.studentId);
      if (!colorPopover.hidden && colorPopover.dataset.studentId === student.id) { colorPopover.hidden = true; return; }
      popover.hidden = true;
      restrictionPopover.hidden = true;
      colorPopover.dataset.studentId = student.id;
      colorPopover.innerHTML = `<div class="student-rule-popover-title">Barva žáka: ${esc(student.name)}</div><div class="student-rule-options">${studentColorOptions.map(option => `<label class="student-rule-option"><input type="radio" name="student-color" value="${option.value}" ${(student.color || '') === option.value ? 'checked' : ''}><span class="student-color-swatch" data-student-color="${option.value}" aria-hidden="true"></span><span>${option.label}</span></label>`).join('')}</div><button type="button" class="student-rule-done">Hotovo</button>`;
      positionPickerPopover(colorPopover, picker);

      colorPopover.querySelectorAll('input').forEach(input => input.addEventListener('change', async () => {
        const inputs = [...colorPopover.querySelectorAll('input')];
        const controls = [...content.querySelectorAll('button'), ...inputs].filter(control => !control.disabled);
        controls.forEach(control => { control.disabled = true; });
        try {
          const color = input.value || null;
          const { data, error } = await supabase.from('students').update({ color }).eq('id', student.id).eq('class_id', room.id).select('id').maybeSingle();
          if (error) throw error;
          if (!data) throw new Error('Barvu se nepodařilo uložit. Žák již není dostupný.');
          student.color = color;
          picker.dataset.studentColor = color || '';
          const label = studentColorOptions.find(option => option.value === (color || '')).label;
          picker.setAttribute('aria-label', `${student.name}: změnit barvu, ${label}`);
          showToast('Barva byla uložena.');
        } catch (error) {
          inputs.forEach(option => { option.checked = option.value === (student.color || ''); });
          showToast(error.message || 'Barvu se nepodařilo uložit.', true);
        } finally {
          controls.forEach(control => { control.disabled = false; });
        }
      }));
      colorPopover.querySelector('.student-rule-done').addEventListener('click', () => { colorPopover.hidden = true; });
    }));
    detail.scrollIntoView({ behavior:'smooth', block:'start' });
  }));

  document.addEventListener('click', event => {
    for (const popover of [$('#student-rule-popover'), $('#student-restriction-popover'), $('#student-color-popover')]) {
      if (popover && !popover.hidden && !popover.contains(event.target) && !event.target.closest('.student-rule-picker, .student-color-picker')) popover.hidden = true;
    }
  });
}

async function renderClassrooms() {
  const { data: rooms, error } = await supabase.from('classes').select('id,name,rows,desks_per_row,room_layout').order('created_at');
  if (error) throw error;
  const { data: students, error: studentError } = await supabase.from('students').select('class_id');
  if (studentError) throw studentError;
  const counts = new Map();
  for (const student of students || []) counts.set(student.class_id, (counts.get(student.class_id) || 0) + 1);
  content.innerHTML = (rooms || []).length
    ? rooms.map(room => { const desks = room.room_layout ? normalizeLayout(room.room_layout).filter(Boolean).length : room.rows * room.desks_per_row; return `<article class="directory-card classroom-card"><div class="classroom-card-header"><div><h2>${esc(room.name)}</h2><p>Učebna a zasedací pořádek</p></div><span>${counts.get(room.id) || 0} / ${desks * 2} míst</span></div><div>${room.rows} řad · ${desks} lavic</div><a class="classroom-open" href="../?class=${encodeURIComponent(room.id)}">Otevřít učebnu</a></article>`; }).join('')
    : '<div class="directory-empty">Zatím nemáte žádné učebny.</div>';
}

init().catch(error => showError(error.message || 'Stránku se nepodařilo načíst.'));

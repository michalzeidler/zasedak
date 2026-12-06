import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { clampDeskPosition, createDeskId, createGridLayout, findOpenDeskPosition, fitLayoutToBounds, getPointerOffset, normalizeLayout, pointerToNormalizedPosition } from './desk-layout.mjs';

const SUPABASE_URL = 'https://jukkbhcgriohapmlmdfo.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_aEXip-ChEGGAzZzGexKdjQ_YbLzRHOh';
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = selector => document.querySelector(selector);
const state = { classes: [], activeClass: null, userId: null, adminClassId: new URLSearchParams(location.search).get('adminClass'), draggedClassId: null, selectedId: null, selectedDeskId: null, layoutEditing: false, teacherPrint: false, isSignUp: false, saving: false, toastTimer: null };
const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
function toast(message, error = false) { const el = $('#toast'); el.textContent = message; el.classList.toggle('error', error); el.classList.add('visible'); clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => el.classList.remove('visible'), 3200); }
function setSaving(value) { state.saving = value; const el = $('#save-status'); el.classList.toggle('is-saving', value); el.innerHTML = `<i></i> ${value ? 'Ukládám…' : 'Uloženo'}`; }
function errorMessage(error) { return error?.message || 'Operaci se nepodařilo dokončit. Zkuste to znovu.'; }
async function callAdmin(action, values = {}) {
  const { data, error } = await supabase.functions.invoke('admin-api', { body: { action, ...values } });
  if (error) {
    let message = error.message || 'Požadavek selhal.';
    try { if (error.context) message = (await error.context.json()).error || message; } catch {}
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
function deskCount() { const layout = state.activeClass.layout; return Array.isArray(layout) ? layout.filter(Boolean).length : state.activeClass.rows * state.activeClass.desksPerRow; }
function capacity() { return deskCount() * 2; }
function seated() { return state.activeClass.students.filter(s => s.seatIndex !== null && s.seatIndex !== undefined && (!Array.isArray(state.activeClass.layout) || state.activeClass.layout[Math.floor(s.seatIndex / 2)])); }
function seatingWarning(student, room = state.activeClass) {
  if (student.seatIndex === null || student.seatIndex === undefined) return '';
  if (typeof room === 'number') room = { rows:5, desksPerRow:room, layout:null };
  const messages = [];
  const desk = room?.layout?.[Math.floor(student.seatIndex / 2)];
  const row = desk
    ? Math.min(room.rows, Math.floor(desk.y * room.rows) + 1)
    : Math.floor(student.seatIndex / (room.desksPerRow * 2)) + 1;
  if (student.seatingRestrictions?.includes('first_row') && row > 1) messages.push('Má sedět v 1. řadě u tabule.');
  else if (student.seatingRestrictions?.includes('first_three_rows') && row > 3) messages.push('Má sedět v 1.–3. řadě od tabule.');
  const deskIndex = Math.floor(student.seatIndex / 2);
  const excludedClassmate = room?.students?.find(other => {
    if (other.id === student.id || other.seatIndex === null || other.seatIndex === undefined || Math.floor(other.seatIndex / 2) !== deskIndex) return false;
    return room.seatingExclusions?.some(rule =>
      (rule.student_id === student.id && rule.excluded_student_id === other.id)
      || (rule.student_id === other.id && rule.excluded_student_id === student.id)
    );
  });
  if (excludedClassmate) messages.push(`Nemá sedět s ${excludedClassmate.name}.`);
  return messages.join(' ');
}

$('#auth-toggle').addEventListener('click', () => {
  state.isSignUp = !state.isSignUp;
  $('#auth-title').textContent = state.isSignUp ? 'Vytvořit účet' : 'Přihlášení';
  $('#auth-submit').textContent = state.isSignUp ? 'Vytvořit účet' : 'Přihlásit se';
  $('#auth-switch-text').textContent = state.isSignUp ? 'Už účet máte?' : 'Ještě nemáte účet?';
  $('#auth-toggle').textContent = state.isSignUp ? 'Přihlásit se' : 'Vytvořit účet';
  $('#password').autocomplete = state.isSignUp ? 'new-password' : 'current-password';
  $('#auth-message').textContent = '';
});
$('#auth-form').addEventListener('submit', async event => {
  event.preventDefault(); const email = $('#email').value.trim(); const password = $('#password').value;
  $('#auth-submit').disabled = true; $('#auth-message').textContent = state.isSignUp ? 'Vytvářím účet…' : 'Přihlašuji…';
  try {
    const result = state.isSignUp ? await supabase.auth.signUp({ email, password }) : await supabase.auth.signInWithPassword({ email, password });
    if (result.error) throw result.error;
    if (state.isSignUp && !result.data.session) { $('#auth-message').textContent = 'Účet je vytvořený. Potvrďte registraci odkazem v e-mailu a potom se přihlaste.'; return; }
    $('#auth-message').textContent = ''; if (result.data.session) await showApp(result.data.user);
  } catch (error) { $('#auth-message').textContent = errorMessage(error); }
  finally { $('#auth-submit').disabled = false; }
});
$('#sign-out').addEventListener('click', async () => { const { error } = await supabase.auth.signOut(); if (error) toast(error.message, true); });
supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.user) showApp(session.user);
  else { $('#app-view').hidden = true; $('#auth-view').hidden = false; state.activeClass = null; state.classes = []; state.userId = null; state.layoutEditing = false; }
});

async function showApp(user) {
  state.userId = user.id;
  $('#auth-view').hidden = true; $('#app-view').hidden = false; $('#user-email').textContent = user.email || '';
  try {
    if (state.adminClassId) {
      $('#admin-class-context').hidden = false;
      $('#add-class').hidden = true;
      $('#delete-class').hidden = true;
      document.querySelector('.side-label').textContent = 'ADMINISTRACE';
      $('#sidebar-note').textContent = 'Upravujete třídu jiného uživatele.';
      await loadClass(state.adminClassId);
      return;
    }
    await loadClasses();
    if (!state.classes.length) {
      const { data, error } = await supabase.from('classes').insert({ name: 'Moje třída', rows: 5, desks_per_row: 3 }).select('id').single();
      if (error) throw error;
      await loadClasses(); await loadClass(data.id);
    } else {
      const savedId = new URLSearchParams(location.search).get('class') || localStorage.getItem('zasedak.activeClass');
      await loadClass(state.classes.some(c => c.id === savedId) ? savedId : state.classes[0].id);
    }
  } catch (error) { toast(errorMessage(error), true); }
}
async function loadClasses() {
  if (state.adminClassId) {
    const room = await callAdmin('get-class', { classId: state.adminClassId });
    state.classes = [{ id:room.id, name:room.name, rows:room.rows, desksPerRow:room.desks_per_row, studentCount:(room.students || []).length }];
    renderClasses();
    return;
  }
  const { data: classes, error } = await supabase.from('classes').select('id,user_id,name,rows,desks_per_row').order('created_at');
  if (error) throw error;
  const { data: students, error: studentError } = await supabase.from('students').select('id,class_id');
  if (studentError) throw studentError;
  const counts = new Map();
  for (const student of students || []) counts.set(student.class_id, (counts.get(student.class_id) || 0) + 1);
  const loadedClasses = (classes || []).map(c => ({ id:c.id, name:c.name, ownerId:c.user_id, rows:c.rows, desksPerRow:c.desks_per_row, studentCount:counts.get(c.id) || 0 }));
  state.classes = applyClassOrder(loadedClasses, readClassOrder());
  const { data: sharing, error: sharingError } = await supabase.rpc('shared_class_members');
  if (sharingError) {
    if (!loadClasses.sharingErrorShown) toast(`Informace o sdílení se nepodařilo načíst: ${errorMessage(sharingError)}`, true);
    loadClasses.sharingErrorShown = true;
  } else {
    loadClasses.sharingErrorShown = false;
    const sharingById = new Map((sharing || []).map(item => [item.class_id, item]));
    for (const room of state.classes) room.sharing = sharingById.get(room.id);
  }
  renderClasses();
}
function classOrderKey() { return `zasedak.classOrder.${state.userId}`; }
function applyClassOrder(classes, order) {
  const classById = new Map(classes.map(room => [room.id, room]));
  const orderedIds = new Set();
  const ordered = [];
  for (const id of order) {
    const room = classById.get(id);
    if (room && !orderedIds.has(id)) {
      ordered.push(room);
      orderedIds.add(id);
    }
  }
  return [...ordered, ...classes.filter(room => !orderedIds.has(room.id))];
}
function readClassOrder() {
  const stored = localStorage.getItem(classOrderKey());
  if (!stored) return [];
  let saved;
  try { saved = JSON.parse(stored); } catch { return []; }
  return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : [];
}
function reorderClasses(sourceId, targetId, insertAfter = false) {
  if (!sourceId || !targetId || sourceId === targetId) return;
  const sourceIndex = state.classes.findIndex(room => room.id === sourceId);
  if (sourceIndex < 0 || !state.classes.some(room => room.id === targetId)) return;
  const [moved] = state.classes.splice(sourceIndex, 1);
  const targetIndex = state.classes.findIndex(room => room.id === targetId);
  if (targetIndex < 0) return;
  state.classes.splice(targetIndex + Number(insertAfter), 0, moved);
  renderClasses();
  try {
    localStorage.setItem(classOrderKey(), JSON.stringify(state.classes.map(room => room.id)));
  } catch (error) {
    toast(`Pořadí tříd se nepodařilo uložit: ${errorMessage(error)}`, true);
  }
}
async function loadClass(id) {
  let room, students, seatingExclusions;
  if (state.adminClassId) {
    const data = await callAdmin('get-class', { classId:id });
    room = data; students = data.students || []; seatingExclusions = data.seatingExclusions || [];
    state.classes = [{ id:room.id, name:room.name, rows:room.rows, desksPerRow:room.desks_per_row, studentCount:students.length }];
  } else {
    const { data: loadedRoom, error } = await supabase.from('classes').select('id,user_id,name,rows,desks_per_row,room_layout').eq('id', id).single();
    if (error) throw error;
    const { data: loadedStudents, error: studentError } = await supabase.from('students').select('*').eq('class_id', id).order('sort_order');
    if (studentError) throw studentError;
    const { data: loadedExclusions, error: exclusionsError } = await supabase.from('student_seating_exclusions').select('student_id,excluded_student_id').eq('class_id', id);
    if (exclusionsError) throw exclusionsError;
    room = loadedRoom; students = loadedStudents; seatingExclusions = loadedExclusions;
  }
  state.activeClass = { id:room.id, ownerId:room.user_id, name:room.name, rows:room.rows, desksPerRow:room.desks_per_row, layout:room.room_layout ? normalizeLayout(room.room_layout) : null, seatingExclusions:seatingExclusions || [], students:(students || []).map(s => ({ id:s.id, name:s.name, seatIndex:s.seat_index, sortOrder:s.sort_order, seatingRestrictions:s.seating_restrictions || [], color:s.color })) };
  state.selectedId = null; state.selectedDeskId = null; state.layoutEditing = false; if (!state.adminClassId) localStorage.setItem('zasedak.activeClass', id); $('#student-names').value = state.activeClass.students.map(s => s.name).join('\n'); render();
  if ((students || []).some(student => !Object.hasOwn(student, 'color'))) toast('Barvy žáků nejsou dostupné. Nejprve spusťte migraci student_colors v Supabase.', true);
}
function render() {
  if (!state.activeClass) return;
  const room = state.activeClass, inSeats = seated();
  const isShared = !state.adminClassId && room.ownerId !== state.userId;
  $('#delete-class').hidden = Boolean(state.adminClassId) || isShared;
  $('#shared-class-notice').hidden = !isShared;
  $('#page-title').textContent = room.name; $('#breadcrumb-name').textContent = room.name; $('#class-name').value = room.name;
  $('#student-count').textContent = room.students.length; $('#seat-count').textContent = Math.max(0, capacity() - inSeats.length); $('#assigned-count').textContent = inSeats.length;
  $('#roster-count').textContent = room.students.length; $('#roster-subtitle').textContent = room.students.length ? `${inSeats.length} z ${room.students.length} usazeno` : 'Přidejte děti do třídy';
  $('#desk-number').textContent = room.desksPerRow; $('#row-number').textContent = room.rows;
  const lessRows = $('#less-rows'), moreRows = $('#more-rows'); if (lessRows) lessRows.disabled = room.rows <= 1; if (moreRows) moreRows.disabled = room.rows >= 8;
  document.querySelector('.grid-controls').hidden = Boolean(room.layout) || state.layoutEditing;
  renderDeskEditor();
  renderClasses(); renderSeats(); renderStudentList();
}
function renderDeskEditor() {
  const editor = $('#desk-editor');
  editor.hidden = !state.layoutEditing;
  editor.innerHTML = state.layoutEditing
    ? `<button type="button" class="button outline" data-layout-action="add">＋ Přidat lavici</button><button type="button" class="button outline" data-layout-action="rotate" ${state.selectedDeskId ? '' : 'disabled'}>↻ Otočit</button><button type="button" class="button outline" data-layout-action="delete" ${state.selectedDeskId ? '' : 'disabled'}>Smazat lavici</button><span class="layout-editor-hint">Přetáhněte lavici; po vybrání ji lze otočit po 90°.</span><button type="button" class="button primary" data-layout-action="done">Hotovo</button>`
    : '<button type="button" class="button outline" data-layout-action="edit">Upravit lavice</button>';
  editor.querySelectorAll('[data-layout-action]').forEach(button => button.addEventListener('click', event => handleDeskEditorAction(event.currentTarget.dataset.layoutAction)));
}
function cloneLayout(layout) { return layout.map(desk => desk ? { ...desk } : null); }
async function persistRoomLayout(layout) {
  if (state.adminClassId) {
    await callAdmin('set-room-layout', { classId:state.activeClass.id, layout });
    return;
  }
  const { data, error } = await supabase.from('classes').update({ room_layout:layout }).eq('id', state.activeClass.id).select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Třída již není dostupná. Obnovte stránku.');
}
async function saveRoomLayout(nextLayout, previousLayout = state.activeClass.layout) {
  state.activeClass.layout = nextLayout;
  render();
  setSaving(true);
  try { await persistRoomLayout(nextLayout); setSaving(false); }
  catch (error) { state.activeClass.layout = previousLayout; render(); setSaving(false); toast(errorMessage(error), true); }
}
async function handleDeskEditorAction(action) {
  const room = state.activeClass;
  if (action === 'edit') {
    state.layoutEditing = true;
    state.selectedId = null;
    room.layout ||= createGridLayout(room.rows, room.desksPerRow);
    state.selectedDeskId = null;
    render();
    return;
  }
  if (action === 'done') {
    state.layoutEditing = false;
    state.selectedDeskId = null;
    render();
    return;
  }
  const previous = cloneLayout(room.layout);
  const next = cloneLayout(room.layout);
  const selectedIndex = next.findIndex(desk => desk?.id === state.selectedDeskId);
  if (action === 'add') {
    if (next.filter(Boolean).length >= 64) return toast('Místnost může obsahovat nejvýše 64 lavic.', true);
    const index = next.findIndex(desk => !desk);
    const position = findOpenDeskPosition(next);
    const desk = { id:createDeskId(), ...position };
    if (index < 0) next.push(desk);
    else next[index] = desk;
    state.selectedDeskId = desk.id;
    await saveRoomLayout(next, previous);
    return;
  }
  if (selectedIndex < 0) return;
  if (action === 'rotate') next[selectedIndex].rotation = (next[selectedIndex].rotation + 90) % 360;
  if (action === 'delete') {
    const hasStudents = room.students.some(student => student.seatIndex !== null && Math.floor(student.seatIndex / 2) === selectedIndex);
    if (hasStudents) return toast('Nejprve přesuňte oba žáky z této lavice, pak ji lze smazat.', true);
    next[selectedIndex] = null;
    state.selectedDeskId = null;
  }
  await saveRoomLayout(next, previous);
}
function renderClasses() {
  if (!state.activeClass) return;
  $('#class-list').innerHTML = state.classes.map(c => {
    const sharingText = c.sharing ? `Sdílená třída\nMajitel: ${c.sharing.owner_email || '(bez e-mailu)'}\nSdíleno s:\n${c.sharing.collaborator_emails.join('\n')}` : '';
    const shared = Boolean(c.sharing);
    const isOwner = c.ownerId === state.userId && Boolean(state.userId);
    return `<div class="class-item-row"><button class="class-item ${c.id === state.activeClass.id ? 'active' : ''}" data-id="${esc(c.id)}" data-owned="${isOwner}"><span class="class-item-drag-handle" draggable="true" title="Přetažením změnit pořadí tříd" aria-label="Přetažením změnit pořadí třídy">▦</span><span class="class-item-name">${esc(c.name)}</span><small>${c.studentCount}</small></button>${shared ? `<div class="class-sharing-wrap"><button type="button" class="class-sharing-button" data-class-id="${esc(c.id)}" aria-label="Informace o sdílení třídy ${esc(c.name)}" aria-expanded="false" aria-controls="sharing-${esc(c.id)}" title="Informace o sdílení"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 19v-1a6 6 0 0 1 12 0v1M16 5a3 3 0 0 0 0 6M17 13a5 5 0 0 1 4 5v1"/></svg></button><div class="class-sharing-menu" id="sharing-${esc(c.id)}" hidden><p>${esc(sharingText)}</p>${isOwner ? '' : `<button type="button" class="class-unshare-button" data-class-id="${esc(c.id)}">Odpojit se od třídy</button>`}</div></div>` : ''}</div>`;
  }).join('');
  document.querySelectorAll('.class-item').forEach(button => {
    button.addEventListener('click', () => loadClass(button.dataset.id).catch(e => toast(errorMessage(e), true)));
    const handle = button.querySelector('.class-item-drag-handle');
    handle.addEventListener('dragstart', event => {
      state.draggedClassId = button.dataset.id;
      event.dataTransfer?.setData('text/plain', state.draggedClassId);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      button.classList.add('is-dragging');
    });
    handle.addEventListener('dragend', () => {
      state.draggedClassId = null;
      button.classList.remove('is-dragging');
      document.querySelectorAll('.class-item.drop-target').forEach(item => item.classList.remove('drop-target'));
    });
    button.addEventListener('dragover', event => {
      if (!state.draggedClassId || state.draggedClassId === button.dataset.id) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      button.classList.add('drop-target');
    });
    button.addEventListener('dragleave', event => {
      if (!button.contains(event.relatedTarget)) button.classList.remove('drop-target');
    });
    button.addEventListener('drop', event => {
      if (!state.draggedClassId) return;
      event.preventDefault();
      event.stopPropagation();
      const sourceId = state.draggedClassId;
      state.draggedClassId = null;
      const bounds = button.getBoundingClientRect();
      reorderClasses(sourceId, button.dataset.id, event.clientY >= bounds.top + bounds.height / 2);
    });
  });
  document.querySelectorAll('.class-sharing-button').forEach(button => {
    button.addEventListener('click', event => {
      event.stopPropagation();
      const menu = document.getElementById(button.getAttribute('aria-controls'));
      const opening = menu.hidden;
      document.querySelectorAll('.class-sharing-menu').forEach(otherMenu => {
        otherMenu.hidden = true;
        otherMenu.previousElementSibling?.setAttribute('aria-expanded', 'false');
      });
      menu.hidden = !opening;
      button.setAttribute('aria-expanded', String(opening));
    });
  });
  document.querySelectorAll('.class-unshare-button').forEach(button => {
    button.addEventListener('click', async event => {
      event.stopPropagation();
      const room = state.classes.find(item => item.id === button.dataset.classId);
      if (!room) return;
      if (!window.confirm(`Opravdu se odpojit od třídy „${room.name}“? Třída a její data zůstanou zachovány.`)) return;
      button.disabled = true;
      try {
        await disconnectFromClass(room.id);
        toast(`Odpojili jste se od třídy „${room.name}“.`);
        await loadClasses();
        if (state.activeClass?.id === room.id) {
          if (state.classes.length) {
            await loadClass(state.classes[0].id);
          } else {
            const { data, error } = await supabase.from('classes').insert({ name:'Moje třída', rows:5, desks_per_row:3 }).select('id').single();
            if (error) throw error;
            await loadClasses();
            await loadClass(data.id);
          }
        }
      } catch (error) {
        toast(`Odpojení od třídy se nepodařilo: ${errorMessage(error)}`, true);
        button.disabled = false;
      }
    });
  });
}
async function disconnectFromClass(classId) {
  const room = state.classes.find(item => item.id === classId);
  if (!room || room.ownerId === state.userId) throw new Error('Odpojit lze pouze vlastní přístup ke sdílené třídě.');
  const { data, error } = await supabase.from('class_shares')
    .delete().eq('class_id', classId).eq('user_id', state.userId).select('class_id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Přístup ke třídě už není sdílen.');
  return room;
}
function renderSeats() {
  const grid = $('#desk-grid'); grid.style.setProperty('--columns', state.activeClass.desksPerRow);
  grid.classList.toggle('layout-canvas', Array.isArray(state.activeClass.layout));
  let fittedLayout = null;
  if (Array.isArray(state.activeClass.layout)) {
    fittedLayout = fitLayoutToBounds(state.activeClass.layout, state.activeClass.rows, state.activeClass.desksPerRow);
    grid.style.width = `${fittedLayout.widthRatio * 100}%`;
    grid.style.aspectRatio = `${fittedLayout.widthRatio} / ${fittedLayout.heightRatio}`;
    grid.style.setProperty('--layout-ratio', fittedLayout.aspectRatio);
    grid.style.height = 'auto';
    grid.style.marginInline = 'auto';
  } else {
    grid.style.width = '';
    grid.style.aspectRatio = '';
    grid.style.removeProperty('--layout-ratio');
    grid.style.height = '';
    grid.style.marginInline = '';
  }
  const inSeats = seated(), bySeat = new Map(inSeats.map(s => [s.seatIndex, s])); let html = '';
  const warnings = inSeats.map(student => ({ student, message:seatingWarning(student) })).filter(item => item.message);
  const warningPanel = $('#seating-warnings');
  warningPanel.hidden = !warnings.length;
  warningPanel.innerHTML = warnings.map(({ student, message }) => `<div><strong>${esc(student.name)}</strong>: ${esc(message)}</div>`).join('');
  const deskMarkup = (deskIndex, layoutDesk = null) => {
    const seats = [0,1].map(side => {
      const actualSide = state.teacherPrint && !Array.isArray(state.activeClass.layout) ? 1 - side : side;
      const index = deskIndex * 2 + actualSide, student = bySeat.get(index), selected = student && state.selectedId === student.id, warning = student ? seatingWarning(student) : '';
      return `<button class="seat ${student?'occupied':'empty'} ${selected?'selected':''} ${warning?'seat-warning':''}" data-seat="${index}" data-student="${student?.id||''}" ${student?`draggable="true" data-student-color="${esc(student.color || '')}"`:''} aria-label="${student?esc(`${student.name}${warning ? `. ${warning}` : ''}`):'Volné místo'}"${warning?` title="${esc(warning)}"`:''}>${student?`<span class="seat-name">${esc(student.name)}</span>${warning?'<span class="seat-warning-icon" aria-hidden="true">!</span>':''}`:'<span class="seat-plus">＋</span>'}</button>`;
    }).join('');
    if (layoutDesk) {
      const position = fittedLayout.positions.find(item => item.index === deskIndex);
      const left = state.teacherPrint ? 100 - position.x : position.x;
      const top = state.teacherPrint ? 100 - position.y : position.y;
      const rotation = layoutDesk.rotation + (state.teacherPrint ? 180 : 0);
      return `<div class="layout-desk ${state.layoutEditing ? 'is-editing' : ''} ${state.selectedDeskId === layoutDesk.id ? 'is-selected' : ''}" data-desk-id="${esc(layoutDesk.id)}" data-desk-index="${deskIndex}" style="left:${left}%;top:${top}%;width:${position.width}%;--desk-rotation:${rotation}deg"><div class="desk-top"><div class="desk-seats">${seats}</div></div><div class="desk-leg"></div></div>`;
    }
    return `<div class="desk"><div class="desk-top"><div class="desk-seats">${seats}</div></div><div class="desk-leg"></div></div>`;
  };
  if (Array.isArray(state.activeClass.layout)) {
    html = state.activeClass.layout.map((desk, index) => desk ? deskMarkup(index, desk) : '').join('');
  } else {
    for (let row = 0; row < state.activeClass.rows; row++) {
      const actualRow = state.teacherPrint ? state.activeClass.rows - row - 1 : row;
      html += `<div class="desk-row" aria-label="Řada ${actualRow + 1}">`;
      for (let column = 0; column < state.activeClass.desksPerRow; column++) {
        const actualColumn = state.teacherPrint ? state.activeClass.desksPerRow - column - 1 : column;
        html += deskMarkup(actualRow * state.activeClass.desksPerRow + actualColumn);
      }
      html += '</div>';
    }
  }
  grid.innerHTML = html;
  if (state.layoutEditing) {
    grid.querySelectorAll('.layout-desk').forEach(node => {
      node.addEventListener('click', event => { event.stopPropagation(); if (state.selectedDeskId !== node.dataset.deskId) { state.selectedDeskId = node.dataset.deskId; render(); } });
      node.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        event.preventDefault();
        state.selectedDeskId = node.dataset.deskId;
        node.classList.add('is-selected');
        $('#desk-editor').querySelector('[data-layout-action="rotate"]').disabled = false;
        $('#desk-editor').querySelector('[data-layout-action="delete"]').disabled = false;
        const gridRect = grid.getBoundingClientRect();
        const bounds = {
          left:gridRect.left + grid.clientLeft,
          top:gridRect.top + grid.clientTop,
          width:grid.clientWidth,
          height:grid.clientHeight
        };
        const previousLayout = cloneLayout(state.activeClass.layout);
        const offset = getPointerOffset(event.clientX, event.clientY, node.getBoundingClientRect());
        node.setPointerCapture(event.pointerId);
        const update = pointer => {
          const layout = state.activeClass.layout, desk = layout.find(item => item?.id === node.dataset.deskId);
          if (!desk) return;
          const { x, y } = pointerToNormalizedPosition(pointer.clientX, pointer.clientY, offset, bounds);
          desk.x = clampDeskPosition(fittedLayout.minX + x * fittedLayout.widthRatio);
          desk.y = clampDeskPosition((fittedLayout.minY + y * fittedLayout.heightRatio) / fittedLayout.verticalScale);
          node.style.left = `${x * 100}%`;
          node.style.top = `${y * 100}%`;
        };
        node.addEventListener('pointermove', update);
        const finishDrag = async () => {
          node.removeEventListener('pointermove', update);
          node.removeEventListener('pointerup', finishDrag);
          node.removeEventListener('pointercancel', finishDrag);
          await saveRoomLayout(cloneLayout(state.activeClass.layout), previousLayout);
        };
        node.addEventListener('pointerup', finishDrag, { once:true });
        node.addEventListener('pointercancel', finishDrag, { once:true });
      });
    });
  }
  grid.querySelectorAll('.seat').forEach(seat => {
    seat.addEventListener('click', () => { if (state.layoutEditing) return; const occupant=seat.dataset.student; if(state.selectedId) moveStudent(state.selectedId,Number(seat.dataset.seat)); else if(occupant){state.selectedId=occupant;render();} });
    seat.addEventListener('dragstart',e=>{if(state.layoutEditing){e.preventDefault();return}e.dataTransfer.setData('text/plain',seat.dataset.student);e.dataTransfer.effectAllowed='move';});
    seat.addEventListener('dragover',e=>{if(state.layoutEditing)return;e.preventDefault();seat.classList.add('drag-over');});
    seat.addEventListener('dragleave',()=>seat.classList.remove('drag-over'));
    seat.addEventListener('drop',e=>{if(state.layoutEditing)return;e.preventPreventDefault?.();e.preventDefault();seat.classList.remove('drag-over');moveStudent(e.dataTransfer.getData('text/plain'),Number(seat.dataset.seat));});
  });
}
function renderStudentList() {
  const sorted=[...state.activeClass.students].sort((a,b)=>a.name.localeCompare(b.name,'cs')); $('#student-list').innerHTML=sorted.length?sorted.map(s=>{const hasSeat=s.seatIndex!==null&&s.seatIndex!==undefined;return `<button class="student-row ${hasSeat?'seated':''} ${state.selectedId===s.id?'chosen':''}" data-id="${s.id}" draggable="true"><span class="student-row-name">${esc(s.name)}</span><span class="student-row-state">${hasSeat?'Usazeno':'Volný'}</span></button>`;}).join(''):'<div class="empty-roster">Zatím tu nikdo není.<br>Jména přidejte výše.</div>';
  $('#student-list').querySelectorAll('.student-row').forEach(row=>{row.addEventListener('click',()=>{state.selectedId=state.selectedId===row.dataset.id?null:row.dataset.id;render();});row.addEventListener('dragstart',e=>{e.dataTransfer.setData('text/plain',row.dataset.id);e.dataTransfer.effectAllowed='move';});row.addEventListener('dragover',e=>e.preventDefault());row.addEventListener('drop',e=>{e.preventDefault();moveStudent(e.dataTransfer.getData('text/plain'),null);});});
}
async function saveSeats() {
  const students = state.activeClass.students.map(s=>({id:s.id,class_id:state.activeClass.id,name:s.name,seat_index:s.seatIndex,sort_order:s.sortOrder||0,seating_restrictions:s.seatingRestrictions,color:s.color}));
  if (state.adminClassId) { await callAdmin('save-seats', { classId:state.activeClass.id, students }); return; }
  const { error }=await supabase.from('students').upsert(students,{onConflict:'id'}); if(error) throw error;
}
async function moveStudent(studentId,seatIndex){const student=state.activeClass.students.find(s=>s.id===studentId);if(!student)return;const before=state.activeClass.students.map(s=>({id:s.id,seatIndex:s.seatIndex}));const target=seatIndex===null?null:Number(seatIndex);const other=target===null?null:state.activeClass.students.find(s=>s.seatIndex===target&&s.id!==studentId);student.seatIndex=target;if(other)other.seatIndex=before.find(s=>s.id===studentId).seatIndex??null;state.selectedId=null;render();setSaving(true);try{await saveSeats();await loadClasses();setSaving(false);}catch(error){before.forEach(old=>{const s=state.activeClass.students.find(x=>x.id===old.id);if(s)s.seatIndex=old.seatIndex;});render();setSaving(false);toast(errorMessage(error),true)}}
$('#print-seating').addEventListener('click', () => window.print());
function updateFullscreenButton() {
  const button = $('#fullscreen-seating'), isFullscreen = document.fullscreenElement === $('#room-card');
  button.setAttribute('aria-pressed', String(isFullscreen));
  const label = isFullscreen ? 'Ukončit zobrazení na celou obrazovku' : 'Zobrazit zasedák na celou obrazovku';
  button.setAttribute('aria-label', label);
  button.title = label;
  fitFullscreenRoom();
}
function fitFullscreenRoom() {
  const room = $('#room-card'), classroom = room.querySelector('.classroom');
  if (document.fullscreenElement !== room) {
    classroom.style.zoom = '';
    return;
  }
  const viewport = room.querySelector('.room-scroll');
  classroom.style.zoom = '1';
  const width = classroom.offsetWidth, height = classroom.offsetHeight;
  const availableWidth = viewport.clientWidth - 48, availableHeight = viewport.clientHeight - 48;
  if (width > 0 && height > 0 && availableWidth > 0 && availableHeight > 0) {
    classroom.style.zoom = String(Math.min(availableWidth / width, availableHeight / height));
  }
}
async function toggleRoomFullscreen() {
  const room = $('#room-card');
  try {
    if (document.fullscreenElement === room) await document.exitFullscreen();
    else await room.requestFullscreen();
  } catch (error) {
    toast(errorMessage(error), true);
  }
}
$('#fullscreen-seating').addEventListener('click', toggleRoomFullscreen);
document.addEventListener?.('fullscreenchange', updateFullscreenButton);
window.addEventListener?.('resize', fitFullscreenRoom);
$('#print-teacher').addEventListener('click', () => {
  state.teacherPrint = true;
  document.body.classList.add('teacher-print');
  renderSeats();
  window.print();
});
window.addEventListener?.('afterprint', () => {
  if (!state.teacherPrint) return;
  state.teacherPrint = false;
  document.body.classList.remove('teacher-print');
  renderSeats();
});
async function openCreateClassDialog() {
  const dialog = $('#create-class-dialog'), select = $('#new-class-template'), status = $('#new-class-status');
  select.innerHTML = '<option value="">Načítám rozložení…</option>';
  status.textContent = '';
  dialog.showModal();
  try {
    const { data, error } = await supabase.from('seating_templates').select('id,name,rows,desks_per_row,layout').order('name');
    if (error) throw error;
    select.innerHTML = '<option value="">Klasická mřížka (5 × 3) - editovatelné</option>' + (data || []).map(template => `<option value="${esc(template.id)}">${esc(template.name)} (${template.desks_per_row} × ${template.rows}, ${template.layout.filter(Boolean).length} lavic)</option>`).join('');
  } catch (error) {
    select.innerHTML = '<option value="">Klasická mřížka (5 × 3) - editovatelné</option>';
    status.textContent = `Šablony se nepodařilo načíst: ${errorMessage(error)}. Zkontrolujte migraci seating_templates v Supabase.`;
  }
}
$('#add-class').addEventListener('click', openCreateClassDialog);
$('#cancel-create-class').addEventListener('click', () => $('#create-class-dialog').close());
$('#create-class-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget, button = form.querySelector('[type="submit"]'), name = $('#new-class-name').value.trim();
  if (!name || name.length > 80) return;
  button.disabled = true;
  try {
    let rows = 5, desksPerRow = 3, layout = null;
    if ($('#new-class-template').value) {
      const { data:template, error } = await supabase.from('seating_templates').select('id,name,rows,desks_per_row,layout').eq('id', $('#new-class-template').value).single();
      if (error) throw error;
      rows = template.rows; desksPerRow = template.desks_per_row; layout = normalizeLayout(template.layout);
    }
    const { data, error } = await supabase.from('classes').insert({ name:name.slice(0,80), rows, desks_per_row:desksPerRow, room_layout:layout }).select('id').single();
    if (error) throw error;
    $('#create-class-dialog').close(); form.reset();
    await loadClasses(); await loadClass(data.id); toast('Nová třída je připravená.');
  } catch (error) { $('#new-class-status').textContent = errorMessage(error); }
  finally { button.disabled = false; }
});
$('#save-roster').addEventListener('click', async () => {
  const names = $('#student-names').value.split(/\r?\n/).map(name => name.trim().slice(0,80)).filter(Boolean);
  if (names.length > 100) return toast('Do jedné třídy lze přidat nejvýše 100 žáků.', true);
  setSaving(true);
  try {
    if (state.adminClassId) await callAdmin('save-roster', { classId:state.activeClass.id, names });
    else {
      const existing = new Map();
      state.activeClass.students.forEach(student => {
        const key = student.name.toLocaleLowerCase('cs');
        if (!existing.has(key)) existing.set(key, []);
        existing.get(key).push(student);
      });
      const kept = [];
      for (let index = 0; index < names.length; index++) {
        const name = names[index], old = existing.get(name.toLocaleLowerCase('cs'))?.shift();
        if (old) {
          const { error } = await supabase.from('students').update({ name, sort_order:index }).eq('id', old.id);
          if (error) throw error;
          kept.push(old.id);
        } else {
          const { data, error } = await supabase.from('students').insert({ class_id:state.activeClass.id, name, sort_order:index }).select('id').single();
          if (error) throw error;
          kept.push(data.id);
        }
      }
      const removeIds = state.activeClass.students.map(student => student.id).filter(id => !kept.includes(id));
      if (removeIds.length) {
        const { error } = await supabase.from('students').delete().in('id', removeIds);
        if (error) throw error;
      }
    }
    await loadClass(state.activeClass.id); await loadClasses(); setSaving(false); toast('Seznam žáků byl uložen.');
  } catch (error) { setSaving(false); toast(errorMessage(error), true); }
});
async function updateRoom(changes) {
  setSaving(true);
  const payload = { classId:state.activeClass.id, name:state.activeClass.name, rows:state.activeClass.rows, desks_per_row:state.activeClass.desksPerRow, ...changes };
  try {
    if (state.adminClassId) await callAdmin('update-room', payload);
    else {
      const { classId, ...roomChanges } = payload;
      const { data, error } = await supabase.from('classes').update(roomChanges).eq('id', classId).select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Třída již není dostupná. Obnovte stránku.');
      const limit = (changes.rows ?? state.activeClass.rows) * (changes.desks_per_row ?? state.activeClass.desksPerRow) * 2;
      const out = state.activeClass.students.filter(student => student.seatIndex !== null && student.seatIndex !== undefined && student.seatIndex >= limit);
      for (const student of out) {
        const { error: studentError } = await supabase.from('students').update({ seat_index:null }).eq('id', student.id);
        if (studentError) throw studentError;
      }
    }
    await loadClass(state.activeClass.id); await loadClasses(); setSaving(false);
  } catch (error) { setSaving(false); toast(errorMessage(error), true); }
}
$('#class-name').addEventListener('change',()=>updateRoom({name:$('#class-name').value.trim()||'Nová třída'}));$('#less-desks').addEventListener('click',()=>{if(state.activeClass.desksPerRow>1)updateRoom({desks_per_row:state.activeClass.desksPerRow-1})});$('#more-desks').addEventListener('click',()=>{if(state.activeClass.desksPerRow<8)updateRoom({desks_per_row:state.activeClass.desksPerRow+1})});$('#less-rows').addEventListener('click',()=>{if(state.activeClass.rows>1)updateRoom({rows:state.activeClass.rows-1})});$('#more-rows').addEventListener('click',()=>{if(state.activeClass.rows<8)updateRoom({rows:state.activeClass.rows+1})});
$('#randomize').addEventListener('click',async()=>{const students=state.activeClass.students;if(students.length>capacity())return toast('Ve třídě není dost míst pro všechny žáky.',true);const previous=students.map(s=>({id:s.id,seatIndex:s.seatIndex}));const shuffled=[...students];for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]]}const available=Array.isArray(state.activeClass.layout)?state.activeClass.layout.flatMap((desk,index)=>desk?[index*2,index*2+1]:[]):Array.from({length:capacity()},(_,index)=>index);students.forEach(s=>s.seatIndex=null);shuffled.forEach((s,i)=>s.seatIndex=available[i]);render();setSaving(true);try{await saveSeats();await loadClasses();setSaving(false);toast('Žáci byli náhodně rozmístěni.')}catch(e){previous.forEach(old=>{const s=state.activeClass.students.find(x=>x.id===old.id);if(s)s.seatIndex=old.seatIndex});render();setSaving(false);toast(errorMessage(e),true)}});
$('#clear-seats').addEventListener('click',async()=>{if(!seated().length)return toast('Všechna místa už jsou volná.');const previous=state.activeClass.students.map(s=>({id:s.id,seatIndex:s.seatIndex}));state.activeClass.students.forEach(s=>s.seatIndex=null);state.selectedId=null;render();setSaving(true);try{await saveSeats();await loadClasses();setSaving(false);toast('Všechna místa jsou nyní volná.')}catch(e){previous.forEach(old=>{const s=state.activeClass.students.find(x=>x.id===old.id);if(s)s.seatIndex=old.seatIndex});render();setSaving(false);toast(errorMessage(e),true)}});
$('#delete-class').addEventListener('click',async()=>{if(state.activeClass.ownerId!==state.userId||state.adminClassId)return toast('Sdílenou třídu může smazat pouze její vlastník.',true);if(state.classes.length<=1)return toast('Poslední třídu nelze smazat.',true);if(!confirm(`Opravdu smazat třídu „${state.activeClass.name}“ a její zasedací pořádek?`))return;const{data,error}=await supabase.from('classes').delete().eq('id',state.activeClass.id).select('id').maybeSingle();if(error)return toast(errorMessage(error),true);if(!data)return toast('Třídu se nepodařilo smazat. Ověřte svá oprávnění.',true);localStorage.removeItem('zasedak.activeClass');try{await loadClasses();await loadClass(state.classes[0].id);toast('Třída byla smazána.')}catch(e){toast(errorMessage(e),true)}});

supabase.auth.getSession().then(({data,error})=>{if(error){$('#auth-message').textContent=error.message;return}if(data.session)showApp(data.session.user);else{$('#app-view').hidden=true;$('#auth-view').hidden=false}});

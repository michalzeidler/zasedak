const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createApp(helpers = {}) {
  const elements = new Map();
  const storedItems = new Map();
  const element = selector => {
    if (!elements.has(selector)) elements.set(selector, {
      hidden: false,
      innerHTML: '',
      attributes: {},
      listeners: {},
      setAttribute(name, value) { this.attributes[name] = value; },
      style: { setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } },
      classList: { add() {}, remove() {}, toggle() {} },
      addEventListener(type, listener) { this.listeners[type] = listener; },
      querySelectorAll() { return []; }
    });
    return elements.get(selector);
  };
  const context = vm.createContext({
    URLSearchParams,
    location: { search: '' },
    document: {
      body: { classList: { add() {}, remove() {} } },
      listeners: {},
      addEventListener(type, listener) { this.listeners[type] = listener; },
      querySelector: element,
      querySelectorAll: () => []
    },
    window: { print() { context.printCalls++; } },
    printCalls: 0,
    createClient: () => ({ auth: { onAuthStateChange() {}, getSession: () => new Promise(() => {}) } }),
    ...helpers,
    localStorage: {
      getItem(key) { return storedItems.get(key) || null; },
      setItem(key, value) { storedItems.set(key, value); }
    },
    setTimeout,
    clearTimeout
  });
  const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8').replace(/^import .*;\s*/gm, '');
  vm.runInContext(source, context);
  return { context, element, storedItems };
}

test('class order is saved per user and reapplied without losing new classes', () => {
  const { context, element, storedItems } = createApp();
  vm.runInContext(`
    state.userId = 'user-1';
    state.activeClass = { id:'a' };
    state.classes = [
      { id:'a', name:'A' },
      { id:'b', name:'B' },
      { id:'c', name:'C' }
    ];
    reorderClasses('c', 'a');
  `, context);

  assert.deepEqual(Array.from(vm.runInContext('state.classes.map(room => room.id)', context)), ['c', 'a', 'b']);
  assert.equal(storedItems.get('zasedak.classOrder.user-1'), '["c","a","b"]');
  assert.equal(vm.runInContext('state.activeClass.id', context), 'a');
  assert.deepEqual(
    Array.from(vm.runInContext("applyClassOrder([{id:'a'},{id:'b'},{id:'c'}], ['c','c','missing'])", context), room => room.id),
    ['c', 'a', 'b']
  );
  assert.match(element('#class-list').innerHTML, /class-item-drag-handle" draggable="true"/);
});

test('admin class mode loads and saves class data through the admin API', async () => {
  const apiCalls = [];
  const room = {
    id: 'class-1',
    name: '7.A',
    rows: 5,
    desks_per_row: 3,
    room_layout: null,
    students: [{ id:'student-1', class_id:'class-1', name:'Anna', seat_index:0, sort_order:0, seating_restrictions:[], color:null }],
    seatingExclusions: []
  };
  const { context } = createApp({
    location: { search:'?adminClass=class-1' },
    createClient: () => ({
      auth: { onAuthStateChange() {}, getSession: () => new Promise(() => {}) },
      functions: { invoke: async (name, { body }) => { apiCalls.push({ name, body }); return { data:room, error:null }; } },
      from: () => { throw new Error('Admin class mode must not access class tables directly.'); }
    })
  });

  await vm.runInContext("loadClass('class-1')", context);
  assert.equal(vm.runInContext('state.adminClassId', context), 'class-1');
  assert.equal(vm.runInContext('state.activeClass.students[0].name', context), 'Anna');
  await vm.runInContext('saveSeats()', context);
  assert.deepEqual(apiCalls.map(call => call.body.action), ['get-class', 'save-seats']);
  assert.equal(apiCalls[1].body.students[0].class_id, 'class-1');
});

test('shared classes are marked and cannot be deleted from the main page', () => {
  const { context, element } = createApp();
  vm.runInContext(`
    state.userId = 'teacher';
    state.classes = [{ id:'shared', name:'7.A', ownerId:'owner', studentCount:0, sharing:{ owner_email:'owner@example.test', collaborator_emails:['teacher@example.test'] } }];
    state.activeClass = { id:'shared', name:'7.A', ownerId:'owner', rows:1, desksPerRow:1, layout:null, students:[] };
    render();
  `, context);
  assert.equal(element('#delete-class').hidden, true);
  assert.equal(element('#shared-class-notice').hidden, false);
  assert.match(element('#class-list').innerHTML, /data-owned="false"/);
  assert.match(element('#class-list').innerHTML, /class-sharing-button/);
  assert.match(element('#class-list').innerHTML, /Odpojit se od třídy/);

  vm.runInContext("state.activeClass.ownerId = 'teacher'; render()", context);
  assert.equal(element('#delete-class').hidden, false);
  assert.equal(element('#shared-class-notice').hidden, true);
});

test('shared class icon shows escaped accounts for owners and collaborators, but not private classes', () => {
  const { context, element } = createApp();
  vm.runInContext(`
    state.userId = 'owner';
    state.activeClass = { id:'shared' };
    state.classes = [
      { id:'shared', name:'7.A', ownerId:'owner', studentCount:2,
        sharing:{ owner_email:'owner@example.test', collaborator_emails:['teacher@example.test', '<x>@example.test'] } },
      { id:'private', name:'8.A', ownerId:'owner', studentCount:0 }
    ];
    renderClasses();
  `, context);
  const html = element('#class-list').innerHTML;
  assert.equal((html.match(/class-sharing-button/g) || []).length, 1);
  assert.match(html, /Majitel: owner@example.test/);
  assert.match(html, /teacher@example.test/);
  assert.match(html, /&lt;x&gt;@example.test/);
  vm.runInContext("state.userId = 'teacher'; renderClasses()", context);
  assert.match(element('#class-list').innerHTML, /Odpojit se od třídy/);
});

test('collaborators can remove only their own share from the database', async () => {
  const filters = [];
  const { context } = createApp({
    createClient: () => ({
      auth: { onAuthStateChange() {}, getSession: () => new Promise(() => {}) },
      from: table => ({
        delete: () => ({
          eq(column, value) { filters.push([table, column, value]); return this; },
          select() { return this; },
          maybeSingle: async () => ({ data:{ class_id:'shared' }, error:null })
        })
      })
    })
  });
  vm.runInContext(`
    state.userId = 'teacher';
    state.classes = [{ id:'shared', name:'7.A', ownerId:'owner' }];
  `, context);

  await vm.runInContext("disconnectFromClass('shared')", context);
  assert.deepEqual(filters, [
    ['class_shares', 'class_id', 'shared'],
    ['class_shares', 'user_id', 'teacher']
  ]);
  await assert.rejects(vm.runInContext("disconnectFromClass('private')", context), /Odpojit lze pouze/);
  vm.runInContext("state.classes[0].ownerId = 'teacher'", context);
  await assert.rejects(vm.runInContext("disconnectFromClass('shared')", context), /Odpojit lze pouze/);
});

test('class list loads sharing details and reports failures without blocking classes', async () => {
  let sharingError = null;
  const { context, element } = createApp({
    createClient: () => ({
      auth: { onAuthStateChange() {}, getSession: () => new Promise(() => {}) },
      from: table => ({ select: () => ({
        order: async () => ({ data:[{ id:'class-1', user_id:'owner', name:'7.A', rows:5, desks_per_row:3 }], error:null }),
        then: resolve => resolve({ data:[], error:null })
      }) }),
      rpc: async () => sharingError
        ? { data:null, error:{ message:'Funkce není dostupná' } }
        : { data:[{ class_id:'class-1', owner_email:'owner@example.test', collaborator_emails:['teacher@example.test'] }], error:null }
    })
  });
  vm.runInContext("state.userId = 'owner'; state.activeClass = { id:'class-1' }", context);
  await vm.runInContext('loadClasses()', context);
  assert.match(element('#class-list').innerHTML, /teacher@example.test/);
  sharingError = true;
  await vm.runInContext('loadClasses()', context);
  assert.equal(vm.runInContext('state.classes.length', context), 1);
  assert.match(element('#toast').textContent, /Funkce není dostupná/);
});

test('warnings use rows from the board and ignore unseated students', () => {
  const { context } = createApp();
  const warning = (seatIndex, restrictions, desks = 2) => {
    context.student = { seatIndex, seatingRestrictions: restrictions };
    context.desks = desks;
    return vm.runInContext('seatingWarning(student, desks)', context);
  };

  assert.equal(warning(null, ['first_row']), '');
  assert.equal(warning(0, ['first_row']), '');
  assert.equal(warning(3, ['first_row']), '');
  assert.match(warning(4, ['first_row']), /1\. řadě/);
  assert.equal(warning(11, ['first_three_rows']), '');
  assert.match(warning(12, ['first_three_rows']), /1.–3\. řadě/);
  assert.equal(warning(12, []), '');
  assert.equal(warning(8, ['first_three_rows'], 1).includes('1.–3.'), true);
  assert.match(warning(4, ['first_row', 'first_three_rows']), /1\. řadě/);
});

test('warnings use the actual custom desk position relative to the board', () => {
  const { context } = createApp();
  context.student = { seatIndex: 0, seatingRestrictions: ['first_row'] };
  context.room = { rows:5, desksPerRow:3, layout:[{x:.5,y:.1,rotation:0}] };
  assert.equal(vm.runInContext('seatingWarning(student, room)', context), '');
  context.room.layout[0].y = .5;
  assert.match(vm.runInContext('seatingWarning(student, room)', context), /1\. řadě/);
  context.student.seatingRestrictions = ['first_three_rows'];
  assert.equal(vm.runInContext('seatingWarning(student, room)', context), '');
  context.room.layout[0].y = .9;
  assert.match(vm.runInContext('seatingWarning(student, room)', context), /1.–3\. řadě/);
});

test('seating warnings flag both students when an excluded pair shares a desk', () => {
  const { context, element } = createApp();
  vm.runInContext(`
    state.activeClass = {
      rows: 5,
      desksPerRow: 2,
      seatingExclusions: [{ student_id:'a', excluded_student_id:'b' }],
      students: [
        { id:'a', name:'Anna', seatIndex:0, seatingRestrictions:[] },
        { id:'b', name:'Boris', seatIndex:1, seatingRestrictions:[] },
        { id:'c', name:'Cyril', seatIndex:2, seatingRestrictions:[] }
      ]
    };
  `, context);

  assert.match(vm.runInContext('seatingWarning(state.activeClass.students[0])', context), /Nemá sedět s Boris/);
  assert.match(vm.runInContext('seatingWarning(state.activeClass.students[1])', context), /Nemá sedět s Anna/);
  assert.equal(vm.runInContext('seatingWarning(state.activeClass.students[2])', context), '');
  vm.runInContext('renderSeats()', context);
  assert.equal((element('#desk-grid').innerHTML.match(/class="seat-warning-icon"/g) || []).length, 2);
  assert.match(element('#seating-warnings').innerHTML, /Anna.*Nemá sedět s Boris/);
  assert.match(element('#seating-warnings').innerHTML, /Boris.*Nemá sedět s Anna/);

  vm.runInContext('state.activeClass.students[1].seatIndex = 3; renderSeats()', context);
  assert.equal(vm.runInContext('seatingWarning(state.activeClass.students[0])', context), '');
  assert.equal(element('#seating-warnings').hidden, true);
});

test('custom layout canvas fits the desks and uses regular grid desk width', async () => {
  const { fitLayoutToBounds } = await import('../desk-layout.mjs');
  const { context, element } = createApp({ fitLayoutToBounds });
  vm.runInContext(`
    state.activeClass = {
      rows:5,
      desksPerRow:3,
      layout:[{ id:'desk-one', x:.5, y:.5, rotation:0 }],
      students:[]
    };
    renderSeats();
  `, context);

  const grid = element('#desk-grid');
  assert.match(grid.style.width, /^33\.3/);
  assert.match(grid.style.aspectRatio, /^0\.333/);
  assert.ok(Math.abs(grid.style['--layout-ratio'] - 3.2) < 0.001);
  assert.match(grid.innerHTML, /width:100%/);
  assert.doesNotMatch(grid.innerHTML, /print-desk-width/);
  assert.equal((grid.innerHTML.match(/class="desk-leg"/g) || []).length, 1);
});

test('teacher print preview puts the first row next to the board', async () => {
  const { fitLayoutToBounds } = await import('../desk-layout.mjs');
  const { context, element } = createApp({ fitLayoutToBounds });
  vm.runInContext(`
    state.activeClass = { rows:3, desksPerRow:2, students:[] };
    state.teacherPrint = true;
    renderSeats();
  `, context);

  const grid = element('#desk-grid').innerHTML;
  assert.ok(grid.indexOf('aria-label="Řada 3"') < grid.indexOf('aria-label="Řada 1"'));
  assert.ok(grid.indexOf('data-seat="11"') < grid.indexOf('data-seat="8"'));
  assert.ok(grid.indexOf('data-seat="8"') < grid.indexOf('data-seat="5"'));
  assert.ok(grid.indexOf('data-seat="5"') < grid.indexOf('data-seat="4"'));
});

test('teacher print preview rotates custom layouts 180 degrees without changing stored positions', async () => {
  const { fitLayoutToBounds } = await import('../desk-layout.mjs');
  const { context, element } = createApp({ fitLayoutToBounds });
  vm.runInContext(`
    state.activeClass = {
      rows:5,
      desksPerRow:3,
      layout:[
        { id:'desk-top-right', x:.8, y:.1, rotation:90 },
        { id:'desk-bottom-left', x:.2, y:.9, rotation:0 }
      ],
      students:[]
    };
    state.teacherPrint = true;
    renderSeats();
  `, context);

  const grid = element('#desk-grid').innerHTML;
  const topRight = grid.match(/data-desk-id="desk-top-right"[^>]*style="left:([\d.]+)%;top:([\d.]+)%[^"]*--desk-rotation:([\d.]+)deg/);
  const bottomLeft = grid.match(/data-desk-id="desk-bottom-left"[^>]*style="left:([\d.]+)%;top:([\d.]+)%[^"]*--desk-rotation:([\d.]+)deg/);
  assert.ok(Number(topRight[1]) < 7);
  assert.ok(Number(topRight[2]) > 89);
  assert.equal(Number(topRight[3]), 270);
  assert.ok(Number(bottomLeft[1]) > 79);
  assert.ok(Number(bottomLeft[2]) < 4);
  assert.equal(Number(bottomLeft[3]), 180);
  assert.equal(vm.runInContext('state.activeClass.layout[0].x', context), 0.8);
  assert.equal(vm.runInContext('state.activeClass.layout[0].y', context), 0.1);
});

test('teacher print preview swaps students visually in custom desks without swapping their seat data', async () => {
  const { fitLayoutToBounds } = await import('../desk-layout.mjs');
  const { context, element } = createApp({ fitLayoutToBounds });
  vm.runInContext(`
    state.activeClass = {
      rows:1,
      desksPerRow:1,
      layout:[{ id:'desk-one', x:.5, y:.5, rotation:0 }],
      students:[
        { id:'left-student', name:'Anna', seatIndex:0, seatingRestrictions:[] },
        { id:'right-student', name:'Boris', seatIndex:1, seatingRestrictions:[] }
      ]
    };
    state.teacherPrint = true;
    renderSeats();
  `, context);

  const grid = element('#desk-grid').innerHTML;
  assert.match(grid, /data-seat="0" data-student="left-student"/);
  assert.match(grid, /data-seat="1" data-student="right-student"/);
  assert.match(grid, /--desk-rotation:180deg/);
});

test('rendering marks only incorrectly seated students and describes the warning', () => {
  const { context, element } = createApp();
  vm.runInContext(`
    state.activeClass = { rows: 4, desksPerRow: 1, students: [
      { id: 'a', name: 'Anna <Test>', seatIndex: 2, seatingRestrictions: ['first_row'] },
      { id: 'b', name: 'Boris', seatIndex: 5, seatingRestrictions: ['first_three_rows'] },
      { id: 'c', name: 'Cyril', seatIndex: 6, seatingRestrictions: ['first_three_rows'] },
      { id: 'd', name: 'Dana', seatIndex: null, seatingRestrictions: ['first_row'] }
    ] };
    renderSeats();
    renderStudentList();
  `, context);
  const grid = element('#desk-grid').innerHTML;
  const panel = element('#seating-warnings');
  assert.doesNotMatch(grid, /desk-label/);
  assert.equal((grid.match(/class="seat-warning-icon"/g) || []).length, 2);
  assert.doesNotMatch(grid, /student-avatar|--student-color/);
  assert.doesNotMatch(element('#student-list').innerHTML, /student-avatar|--student-color/);
  assert.match(grid, /aria-label="Anna &lt;Test&gt;\. Má sedět v 1\. řadě u tabule\."/);
  assert.match(panel.innerHTML, /Anna &lt;Test&gt;/);
  assert.match(panel.innerHTML, /Cyril/);
  assert.doesNotMatch(panel.innerHTML, /Boris|Dana/);
  assert.equal(panel.hidden, false);

  vm.runInContext('state.activeClass.students[0].seatIndex = 0; state.activeClass.students[2].seatIndex = 4; renderSeats()', context);
  assert.equal(panel.hidden, true);
  assert.doesNotMatch(element('#desk-grid').innerHTML, /seat-warning-icon/);
});

test('student colors are rendered on occupied seats while the default is uncolored', () => {
  const { context, element } = createApp();
  vm.runInContext(`
    state.activeClass = { rows: 1, desksPerRow: 1, students: [
      { id: 'a', name: 'Anna', seatIndex: 0, seatingRestrictions: [], color: 'blue' },
      { id: 'b', name: 'Boris', seatIndex: 1, seatingRestrictions: [], color: null }
    ] };
    renderSeats();
  `, context);
  const grid = element('#desk-grid').innerHTML;
  assert.match(grid, /data-student="a"[^>]*data-student-color="blue"/);
  assert.match(grid, /data-student="b"[^>]*data-student-color=""/);
  assert.doesNotMatch(grid, /student-avatar/);
});

test('print button opens the browser print dialog', () => {
  const { context, element } = createApp();
  element('#print-seating').listeners.click();
  assert.equal(context.printCalls, 1);
});

test('fullscreen button enters and exits fullscreen for the seating card', async () => {
  const { context, element } = createApp();
  let entered = 0, exited = 0;
  const room = element('#room-card');
  const classroom = element('.classroom'), viewport = element('.room-scroll');
  room.querySelector = selector => selector === '.classroom' ? classroom : viewport;
  classroom.offsetWidth = 1200;
  classroom.offsetHeight = 600;
  viewport.clientWidth = 1200;
  viewport.clientHeight = 800;
  room.requestFullscreen = async () => { entered++; };
  context.document.exitFullscreen = async () => { exited++; };

  await element('#fullscreen-seating').listeners.click();
  assert.equal(entered, 1);
  context.document.fullscreenElement = room;
  context.document.listeners.fullscreenchange();
  assert.equal(element('#fullscreen-seating').attributes['aria-pressed'], 'true');
  assert.equal(classroom.style.zoom, '0.96');
  context.document.fullscreenElement = null;
  context.document.listeners.fullscreenchange();
  assert.equal(classroom.style.zoom, '');
  context.document.fullscreenElement = room;
  await element('#fullscreen-seating').listeners.click();
  assert.equal(exited, 1);
});

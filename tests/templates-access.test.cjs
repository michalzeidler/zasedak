const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function openTemplates({ session = { user: { id: 'user-1' } }, profile = { data: { role: 'admin' }, error: null }, profilePromise } = {}) {
  const classes = new Set();
  const status = {
    textContent: 'Ověřuji přístup…',
    classList: {
      add: value => classes.add(value),
      contains: value => classes.has(value)
    }
  };
  const content = { hidden: true };
  const library = { innerHTML: '', querySelectorAll: () => [] };
  const templatesStatus = { textContent: '', classList: { add() {} } };
  const elements = { '#page-status': status, '#templates-content': content, '#template-library': library, '#templates-status': templatesStatus };
  let authListener;
  let requestedId;
  const redirects = [];
  const supabase = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: listener => { authListener = listener; }
    },
    from: table => {
      if (table === 'seating_templates') return { select: () => ({ order: async () => ({ data: [], error: null }) }) };
      assert.equal(table, 'profiles');
      return {
        select: () => ({
          eq: (field, id) => {
            assert.equal(field, 'id');
            requestedId = id;
            return { maybeSingle: () => profilePromise || Promise.resolve(profile) };
          }
        })
      };
    }
  };
  const context = vm.createContext({
    document: { body: { dataset: { page: 'templates' } }, querySelector: selector => elements[selector] || null },
    window: { location: { replace: url => redirects.push(url) } },
    createClient: () => supabase,
    setTimeout
  });
  const source = fs.readFileSync(path.join(__dirname, '..', 'pages.js'), 'utf8').replace(/^import .*;\s*/gm, '');
  vm.runInContext(source, context);
  await new Promise(resolve => setImmediate(resolve));
  return { status, content, redirects, requestedId, authListener };
}

test('only an authenticated administrator can see templates', async () => {
  const admin = await openTemplates();
  assert.equal(admin.requestedId, 'user-1');
  assert.equal(admin.content.hidden, false);
  assert.equal(admin.status.textContent, '');

  for (const profile of [{ data: { role: 'teacher' }, error: null }, { data: null, error: null }]) {
    const user = await openTemplates({ profile });
    assert.equal(user.content.hidden, true);
    assert.match(user.status.textContent, /pouze administrátorům/);
  }
});

test('missing session redirects and profile errors do not reveal content', async () => {
  const anonymous = await openTemplates({ session: null });
  assert.deepEqual(anonymous.redirects, ['../']);
  assert.equal(anonymous.content.hidden, true);
  assert.equal(anonymous.requestedId, undefined);

  const failure = await openTemplates({ profile: { data: null, error: { message: 'Chyba ověření' } } });
  assert.equal(failure.content.hidden, true);
  assert.equal(failure.status.textContent, 'Chyba ověření');
});

test('sign-out or account changes hide content, including during role verification', async () => {
  const admin = await openTemplates();
  admin.authListener('SIGNED_OUT', null);
  assert.equal(admin.content.hidden, true);
  assert.deepEqual(admin.redirects, ['../']);

  const switched = await openTemplates();
  switched.authListener('SIGNED_IN', { user: { id: 'user-2' } });
  assert.equal(switched.content.hidden, true);
  assert.deepEqual(switched.redirects, ['../']);

  let finishProfile;
  const pending = new Promise(resolve => { finishProfile = resolve; });
  const checking = await openTemplates({ profilePromise: pending });
  checking.authListener('SIGNED_OUT', null);
  finishProfile({ data: { role: 'admin' }, error: null });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(checking.content.hidden, true);
  assert.deepEqual(checking.redirects, ['../']);
});

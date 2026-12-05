const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createHandler(role = 'admin') {
  const shares = [];
  const writes = [];
  let handler;
  const users = { admin: { id:'admin' }, teacher: { id:'teacher' } };
  const room = { id:'class-1', user_id:'owner' };
  const admin = {
    auth: {
      getUser: async token => ({ data:{ user:token === 'valid' ? users.admin : null }, error:null }),
      admin: { getUserById: async id => ({ data:{ user:users[id] || null }, error:null }) }
    },
    from(table) {
      const filters = {};
      let action = 'select';
      const query = {
        select() { return this; },
        eq(field, value) { filters[field] = value; return this; },
        maybeSingle: async () => {
          if (table === 'profiles') return { data:{ role }, error:null };
          if (table === 'classes') return { data:filters.id === room.id ? room : null, error:null };
          if (table === 'class_shares' && action === 'delete') {
            writes.push('delete');
            const index = shares.findIndex(share => share.class_id === filters.class_id && share.user_id === filters.user_id);
            return { data:index < 0 ? null : shares.splice(index, 1)[0], error:null };
          }
          throw new Error(`Unexpected query: ${table}`);
        },
        order: async () => ({ data:shares.filter(share => share.class_id === filters.class_id), error:null }),
        insert: async value => { writes.push('insert'); shares.push(value); return { error:null }; },
        delete() { action = 'delete'; return this; }
      };
      return query;
    }
  };
  const source = fs.readFileSync(path.join(__dirname, '../supabase/functions/admin-api/index.ts'), 'utf8')
    .replace(/^import .*;\s*/gm, '').replace('(error: unknown)', '(error)');
  vm.runInNewContext(source, {
    Deno:{ env:{ get:() => 'configured' }, serve:fn => { handler = fn; } },
    createClient:() => admin, Response, console
  });
  return {
    writes,
    async call(action, values = {}, token = 'valid') {
      const response = await handler(new Request('https://example.test/', {
        method:'POST', headers:{ Authorization:`Bearer ${token}`, 'Content-Type':'application/json' },
        body:JSON.stringify({ action, ...values })
      }));
      return { status:response.status, body:await response.json() };
    }
  };
}

test('only admins may grant, list and revoke access to an existing class', async () => {
  const api = createHandler();
  assert.equal((await api.call('share-class', { classId:'class-1', userId:'teacher' })).status, 200);
  assert.deepEqual((await api.call('list-class-shares', { classId:'class-1' })).body.shares.map(share => share.user_id), ['teacher']);
  assert.equal((await api.call('revoke-class-share', { classId:'class-1', userId:'teacher' })).status, 200);
  assert.equal((await api.call('list-class-shares', { classId:'class-1' })).body.shares.length, 0);
  assert.equal((await api.call('revoke-class-share', { classId:'class-1', userId:'teacher' })).status, 404);
  assert.equal((await api.call('share-class', { classId:'missing', userId:'teacher' })).status, 404);
  assert.equal((await api.call('share-class', { classId:'class-1', userId:'missing' })).status, 404);

  const nonAdmin = createHandler('teacher');
  assert.equal((await nonAdmin.call('share-class', { classId:'class-1', userId:'teacher' })).status, 403);
  assert.equal((await nonAdmin.call('list-class-shares', { classId:'class-1' })).status, 403);
  assert.equal((await nonAdmin.call('revoke-class-share', { classId:'class-1', userId:'teacher' })).status, 403);
  assert.equal((await api.call('share-class', { classId:'class-1', userId:'teacher' }, 'invalid')).status, 401);
  assert.deepEqual(nonAdmin.writes, []);
});

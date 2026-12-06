const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createAccountMenu() {
  const documentListeners = {};
  const nodes = new Map();
  const created = new Map();
  let dialogNode;
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      textContent: '',
      value: '',
      title: '',
      hidden: false,
      listeners: {},
      attributes: {},
      classList:{ add() {}, remove() {}, toggle() {} },
      append() {},
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(type, listener) { this.listeners[type] = listener; },
      querySelectorAll() { return []; },
      querySelector: childSelector => node(`${selector} ${childSelector}`),
      showModal() { this.open = true; },
      close() { this.open = false; },
      focus() { this.focused = true; },
      reset() {}
    });
    return nodes.get(selector);
  };
  const currentUser = {
    id:'user-1',
    email:'teacher@example.test',
    created_at:'2025-01-15T12:00:00.000Z',
    user_metadata:{ display_name:'Jana', other:'preserve' }
  };
  const calls = [];
  const client = {
    auth: {
      getUser: async () => ({ data:{ user:{ ...currentUser, user_metadata:{ ...currentUser.user_metadata } } }, error:null }),
      updateUser: async values => {
        calls.push(['updateUser', values]);
        currentUser.user_metadata = values.data;
        return { data:{ user:{ ...currentUser, user_metadata:{ ...currentUser.user_metadata } } }, error:null };
      },
      signOut: async options => { calls.push(['signOut', options]); return { error:null }; }
    },
    from: () => ({ select: () => ({ maybeSingle: async () => ({ data:{ role:'teacher' }, error:null }) }) })
  };
  let reloads = 0;
  const document = {
    head:{ append() {} },
    body:{ append() {} },
    createElement(tag) {
      const element = node(`created-${tag}-${nodes.size}`);
      if (!created.has(tag)) created.set(tag, []);
      created.get(tag).push(element);
      if (tag === 'dialog') dialogNode = element;
      return element;
    },
    querySelector(selector) {
      if (selector === '.topbar-right, .directory-user-area') return node('host');
      if (selector === '#user-email') return node('display');
      if (selector === '#user-menu') return null;
      return node(selector);
    },
    addEventListener(type, listener) { documentListeners[type] = listener; }
  };
  const source = fs.readFileSync(path.join(__dirname, '../account-menu.js'), 'utf8')
    .replace(/^import .*;\s*/gm, '').replace('export function addAccountMenu', 'function addAccountMenu');
  const window = { location:{ origin:'https://example.test', reload:() => reloads++ }, confirm:() => true, setTimeout };
  const context = vm.createContext({ document, window, createClient:() => client, setTimeout, console, Date });
  vm.runInContext(source, context);
  vm.runInContext('addAccountMenu()', context);
  return { nodes, calls, documentListeners, window, panel:created.get('nav')[0], account:selector => dialogNode.querySelector(selector), get reloads() { return reloads; } };
}

test('account settings show email, join date and display name, and save the name to user metadata', async () => {
  const app = createAccountMenu();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.nodes.get('display').textContent, 'Jana');
  assert.equal(app.nodes.get('display').title, 'teacher@example.test');

  const panel = app.panel;
  await panel.listeners.click({ target:{ closest:selector => selector === '[data-open-account]' } });
  assert.equal(app.account('#account-email').value, 'teacher@example.test');
  assert.equal(app.account('#account-display-name').value, 'Jana');
  assert.match(app.account('#account-created').value, /2025/);

  app.account('#account-display-name').value = 'Jana Nováková';
  await app.account('#save-display-name').listeners.click({ currentTarget:app.account('#save-display-name') });
  assert.equal(app.calls[0][0], 'updateUser');
  assert.equal(app.calls[0][1].data.display_name, 'Jana Nováková');
  assert.equal(app.calls[0][1].data.other, 'preserve');
  assert.equal(app.nodes.get('display').textContent, 'Jana Nováková');
});

test('global sign-out revokes all sessions and reloads the current page', async () => {
  const app = createAccountMenu();
  await new Promise(resolve => setImmediate(resolve));
  await app.account('#global-sign-out').listeners.click({
    currentTarget:app.account('#global-sign-out')
  });
  assert.equal(app.calls[0][0], 'signOut');
  assert.equal(app.calls[0][1].scope, 'global');
  assert.equal(app.reloads, 1);
});

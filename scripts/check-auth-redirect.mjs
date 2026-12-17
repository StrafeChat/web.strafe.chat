import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/auth/authRedirect.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
let home = '/';
const exports = {};
vm.runInNewContext(code, { exports, URL, window: { location: new URL('https://chat.example/login') }, require: () => ({ appHomePath: () => home }) });
const { safeRedirectPath, redirectQuery } = exports;
assert.equal(safeRedirectPath(undefined), '/');
assert.equal(safeRedirectPath('/'), '/');
home = '/friends';
assert.equal(safeRedirectPath(undefined), '/friends');
assert.equal(safeRedirectPath('/'), '/friends');
assert.equal(safeRedirectPath('/invite/abc?join=1#details'), '/invite/abc?join=1#details');
assert.equal(safeRedirectPath(['/rooms/123', '/rooms/456']), '/rooms/123');
for (const unsafe of ['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', '/%2f%2fevil.example/../..//evil.example']) {
  const destination = safeRedirectPath(unsafe);
  assert.equal(new URL(destination, 'https://chat.example').origin, 'https://chat.example');
}
home = '//evil.example';
assert.equal(safeRedirectPath(undefined), '/');
assert.equal(redirectQuery('/friends'), 'redirect=%2Ffriends');
assert.equal(redirectQuery('/'), '');
console.log('Auth redirect checks passed: default, combined site, explicit targets and unsafe destinations.');

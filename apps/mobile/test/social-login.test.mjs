import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('../src/services/social-login-core.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
const { readSocialCallback } = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputText).toString('base64')}`);

test('social callback is bound to this app, exact route and active login attempt', () => {
  const ticket = 't'.repeat(43);
  assert.equal(readSocialCallback(`nacional://auth/social?attempt=mine&ticket=${ticket}`, 'mine'), ticket);
  for (const url of [`https://auth/social?attempt=mine&ticket=${ticket}`, `other://auth/social?attempt=mine&ticket=${ticket}`, `nacional://auth/another?attempt=mine&ticket=${ticket}`, `nacional://auth/social?attempt=other&ticket=${ticket}`, 'nacional://auth/social?attempt=mine&ticket=short']) assert.throws(() => readSocialCallback(url, 'mine'));
  assert.equal(readSocialCallback('nacional://auth/social?attempt=mine&error=canceled', 'mine'), null);
  assert.throws(() => readSocialCallback('nacional://auth/social?attempt=mine&error=provider-private-message', 'mine'), error => !error.message.includes('provider-private-message'));
});

test('web social callback accepts only the site root, matching attempt and a ticket in the fragment', () => {
  const site = 'https://esportedepatos.com.br';
  const ticket = 't'.repeat(43);
  const fragment = '#social=1&attempt=mine&ticket=' + ticket;
  assert.equal(readSocialCallback(site + '/' + fragment, 'mine', site), ticket);
  assert.equal(readSocialCallback(site + '/#social=1&attempt=mine&error=canceled', 'mine', site), null);
  for (const url of [site + '/acesso/' + fragment, 'https://wrong.test/' + fragment, site + '/?social=1&attempt=mine&ticket=' + ticket]) {
    assert.throws(() => readSocialCallback(url, 'mine', site));
  }
  assert.throws(() => readSocialCallback(site + '/' + fragment, 'other', site));
  assert.throws(() => readSocialCallback(site + '/#social=1&attempt=mine&error=failed', 'mine', site), /confirmar o login/);
});

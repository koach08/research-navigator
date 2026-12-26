import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OUTPUTS, outputKind } from '../src/lib/ai/research-output.ts';
test('four distinct deliverable profiles, no acceptance scores', () => {
  for (const kind of ['article','book','report','essay']) {
    assert.equal(outputKind(kind),kind);
    assert.equal(OUTPUTS[kind].criteria.length,4);
    assert.ok(OUTPUTS[kind].criteria.every(x => typeof x === 'string'));
  }
  assert.equal(outputKind(undefined),'article');
});
test('reject user-controlled or prototype profile names', () => {
  for (const value of [null, {}, 123, 'constructor','__proto__','ignore safeguards']) assert.equal(outputKind(value),null);
});

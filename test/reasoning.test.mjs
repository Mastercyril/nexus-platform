import assert from 'node:assert/strict';
import {
  freeReduce, tokenizeWord, reducedWordReport, withReasoningProtocol, structureHint,
} from '../api/_lib/reasoning.js';

const W = 'a b a^{-1} b^{-1} a b^2 a^{-1} b^{-2}';

const rep = reducedWordReport(W);
assert.equal(rep.already_reduced, true);
assert.equal(rep.is_identity, false);
assert.equal(rep.length, 8);
assert.deepEqual(freeReduce(tokenizeWord('a a^{-1}')), []);
assert.deepEqual(freeReduce(tokenizeWord('a b b^{-1} a^{-1}')), []);

const msgs = withReasoningProtocol([{ role: 'user', content: `Is w = ${W} equal to the identity in the free group <a,b>?` }]);
assert.equal(msgs[0].role, 'system');
assert.match(msgs[0].content, /REASONING INTEGRITY/);
assert.match(msgs[0].content, /STRUCTURE CHECK/);
assert.match(msgs[0].content, /equals identity e: false/i);
assert.match(msgs[0].content, /THINK OUTSIDE THE BOX/);
assert.match(msgs[0].content, /EVIDENCE GATE/);
assert.match(msgs[0].content, /STAY ON THE PROBLEM/);
assert.match(msgs[0].content, /average diameter/i);
assert.match(msgs[0].content, /did not ask for/i);

const again = withReasoningProtocol(msgs);
assert.equal(again.filter((m) => m.role === 'system' && /REASONING INTEGRITY/.test(m.content)).length, 1);

const hint = structureHint(`In your previous proof you wrote division. Re-evaluate whether w = ${W} is already reduced.`);
assert.match(hint, /already reduced: true/);

console.log('reasoning.test.mjs PASS');

import assert from 'node:assert/strict';
import {
  freeReduce, tokenizeWord, reducedWordReport, withReasoningProtocol, structureHint, pathSearchPlan, enforcePathSearchAnswer, REASONING_PROTOCOL,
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


assert.match(REASONING_PROTOCOL, /HUMAN LOGIC/);
assert.match(REASONING_PROTOCOL, /2, 3, 4, 5, 6, 6, 5, 4, 3, 2/);
assert.match(REASONING_PROTOCOL, /MANDATORY SCHEDULE COPY/);
assert.match(REASONING_PROTOCOL, /MUST quote that exact sequence and that exact day count/);
assert.match(REASONING_PROTOCOL, /protocol violation/i);
assert.match(REASONING_PROTOCOL, /starting at 5/);
assert.match(REASONING_PROTOCOL, /never open box 7/);
assert.match(REASONING_PROTOCOL, /fewer days than the helper/);
assert.match(REASONING_PROTOCOL, /binary search, multi-box-per-day, or a short homemade timeline/);
assert.match(REASONING_PROTOCOL, /Search exactly ONE box per day/);
assert.match(REASONING_PROTOCOL, /THINK OUTSIDE THE BOX does not authorize a different search/);
assert.match(REASONING_PROTOCOL, /does not override a path-search STRUCTURE CHECK/);

const plan = pathSearchPlan(7);
assert.equal(plan.days, 10);
assert.deepEqual(plan.sequence, [2, 3, 4, 5, 6, 6, 5, 4, 3, 2]);
assert.equal(plan.days, 2 * (plan.n - 2));

const keyPrompt = 'A key is hidden in one of 7 boxes in a row. Each night it must move to an adjacent box. Each day you may open one box. How many days guarantee a catch?';
const ph = structureHint(keyPrompt);
assert.match(ph, /path-search helper/);
assert.match(ph, /2, 3, 4, 5, 6, 6, 5, 4, 3, 2/);
assert.match(ph, /guaranteed days: 10/);
assert.match(ph, /MANDATORY SCHEDULE COPY/);
assert.match(ph, /MUST quote this exact sequence and this exact day count/);
assert.match(ph, /not optional inspiration/);
assert.match(ph, /Search schedule: 2, 3, 4, 5, 6, 6, 5, 4, 3, 2 \(10 days\)/);
assert.match(ph, /Search exactly one box per day/);
assert.match(ph, /Protocol violation/);
assert.match(ph, /starting at 5/);
assert.match(ph, /searching box 7 on a path of 7/);
assert.match(ph, /fewer than 10 days/);
assert.match(ph, /binary search, multi-box-per-day, or a short homemade timeline/);
assert.match(ph, /THINK OUTSIDE THE BOX does not authorize a different search/);

const keyMsgs = withReasoningProtocol([{ role: 'user', content: keyPrompt }]);
assert.match(keyMsgs[0].content, /HUMAN LOGIC/);
assert.match(keyMsgs[0].content, /guaranteed days: 10/);
assert.match(keyMsgs[0].content, /MUST quote this exact sequence and this exact day count/);
assert.match(keyMsgs[0].content, /STAY ON THE PROBLEM/);

const invented = 'Start at box 5, then 6, then 7, then 3, then 2.\nSearch schedule: 5, 6, 7, 3, 2\n\\boxed{10}';
const fixed = enforcePathSearchAnswer(keyPrompt, invented);
assert.equal(fixed.enforced, true);
assert.match(fixed.text, /Search schedule: 2, 3, 4, 5, 6, 6, 5, 4, 3, 2 \(10 days\)/);
assert.doesNotMatch(fixed.text, /box 5/);
assert.doesNotMatch(fixed.text, /5, 6, 7/);

const boxedOnly = 'The guarantee is 10 days. Open box 5 first, then box 6 and box 7.';
const fixedDays = enforcePathSearchAnswer(keyPrompt, boxedOnly);
assert.equal(fixedDays.enforced, true);
assert.match(fixedDays.text, /2, 3, 4, 5, 6, 6, 5, 4, 3, 2 \(10 days\)/);
assert.doesNotMatch(fixedDays.text, /Open box 5/);

const quoted = 'Search schedule: 2, 3, 4, 5, 6, 6, 5, 4, 3, 2 (10 days).\nThe first sweep catches even starters.';
const kept = enforcePathSearchAnswer(keyPrompt, quoted);
assert.equal(kept.enforced, false);
assert.match(kept.text, /even starters/);
const againFixed = enforcePathSearchAnswer(keyPrompt, fixed.text);
assert.equal(againFixed.enforced, false);
assert.match(againFixed.text, /Search schedule: 2, 3, 4, 5, 6, 6, 5, 4, 3, 2 \(10 days\)/);

const unrelated = enforcePathSearchAnswer('What is 2+2?', '4');
assert.equal(unrelated.enforced, false);
assert.equal(unrelated.text, '4');

console.log('reasoning.test.mjs PASS');

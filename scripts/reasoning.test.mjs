import assert from "node:assert/strict";
import {
  freeReduce,
  reducedWordReport,
  structureHint,
  tokenizeWord,
  withReasoningProtocol,
} from "../api/_lib/reasoning.js";

const word = "a b a^{-1} b^{-1} a b^2 a^{-1} b^{-2}";
const report = reducedWordReport(word);

assert.equal(report.alreadyReduced, true);
assert.equal(report.isIdentity, false);
assert.equal(report.length, 8);
assert.equal(report.letterLength, 10);
assert.equal(report.reducedForm, "a b a^{-1} b^{-1} a b^{2} a^{-1} b^{-2}");
assert.deepEqual(freeReduce(tokenizeWord("a a^{-1}")), []);
assert.deepEqual(freeReduce(tokenizeWord("a^2 a^{-1}")), [["a", 1]]);
assert.equal(tokenizeWord("a / b"), null);

const messages = withReasoningProtocol([
  { role: "user", content: `Is w = ${word} equal to the identity in the free group <a,b>?` },
]);
assert.equal(messages[0].role, "system");
assert.match(messages[0].content, /REASONING INTEGRITY/);
assert.match(messages[0].content, /STRUCTURE CHECK/);
assert.match(messages[0].content, /equals identity e: false/);
assert.match(messages[0].content, /THINK OUTSIDE THE BOX/);
assert.match(messages[0].content, /EVIDENCE GATE/);
assert.equal(
  withReasoningProtocol(messages).filter((message) => /REASONING INTEGRITY/.test(message.content))
    .length,
  1,
);
assert.equal(structureHint("Could you explain group theory?"), "");
assert.match(structureHint("Is w = a / b in the free group?"), /^$/);

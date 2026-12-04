import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDebate, repairJson, parseRecommendation, demoComplete, cleanTurn } from '../src/engine.js';

const collect = async (gen) => { const a = []; for await (const x of gen) a.push(x); return a; };

test('debate yields 3 turns per round then a structured result', async () => {
  const items = await collect(runDebate({ complete: demoComplete('en'), decision: 'Should I buy a car?', rounds: 2 }));
  assert.equal(items.filter((i) => i.type === 'turn').length, 6);
  assert.deepEqual(items.slice(0, 3).map((i) => i.speaker), ['Optimist', 'Skeptic', 'Financial Analyst']);
  const r = items.at(-1);
  assert.equal(r.type, 'result'); assert.ok(r.structured && r.next_steps.length && r.recommendation);
});

test('arabic debate uses arabic speakers and asks the model for arabic', async () => {
  const seen = [];
  const complete = async (system, user, o) => { seen.push(system); return demoComplete('ar')(system, user, o); };
  const items = await collect(runDebate({ complete, decision: 'هل أسافر؟', rounds: 1, lang: 'ar' }));
  assert.equal(items[0].speaker, 'المتفائل');
  assert.ok(seen[0].includes('Answer in Arabic'));
});

test('empty decision is rejected', async () => {
  await assert.rejects(() => collect(runDebate({ complete: demoComplete(), decision: '  ' })), /empty-decision/);
});

test('repairJson fixes common small-model mistakes', () => {
  assert.deepEqual(repairJson('Sure! {"recommendation": "Go", "pros": ["a", "b",],}').pros, ['a', 'b']);
  assert.equal(repairJson("{'recommendation': 'Go', 'confidence': 'low'}").confidence, 'low');
  assert.deepEqual(repairJson('```json\n{"pros": ["a", "b"').pros, ['a', 'b']);
  assert.equal(repairJson('no json'), null);
});

test('parseRecommendation: bad confidence defaults, plain text falls back', () => {
  assert.equal(parseRecommendation('{"recommendation":"x","confidence":"sure"}').confidence, 'medium');
  const plain = parseRecommendation('Just do it.');
  assert.equal(plain.recommendation, 'Just do it.'); assert.equal(plain.structured, false);
});

test('moderator is retried once when the first answer is not JSON', async () => {
  let n = 0;
  const complete = async (system, user, o) => {
    if (system.includes('neutral Moderator') && ++n === 1) return 'I think you should do it.';
    return demoComplete('en')(system, user, o);
  };
  const r = (await collect(runDebate({ complete, decision: 'Move?', rounds: 1 }))).at(-1);
  assert.equal(n, 2); assert.ok(r.structured);
});

test('personas only see the last 4 turns and name prefixes are stripped', async () => {
  const prompts = [];
  const complete = async (system, user, o) => { prompts.push(user); return system.includes('Optimist') ? 'Optimist: Great idea.' : demoComplete('en')(system, user, o); };
  const items = await collect(runDebate({ complete, decision: 'Move?', rounds: 3 }));
  assert.equal(items[0].text, 'Great idea.');
  assert.ok(Math.max(...prompts.filter((p) => p.includes('Your turn')).map((p) => (p.match(/\[/g) || []).length)) <= 4);
  assert.equal(cleanTurn('[Skeptic] - hmm', 'Skeptic'), 'hmm');
});

test('demo answers are distinct per persona and per round, and never quote the question', async () => {
  for (const lang of ['en', 'ar']) {
    const items = await collect(runDebate({ complete: demoComplete(lang), decision: 'Should I move to Cairo?', rounds: 2, lang }));
    const turns = items.filter((i) => i.type === 'turn');
    assert.equal(turns.length, 6);
    assert.equal(new Set(turns.map((t) => t.text)).size, 6, `${lang}: every turn must have its own line`);
    assert.ok(turns.every((t) => !t.text.includes('Cairo')), `${lang}: demo lines must not quote the question`);
  }
});

// Debate logic. No browser APIs here, so it runs in the page and in the tests.
// `complete(system, user, { json })` is supplied by the caller (WebLLM or the demo provider).

export const PERSONAS = [
  { key: 'optimist', name: { en: 'Optimist', ar: 'المتفائل' }, system: 'You are the Optimist in a decision debate. Argue for the upside: opportunities, growth, learning, best-case outcomes. Max 60 words, plain text. Answer the others if they spoke.' },
  { key: 'skeptic', name: { en: 'Skeptic', ar: 'المتشكك' }, system: 'You are the Skeptic in a decision debate. Challenge assumptions: risks, hidden costs, failure modes. Max 60 words, plain text. Answer the others if they spoke.' },
  { key: 'analyst', name: { en: 'Financial Analyst', ar: 'المحلل المالي' }, system: 'You are the Financial Analyst in a decision debate. Focus on numbers: costs, returns, break-even, opportunity cost, missing data. Max 60 words, plain text. Answer the others if they spoke.' },
];

export const MODERATOR_SYSTEM =
  'You are the neutral Moderator. Read the debate and answer with ONLY a JSON object, no other text. ' +
  'Keys: "recommendation" (one clear sentence), "summary" (string), "pros", "cons", "risks", "next_steps" (each a short list of strings), "confidence" ("low", "medium" or "high").';

export const LANG_NOTE = { en: '', ar: ' Answer in Arabic.' };
export const CONTEXT_TURNS = 4;
export const MAX_TRANSCRIPT_CHARS = 6000;
const CONFIDENCE = ['low', 'medium', 'high'];

export function repairJson(text) {
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('{');
  if (start < 0) return null;
  const end = t.lastIndexOf('}');
  const body = end > start ? t.slice(start, end + 1) : t.slice(start);
  const fixed = body.replace(/[\u201c\u201d]/g, '"').replace(/,\s*([}\]])/g, '$1');
  const attempts = [body, fixed, fixed.replace(/(?<![\w\\])'([^'\n]*?)'(?=\s*[:,}\]])/g, '"$1"')];
  let closed = fixed;
  if (end <= start || (closed.match(/{/g) || []).length > (closed.match(/}/g) || []).length) {
    closed = closed.trimEnd().replace(/,\s*$/, '');
    if ((closed.match(/"/g) || []).length % 2) closed += '"';
    closed += ']'.repeat(Math.max(0, (closed.match(/\[/g) || []).length - (closed.match(/]/g) || []).length));
    closed += '}'.repeat(Math.max(0, (closed.match(/{/g) || []).length - (closed.match(/}/g) || []).length));
  }
  attempts.push(closed);
  for (const c of attempts) {
    try {
      const data = JSON.parse(c);
      if (data && typeof data === 'object' && !Array.isArray(data)) return data;
    } catch { /* try the next repair */ }
  }
  return null;
}

const list = (v) => (Array.isArray(v) ? v.map(String) : []);

export function parseRecommendation(raw) {
  const data = repairJson(raw);
  if (data) {
    const conf = String(data.confidence ?? 'medium').toLowerCase();
    return {
      recommendation: String(data.recommendation ?? '').trim() || String(raw).trim(),
      summary: String(data.summary ?? ''),
      pros: list(data.pros), cons: list(data.cons), risks: list(data.risks), next_steps: list(data.next_steps),
      confidence: CONFIDENCE.includes(conf) ? conf : 'medium',
      structured: true,
    };
  }
  return { recommendation: String(raw).trim(), summary: '', pros: [], cons: [], risks: [], next_steps: [], confidence: 'medium', structured: false };
}

const transcript = (turns, last) => turns.slice(last ? -last : 0).map((t) => `[${t.speaker}] ${t.text}`).join('\n').slice(-MAX_TRANSCRIPT_CHARS);

export function cleanTurn(text, speaker) {
  const escaped = speaker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const t = String(text).trim().replace(new RegExp(`^\\[?${escaped}\\]?\\s*[:\\-]\\s*`, 'i'), '').trim().replace(/^"|"$/g, '');
  return t || '(no answer)';
}

// Async generator: yields { type: 'turn', ... } for each speech, then { type: 'result', ... }.
export async function* runDebate({ complete, decision, rounds = 2, lang = 'en' }) {
  const q = String(decision).trim();
  if (!q) throw new Error('empty-decision');
  const turns = [];
  for (let r = 1; r <= rounds; r++) {
    for (const p of PERSONAS) {
      const prompt = `DECISION: ${q}\n\nDebate so far:\n${transcript(turns, CONTEXT_TURNS) || '(nobody has spoken yet)'}\n\nYour turn (round ${r} of ${rounds}).`;
      const speaker = p.name[lang] ?? p.name.en;
      const turn = { type: 'turn', round: r, key: p.key, speaker, text: cleanTurn(await complete(p.system + LANG_NOTE[lang], prompt, { json: false }), speaker) };
      turns.push(turn);
      yield turn;
    }
  }
  const mod = MODERATOR_SYSTEM + (lang === 'ar' ? ' Write the JSON values in Arabic but keep the keys and the confidence value in English.' : '');
  const prompt = `DECISION: ${q}\n\nFull debate:\n${transcript(turns)}`;
  let rec = parseRecommendation(await complete(mod, prompt, { json: true }));
  if (!rec.structured) {
    const again = parseRecommendation(await complete(mod, `${prompt}\n\nReply with ONLY the JSON object. No other text.`, { json: true }));
    if (again.structured) rec = again;
  }
  yield { type: 'result', ...rec };
}

// Offline demo answers so the page can be tried (and tested) without a GPU. Clearly labelled in the UI.
export function demoComplete(lang = 'en') {
  return async (system, user) => {
    const topic = (user.match(/DECISION:\s*(.*)/) || [, '...'])[1].trim();
    await new Promise((r) => setTimeout(r, 350));
    const ar = lang === 'ar';
    if (system.includes('neutral Moderator')) {
      return JSON.stringify(ar ? {
        recommendation: `ابدأ بخطوة صغيرة وقابلة للتراجع في: ${topic}`,
        summary: 'هذا رد تجريبي ثابت وليس من نموذج ذكاء اصطناعي.',
        pros: ['فرصة حقيقية للنمو', 'تعلّم حتى لو لم ينجح'], cons: ['تكلفة ووقت', 'سهل التقليل من المخاطر'], risks: ['التحيز للتكلفة الغارقة'],
        next_steps: ['حدد أقصى خسارة تقبلها', 'جرّب بشكل صغير أولاً', 'أعد القرار بعد التجربة'], confidence: 'medium',
      } : {
        recommendation: `Start with a small, reversible first step on: ${topic}`,
        summary: 'This is a fixed demo answer, not from an AI model.',
        pros: ['Real upside if it works', 'You learn even if it fails'], cons: ['Upfront cost and time', 'Easy to underestimate the downside'], risks: ['Sunk-cost bias', 'Missing cost data'],
        next_steps: ['Write down the most you can afford to lose', 'Run a small trial first', 'Decide again once you have real numbers'], confidence: 'medium',
      });
    }
    const who = system.includes('Optimist') ? 0 : system.includes('Skeptic') ? 1 : 2;
    const en = [`"${topic}" has real upside: new opportunities and lots of learning, even if it only half works.`, `Before "${topic}", ask what breaks. Hidden costs and optimism bias are the usual killers.`, `For "${topic}" the key numbers are total cost, expected return and break-even time. We do not have them yet.`];
    const arr = [`"${topic}" فيه فرصة حقيقية للتعلم والنمو حتى لو نجح جزئياً.`, `قبل "${topic}" اسأل: ما الذي قد يفشل؟ التكاليف الخفية والتفاؤل الزائد هما الخطر.`, `في "${topic}" الأرقام المهمة: التكلفة الكلية والعائد المتوقع ووقت التعادل. لا نملكها بعد.`];
    return (ar ? arr : en)[who];
  };
}

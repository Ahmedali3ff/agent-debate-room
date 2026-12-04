// Debate logic. No browser APIs here, so it runs in the page and in the tests.
// `complete(system, user, { json, temperature })` is supplied by the caller (WebLLM or the demo provider).

export const PERSONAS = [
  {
    key: 'optimist',
    name: { en: 'Optimist', ar: 'المتفائل' },
    lens: { en: 'the upside: opportunities, growth, learning, best case', ar: 'الفرصة: الفرص والنمو والتعلم وأفضل حالة' },
  },
  {
    key: 'skeptic',
    name: { en: 'Skeptic', ar: 'المتشكك' },
    lens: { en: 'what breaks: risks, hidden costs, failure modes', ar: 'ما الذي قد يفشل: المخاطر والتكاليف الخفية وأنماط الفشل' },
  },
  {
    key: 'analyst',
    name: { en: 'Financial Analyst', ar: 'المحلل المالي' },
    lens: { en: 'numbers: cost, return, break-even, opportunity cost, missing data', ar: 'الأرقام: التكلفة والعائد ووقت التعادل وتكلفة الفرصة والبيانات الناقصة' },
  },
];

// Shared rules. Accuracy first: no invented facts, no drifting off topic, answer the previous point.
const RULES_EN =
  "Rules for every turn:\n" +
  "- Stay on the user's decision. Never switch to a different question.\n" +
  '- If someone spoke before you, answer their exact point in one clause (agree, disagree or refine), then add one consideration nobody has raised yet.\n' +
  '- Never invent facts, numbers, prices, dates, laws, studies or quotes. If a number matters and you do not have it, say it is unknown and name the one place the user could look it up.\n' +
  '- No preamble, no restating the decision, no name prefix. Plain text, max 60 words.';

const RULES_AR =
  'قواعد كل جولة:\n' +
  '- التزم بقرار المستخدم ولا تغيّر الموضوع.\n' +
  '- لو حد تكلم قبلك، رد على نقطته بالتحديد في جملة واحدة (توافق أو تعترض أو تعدّل)، وبعدها أضف نقطة جديدة لم تُطرح.\n' +
  '- ممنوع تختلق أرقام أو أسعار أو تواريخ أو قوانين أو دراسات. لو رقم مهم ومش متاح، قول إنه غير معروف واذكر المكان الوحيد اللي المستخدم يقدر يعرف منه.\n' +
  '- بدون مقدمة ولا إعادة صياغة للسؤال ولا اسم المتحدث. نص عادي، 60 كلمة كحد أقصى.';

export const personaSystem = (persona, lang = 'en') =>
  lang === 'ar'
    ? `أنت ${persona.name.ar} في مناظرة حول قرار. زاويتك: ${persona.lens.ar}.\n\n${RULES_AR}`
    : `You are the ${persona.name.en} in a debate about a decision. Your lens: ${persona.lens.en}.\n\n${RULES_EN}`;

export const MODERATOR_SYSTEM =
  'You are the neutral Moderator. Read the debate and reply with ONLY a JSON object, no other text.\n' +
  'Ground every line in arguments that were actually made above. Do not add new facts, numbers or claims of your own.\n' +
  'If the debate has no concrete data, say that in "summary" and keep "confidence" at "low" or "medium".\n' +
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
    } catch {
      /* try the next repair */
    }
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
      pros: list(data.pros),
      cons: list(data.cons),
      risks: list(data.risks),
      next_steps: list(data.next_steps),
      confidence: CONFIDENCE.includes(conf) ? conf : 'medium',
      structured: true,
    };
  }
  return { recommendation: String(raw).trim(), summary: '', pros: [], cons: [], risks: [], next_steps: [], confidence: 'medium', structured: false };
}

const transcript = (turns, last) =>
  turns
    .slice(last ? -last : 0)
    .map((t) => `[${t.speaker}] ${t.text}`)
    .join('\n')
    .slice(-MAX_TRANSCRIPT_CHARS);

export function cleanTurn(text, speaker) {
  const escaped = speaker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const t = String(text)
    .trim()
    .replace(new RegExp(`^\\[?${escaped}\\]?\\s*[:\\-]\\s*`, 'i'), '')
    .trim()
    .replace(/^"|"$/g, '');
  return t || '(no answer)';
}

// A short first-round prompt: no debate yet, so ask for the opening lens only.
function openingPrompt(decision, round, rounds) {
  return `DECISION: ${decision}\n\nDebate so far:\n(nobody has spoken yet)\n\nYour turn (round ${round} of ${rounds}). Open with your lens and one concrete consideration.`;
}

function turnPrompt(decision, turns, round, rounds) {
  return (
    `DECISION: ${decision}\n\nDebate so far:\n${transcript(turns, CONTEXT_TURNS)}\n\n` +
    `Your turn (round ${round} of ${rounds}). Answer the last speaker's point, then add one new consideration. Do not repeat what was already said.`
  );
}

// Async generator: yields { type: 'turn', ... } for each speech, then { type: 'result', ... }.
export async function* runDebate({ complete, decision, rounds = 2, lang = 'en' }) {
  const q = String(decision).trim();
  if (!q) throw new Error('empty-decision');
  const turns = [];
  for (let r = 1; r <= rounds; r++) {
    for (const p of PERSONAS) {
      const prompt = turns.length === 0 ? openingPrompt(q, r, rounds) : turnPrompt(q, turns, r, rounds);
      const speaker = p.name[lang] ?? p.name.en;
      const raw = await complete(personaSystem(p, lang) + LANG_NOTE[lang], prompt, { json: false, temperature: 0.5, persona: p.key });
      const turn = { type: 'turn', round: r, key: p.key, speaker, text: cleanTurn(raw, speaker) };
      turns.push(turn);
      yield turn;
    }
  }
  const mod = MODERATOR_SYSTEM + (lang === 'ar' ? ' Write the JSON values in Arabic but keep the keys and the confidence value in English.' : '');
  const prompt = `DECISION: ${q}\n\nFull debate:\n${transcript(turns)}\n\nVerdict, grounded only in the arguments above.`;
  let rec = parseRecommendation(await complete(mod, prompt, { json: true, temperature: 0.2 }));
  if (!rec.structured) {
    const again = parseRecommendation(await complete(mod, `${prompt}\n\nReply with ONLY the JSON object. No other text.`, { json: true, temperature: 0.1 }));
    if (again.structured) rec = again;
  }
  yield { type: 'result', ...rec, grounding: 'model-opinion' };
}

// Offline demo answers so the page can be tried (and tested) without a GPU. Clearly labelled in the UI.
// Lines are standalone (no quoted question) and each persona has its own line per round.
const DEMO_LINES = {
  en: {
    optimist: [
      'There is real upside here: new opportunities and a lot of learning, even if it only half works.',
      'The skeptic is right that costs are hidden, but those costs are bounded while the upside is not.',
      'Even a partial win leaves you with experience you can use next time. That is worth paying for.',
    ],
    skeptic: [
      'Ask what breaks first. Hidden costs and optimism bias are the usual killers.',
      'The analyst is right that we have no numbers. Without them every argument here is a guess.',
      'Set a hard limit on money and time before starting, or you will not know when to stop.',
    ],
    analyst: [
      'The numbers that decide this are total cost, expected return and break-even time. We have none of them yet.',
      'The upside the optimist describes is not quantified, so it cannot be weighed against the cost yet.',
      'A week of research on real prices would replace most of this guessing with one number.',
    ],
  },
  ar: {
    optimist: [
      'فيه فرصة حقيقية هنا: فرص جديدة وتعلّم كتير، حتى لو نجح الموضوع نص نص.',
      'المتشكك صح إن فيه تكاليف خفية، بس التكاليف ليها سقف والفرصة ملهاش سقف.',
      'حتى النجاح الجزئي بيسيبلك خبرة تستخدمها بعدين، ودي تستاهل تمنها.',
    ],
    skeptic: [
      'اسأل الأول: إيه أول حاجة ممكن تبوظ؟ التكاليف الخفية والتفاؤل الزائد هما القاتل.',
      'المحلل صح إن مفيش أرقام، ومن غير الأرقام كل الكلام هنا تخمين.',
      'حدد سقف للفلوس والوقت قبل ما تبدأ، وإلا مش هتعرف تقف امتى.',
    ],
    analyst: [
      'الأرقام اللي بتحسم الموضوع: التكلفة الكلية والعائد المتوقع ووقت التعادل، وكلها مش متاحة دلوقتي.',
      'الفرصة اللي بيتكلم عنها المتفائل مش مقدّرة برقم، فمش ينفع نقارنها بالتكلفة.',
      'أسبوع بحث عن أسعار حقيقية بيحوّل أغلب التخمين ده لرقم واحد.',
    ],
  },
};

export function demoComplete(lang = 'en') {
  return async (system, user, opts = {}) => {
    await new Promise((r) => setTimeout(r, 300));
    const ar = lang === 'ar';
    if (system.includes('Moderator')) {
      return JSON.stringify(
        ar
          ? {
              recommendation: 'ابدأ بخطوة صغيرة وقابلة للتراجع قبل ما تلتزم بالكامل.',
              summary: 'ده رد تجريبي ثابت وليس من نموذج ذكاء اصطناعي.',
              pros: ['فرصة حقيقية للنمو', 'تعلّم حتى لو لم ينجح'],
              cons: ['تكلفة ووقت', 'سهل التقليل من المخاطر'],
              risks: ['التحيز للتكلفة الغارقة'],
              next_steps: ['حدد أقصى خسارة تقبلها', 'جرّب بشكل صغير أولاً', 'أعد القرار بعد التجربة'],
              confidence: 'medium',
            }
          : {
              recommendation: 'Start with a small, reversible step before committing fully.',
              summary: 'This is a fixed demo answer, not from an AI model.',
              pros: ['Real upside if it works', 'You learn even if it fails'],
              cons: ['Upfront cost and time', 'Easy to underestimate the downside'],
              risks: ['Sunk-cost bias', 'Missing cost data'],
              next_steps: ['Write down the most you can afford to lose', 'Run a small trial first', 'Decide again once you have real numbers'],
              confidence: 'medium',
            }
      );
    }
    const key = opts.persona ?? (system.includes('Optimist') ? 'optimist' : system.includes('Skeptic') ? 'skeptic' : 'analyst');
    const round = Math.min(3, Math.max(1, Number((user.match(/round (\d+) of/) || [])[1] || 1)));
    return DEMO_LINES[ar ? 'ar' : 'en'][key][round - 1];
  };
}

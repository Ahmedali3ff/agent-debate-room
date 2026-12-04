// WebLLM wrapper. The model downloads once (the browser caches it) and runs on the user's GPU via WebGPU.
// Sizes are the real repo sizes from the Hugging Face API; VRAM numbers come from WebLLM's own model
// config (vram_required_MB) in @mlc-ai/web-llm 0.2.89.
export const MODELS = [
  {
    id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    name: 'Qwen2.5 1.5B',
    size: { en: '839 MB download · ~2 GB VRAM', ar: 'تحميل 839 ميجا · ذاكرة ~2 جيجا' },
    tier: { en: 'Fast', ar: 'سريع' },
    note: { en: 'Runs on integrated graphics and light laptops', ar: 'يشتغل على كارت مدمج واللابتوبات الخفيفة' },
  },
  {
    id: 'Qwen2.5-7B-Instruct-q4f16_1-MLC',
    name: 'Qwen2.5 7B',
    size: { en: '4.1 GB download · ~5.1 GB VRAM', ar: 'تحميل 4.1 جيجا · ذاكرة ~5.1 جيجا' },
    tier: { en: 'Accurate', ar: 'أدق' },
    note: { en: 'Sharper arguments and better Arabic, needs a 6 GB+ discrete GPU', ar: 'حجج أدق وعربي أفضل، محتاج كارت منفصل 6 جيجا أو أكثر' },
  },
];

export async function webgpuStatus() {
  if (!('gpu' in navigator)) return { ok: false, reason: 'no-api' };
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return adapter ? { ok: true } : { ok: false, reason: 'no-adapter' };
  } catch {
    return { ok: false, reason: 'no-adapter' };
  }
}

export async function loadModel(modelId, onProgress) {
  const webllm = await import('@mlc-ai/web-llm'); // loaded only when the user starts the download
  const engine = await webllm.CreateMLCEngine(modelId, { initProgressCallback: (p) => onProgress(p.progress ?? 0, p.text ?? '') });
  return async (system, user, { json, temperature = 0.5 } = {}) => {
    const reply = await engine.chat.completions.create({
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      temperature,
      max_tokens: 420,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    });
    return reply.choices[0].message.content ?? '';
  };
}

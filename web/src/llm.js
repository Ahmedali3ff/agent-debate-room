// WebLLM wrapper. The model downloads once (the browser caches it) and runs on the user's GPU via WebGPU.
export const MODELS = [
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B (better, about 1 GB download)' },
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 0.5B (faster, weaker, about 0.4 GB)' },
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
  return async (system, user, { json } = {}) => {
    const reply = await engine.chat.completions.create({
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      temperature: 0.7,
      max_tokens: 400,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    });
    return reply.choices[0].message.content ?? '';
  };
}

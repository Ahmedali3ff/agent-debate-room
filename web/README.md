# Agent Debate Room — browser version

A static web app that runs a small language model **inside the browser**. Three personas (Optimist, Skeptic, Financial Analyst) debate your decision for a few rounds, then a neutral Moderator returns a recommendation with pros, cons, risks, next steps and a confidence level.

No server, no API key, no account, no cost. The model downloads once (about 1 GB) and is cached by the browser; after that everything runs on your own GPU and nothing you type leaves the device.

Arabic and English, with full right-to-left layout.

## Run it locally

```bash
cd web
npm install
npm run dev        # http://localhost:5173
```

Build the static files:

```bash
npm run build      # output in web/dist, works from any sub-path (base './')
npm run preview    # serve the build locally
npm test           # node --test, engine tests, no browser needed
```

## What you need

- A desktop or laptop browser with **WebGPU**: Chrome, Edge or Brave (recent), Safari 26, or a recent Firefox with WebGPU enabled. On phones and on browsers without WebGPU the app shows a clear message and offers a demo mode instead.
- A GPU that can hold a 1.5B model at 4-bit, roughly 1.5–2 GB of free VRAM. Integrated graphics work but are slow.
- The first run downloads the model. A progress bar shows the percentage.

**Demo mode** runs a fixed, canned debate with no model at all. It is there so the UI can be tried anywhere, including on machines without WebGPU. It is labelled in the UI and its answers are not from an AI model.

## Models

| Model | Size | Use |
| --- | --- | --- |
| `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` | about 1 GB | default, better reasoning |
| `Qwen2.5-0.5B-Instruct-q4f16_1-MLC` | about 0.4 GB | weak GPUs, faster, noticeably worse |

Both are served from the prebuilt WebLLM model list, so there is no conversion step.

## Licences

| Component | Version | Licence |
| --- | --- | --- |
| `@mlc-ai/web-llm` | 0.2.89 | Apache-2.0 |
| `vite` | 8.4.1 | MIT |
| Qwen2.5-1.5B-Instruct (weights) | - | Apache-2.0 |
| Qwen2.5-0.5B-Instruct (weights) | - | Apache-2.0 |
| MLC 4-bit conversions (`mlc-ai/Qwen2.5-*-q4f16_1-MLC`) | - | conversions of the Apache-2.0 Qwen weights; the conversion repos declare no separate licence |

Checked on the Hugging Face model API (`cardData.license`) on 2026-12-04. The larger Qwen2.5 models (3B and up) are under the Qwen Research licence, so they are deliberately not offered here.

## Deploy without CI

GitHub Pages can serve the built folder directly. Nothing in this repo builds on push.

```bash
cd web
npm ci
npm run build
```

Then publish `web/dist` to a `gh-pages` branch:

```bash
# from the repo root, with web/dist already built
git worktree add /tmp/gh-pages --detach
cd /tmp/gh-pages
git checkout --orphan gh-pages      # first time only; afterwards: git checkout gh-pages
git rm -rf . --quiet
cp -r ../web/dist/. .
touch .nojekyll                      # keeps Vite's asset folder names intact
git add -A
git -c user.name="Ahmed Ali" -c user.email="noreply@users.noreply.github.com" commit -m "deploy web build"
git push origin gh-pages
```

Then in the repository: **Settings → Pages → Source: Deploy from a branch → Branch: `gh-pages` / (root) → Save**. The site appears at `https://<user>.github.io/agent-debate-room/`. `base: './'` in `vite.config.js` is what makes the sub-path work.

Pages is not enabled by this repo and no deployment is made automatically. Turning it on is a manual step in the repository settings.

## How it works

- `src/engine.js` — personas (EN/AR), the debate loop, JSON repair for small models, retry, and the demo answers.
- `src/llm.js` — WebLLM engine loading, WebGPU detection, progress reporting.
- `src/i18n.js` — all UI strings and the confidence labels.
- `src/main.js` — UI, streaming turn-by-turn rendering, language switch.
- `test/engine.test.js` — engine tests with a fake model, so they run in Node with no GPU.

Each persona sees only the last four turns, so the prompt stays small enough for a 1.5B model. The Moderator is asked for JSON; if the answer is not valid JSON it is repaired (trailing commas, single quotes, code fences, truncated objects) and retried once before falling back to plain text.

## Limits, honestly

- Real WebGPU inference was **not** tested during development: the build machine has no GPU. The UI, the engine, the JSON repair and the demo flow were tested in headless Chromium; the model download and generation paths run through WebLLM's public API and follow its documented usage, but they were not executed end to end here.
- A 1.5B model is small. It writes short, generic arguments, and Arabic output is weaker than English. It is a thinking aid, not advice.
- Speed depends entirely on the GPU. Expect a few seconds per turn on a discrete GPU, much longer on integrated graphics.

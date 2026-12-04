# Agent Debate Room - browser version

A static web app that runs a small language model **inside the browser**. Three personas (Optimist, Skeptic, Financial Analyst) debate your decision for a few rounds, then a neutral Moderator returns a verdict with pros, cons, risks, next steps and a confidence level.

No server, no API key, no account, no cost. The model downloads once (cached by the browser), then everything runs on your own GPU through WebGPU and nothing you type leaves the device. Arabic and English, full right-to-left layout.

## Run it

```bash
cd web
npm install
npm run dev        # http://localhost:5173
npm run build      # static files in web/dist, works from any sub-path (base './')
npm run preview    # serve the build locally
npm test           # node --test, engine tests, no browser or GPU needed
```

## Two modes

| Mode | Model | Download | VRAM (WebLLM figure) | Runs on |
| --- | --- | --- | --- | --- |
| Fast | `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` | 839 MB | ~1.6 GB | integrated graphics, light laptops |
| Accurate | `Qwen2.5-7B-Instruct-q4f16_1-MLC` | 4.1 GB | ~5.1 GB | 6 GB+ discrete GPU |

Both are on WebLLM's prebuilt list, so there is no conversion step. Download sizes come from the Hugging Face API; the VRAM numbers are `vram_required_MB` from WebLLM's own model config (v0.2.89).

The accurate tier is the strongest Apache-2.0 model WebLLM ships that still fits a normal laptop GPU. The 8B Llama and 7B Mistral options need about the same VRAM but are weaker at this kind of reasoning, and Qwen2.5 3B sits under the Qwen Research licence, so it is not offered.

Without WebGPU (phones, older browsers) the app says so plainly and offers a labelled **demo mode**: fixed answers, no model, so the interface can still be tried.

## Accuracy, not just tone

The debate is built to keep the model honest rather than fluent:

- Every turn must answer the previous speaker's exact point and then add one new consideration, so the rounds build instead of repeating.
- Personas are told never to invent facts, numbers, prices, dates, laws or studies. When a number matters and is unknown, they have to say it is unknown and name where the user could look it up.
- Each persona only sees the last four turns, which keeps a small model from losing the thread.
- The Moderator must ground every line in arguments actually made above, may not add facts of its own, and has to keep confidence at low or medium when the debate contains no data.
- Sampling temperature is 0.5 for the debate and 0.2 for the verdict, which cuts invention.
- The verdict card carries a permanent label: **model opinion, no sources checked, no live data.** Nothing here is presented as verified fact.

## Licences

| Component | Version | Licence |
| --- | --- | --- |
| `@mlc-ai/web-llm` | 0.2.89 | Apache-2.0 |
| `vite` | 8.4.1 | MIT |
| Qwen2.5-1.5B-Instruct (weights) | - | Apache-2.0 |
| Qwen2.5-7B-Instruct (weights) | - | Apache-2.0 |
| MLC 4-bit conversions (`mlc-ai/Qwen2.5-*-q4f16_1-MLC`) | - | conversions of the Apache-2.0 Qwen weights; the conversion repos declare no separate licence |

Checked on the Hugging Face model API (`cardData.license`) on 2026-12-04.

## Deploy without CI

Nothing in this repo builds on push.

```bash
cd web
npm ci
npm run build
```

Publish `web/dist` to a `gh-pages` branch:

```bash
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

Then **Settings > Pages > Source: Deploy from a branch > `gh-pages` / (root)**. The site appears at `https://<user>.github.io/agent-debate-room/`; `base: './'` is what makes the sub-path work.

Pages is not enabled by this repo and nothing deploys automatically. Turning it on is a manual step in the repository settings.

## Files

- `src/engine.js` - personas, debate rules, the debate loop, JSON repair, retry, demo answers.
- `src/llm.js` - model list with sizes and VRAM, WebGPU detection, WebLLM engine loading, progress.
- `src/i18n.js` - every UI string, English and Arabic.
- `src/main.js` - views, streaming turn-by-turn rendering, language switch.
- `src/style.css` - hand-written CSS, no framework, no external fonts or services.
- `test/engine.test.js` - engine tests with a fake model.

## Limits, honestly

- Real WebGPU inference was **not** run during development: the build machine has no GPU. The interface, the engine, the JSON repair, the retry path and the demo flow were tested in headless Chromium; the model download and generation paths use WebLLM's documented public API but were not executed end to end here.
- The accuracy rules are prompt-level and were tested against a fake model, not against a real 1.5B or 7B run. Expect a small model to break them sometimes; the verdict label is there because of exactly that.
- A 1.5B model writes short, generic arguments and weaker Arabic than English. It is a thinking aid, not advice.
- Speed depends on the GPU: seconds per turn on a discrete card, much longer on integrated graphics.

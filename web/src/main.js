import { runDebate, demoComplete } from './engine.js';
import { STRINGS, CONF } from './i18n.js';
import { MODELS, webgpuStatus, loadModel } from './llm.js';

const app = document.getElementById('app');
const stored = localStorage.getItem('lang');
const state = {
  lang: stored === 'ar' || stored === 'en' ? stored : (navigator.language || '').startsWith('ar') ? 'ar' : 'en',
  view: 'setup',
  model: MODELS[0].id,
  rounds: 2,
  engine: null,
  demo: false,
  gpu: null,
  busy: false,
  loading: false,
  progress: 0,
  stage: '',
  decision: '',
};

const t = (k) => STRINGS[state.lang][k];
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICON = {
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M12 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
  info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 11v5.5M12 7.6v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  spark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" fill="currentColor"/></svg>',
  warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5l8.5 15h-17z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 10v4.2M12 17.2v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  optimist: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16.5l5.2-5.6 3.6 3.4 6.8-8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 6.3h4.6v4.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  skeptic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.8l7.2 12.6a1.6 1.6 0 0 1-1.4 2.4H6.2a1.6 1.6 0 0 1-1.4-2.4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 9v4.3M12 16.2v.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  analyst: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19V11M10.5 19V6M16 19v-5.5M21 19H3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
};

const logo = `<span class="logo" aria-hidden="true"><i></i><i></i><i></i></span>`;

function header() {
  return `<header class="topbar">
    <a class="brand" href="./" aria-label="${esc(t('brand'))}">
      ${logo}
      <span class="brand-text"><strong>${esc(t('brand'))}</strong><small>${esc(t('brandSub'))}</small></span>
    </a>
    <button class="lang" id="lang" type="button">${esc(t('langButton'))}</button>
  </header>`;
}

function hero() {
  return `<section class="hero">
    <p class="eyebrow"><span class="pulse"></span>${esc(t('eyebrow'))}</p>
    <h1>${esc(t('headline')).replace(/\n/g, '<br>')}</h1>
    <p class="lede">${esc(t('lede'))}</p>
  </section>`;
}

function unsupported() {
  if (!state.gpu || state.gpu.ok || state.engine) return '';
  return `<section class="notice" role="status">
    <span class="notice-icon">${ICON.warn}</span>
    <div><h2>${esc(t('unsupportedTitle'))}</h2><p>${esc(t('unsupportedBody'))}</p></div>
  </section>`;
}

function modelCard(m) {
  const on = state.model === m.id;
  return `<label class="model ${on ? 'is-on' : ''}">
    <input type="radio" name="model" value="${m.id}" ${on ? 'checked' : ''}>
    <span class="model-top"><span class="radio" aria-hidden="true"></span><span class="model-name">${esc(m.name)}</span><span class="tier">${esc(m.tier[state.lang] ?? m.tier.en)}</span></span>
    <span class="model-size">${esc(m.size[state.lang] ?? m.size.en)}</span>
    <span class="model-note">${esc(m.note[state.lang] ?? m.note.en)}</span>
  </label>`;
}

function setupPanel() {
  if (state.engine) return composer();
  return `<section class="panel">
    <div class="panel-head"><h2>${esc(t('chooseModel'))}</h2><span class="chip">WebGPU</span></div>
    <div class="models">${MODELS.map(modelCard).join('')}</div>
    <div class="actions">
      <button class="btn primary" id="load" type="button" ${state.gpu && state.gpu.ok ? '' : 'disabled'}>${ICON.play}<span>${esc(t('load'))}</span></button>
      <button class="btn ghost" id="demo" type="button"><span>${esc(t('demo'))}</span><small>${esc(t('demoNote'))}</small></button>
    </div>
    <div class="progress ${state.loading ? '' : 'is-hidden'}" id="progress">
      <div class="progress-meta"><span id="stage">${esc(state.stage || t('preparing'))}</span><span id="pct">${Math.round(state.progress * 100)}%</span></div>
      <div class="track"><i id="fill" style="width:${Math.round(state.progress * 100)}%"></i></div>
    </div>
    <p class="fineprint">${esc(t('cacheNote'))}</p>
  </section>`;
}

function modelLabel() {
  const m = MODELS.find((x) => x.id === state.model) ?? MODELS[0];
  return m.name;
}

function composer() {
  return `<section class="panel composer">
    <div class="composer-top">
      <span class="model-pill">${esc(modelLabel())}</span>
      <button class="link-btn" id="change" type="button">${esc(t('changeModel'))}</button>
    </div>
    <label class="sr-only" for="q">${esc(t('placeholder'))}</label>
    <textarea id="q" rows="2" maxlength="300" placeholder="${esc(t('placeholder'))}">${esc(state.decision)}</textarea>
    <div class="chips">
      <span class="chips-label">${esc(t('examplesLabel'))}</span>
      ${t('examples').map((e) => `<button type="button" class="chip-btn" data-example="${esc(e)}">${esc(e)}</button>`).join('')}
    </div>
    <div class="composer-foot">
      <div class="rounds">
        <span class="rounds-label">${esc(t('rounds'))}</span>
        <div class="segmented" role="group" aria-label="${esc(t('rounds'))}">
          ${[1, 2, 3].map((n) => `<button type="button" data-rounds="${n}" class="${n === state.rounds ? 'is-on' : ''}" aria-pressed="${n === state.rounds}">${n}</button>`).join('')}
        </div>
      </div>
      <button class="btn primary" id="go" type="button"><span>${esc(t('debate'))}</span>${ICON.arrow}</button>
    </div>
  </section>`;
}

function sessionView() {
  return `<section class="session">
    <div class="decision-card">
      <div class="decision-top"><span class="eyebrow">${esc(t('decision'))}</span>
        <button class="btn ghost tiny" id="new" type="button">${esc(t('newDebate'))}</button></div>
      <p class="decision-text">${esc(state.decision)}</p>
      <p class="session-meta">${state.demo ? esc(t('demoBadge')) : `${esc(modelLabel())} · ${esc(t('opinionTag'))}`}</p>
    </div>
    <div class="transcript" id="out" aria-live="polite"></div>
  </section>`;
}

function turnHtml(item) {
  return `<article class="turn ${item.key}">
    <span class="avatar" aria-hidden="true">${ICON[item.key] ?? ''}</span>
    <div class="bubble">
      <div class="turn-meta"><span class="who">${esc(item.speaker)}</span><span class="round-tag">${esc(t('round'))} ${item.round}</span></div>
      <p>${esc(item.text)}</p>
    </div>
  </article>`;
}

const typingHtml = () => `<div class="turn is-typing" aria-hidden="true"><span class="avatar"></span><div class="bubble"><span class="dots"><i></i><i></i><i></i></span></div></div>`;

const CONF_LEVEL = { low: 1, medium: 2, high: 3 };

function verdictHtml(r) {
  const blocks = [
    ['pros', r.pros],
    ['cons', r.cons],
    ['risks', r.risks],
    ['next_steps', r.next_steps],
  ]
    .filter(([, items]) => items.length)
    .map(([key, items]) => `<div class="v-block ${key}"><h3>${esc(t(key))}</h3><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`)
    .join('');
  const level = CONF_LEVEL[r.confidence] ?? 2;
  return `<section class="verdict" id="result">
    <div class="verdict-inner">
      <div class="verdict-top">
        <span class="verdict-label">${ICON.spark}${esc(t('recommendation'))}</span>
        <span class="confidence" title="${esc(t('confidence'))}">
          <span class="confidence-bars" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i <= level ? 'on' : ''}"></i>`).join('')}</span>
          ${esc(t('confidence'))}: ${esc(CONF[state.lang][r.confidence] ?? r.confidence)}
        </span>
      </div>
      <p class="verdict-line">${esc(r.recommendation)}</p>
      ${r.summary ? `<p class="verdict-summary">${esc(r.summary)}</p>` : ''}
      ${blocks ? `<div class="verdict-grid">${blocks}</div>` : ''}
      <p class="grounding">${ICON.info}<span>${esc(t('groundingNote'))}</span><em>${esc(t('opinionTag'))}</em></p>
    </div>
  </section>`;
}

function footer() {
  return `<footer class="foot"><span>${esc(t('footer'))}</span></footer>`;
}

function render() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('brand');
  app.innerHTML = `${header()}<div class="wrap">${state.view === 'session' ? sessionView() : `${hero()}${unsupported()}${setupPanel()}`}</div>${footer()}`;
  wire();
}

function wire() {
  document.getElementById('lang').onclick = () => {
    state.lang = state.lang === 'en' ? 'ar' : 'en';
    localStorage.setItem('lang', state.lang);
    if (state.busy) return; // do not rebuild the page mid-debate
    if (state.view === 'session') state.view = 'setup';
    render();
  };

  const loadBtn = document.getElementById('load');
  if (loadBtn) loadBtn.onclick = startModel;

  const demoBtn = document.getElementById('demo');
  if (demoBtn)
    demoBtn.onclick = () => {
      state.engine = demoComplete(state.lang);
      state.demo = true;
      render();
    };

  document.querySelectorAll('input[name=model]').forEach((input) => {
    input.onchange = () => {
      state.model = input.value;
      render();
    };
  });

  const ta = document.getElementById('q');
  if (ta) {
    ta.oninput = () => {
      state.decision = ta.value;
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(ta.scrollHeight, 220)}px`;
    };
    ta.onkeydown = (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) startDebate();
    };
  }

  document.querySelectorAll('[data-example]').forEach((b) => {
    b.onclick = () => {
      state.decision = b.dataset.example;
      if (ta) {
        ta.value = state.decision;
        ta.focus();
      }
    };
  });

  document.querySelectorAll('[data-rounds]').forEach((b) => {
    b.onclick = () => {
      state.rounds = Number(b.dataset.rounds);
      document.querySelectorAll('[data-rounds]').forEach((x) => {
        const on = x === b;
        x.classList.toggle('is-on', on);
        x.setAttribute('aria-pressed', String(on));
      });
    };
  });

  const go = document.getElementById('go');
  if (go) go.onclick = startDebate;

  const change = document.getElementById('change');
  if (change)
    change.onclick = () => {
      state.engine = null;
      state.demo = false;
      render();
    };

  const newBtn = document.getElementById('new');
  if (newBtn)
    newBtn.onclick = () => {
      if (state.busy) return;
      state.view = 'setup';
      render();
    };
}

async function startModel() {
  const btn = document.getElementById('load');
  const demoBtn = document.getElementById('demo');
  const progress = document.getElementById('progress');
  const stage = document.getElementById('stage');
  const pct = document.getElementById('pct');
  const fill = document.getElementById('fill');
  state.loading = true;
  if (btn) btn.disabled = true;
  if (demoBtn) demoBtn.disabled = true;
  if (progress) progress.classList.remove('is-hidden');

  const setProgress = (p, text) => {
    state.progress = p;
    state.stage = p < 0.03 ? t('preparing') : p < 0.98 ? t('downloading') : t('starting');
    if (stage) stage.textContent = state.stage;
    if (pct) pct.textContent = `${Math.round(p * 100)}%`;
    if (fill) fill.style.width = `${Math.round(p * 100)}%`;
  };
  setProgress(0);

  try {
    state.engine = await loadModel(state.model, setProgress);
    state.demo = false;
    state.loading = false;
    state.progress = 0;
    render();
  } catch (err) {
    state.loading = false;
    if (btn) btn.disabled = false;
    if (demoBtn) demoBtn.disabled = false;
    if (stage) stage.textContent = `${t('error')}: ${err.message || err}`;
    if (fill) fill.style.width = '0%';
  }
}

async function startDebate() {
  const q = String(state.decision).trim();
  if (!q || state.busy || !state.engine) return;
  state.decision = q;
  state.busy = true;
  state.view = 'session';
  render();
  const out = document.getElementById('out');
  const complete = state.demo ? demoComplete(state.lang) : state.engine;

  const nearBottom = () => window.innerHeight + window.scrollY > document.body.scrollHeight - 200;
  const follow = () => {
    if (nearBottom()) window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  };

  try {
    for await (const item of runDebate({ complete, decision: q, rounds: state.rounds, lang: state.lang })) {
      out.querySelector('.is-typing')?.remove();
      if (item.type === 'turn') {
        out.insertAdjacentHTML('beforeend', turnHtml(item));
        out.insertAdjacentHTML('beforeend', typingHtml());
      } else {
        out.insertAdjacentHTML('beforeend', verdictHtml(item));
      }
      follow();
    }
  } catch (err) {
    out.querySelector('.is-typing')?.remove();
    out.insertAdjacentHTML(
      'beforeend',
      `<section class="notice error" role="alert"><span class="notice-icon">${ICON.warn}</span><div><h2>${esc(t('error'))}</h2><p>${esc(err.message || String(err))}</p></div></section>`
    );
  } finally {
    state.busy = false;
    out.querySelector('.is-typing')?.remove();
  }
}

render();
webgpuStatus().then((gpu) => {
  state.gpu = gpu;
  if (state.view === 'setup' && !state.engine) render();
});

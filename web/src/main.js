import { runDebate, demoComplete } from './engine.js';
import { STRINGS, CONF } from './i18n.js';
import { MODELS, webgpuStatus, loadModel } from './llm.js';

const app = document.getElementById('app');
const state = { lang: localStorage.getItem('lang') || (navigator.language || '').startsWith('ar') ? 'ar' : 'en', complete: null, demo: false, gpu: null, busy: false };
if (localStorage.getItem('lang')) state.lang = localStorage.getItem('lang');
const t = (k) => STRINGS[state.lang][k];
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(k));
  return n;
};

function setLang(lang) {
  state.lang = lang;
  localStorage.setItem('lang', lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  render();
}

function render() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('title');
  app.replaceChildren();
  app.append(el('header', {}, el('h1', {}, t('title')), el('button', { className: 'ghost', onclick: () => setLang(state.lang === 'en' ? 'ar' : 'en') }, t('language'))));
  app.append(el('p', { className: 'tag' }, t('tagline')));

  if (state.gpu && !state.gpu.ok && !state.complete) {
    app.append(el('section', { className: 'card alert', role: 'alert', id: 'unsupported' }, el('h2', {}, t('unsupportedTitle')), el('p', {}, t('unsupportedBody'))));
  }

  if (!state.complete) {
    const sel = el('select', { id: 'model', 'aria-label': t('model') }, MODELS.map((m) => el('option', { value: m.id }, m.label)));
    const bar = el('i');
    const status = el('p', { className: 'hint', id: 'status' }, t('loadHint'));
    const loadBtn = el('button', { id: 'load', disabled: !(state.gpu && state.gpu.ok) }, t('load'));
    loadBtn.onclick = async () => {
      loadBtn.disabled = true; sel.disabled = true; status.textContent = t('loading');
      try {
        state.complete = await loadModel(sel.value, (p, text) => { bar.style.width = `${Math.round(p * 100)}%`; status.textContent = `${t('loading')} ${Math.round(p * 100)}%  ${text}`; });
        render();
      } catch (e) {
        loadBtn.disabled = false; sel.disabled = false; status.textContent = `${t('error')}: ${e.message || e}`;
      }
    };
    const demoBtn = el('button', { className: 'ghost', id: 'demo', onclick: () => { state.complete = demoComplete(state.lang); state.demo = true; render(); } }, t('demo'));
    app.append(el('section', { className: 'card' }, el('div', { className: 'row' }, sel, loadBtn, demoBtn), el('div', { className: 'bar' }, bar), status));
    return;
  }

  const input = el('input', { type: 'text', id: 'q', placeholder: t('placeholder'), 'aria-label': t('placeholder'), maxLength: 300 });
  const rounds = el('select', { id: 'rounds', 'aria-label': t('rounds') }, [1, 2, 3].map((n) => el('option', { value: n, selected: n === 2 }, `${t('rounds')}: ${n}`)));
  const go = el('button', { id: 'go' }, t('debate'));
  const out = el('div', { id: 'out', 'aria-live': 'polite' });
  const form = el('form', { className: 'row' }, input, rounds, go);
  app.append(el('section', { className: 'card' }, state.demo ? el('p', {}, el('span', { className: 'badge' }, t('demoBadge'))) : el('p', { className: 'hint' }, t('ready')), form), out);

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (state.busy) return;
    const q = input.value.trim();
    out.replaceChildren();
    if (!q) { out.append(el('p', { className: 'hint' }, t('empty'))); return; }
    state.busy = true; go.disabled = true;
    const complete = state.demo ? demoComplete(state.lang) : state.complete;
    try {
      for await (const item of runDebate({ complete, decision: q, rounds: Number(rounds.value), lang: state.lang })) {
        out.querySelector('.thinking')?.remove();
        if (item.type === 'turn') {
          out.append(el('article', { className: `card turn ${item.key}` }, el('b', {}, `${t('round')} ${item.round} - ${item.speaker}`), el('div', {}, item.text)));
          out.append(el('p', { className: 'hint thinking' }, '...'));
        } else {
          out.append(renderResult(item));
        }
      }
    } catch (err) {
      out.querySelector('.thinking')?.remove();
      out.append(el('p', { role: 'alert', className: 'card alert' }, `${t('error')}: ${err.message || err}`));
    } finally {
      state.busy = false; go.disabled = false;
    }
  };
  input.focus();
}

function renderResult(r) {
  const sec = el('section', { className: 'card rec', id: 'result' }, el('h2', {}, t('recommendation')), el('p', { className: 'lead' }, r.recommendation));
  if (r.summary) sec.append(el('p', {}, r.summary));
  for (const k of ['pros', 'cons', 'risks', 'next_steps']) {
    if (r[k].length) sec.append(el('h3', {}, t(k)), el('ul', {}, r[k].map((x) => el('li', {}, x))));
  }
  sec.append(el('p', { className: 'hint' }, `${t('confidence')}: ${CONF[state.lang][r.confidence]}`));
  return sec;
}

render();
webgpuStatus().then((g) => { state.gpu = g; if (!state.complete) render(); });

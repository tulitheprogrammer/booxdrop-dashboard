/* BooxDrop i18n — a small language plugin registry.

   Adding a language does NOT require editing this file. Drop a new
   langs/<code>.js that calls i18n.register({...}) and add one <script> tag to
   index.html. See langs/README.md.

   Public API
     t(key, vars)      translate (falls back to English, then to the raw key)
     apply()           re-apply translations to the current DOM
     setLang(code)     switch language and persist the choice
     toggle()          cycle to the next registered language
     languages()       [{code, name, dir}] currently registered
     isRTL()           whether the active language is right-to-left
   */
(function () {
  const STORAGE_KEY = 'boox.lang';
  const registry = new Map();
  let lang = 'en';

  /* Register a language. Called by each langs/*.js file. */
  function register(def) {
    if (!def || !def.code || !def.strings) {
      console.warn('[i18n] ignored invalid language definition', def);
      return;
    }
    registry.set(def.code, {
      code: def.code,
      name: def.name || def.code,
      dir: def.dir === 'rtl' ? 'rtl' : 'ltr',
      strings: def.strings,
    });
  }

  function languages() {
    return [...registry.values()].map(({ code, name, dir }) => ({ code, name, dir }));
  }

  const active = () => registry.get(lang) || registry.get('en');

  function t(key, vars) {
    const cur = active();
    let s = cur && cur.strings[key];
    if (s === undefined) {
      const base = registry.get('en');
      s = base && base.strings[key];
    }
    if (s === undefined) return key;
    if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }

  function apply() {
    const cur = active();
    const html = document.documentElement;
    html.lang = lang;
    html.dir = cur ? cur.dir : 'ltr';
    document.body.dataset.lang = lang;

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
    });
    document.querySelectorAll('[data-i18n-ph]').forEach((el) => {
      el.placeholder = t(el.dataset.i18nPh);
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel));
    });

    // the toggle advertises the next language in the cycle
    const label = document.getElementById('langLabel');
    if (label) {
      const list = languages();
      const i = list.findIndex((l) => l.code === lang);
      const next = list.length > 1 ? list[(i + 1) % list.length] : list[0];
      label.textContent = next ? next.name : lang;
    }
  }

  function setLang(code) {
    if (!registry.has(code)) {
      console.warn('[i18n] unknown language', code);
      return;
    }
    lang = code;
    try { localStorage.setItem(STORAGE_KEY, code); } catch {}
    apply();
    window.dispatchEvent(new CustomEvent('langchange', { detail: code }));
  }

  function toggle() {
    const codes = languages().map((l) => l.code);
    if (codes.length < 2) return;
    setLang(codes[(codes.indexOf(lang) + 1) % codes.length]);
  }

  function isRTL() {
    const cur = active();
    return cur ? cur.dir === 'rtl' : false;
  }

  // expose first so langs/*.js can register as they load
  window.i18n = {
    register, languages, t, apply, setLang, toggle, isRTL,
    get lang() { return lang; },
  };
  window.t = t;

  function boot() {
    let saved = null;
    try { saved = localStorage.getItem(STORAGE_KEY); } catch {}
    if (saved && registry.has(saved)) lang = saved;
    else if (!registry.has(lang)) lang = registry.keys().next().value || 'en';
    apply();
  }
  document.addEventListener('DOMContentLoaded', boot);
})();

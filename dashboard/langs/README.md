# Adding a language

BooxDrop's UI strings live in `langs/<code>.js`. Each file is a small plugin
that registers itself — **you never need to edit `i18n.js` or `app.js`.**

## Two steps

### 1. Create the language file

Copy `langs/en.js` to `langs/<code>.js` (use a BCP-47 code: `fr`, `de`,
`pt-BR`, `zh-CN`) and translate the **values**. Leave the keys exactly as they
are.

```js
i18n.register({
  code: 'fr',
  name: 'Français',   // shown on the language button
  dir: 'ltr',         // 'ltr' or 'rtl'
  strings: {
    'nav.overview': 'Vue d’ensemble',
    'nav.files': 'Fichiers',
    // ... the rest
  },
});
```

### 2. Load it

Add one line to `index.html`, after the other languages:

```html
<script src="langs/fr.js"></script>
```

That's it. The language appears in the toggle automatically.

## Right-to-left languages

Set `dir: 'rtl'`. The layout is written with logical CSS properties, and
`styles.css` contains an `RTL` section that mirrors the sidebar, nav, rows,
chips, toasts and the folder picker. If you add a new component, prefer
`margin-inline-start`, `padding-inline-end`, `text-align: start`, etc., and it
will mirror for free.

**Keep numbers LTR.** Anything numeric — file sizes, the page counter, storage
figures — must stay left-to-right or bidi reordering turns `50 MB` into `MB 50`.
Wrap it in `dir="ltr"` with `unicode-bidi: isolate`, or use the existing
`class="figure"` / `.sz` / `.dt` helpers.

## What you do *not* need to translate

- **Document content.** The PDF/EPUB reader renders the book as authored; the
  reader's own chrome stays LTR regardless of UI language.
- **File and folder names.** These come from your device.

## Media categories

The device returns category names in English (`Recent`, `Document`, `Image`,
`Music`, `Video`, `Download`). Translate them with keys named `media.<Name>`:

```js
'media.Recent': 'Récents',
'media.Document': 'Documents',
```

If a key is missing, the original English label is shown — never a raw key.

## Missing keys

`t()` falls back to English, then to the key itself. A visible key like
`nav.overview` on screen means it is absent from **both** your file and `en.js`.
Add it to `en.js` first.

## Checking your work

Open the dashboard, click the language button, and walk all five views. Then run:

```js
// in the browser console — lists keys missing from the active language
Object.keys(window.i18n).length && (() => {
  const en = i18n.languages().find(l => l.code === 'en');
  const cur = i18n.lang;
  i18n.setLang('en');
  const keys = [...document.querySelectorAll('[data-i18n]')].map(e => e.dataset.i18n);
  i18n.setLang(cur);
  console.log('missing:', keys.filter(k => t(k) === k));
})();
```

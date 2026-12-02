/* BooxDrop i18n — English + Hebrew.
   Usage:  t('key')            plain string
           t('key', {n: 3})    with {placeholder} substitution
   The active language is stored in localStorage and applied as <html lang dir>. */
(function () {
  const DICT = {
    en: {
      /* chrome */
      'app.tagline': 'Local transfer over your network — no cloud',
      'nav.browse': 'Browse',
      'nav.overview': 'Overview',
      'nav.files': 'Files',
      'nav.library': 'Library',
      'nav.media': 'Media',
      'nav.transfer': 'Transfer',
      'conn.not': 'Not connected',
      'conn.offline': 'Offline',
      'conn.connected': 'Connected',
      'conn.connecting': 'Connecting…',
      'conn.noResponse': 'No response from device',
      'btn.connect': 'Connect',
      'btn.refresh': 'Refresh',
      'btn.clearCache': 'Clear cache',
      'btn.chooseFiles': 'Choose files',
      'btn.pick': 'Pick…',
      'lang.toggle': 'עברית',
      'lang.title': 'Switch language',

      /* overview */
      'ov.storage': 'Storage used',
      'ov.library': 'Library',
      'ov.filesAtRoot': 'Files at root',
      'ov.media': 'Media',
      'ov.recent': 'Recently updated',
      'ov.usedFree': '{pct}% used · {free} free',
      'ov.shelves': '{n} shelves',
      'ov.foldersFiles': '{folders} folders · {files} files',
      'ov.noFiles': 'No files at root',
      'ov.loadFail': 'Could not load — check the address and connect',

      /* files */
      'files.internal': 'Internal storage',
      'files.filter': 'Filter',
      'files.newFolder': 'New folder',
      'files.empty': 'This folder is empty',
      'files.noMatches': 'No matches',
      'files.readFail': 'Could not read this folder',
      'files.listFail': 'Failed to list folder',
      'files.download': 'Download',
      'files.delete': 'Delete',
      'files.newFolderPrompt': 'New folder name:',
      'files.confirmDelete': 'Delete "{name}" from the device?',

      /* library */
      'lib.all': 'All books',
      'lib.noShelf': 'No shelf',
      'lib.addBooks': 'Add books',
      'lib.addFiles': 'Choose files',
      'lib.browseFolder': 'Browse folder…',
      'lib.empty': 'No books on this shelf',
      'lib.loadFail': 'Could not load library',
      'lib.booksFail': 'Could not load books',
      'lib.folderEmpty': 'No books found in {dir}',
      'lib.scanFail': 'Could not scan folder',
      'lib.notStarted': 'Not started',

      /* media */
      'media.empty': 'Nothing here yet',
      'media.loadFail': 'Could not load media',
      'media.Recent': 'Recent',
      'media.Document': 'Documents',
      'media.Image': 'Images',
      'media.Music': 'Music',
      'media.Video': 'Videos',
      'media.Download': 'Downloads',

      /* transfer */
      'tr.title': 'Send a file to the device',
      'tr.sendTo': 'Send to',
      'tr.drop': 'Drop files here',
      'tr.orPick': 'or pick them from your computer',
      'tr.destTitle': 'Destination folder on the device',
      'tr.pickTitle': 'Pick a folder from the device',
      'tr.done': 'done',
      'tr.failed': 'failed',
      'tr.sent': 'Sent {name}',
      'tr.sendFail': 'Failed: {name}',
      'tr.willGoTo': 'Uploads will go to {dir}',

      /* picker */
      'pick.title': 'Choose a folder',
      'pick.up': 'Up one level',
      'pick.use': 'Use this folder',
      'pick.loading': 'Loading…',
      'pick.noSub': 'No sub-folders here',
      'pick.readFail': 'Could not read this folder',
      'pick.close': 'Close',

      /* toasts */
      'toast.downloading': 'Downloading {name}',
      'toast.deleted': 'Deleted {name}',
      'toast.deleteFail': 'Could not delete {name}',
      'toast.created': 'Created {name}',
      'toast.createFail': 'Could not create folder',
      'toast.cacheCleared': 'Cleared {n} cached entries',
      'toast.noPath': 'No file path available',
      'toast.uploadsTo': 'Uploads will go to {dir}',

      /* reader */
      'rdr.loading': 'Loading…',
      'rdr.fetchPdf': 'Fetching PDF…',
      'rdr.parsing': 'Parsing…',
      'rdr.fetchEpub': 'Fetching EPUB…',
      'rdr.openFail': 'Could not open this file.',
      'rdr.close': 'Close (Esc)',
      'rdr.prev': 'Previous',
      'rdr.next': 'Next',
      'rdr.fit': 'Fit page (F)',
      'rdr.smaller': 'Smaller',
      'rdr.larger': 'Larger',
      'rdr.theme': 'Theme',
      'rdr.cover': 'Cover',
      'rdr.sectionBreak': 'Section break',
      'rdr.unsupported': '<b>{fmt}</b> isn’t supported in the reader yet.<br><br><small>{hint}</small>',
      'rdr.hintKindle': 'Kindle files use a proprietary container. Convert to EPUB with Calibre.',
      'rdr.hintDjvu': 'DjVu needs its own codec. Convert to PDF with DjVuLibre.',
      'rdr.hintOther': 'Try converting this to EPUB or PDF.',
      'rdr.errNoOpf': 'This file has no OPF package document — it may not be an EPUB.',
      'rdr.errOpfMissing': 'OPF listed but missing from the archive ({path}).',
      'rdr.errManifest': 'Could not read the EPUB manifest — the package document is malformed.',
      'rdr.errNoChapters': 'No readable chapters found ({n} manifest items; types: {kinds}).',
    },

    he: {
      'app.tagline': 'העברה מקומית ברשת שלך — בלי ענן',
      'nav.browse': 'עיון',
      'nav.overview': 'סקירה',
      'nav.files': 'קבצים',
      'nav.library': 'ספרייה',
      'nav.media': 'מדיה',
      'nav.transfer': 'העברה',
      'conn.not': 'לא מחובר',
      'conn.offline': 'לא מקוון',
      'conn.connected': 'מחובר',
      'conn.connecting': 'מתחבר…',
      'conn.noResponse': 'אין תגובה מהמכשיר',
      'btn.connect': 'התחבר',
      'btn.refresh': 'רענון',
      'btn.clearCache': 'נקה מטמון',
      'btn.chooseFiles': 'בחר קבצים',
      'btn.pick': 'בחר…',
      'lang.toggle': 'English',
      'lang.title': 'החלף שפה',

      'ov.storage': 'אחסון בשימוש',
      'ov.library': 'ספרייה',
      'ov.filesAtRoot': 'קבצים בשורש',
      'ov.media': 'מדיה',
      'ov.recent': 'עודכנו לאחרונה',
      'ov.usedFree': '{pct}% בשימוש · {free} פנוי',
      'ov.shelves': '{n} מדפים',
      'ov.foldersFiles': '{folders} תיקיות · {files} קבצים',
      'ov.noFiles': 'אין קבצים בשורש',
      'ov.loadFail': 'הטעינה נכשלה — בדוק את הכתובת והתחבר',

      'files.internal': 'אחסון פנימי',
      'files.filter': 'סינון',
      'files.newFolder': 'תיקייה חדשה',
      'files.empty': 'התיקייה ריקה',
      'files.noMatches': 'אין התאמות',
      'files.readFail': 'לא ניתן לקרוא את התיקייה',
      'files.listFail': 'טעינת התיקייה נכשלה',
      'files.download': 'הורדה',
      'files.delete': 'מחיקה',
      'files.newFolderPrompt': 'שם התיקייה החדשה:',
      'files.confirmDelete': 'למחוק את "{name}" מהמכשיר?',

      'lib.all': 'כל הספרים',
      'lib.noShelf': 'ללא מדף',
      'lib.addBooks': 'הוספת ספרים',
      'lib.addFiles': 'בחר קבצים',
      'lib.browseFolder': 'עיין בתיקייה…',
      'lib.empty': 'אין ספרים במדף הזה',
      'lib.loadFail': 'טעינת הספרייה נכשלה',
      'lib.booksFail': 'טעינת הספרים נכשלה',
      'lib.folderEmpty': 'לא נמצאו ספרים ב־{dir}',
      'lib.scanFail': 'סריקת התיקייה נכשלה',
      'lib.notStarted': 'לא התחיל',

      'media.empty': 'אין כאן עדיין כלום',
      'media.loadFail': 'טעינת המדיה נכשלה',
      'media.Recent': 'אחרונים',
      'media.Document': 'מסמכים',
      'media.Image': 'תמונות',
      'media.Music': 'מוזיקה',
      'media.Video': 'וידאו',
      'media.Download': 'הורדות',

      'tr.title': 'שלח קובץ למכשיר',
      'tr.sendTo': 'שלח אל',
      'tr.drop': 'גרור קבצים לכאן',
      'tr.orPick': 'או בחר אותם מהמחשב',
      'tr.destTitle': 'תיקיית היעד במכשיר',
      'tr.pickTitle': 'בחר תיקייה מהמכשיר',
      'tr.done': 'הושלם',
      'tr.failed': 'נכשל',
      'tr.sent': 'נשלח {name}',
      'tr.sendFail': 'נכשל: {name}',
      'tr.willGoTo': 'ההעלאות יישלחו אל {dir}',

      'pick.title': 'בחר תיקייה',
      'pick.up': 'רמה אחת למעלה',
      'pick.use': 'השתמש בתיקייה הזו',
      'pick.loading': 'טוען…',
      'pick.noSub': 'אין תיקיות משנה כאן',
      'pick.readFail': 'לא ניתן לקרוא את התיקייה',
      'pick.close': 'סגור',

      'toast.downloading': 'מוריד {name}',
      'toast.deleted': 'נמחק {name}',
      'toast.deleteFail': 'לא ניתן למחוק את {name}',
      'toast.created': 'נוצר {name}',
      'toast.createFail': 'יצירת התיקייה נכשלה',
      'toast.cacheCleared': 'נמחקו {n} רשומות מהמטמון',
      'toast.noPath': 'אין נתיב קובץ זמין',
      'toast.uploadsTo': 'ההעלאות יישלחו אל {dir}',

      'rdr.loading': 'טוען…',
      'rdr.fetchPdf': 'מוריד PDF…',
      'rdr.parsing': 'מנתח…',
      'rdr.fetchEpub': 'מוריד EPUB…',
      'rdr.openFail': 'לא ניתן לפתוח את הקובץ.',
      'rdr.close': 'סגור (Esc)',
      'rdr.prev': 'הקודם',
      'rdr.next': 'הבא',
      'rdr.fit': 'התאם לעמוד (F)',
      'rdr.smaller': 'הקטן',
      'rdr.larger': 'הגדל',
      'rdr.theme': 'ערכת נושא',
      'rdr.cover': 'כריכה',
      'rdr.sectionBreak': 'מעבר פרק',
      'rdr.unsupported': '<b>{fmt}</b> עדיין אינו נתמך בקורא.<br><br><small>{hint}</small>',
      'rdr.hintKindle': 'קבצי Kindle עטופים בפורמט קנייני. המר ל־EPUB בעזרת Calibre.',
      'rdr.hintDjvu': 'DjVu דורש מקודד משלו. המר ל־PDF בעזרת DjVuLibre.',
      'rdr.hintOther': 'נסה להמיר את הקובץ ל־EPUB או PDF.',
      'rdr.errNoOpf': 'לקובץ אין מסמך OPF — ייתכן שאינו EPUB.',
      'rdr.errOpfMissing': 'OPF מופיע אך חסר בארכיון ({path}).',
      'rdr.errManifest': 'לא ניתן לקרוא את מניפסט ה־EPUB — מסמך החבילה פגום.',
      'rdr.errNoChapters': 'לא נמצאו פרקים קריאים ({n} פריטים במניפסט; סוגים: {kinds}).',
    },
  };

  const KEY = 'boox.lang';
  let lang = 'en';
  try { lang = localStorage.getItem(KEY) || 'en'; } catch {}

  const RTL = new Set(['he', 'ar', 'fa', 'ur']);

  function t(key, vars) {
    const table = DICT[lang] || DICT.en;
    let s = table[key];
    if (s === undefined) s = DICT.en[key];
    if (s === undefined) return key;
    if (vars) {
      for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
    }
    return s;
  }

  function apply() {
    const html = document.documentElement;
    html.lang = lang;
    html.dir = RTL.has(lang) ? 'rtl' : 'ltr';
    document.body.dataset.lang = lang;
    // swap text on elements that declare a key
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
    });
    document.querySelectorAll('[data-i18n-ph]').forEach((el) => {
      el.placeholder = t(el.dataset.i18nPh);
    });
  }

  function setLang(next) {
    lang = next;
    try { localStorage.setItem(KEY, next); } catch {}
    apply();
    window.dispatchEvent(new CustomEvent('langchange', { detail: next }));
  }

  document.addEventListener('DOMContentLoaded', apply);

  window.i18n = {
    t,
    apply,
    setLang,
    get lang() { return lang; },
    toggle() { setLang(lang === 'he' ? 'en' : 'he'); },
    isRTL() { return RTL.has(lang); },
  };
  // convenience global
  window.t = t;
})();

/* English — the base language (all other languages fall back to these keys).

   HOW TO ADD A LANGUAGE
   1. Copy this file to langs/<code>.js (e.g. langs/fr.js).
   2. Translate the values (keep the keys exactly as they are).
   3. Set code/name/dir. Use dir: 'rtl' for right-to-left languages.
   4. Add <script src="langs/<code>.js"></script> in index.html.
   See langs/README.md for the full guide. */
i18n.register({
  code: 'en',
  name: 'English',
  dir: 'ltr',
  strings: {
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
      'side.addFiles': 'Add files',
      'side.dropHere': 'Drop files to add',
      'side.addedTo': 'Added {n} file(s) to {dir}',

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
});

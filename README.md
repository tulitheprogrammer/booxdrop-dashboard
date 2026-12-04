# BooxDrop Dashboard

A standalone desktop web dashboard for Onyx Boox e-readers. It talks directly to
the device's own local HTTP API — no cloud, no account, no app to install on the
tablet. Manage files, browse your library, read books, and transfer documents
over your local network.

![Overview](docs/screenshots/overview.png)

> **Tested on exactly one device: Onyx Boox Tab X, Android 11, EasyTransfer
> v1.33.**
>
> The API this talks to is **undocumented** and was reverse-engineered from that
> firmware. Other Boox models and firmware versions may expose different
> endpoints, argument shapes, or port numbers, and **none have been verified**.
> If you try it on another model and it breaks, that is expected — please open
> an issue with your model and firmware details.

---

## Features

- **Overview** — storage used/free, library size, root file counts, media totals, recently updated files
- **Files** — breadcrumb navigation, live filtering, size/date columns, download, delete, create folder
- **Library** — the full shelf tree (nested shelves included) with book counts, breadcrumb navigation, create and delete shelves, real cover thumbnails, reading progress, format badges
- **Media** — category chips (Recent / Documents / Images / Music / Video / Downloads) with thumbnails
- **Transfer** — drag-and-drop or file picker, per-file progress, uploads to the current folder
- **Reader** — read PDF and EPUB in-app, with RTL/LTR awareness
- **Reading fonts** — install OFL-licensed e-ink typefaces from [nicoverbruggen/ebook-fonts](https://github.com/nicoverbruggen/ebook-fonts) straight into `/sdcard/Fonts`, the user-font folder both readers scan
- **Shelves** — create, rename, nest and delete; drag a book onto a shelf to move it, hold ⌘ to copy it

### Screenshots

| Library | Files |
| --- | --- |
| ![Library](docs/screenshots/library.png) | ![Files](docs/screenshots/files.png) |

| PDF reader | EPUB reader |
| --- | --- |
| ![PDF reader](docs/screenshots/reader-pdf.png) | ![EPUB reader](docs/screenshots/reader-epub.png) |

---

## Quick start

### macOS app (recommended)

A native Swift wrapper with an embedded WebKit view. No browser, no Python, no
build step at runtime.

```bash
./build-app.sh      # compiles and installs to /Applications
open -a BooxDrop
```

Requires Xcode command-line tools (`swiftc`). The bundle is ad-hoc signed, which
is fine for local use.

### Any platform (plain web)

Serve the `dashboard/` folder and open it in a browser:

```bash
cd dashboard
python3 -m http.server 8899
```

Then open <http://127.0.0.1:8899/> and enter the address of your device
(shown in the **BOOX Drop** app on the tablet), e.g. `192.0.2.10:8085`.

The device must be on the same network with BooxDrop running. Use `http://`,
**not** `https://` — the device server is plain HTTP only.

---

## Keeping the device server reachable

If the dashboard suddenly can't connect while the tablet looks fine, the device
has almost certainly gone to standby. Sleep dozes the app and the embedded Ktor
server **unbinds its port**, so `:8085` refuses connections even though
`com.onyx.easytransfer` is still running. This is a power-state problem, not a
networking one — a static IP or a firewall change will not help.

Confirm it from a shell:

```bash
adb shell "cat /proc/net/tcp /proc/net/tcp6 | awk 'NR>1 && \$4==\"0A\"' | wc -l"
# when healthy: 1 (the BooxDrop server on 8085)
# when asleep:  0 — nothing is listening anywhere on the device
```

### Prevent it

Keep the tablet awake while it is charging, which is how a dedicated
dashboard device is normally run:

```bash
adb shell svc power stayon true
# sets stay_on_while_plugged_in = 7 (AC | USB | wireless)
adb shell settings get global stay_on_while_plugged_in
```

`adb shell svc power stayon usb` narrows it to USB only. Verify the setting
actually holds by shortening the timeout and watching the screen stay on:

```bash
adb shell settings put system screen_off_timeout 60000   # 1 min, for the test
# wait 90 s, then:
adb shell dumpsys power | grep mWakefulness=             # expect: Awake
adb shell settings put system screen_off_timeout 600000  # restore 10 min
```

### Recover it

Wake the device, then reopen BooxDrop so the server re-binds:

```bash
adb shell input keyevent KEYCODE_WAKEUP
adb shell monkey -p com.onyx.easytransfer -c android.intent.category.LAUNCHER 1
```

Or just tap **BooxDrop** on the tablet. Either way the server comes back on the
same address.

### Limits worth knowing

- An **explicit** power-button press still dozes the device and drops the
  server. No setting overrides deliberate sleep — `stay_on_while_plugged_in`
  only covers the idle timeout.
- Stay-awake only holds **while plugged in**. On battery the tablet sleeps again.
- The recovery commands depend on ADB reaching the device. Over **USB** that
  works even while it sleeps; over **ADB-over-Wi-Fi** it does not, which is
  exactly when you would need it. Keep the cable if you want the recovery path
  to stay reliable.

---

## Languages

The UI ships in **English** and **Hebrew**. The globe button in the header
switches instantly — no reload — and the choice is remembered in `localStorage`.

Hebrew switches the whole document to `dir="rtl"`, mirroring the sidebar, nav,
row layout, chips and toasts. Two things deliberately stay LTR because they are
technical, not prose:

- **Numbers** — file sizes (`50 MB`), the page counter (`3 / 164`) and storage
  figures are isolated with `dir="ltr"` + `unicode-bidi: isolate`, otherwise
  bidi reordering renders them as `MB 50`.
- **The reader chrome** — only the document body follows the book's direction,
  so the close button and page counter never jump sides.

Device-supplied names (media categories, folder names, file names) are mapped
through the dictionary where a translation exists; anything unknown falls back
to the original string rather than showing a raw key.

### Adding a language

Languages are **plugins**. Drop a file in `dashboard/langs/` that registers
itself and add one `<script>` tag — no changes to `i18n.js` or `app.js`:

```js
// dashboard/langs/fr.js
i18n.register({
  code: 'fr', name: 'Français', dir: 'ltr',
  strings: { 'nav.overview': 'Vue d’ensemble', /* ... */ },
});
```

```html
<script src="langs/fr.js"></script>
```

`dir: 'rtl'` is all that's needed for a right-to-left language — the layout
mirrors via `styles.css`. See **[langs/README.md](dashboard/langs/README.md)**
for the full guide, including the numbering rules and how to verify nothing is
missing.

`t()` falls back to English, then to the raw key, so a partially translated
language still works.

## Reading direction (RTL/LTR)

Navigation adapts per document, because in Hebrew/Arabic books the "next" page is
to the **left** of the current one.

Direction is detected in this order:

| Source | Applies to |
| --- | --- |
| EPUB 3 `spine page-progression-direction` | EPUB (authoritative) |
| package `<dc:language>` → chapter `lang` | EPUB |
| Unicode script-ratio test on real text | EPUB + PDF |
| First 3 pages text-sampled | PDF (PDFs have no direction metadata) |

In **RTL** books:

- The **left** edge button advances; the right edge goes back
- `←` goes forward and `→` goes back
- `Space`, `PageUp`/`PageDown`, `Home`/`End` are **not** mirrored — they are not
  spatial, so flipping them would feel wrong

The reader **chrome stays LTR in every document**. Only the document body follows
the book's direction. This is deliberate: setting `dir="rtl"` on the whole
overlay mirrors the close button, the title, and the toolbar, and makes the
`1 / 164` counter reorder into `/ 164`. PDF pages render to a canvas and are
pixel-identical either way.

### Keyboard

| Key | PDF | EPUB |
| --- | --- | --- |
| `→` / `←` | next / previous page¹ | next / previous chapter¹ |
| `Space` `PageDown` `↓` | next page | next chapter |
| `PageUp` `↑` | previous page | previous chapter |
| `Home` / `End` | first / last page | first / last chapter |
| `+` / `−` | zoom in / out | font size up / down |
| `F` | fit whole page | — |
| `W` | fit width | — |
| `T` | — | cycle theme |
| `Esc` | close | close |

¹ Reversed in RTL documents.

PDF opens **fit-to-page** and re-fits when the window resizes. The *Fit* button
restores that after you zoom.

---

## Supported formats

| Format | Reader | Notes |
| --- | --- | --- |
| `.pdf` | ✅ pdf.js | page nav, zoom, fit, HiDPI |
| `.epub` | ✅ custom JSZip pipeline | spine order, inlined CSS, images as data URLs, themes |
| `.azw3` `.mobi` | ❌ | proprietary Kindle container — convert to EPUB |
| `.djvu` | ❌ | needs its own codec — convert to PDF |
| `.fb2` `.cbz` `.cbr` | ❌ | not implemented |

Unsupported formats show an explanation and are still downloadable.

**Converting with Calibre:**

```bash
ebook-convert input.azw3 output.epub --output-profile tablet
```

> **Note:** the device serves files with `Accept-Ranges: none`, so there is no
> HTTP range support. Every reader downloads the **entire file** before
> rendering. Fine for books; a 500 MB scanned PDF will be slow.

---

## Where files go, and why books go missing

The device's library index **only covers two folders**:

```
/storage/emulated/0/Books     ← 162 indexed books (measured)
/storage/emulated/0/Push      ← 136 indexed books
```

Anything saved elsewhere — most often `/storage/emulated/0` itself, where a
transfer naturally lands — is **on the device but invisible to the Library**,
because NeoReader never indexed it. There is no public rescan endpoint.

Two features deal with this:

**1. Uploads default to `Books/`**, not the root. The destination in the Transfer
view is an **editable field** with a **Pick…** button that opens a real folder
browser, so you can send files anywhere without them being stranded.

**2. The drop beacon is the only uploader in the Library.** It shows for every
Library view and names its target rather than showing a system path:

| Library view | Beacon reads | Result |
| --- | --- | --- |
| A specific shelf | shelf name | uploaded **and** filed into that shelf |
| All books | "All books" | uploaded only |
| No shelf | "No shelf" | uploaded, then un-shelved |
| A focused folder | folder name | uploaded into that folder |

**Uploading straight into a shelf** is supported by the device even though a
shelf is a virtual grouping with no filesystem path. `POST /api/library/upload`
accepts the same multipart `dir` field as `/api/storage/upload` **plus** a
`parent` field holding the shelf's `idString`; the device stores the bytes and
records the shelf association in one request. That is exactly what the device's
own web dashboard does behind its "Send to BOOX" button. Verified: focusing
`פילוסופיה` and uploading bumped its `bookCount` from 7 to 8, with the file
written to `Books/`.

Files already on the device can be filed without being moved, using
`POST /api/library/move`:

```json
{
  "library": { "idString": "<shelf idString, or null for no shelf>" },
  "force": true,
  "map": { "selectedMap": { "null": { "count": 0,
            "selectedAllMode": false, "selectedList": ["/storage/emulated/0/Download/x.epub"] } } }
}
```

This works even for paths outside the indexed `Books/` and `Push/` folders — the
association is recorded regardless of where the bytes live.

Drag a book card onto the beacon to relocate it. For a **shelf** beacon that
means filing the book into the shelf (bytes stay put); for a folder beacon it is
a real move via `POST /api/storage/file/move`:

```json
{
  "force": false,
  "parent": "/storage/emulated/0/Download",
  "map": { "selectedMap": { "null": { "count": 0, "selectedAllMode": false,
            "selectedList": ["/storage/emulated/0/Books/x.epub"] } } }
}
```

This renames server-side instead of streaming bytes through the browser. If a
device rejects it, the dashboard falls back to download → upload → verify byte
length → delete. Dropping a file onto the folder it already lives in is a no-op
that cannot destroy data.

**3. Library → "No shelf"** collects books that belong to no shelf at all. The
device's aggregate query (`libraryUniqueId: null`) returns exactly that set — it
is the un-shelved remainder, not "all books" paginated, which is why it caps at
~19 regardless of `limit`.

**4. Library → "Browse folder…"** scans any folder (recursively, 3 levels) for
book files and shows them in the same grid, with format badges and working
reader support. This is how you reach books the library index doesn't know
about.

Covers for these un-indexed books are generated client-side: EPUBs have their
`cover-image` / `<meta name="cover">` extracted from the package, and PDFs get
their first page rendered and cached. (The device's own
`/api/storage/thumbnail` endpoint is unreliable for arbitrary paths — it often
returns the whole file or a 500.)

## Caching

The device API is slow: `/api/library/tree` takes **~1.6 s**, and the library
view needs 36 per-shelf calls on top — about **6.5 s** cold.

Responses are cached in memory + `localStorage` (`boox.cache.v1:` prefix), keyed
by full URL so a different device never mixes data. It is
**stale-while-revalidate**: serve cached data instantly and paint, then refetch in
the background.

Measured on a 298-book library: **cold 6.3 s → warm 141 ms (~45×)**, shelf
switching ~5 ms.

The cache is invalidated automatically on upload, delete, and folder creation,
and there is a **Clear cache** button in the sidebar. If `localStorage` hits its
quota, the oldest 40% of entries are evicted and the write retried once —
caching is an optimisation, so a failure degrades to a normal fetch.

---

## API notes

Reverse-engineered from `EasyTransfer.apk` v1.33. **Undocumented — expect
breakage across firmware versions.**

| Endpoint | Method | Notes |
| --- | --- | --- |
| `/api/ping` | GET | returns the literal text `ok` |
| `/api/device` | GET | `nickname`, `model`, `storageTotal`, `storageUsed` |
| `/api/storage?args={"dir":"<path>"}` | GET | **`dir`** is the key; a plain string is ignored |
| `/api/storage/file?args=<path>` | GET | downloads a file |
| `/api/storage/thumbnail?args=<path>` | GET | thumbnails **and book covers** |
| `/api/storage/upload` | POST | multipart; destination is a **form field** |
| `/api/storage/directory` | POST | JSON `{parent, name}` — note `parent`, not `dir` |
| `/api/storage/delete?args=<path>` | DELETE | `args` must be a **plain path**, not JSON |
| `/api/media` | GET | categories with counts |
| `/api/media/list?args={"mediaType":...}` | GET | `page`/`size` work |
| `/api/library/tree` | GET | shelves, each with `library.idString` and `bookCount` |
| `/api/library?args={...}` | GET | see the pagination trap below |
| `/api/library` | POST | `{name, parent}` creates a shelf; `parent` nests it |
| `/api/library/rename` | POST | `{idString, file, name}` renames one shelf |
| `/api/library/delete` | POST | **body must be the Library object**, see below |
| `/api/library/upload` | POST | multipart `dir` + **`parent`** = shelf `idString` |
| `/api/library/move` | POST | JSON; files existing paths into a shelf |
| `/api/storage/file/move` | POST | JSON; real server-side move between folders |
| `/api/storage/check/duplicate` | POST | duplicate check before an upload |
| `/api/note/*` | GET/POST | notes app tree, create, move, backup, restore |
| `/api/storage/directory/tree` | GET | full folder tree in one call |

### Shelves

The shelf tree is up to five levels deep, and **a shelf's `bookCount` does not
include its children's books** — `GET /api/library?args={"libraryUniqueId":<uid>}`
returns only that shelf's own books plus its direct sub-shelves in
`visibleLibraryList`. Two consequences:

* Walking only `tree.children` silently hides most of a large library. In the
  library this README was written against, the top level held 298 books across
  38 shelves while the whole tree held **1448 unique books across 114 shelves**.
* "All books" has to be the union over every node, deduplicated by
  `metadata._id`, or nested shelves are unreachable.

Creating a shelf is `POST /api/library` with `{name}`, plus `parent: <parent
idString>` to nest it. Omit `parent` entirely for a top-level shelf — the device
has no root shelf, and `parent: null` is not the same thing.

**Deleting is the trap.** `POST /api/library/delete` deserialises the request
body straight into a `Library` object, so it needs the shelf's own record:

```jsonc
// works
{ "_id": "...", "id": "...", "idString": "...", "name": "...", "parentUniqueId": "...", ... }
```

Anything less — `{idString}`, `{uniqueId}`, `{args:"<uid>"}`, arrays, tree nodes
wrapped in `{library:{...}}` — returns `successful: true` and does **nothing**,
or worse, appends `-1` to the shelf's name. Sending a thin payload repeatedly
grows the suffix (`היגיון` → `היגיון-1` → `היגיון-1-1-1`), which is how this was
diagnosed. To recover, `POST /api/library/rename` with the full
`{idString, file, name}` works, as long as the target name is not already taken
(the device rejects duplicates with `exist same name bookshelf`).

Books inside a deleted shelf are not deleted; they become unshelved.

### Gotchas that cost real debugging time

**1. Directory listings are server-cached.** After a delete or upload, a plain
re-list still shows old contents. Pass `"refresh":true` in `args`.

**2. Upload destination is a form field, not a query param.** This looks right
and silently does the wrong thing:

```js
// WRONG — file lands in /storage/emulated/0/Books/ regardless of `dir`
POST /api/storage/upload?args={"dir":"/storage/emulated/0/Download"}
```

```js
// CORRECT
const fd = new FormData();
fd.append('dir', '/storage/emulated/0/Download');
fd.append('file', file, file.name);
POST /api/storage/upload
```

The server defaults to `Books/` when `dir` is missing, so a wrong upload *looks*
successful — always check the returned `message` path.

**3. Delete needs `args` as a plain path.** Sending JSON returns `successful:true`
and deletes nothing:

```bash
# WRONG — reports success, deletes nothing
DELETE /api/storage/delete?args={"path":"/storage/emulated/0/Download/x.txt"}
# CORRECT
DELETE /api/storage/delete?args=/storage/emulated/0/Download/x.txt
```

**4. Create folder uses `parent`, not `dir`:**

```js
POST /api/storage/directory   {"parent":"/storage/emulated/0/Download","name":"New"}
```

**5. The biggest one — `/api/library` `limit` is a SHARED budget.** The same
`limit` covers both the shelves and the books, and with `libraryUniqueId:null`
the book list is greedily reverse-sorted:

- `limit:24` → 0 books, 5–24 shelves
- `limit:50` → 11 books
- `limit:200` → 19 books, and never more

A 298-book library can only ever surface ~19 via the aggregate query.
**Pagination does not work.** The fix used here: fetch every shelf individually
with `libraryUniqueId = <shelf.library.idString>` and `limit:300`, then merge and
dedupe.

**6. Shelf filtering is `libraryUniqueId`.** `libraryId`, `shelfId`, `id`,
`parentId` and `libraryIds` are all silently ignored.

**7. Book covers come from the device thumbnail cache.** Use `item.coverPath`
with `/api/storage/thumbnail?args=<coverPath>`. Fall back to a generated title
card when empty.

**8. The WebSocket (`ws://<host>:8085/`) accepts connections but does not answer
ad-hoc frames** on this firmware, so HTTP is the reliable path.

**9. Favorites cannot be written over HTTP.** Starring a book on the device sets
`metadata.favorite`, which the tree and book-list responses both expose — so the
dashboard can *read* it. Nothing in the server can *set* it. The complete route
table recovered from the EasyTransfer dex (`route/library/LibraryRouteKt`,
cross-checked against `classes5.dex`) is the authority here:

```
library/delete      library/rename      library/shelf/move      library/upload
media/list          storage/{check,delete,directory,directory/copy,directory/delete,
                    directory/move,directory/tree,download,file/copy,file/move,
                    rename,sdcard,thumbnail,upload}
note/{backup,backup/download,create,delete,download,folder/move,folder/tree,move,rename}
clipboard/{read,write}   devices/getSN   server/connection   ws/room/create
```

There is no favourite, metadata or rating route at all. The action list on the
device side is equally closed: `CreateLibrary, DeleteLibrary, RenameLibrary,
MoveLibrary, QueryLibrary, LoadLibraryTree, AddBooksToLibrary,
CreateMetadata, CheckLibraryNameDuplication`. `CreateMetadataAction` does call
`insertOrUpdateMetadata`, but it is exposed only as an internal step of
`UploadBookFileAction` — there is no HTTP verb bound to it.

Things that were tried and do **not** work, so nobody repeats them:

- `POST /api/library/favorite|setFavorite|update|metadata`, `/api/book*`,
  `/api/metadata*` → 404.
- Smuggling `metadata` / `metadataList` / `favorite` fields into the body of
  `POST /api/library/move` → accepted with `successful:true`, value unchanged.
  Verified against the device: `favorite` stayed `0`.
- The `content://com.onyx.android.sdk.OnyxCmsProvider/library_metadata` provider
  → `Could not find provider`; it is not exported.
- `adb` writes to the metadata DB → no root, and EasyTransfer is not debuggable.

Writing `metadata.favorite` would need a rooted relay or a newer EasyTransfer
that exposes the update. Until then the star is read-only by design, and the UI
says so instead of pretending. **Ratings (`metadata.rating`, also 0–5 on the
device) are in exactly the same position.**

---

## Reading fonts

The Tab X keeps user fonts in `/sdcard/Fonts` — the 22 files already there on
a stock device (Bookerly, FrankRuhlLibre, Dana Yad) are exactly that set. Both
readers pick them up from there:

- **NeoReader** resolves user fonts through
  `com.onyx.android.sdk.readerview.request.GetFontsFoldRequest` plus
  `FontsUtils.getFontsList` / `fixFontsPath` (kreader2-release), i.e. it scans a
  user folder rather than only `/system/fonts`. The 22 stock files above are
  what that folder already contains.
- **KOReader** scans `koreader/fonts/`, which exists but is empty on this
  device. This dashboard writes only to `/sdcard/Fonts`; copy files into
  `koreader/fonts/` yourself if you want them in KOReader too.

Installing is therefore four plain uploads to `/sdcard/Fonts` — no root and no
system-partition writes, which keeps OTA updates intact. A face is treated as
installed only when all four styles (Regular/Italic/Bold/BoldItalic) are
present, because NeoReader will silently synthesise a missing weight.

**Caveat that shapes the UI:** none of the faces in `ebook-fonts`' core
collection covers Hebrew — they are 0/27 on the Hebrew letters. Only
**NV Libertinus** does (27/27 letters, 21/24 niqqud). Faces carrying Hebrew are
badged, so a Hebrew book never silently falls back to a Latin-only face.

---

## Project layout

```
dashboard/
  index.html          markup and views
  app.js              API client, cache, view logic
  reader.js           PDF + EPUB readers
  styles.css          theme and layout
  vendor/             pdf.js + JSZip (vendored, works offline)
  i18n.js             language plugin registry
  langs/              one file per language (en.js, he.js, ...) + guide
native/
  main.swift          macOS WebKit shell + embedded loopback server
build-app.sh          builds and installs BooxDrop.app
docs/screenshots/     README images
```

## Credits

- [pdf.js](https://mozilla.github.io/pdf.js/) — PDF rendering (Apache-2.0)
- [JSZip](https://stuk.github.io/jszip/) — EPUB container parsing (MIT)

Both are vendored in `dashboard/vendor/` so the app works with no network access.

## License

[MIT](LICENSE)

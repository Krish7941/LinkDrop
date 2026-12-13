# LinkDrop

LinkDrop is a compact Chrome side panel for saving and organizing links. It can
also scan a page on request and fill empty URL fields when a saved link is a
strong match.

## Getting started

```sh
npm install
npm run dev
```

## Available scripts

- `npm run dev` starts the development server.
- `npm run build` creates a production build in `dist`.
- `npm run extension:dev` builds the unpacked extension in `dist-extension-dev` and watches for changes.
- `npm run extension:build` creates a production unpacked extension in `dist-extension`.
- `npm run preview` serves the production build locally.
- `npm run lint` checks the source with Oxlint.

The app prefers `chrome.storage.local` and falls back to browser local storage
when the Chrome storage API is unavailable. The side panel supports search,
All and Favorites views, date and tag filters, system/light/dark themes, JSON
import/export, manual link editing, and undo for recent deletion. Right-click a
page or link to save it, or use **Alt+Shift+S** to save the current page. Link
favicons are loaded using Chrome's favicon API.

## Scanning and autofill

Scanning starts only after the user chooses **Scan & fill fields**. LinkDrop
requests access to the active HTTP or HTTPS site when needed, injects its
content script on demand, and displays only strong matches. It fills only empty
fields; ambiguous, weak, unmatched, and already-filled fields stay untouched.
Field candidates are ranked locally using field wording, saved titles,
hostnames, tags, and curated synonyms. Portfolio fields also recognize a
portfolio-style hostname paired with a professional role in the saved-link
title. Matching does not send page text or form contents to a server.

The scanner excludes password, payment, authentication-code, hidden, disabled,
and unrelated inputs. It uses native input/textarea value setters and bubbling
`input` and `change` events, verifies each resulting value, and reports
per-field success or failure. It never submits forms. Undo restores values
only when the field still contains the value LinkDrop set and remains safe;
fields changed afterward are left untouched. Scanning and filling do not
traverse cross-origin iframes or shadow DOM. As with any autofill, the page can
observe the value written into its field; LinkDrop does not expose saved-link
titles, tags, or other metadata to page scripts.

## Extension permissions

- `storage`: store saved links and the theme preference locally.
- `tabs`: read the active tab's URL/title on user action and detect tab changes
  for the current-page bar.
- `sidePanel`: open LinkDrop in Chrome's side panel.
- `scripting`: inject the scanner into a page only after the user requests it.
- `contextMenus`: provide save actions for pages and links.
- `favicon`: display page icons in the saved-link list.
- Optional `http://*/*` and `https://*/*` host permissions: allow a
  user-approved scan on a particular site. LinkDrop requests only that active
  site's origin at scan time, rather than requesting permanent access to every
  site.

## Load the Chrome extension

Run `npm run extension:build`, open `chrome://extensions`, enable
**Developer mode**, select **Load unpacked**, and choose the `dist-extension`
folder. Click the LinkDrop toolbar button to open its side panel. For
development, run `npm run extension:dev` and load `dist-extension-dev` instead.

To try the scanner, start `npm run dev`, open
`http://localhost:5173/scanner-test-form.html`, and scan the page from LinkDrop.
Chrome may ask LinkDrop for access to localhost. The sample form includes
URL-related fields plus password, payment, hidden, disabled, and unrelated
fields to verify the scanner filters.

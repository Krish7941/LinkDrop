# LinkDrop

A React app built with Vite.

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

The app prefers `chrome.storage.local` and falls back to browser local storage when the Chrome storage API is unavailable.
Save Current Page reads the active tab after the user clicks the action and requires the `tabs` permission to access its URL and title.
Scan fields requests access to the active http or https site when needed, then injects its content script on demand and previews visible, enabled fields that appear URL-related. It excludes password, payment, authentication-code, hidden, and unrelated inputs, then ranks saved-link candidates by field keywords, titles, hostnames, tags, and curated synonyms. Portfolio fields also recognize a portfolio-style hostname paired with a professional role in the saved-link title. The sidebar displays only high-confidence matches, with the selected link and a manual override; ambiguous, weak, and unmatched fields are hidden and left untouched. Scanning snapshots candidate field values only in the isolated content script so filling can detect edits made after preview; values are not returned to the extension UI or sent to a server.

Scanning automatically fills only empty fields with a strong saved-link match; ambiguous, weak, unmatched, and already-filled fields remain untouched for review. Users can manually choose and fill other matches after reviewing them. LinkDrop updates selected fields using native input/textarea value setters and bubbling `input` and `change` events, verifies each resulting value, and reports success or failure per field. It never submits forms or fills password, payment, authentication-code, or otherwise sensitive fields. As with any autofill, the page can observe the value written into its field; LinkDrop does not expose saved-link titles, tags, or other metadata to page scripts. Undo restores values only when the field still contains the value LinkDrop set and remains safe; fields changed afterward are left untouched. Scanning and filling do not traverse cross-origin iframes or shadow DOM.

To load the extension in Chrome, run `npm run extension:build`, open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose the `dist-extension` folder. Click the LinkDrop toolbar button to open its side panel. For development, run `npm run extension:dev` and load `dist-extension-dev` instead.

To try the scanner, start `npm run dev`, open `http://localhost:5173/scanner-test-form.html`, and scan the page from LinkDrop. Chrome may ask LinkDrop for access to localhost. The sample form includes URL-related fields plus password, payment, hidden, disabled, and unrelated fields to verify the scanner filters.

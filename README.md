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
Scan fields requests access to the active http or https site when needed, then injects its content script on demand and previews visible, enabled fields that appear URL-related. It excludes password, payment, hidden, and unrelated inputs, then ranks saved-link candidates by field keywords, titles, hostnames, tags, and synonyms. The preview shows confidence bands, allows manual link overrides, and lets users include or exclude each field; ambiguous and unmatched fields require review. It does not read field values.

To load the extension in Chrome, run `npm run extension:build`, open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose the `dist-extension` folder. Click the LinkDrop toolbar button to open its side panel. For development, run `npm run extension:dev` and load `dist-extension-dev` instead.

To try the scanner, start `npm run dev`, open `http://localhost:5173/scanner-test-form.html`, and scan the page from LinkDrop. Chrome may ask LinkDrop for access to localhost. The sample form includes URL-related fields plus password, payment, hidden, disabled, and unrelated fields to verify the scanner filters.

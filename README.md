# Rulebook Offline

An independent, unofficial, local-first reference for the USPSA Competition Rules PDF. No rulebook or extracted rule text is included in the repository.

## Use
Download the current competition rulebook PDF yourself from the official USPSA rules page. Open the published GitHub Pages site and choose **Import rulebook PDF** to select your local file. The app does not download or distribute rulebook PDFs. Wait for **Offline ready** and import success before disconnecting. Open **How to Use Offline** from the home screen or sidebar for step-by-step download, import, installation and offline testing instructions for iPhone/iPad, Android and computers. If the installed app does not show the imported PDF, open it online and import the saved file again. Each device stores its own PDF, search index and bookmarks locally.

## Publish on GitHub Pages
These files form a buildless static app. Commit the contents of this directory to the repository's main branch. In the repository's Settings > Pages, choose Deploy from a branch, main, and / (root), then Save. GitHub Pages provides HTTPS, which is required for offline service workers. The .nojekyll file prevents unwanted processing. No server, API key or account is needed for end users.

## Development
Serve the repository root from a local HTTP server for desktop testing, e.g. `python3 -m http.server 8080`. The static app uses plain HTML, CSS, JavaScript modules, and vendored PDF.js; there is no build step. No copyrighted rulebook content is bundled.

PDF.js is distributed under Apache 2.0; see vendor/PDFJS-LICENSE.

## Important limitations
The extracted index is for convenience; the original PDF is authoritative. PDF layouts may change in future releases. Importing a replacement preserves bookmarks by rule number; verify each bookmark remains relevant. Only user-selected local PDFs are imported. Browser data can be cleared or evicted, so retain a copy of your PDF separately.

When modifying app files, increment the cache version and all matching versioned asset URLs in sw.js, index.html and app.mjs. Ensure the navigation fallback and precached script and stylesheet use the same version. Updates are checked on launch and when returning online or to the app; the overview refreshes after a new worker activates, and other views offer an update button. Test import, search, original page rendering, installation and offline behavior on the published site.


## Structured reference views
The glossary and appendix/division tables are extracted on demand from the user-selected PDF’s accessibility tags, including already imported PDFs. Diagram and unsupported-layout pages are rendered locally from the original PDF. No edition-specific rule text, original USPSA website images, or extracted rule data is distributed. Unstructured PDFs fall back to the original pages.

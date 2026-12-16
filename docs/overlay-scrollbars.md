# Overlay scrollbars

`src/lib/overlayScrollbars.ts` replaces native desktop scrollbars without reserving layout
space. Touch devices keep their native bars. Existing `.scrollbar-none`,
`data-no-overlay-scrollbar` and `data-overlay-scrollbar="slim"` options still apply.

Each thumb lives inside its scroller's nearest stacking context, so a menu, dialog or
other portal covers background scrollbars through normal browser painting. Only the
page's root scrollbar uses the shared `zLayer.scrollbar` tier. Do not restore a global
maximum-z-index layer: the former three-point cover check missed short popups between
its samples and exempted root/dragged thumbs entirely.

Placement accounts for translated/scaled containers and clips thumbs to ancestor scroll
viewports. Dragging converts screen coordinates back into the scroller's coordinates;
horizontal RTL offsets use the browser's negative `scrollLeft` convention.

Run `npm run check:scrollbars` for the browser regression. It starts a temporary Vite
server on loopback, exercises the actual controller, context menu, dialog and role picker,
and closes everything afterward. The checks cover overlays, root scrollbars, dragging,
clipping, scaling, RTL, touch and removal cleanup.

The runner uses `BROWSER_PATH`, an installed Chromium/Chrome, or Playwright's downloaded
Chromium. To install the latter, run `npx playwright-core install chromium`. CI installs
Chromium and its system dependencies before running the check.

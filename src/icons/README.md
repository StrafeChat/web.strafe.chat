# Strafe Solid

The web client's icon pack: filled silhouettes, square sizing, transparent cutouts and
theme-controlled `currentColor`. The desktop shells use this same client. Native window
controls retain their platform glyphs; service logos retain their official marks.

The product glyphs in `custom/` are original Strafe artwork. The remaining utility and
folder glyphs come from **Phosphor Fill 2.1.1** (MIT); service marks come from Font Awesome
(CC BY 4.0). Licence notices ship in `public/licenses/` and are listed in `CREDITS.md`.
No icon font or third-party request is needed at runtime.

Use the shared component for every application icon:

```tsx
import { Icon } from './components/ui/Icon';

<Icon name="room" class="size-4 text-muted-foreground" />
<Icon name="microphone" class="size-5" />
```

Icons are decorative by default; label their button or control. An icon that communicates
information on its own takes `aria-label`. Use `title` only for supplemental hover text.
Sizes follow the surrounding text (`1em`) unless a `size-*` class overrides them. Motion
respects both the system's reduced-motion preference and Strafe's accessibility setting.

Existing `fa-*` strings in saved folders and shared stores resolve through the same pack.
Solid and regular spellings share one silhouette. Keep those stored names compatible with
the native mobile client's parser rather than rewriting shared data to a new naming scheme.

To add artwork, put a filled SVG in `custom/`, or map a utility name to Phosphor Fill in
`scripts/icon-pack.mjs`. Keep the product glyphs on a 24-unit grid with roughly two units of
outer padding. The generator preserves each source viewBox and scales it into the same
square display box. Use transparent cutouts, never a background colour baked into an icon.

Run `npm run icons:build` and commit both generated files (`strafe-solid.svg`, `catalog.ts`).
`npm run check:icons` checks the complete source inventory, artwork availability, licence
files and generated output; CI runs it. Vite gives the sprite a content-hashed URL, so old
clients cannot cache the wrong pack after an update.

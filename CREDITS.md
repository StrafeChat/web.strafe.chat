# Credits — third-party assets

## Interface icons

**Strafe Solid** combines original Strafe product glyphs with **Fill** and standalone **Bold** artwork from
[Phosphor Icons 2.1.1](https://github.com/phosphor-icons/core) (MIT). Genuine service logos
use [Font Awesome Free](https://fontawesome.com/license/free) artwork (CC BY 4.0).
The pack is bundled locally as SVG, with no remote requests or icon-font download.
Licence notices ship at `/licenses/phosphor-icons.txt` and `/licenses/font-awesome.txt`.
See `src/icons/README.md` for the sources, conventions and build command.

## Emoji artwork

The Unicode emoji picker offers three artwork sets. They are **not** loaded from a
third-party CDN: each set is seeded into the instance's own object store (nebula) and served
from `<instance>/cdn/v1/emoji/<set>/…`, so rendering an emoji never leaks a viewer's IP or
referrer to an outside host and an air-gapped instance still renders every emoji. The
picker also offers a **System** option that uses the OS font and fetches nothing at all.

The set → URL mapping lives in [`src/lib/emoji/providers.ts`](src/lib/emoji/providers.ts)
(`EMOJI_ATTRIBUTIONS`), which is the source of truth for the in-app attribution shown under
Settings → Appearance → Emoji. The pinned versions and the fetch that populates nebula live
in the nebula repo (`scripts/fetch-emoji.sh`).

| Set | Upstream | Licence | Notes |
| --- | --- | --- | --- |
| **Twemoji** (default), 17.0.3 | [jdecked/twemoji](https://github.com/jdecked/twemoji/releases/tag/v17.0.3) | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Attribution required (this file + in-app credit). Code is MIT; the **graphics** are CC-BY 4.0. |
| **Noto Emoji**, commit `3f09871afd5de7289104b2feb6192f5c196af32a` | [googlefonts/noto-emoji](https://github.com/googlefonts/noto-emoji/tree/3f09871afd5de7289104b2feb6192f5c196af32a) | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) | Licence notice preserved in the seeded `LICENSE`. |
| **OpenMoji**, 17.0.0 | [hfg-gmuend/openmoji](https://github.com/hfg-gmuend/openmoji/releases/tag/17.0.0) | [CC-BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | Attribution **and** ShareAlike. |

If you add, remove, or re-version a set, update `EMOJI_ATTRIBUTIONS`, this table, and the
nebula fetch script together so the credit, the licence, and the shipped bytes stay in step.

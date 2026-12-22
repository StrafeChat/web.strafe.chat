# Strafe web client

The web app for [Strafe](https://github.com/StrafeChat), a chat platform for communities that
puts privacy first: spaces with rooms and roles, private messages, voice and video, all
end-to-end encrypted where it matters. This is what runs at `https://<instance>/` on every
Strafe instance, and the same code is the heart of the
[desktop](https://github.com/StrafeChat/desktop) and [mobile](https://github.com/StrafeChat/mobile)
apps.

Built with [SolidJS](https://www.solidjs.com), [Vite](https://vite.dev) and Tailwind CSS.

- **End-to-end encryption** in the browser: Olm/Megolm through
  `@matrix-org/matrix-sdk-crypto-wasm` (`src/lib/e2ee`). Private messages are encrypted by
  default, space rooms can opt in, and calls always are.
- **Voice and video** on the instance's LiveKit server, with per-sender keys and on-device
  noise suppression (RNNoise).
- **Federation-aware**: handles are `name@domain`, and a space can live on another instance.
- **Yours to change**: themes (colours and custom CSS), accessibility, text size, motion,
  notification and keybind settings.
- **Six languages**: English, Spanish, French, German, Portuguese (Brazil) and Arabic.

## Running it

You need Node.js 22 or newer and a Strafe API to talk to — your own
([equinox](https://github.com/StrafeChat/equinox)) or any instance.

```bash
npm install
cp .env.example .env    # VITE_API_URL / VITE_STARGATE_URL, localhost:4000 by default
npm run dev             # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on port 3000. |
| `npm run build` | Production build into `dist/`. |
| `npm run typecheck`, `npm run lint` | TypeScript and ESLint. |
| `npm run check:i18n` | Every string present in all six locales. |
| `npm run check:theme-css`, `check:perm-bits`, `check:default-avatar` | Keep the client in step with the server's rules. |

## Deploying

You normally don't build this by hand: [StrafeChat/deploy](https://github.com/StrafeChat/deploy)
builds the `Dockerfile` here and serves it beside the API. The image is nginx with the built
app; at start-up it writes `config.js` from `STRAFE_API_URL`, `STRAFE_STARGATE_URL` and
`STRAFE_CDN_URL`, so one image works for any instance. Everything in `config.js` is public,
so nothing secret goes there.

Invite links (`/invite/:code`) show the space's name, icon and member count in other apps. For
that, nginx asks the API directly at `STRAFE_API_UPSTREAM` (default `equinox-api:4000`, the
service name in the deploy repository). If it can't reach it, the page still works and the link
just shows the generic card.

The image also serves the developer documentation (bots, OAuth2, the gateway, the REST API)
at `/docs/`, built from [`docs/pages`](docs/pages).

### Any other host

The same build can be served from any static host (Vercel, Netlify, Cloudflare Pages, a
bucket). Nothing needs configuring at build time: if the host proxies the instance's
standard paths (`/api`, `/gateway`, `/cdn`) it is picked up automatically, and otherwise
the sign-in page asks which instance the account lives on (or takes
`?instance=chat.example.com` in the URL) and remembers it for that host. The instance's
operator lists the host's origin in `EXTRA_WEB_ORIGINS` so the API and gateway accept its
requests - see [StrafeChat/deploy](https://github.com/StrafeChat/deploy)'s README. Passkeys
and SSO only work on the instance's own domain.

## Layout

| Path | What |
| --- | --- |
| `src/pages/`, `src/components/` | Screens and UI. |
| `src/stores/` | Client state, patched live from gateway events. |
| `src/api/` | REST client. |
| `src/lib/` | E2EE, voice, emoji, scroll anchoring and other shared logic. |
| `src/i18n/locales/` | The six translations. |
| `src/desktop/`, `src/components/desktop/` | Code that only runs inside the desktop app (`isDesktop()`). |
| `docs/` | The developer documentation site. |

The mobile app imports `src/stores`, `src/api` and `src/lib` directly, so a change there
reaches both.

## Contributing

Work happens on the `dev` branch. Read [AGENTS.md](AGENTS.md) first: it covers the project's
principles, its vocabulary (a server is a **Space**, a channel a **Room**, a category a
**Section**, a DM a **PM**) and the conventions this client follows.

## Licence

AGPL-3.0. See [LICENSE](LICENSE). Third-party artwork is listed in [CREDITS.md](CREDITS.md).

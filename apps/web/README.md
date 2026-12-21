# Taqrir web app

Next.js 16 (App Router), React 19, Tailwind 4. See the [root README](../../README.md) for setup.

```bash
npm run dev               # http://localhost:3000, needs the API running (docker compose up -d)
npx tsc --noEmit -p .
npx eslint src --quiet
npx prettier --write src
```

`/api/*` is proxied to the API in `next.config.ts`, so the browser never talks to port 3001 directly (except the live-editing WebSocket in dev, which Next can't proxy).

Where things are:

- `src/app/(auth)`: sign-in, sign-up, invitations, password reset, e-mail verification
- `src/app/app`: the app itself, one folder per page
- `src/app/p/[token]`: the public page families open from a link
- `src/components`: shared pieces, including the report editor under `rich-text/`
- `src/lib`: API types and calls, auth, i18n

Every visible text is French inside `t()`, with the Arabic in `src/lib/i18n-ar.ts`. Use logical Tailwind classes (`ms-`, `pe-`, `text-start`) so the layout mirrors in Arabic. This Next.js version differs from older ones, so check `node_modules/next/dist/docs/` before relying on memory.

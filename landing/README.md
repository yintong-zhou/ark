# Ark landing page

The public presentation site for Ark. A static Vite + React + Tailwind app, separate from the Electron app: it has its own
`package.json` and lockfile, and the root `npm run lint` skips it.

```sh
cd landing
npm install
npm run dev        # http://localhost:5173
npm run typecheck
npm run build      # output in landing/dist
```

## Deploy on Vercel

Import the repository and set **Root Directory** to `landing`. Vercel detects Vite: build command `npm run build`,
output directory `dist`. No `vercel.json` is needed.

## Notes

- Colors, fonts, radii and spacing follow the Carbon mono theme of `../brand-guidelines.md` (tokens in `src/index.css`): Signal
  `#C8F542` only for what is live, done or actionable, Warning for what waits on the user, machine data and section labels
  in JetBrains Mono (the `label` utility). Space Grotesk, Inter and JetBrains Mono are bundled
  with `@fontsource`, so the page loads nothing from a CDN.
- Motion uses the `motion` package with the app's own easing and durations (`src/motion.tsx`). The headline lines rise out of masks on load
  and the hero thread plays once. The rest is driven by scroll (`src/fx.tsx`): words that light up as they are read, the pinned "how it works"
  film (`sections/Film.tsx`, five acts on one scroll timeline), a clip-path wipe as each band opens and a progress line at the top. Scroll-linked
  ranges must stay inside 0..1. Under `prefers-reduced-motion` the film becomes a plain list and nothing moves.
- The agent avatars (`src/assets/avatars/`) mirror the app assets. Keep both sets in step.
- The page presents Ark as a system of agents for any kind of work, not only code. Team rosters are in `src/content.ts` and mirror
  `src/main/services/team-templates.ts`; keep them in step.
- Copy claims only what `../README.md` says. Usage figures are examples, and the page says so.
- `src/content.ts` holds the repository link and the build steps. No release is published yet, so the page points to the
  repository; when one exists, link the download there.

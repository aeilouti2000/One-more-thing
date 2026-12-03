# One More Thing website

The marketing site for the app: a static site built with [Astro](https://astro.build), in English (`/`) and Arabic (`/ar/`).

## Run it locally

Astro needs Node 22.23.4 or newer. `mise.toml` pins a version that works; with mise active in your shell this is picked up by itself.

```sh
cd website
npm install
npm run dev        # http://localhost:4321  (stop it with: npx astro dev stop)
```

Other commands:

```sh
npm run check      # type-check
npm run build      # writes the finished site to dist/
npm run preview    # serves dist/ the way a host would
```

## Where things are

- `src/pages/[...locale]/` has one file per page. Each is built twice, for English and Arabic.
- `src/views/Home.astro` is the home page. Texts sit next to their markup as `t("English", "العربية")`.
- `src/scripts/` holds the browser code: `app-screens.ts` draws the app's screens, `home.ts` runs the home page, `common.ts` runs on every page.
- `src/styles/` holds the styles: `site.css` (the site), `app-screens.css` (the phone screens), `narrow.css` (phone and tablet widths), `pages.css` (everything added after the design mockup).
- `src/app-content.ts` reads texts straight from the app so the two cannot disagree: the privacy policy and terms from `backend/src/legal/legal-text.ts`, and the release notes from `frontend/constants/i18n.ts`.
- `src/site.ts` has the support address, the API address and the app version.

## Still placeholders

- Plan names, limits and prices on the Plans page and in the plans part of the home page.
- The site has no domain yet, so there is no canonical address or sitemap.

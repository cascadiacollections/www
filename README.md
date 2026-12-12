# Cascadia Collections

Static website for [cascadiacollections.com](https://cascadiacollections.com/),
built with [Parcel](https://parceljs.org/) and hosted on
[Cloudflare Pages](https://developers.cloudflare.com/pages/) (project
`cascadiacollections`).

## Development

Use Node.js 26:

```sh
nvm use
npm ci
npm start
```

Run the production build and checks with:

```sh
npm run check
```

The output is written to `dist/`. The build copies the custom 404 page,
crawler metadata, and legacy icon metadata alongside the Parcel bundles.

## Deployment

Pull requests run the build, dependency audit, and GitHub dependency review in
CI. Pushes to `main` deploy automatically from the Cloudflare Pages project
`cascadiacollections`, which is connected to `cascadiacollections/www`.
Cloudflare runs `npm ci && npm run build` on Node.js 26 and publishes `dist/`.

## Site switches

`site.config.js` holds the two settings that change without a redesign:

- `steamUrl`: empty while Salt Line has no Steam store page, so "Coming to
  Steam" renders as plain text. Set it to the store URL to turn it into a link.
- `showSponsors`: set to `false` to hide every "Support the work" (GitHub
  Sponsors) link.

## Seasonal promo

`promo.mjs` holds the Black Friday / Cyber Monday 2026 window: 2026-11-27 00:00
through 2026-12-01 23:59 America/Los_Angeles. Outside that window the banner
and free-picks section stay hidden, including when JavaScript is off.
`?promo=bf2026` previews them on any day. Dismiss is remembered in
localStorage (`cc-promo-bf2026`); the preview query shows the banner again on
the next load. The promo does not set its own cookie. Page measurement is the
Google tag in each HTML file, separate from the promo.

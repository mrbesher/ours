# Ours

A phone-first shopping list, expense tracker and map for two people.

## Local setup

Use Node.js 22+ and Wrangler 4.

```sh
npm ci
wrangler d1 execute DB --local --file schema.sql
npm run recover -- owner --local
wrangler dev
```

Open `.data/local-invite.html` and invite your roommate from Account. Recovery resets that member's login.

## Customize

- Set stores, currency symbol and time zone in `public/stores.js`.
- Replace the examples in `catalog.js`. Add alternate languages in `terms`.
- Set optional `HOME_POINT` and `PLACES` in `.dev.vars` or Worker secrets. See `places.js` for the format.

## Deploy

Create a D1 database, set its name and ID in `wrangler.jsonc`, then run:

```sh
wrangler d1 execute DB --remote --file schema.sql
wrangler deploy
OURS_URL=https://your-domain.example npm run recover -- owner
```

Open `.data/invite.html` privately.

## Optional Honne Jarida integration

Both apps work independently. For EUR households, bind Honne Jarida to this Worker's `SharedExpenses` entrypoint. Follow the optional Ours setup in Honne’s README.

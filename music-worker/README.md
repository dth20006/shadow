# Locket Music Library (Cloudflare Worker)

Experimental, standalone storage for custom audio tracks (title/artist/duration metadata + the audio file itself), ported from `nguyenhominhquan0502-gif/LocketGold`'s worker. **This is not wired into any MITM script** — the repo's music caption feature (`music_caption_enabled`, `caption:music`) already works without it. This worker only exists if you want to experiment with serving your own custom track list to some client of your own; it is not known whether the real Locket app calls anything like this.

## API

- `GET /health` — status check
- `GET /api/music-tracks` — `{ ok: true, maxDuration: 300, tracks: [...] }`
- `POST /api/music-tracks` — multipart form (`audio` file ≤15MB, `title`, `artist`, `theme`, `duration` ≤300s). Requires header `X-Admin-Secret: <your secret>`.
- `DELETE /api/music-tracks/:id` — requires `X-Admin-Secret`.
- `GET /assets/music/:id` — streams the stored audio file.

## Deploy

1. Install wrangler: `npm install -g wrangler` (or `npx wrangler`).
2. `wrangler login` — authenticates with your own Cloudflare account.
3. Create a KV namespace: `wrangler kv:namespace create CAPTURE` — copy the returned `id` into `wrangler.toml`'s `kv_namespaces[0].id`.
4. Set the admin secret (never commit this): `wrangler secret put ADMIN_SECRET` — paste a long random value when prompted.
5. `wrangler deploy` from this folder.
6. Wrangler prints your worker URL, e.g. `https://locket-music-library.<your-subdomain>.workers.dev`.

## Notes

- No credentials from the source repo were carried over — that file hardcoded a Firebase Web API key for an unrelated feature; this port excludes it entirely.
- `ALLOWED_ORIGIN` (optional var in `wrangler.toml`) restricts CORS if you build a client for this; defaults to `*`.

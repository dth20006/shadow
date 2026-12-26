# Locket Photobooth Render Server

Node.js/Express server that composes real photos into a real photobooth frame (SVG-drawn, rendered to PNG with `sharp`) and returns a real JPG. This is NOT a Shadowrocket script — it's a standalone server that `Locket_Filter_Request.js` calls over HTTPS when a photobooth frame filter is requested.

## Why this exists

The module's MITM scripts run inside Shadowrocket's JS sandbox: no filesystem, no image library, no TCP server. Rendering a real composite image requires a real server somewhere. This folder is that server, ported from the publicly available `luuthetoan5-coder/locket-photobooth` repo.

## API

- `POST /compose` — body `{ "frameId": "<id from frames.json>", "photos": ["<url or base64>", ...] }` → `{ "ok": true, "id": "...", "url": "https://.../pb-result/<id>.jpg" }`
- `GET /pb-result/:id` — returns the composed JPG
- `GET /api/frames` — returns the frame catalog (`frames.json`)
- `GET /frames/:filename.png` — returns a rendered frame-only PNG (no photos), for previews

## Deploy to Render.com (free tier)

1. Push this repository (or just the `render-server/` folder) to a GitHub repo you control.
2. Go to https://render.com → sign up/sign in (free, no card required for the free tier).
3. **New** → **Web Service** → connect your GitHub repo.
4. Set **Root Directory** to `render-server` (if deploying the whole repo) or leave blank (if the repo root IS `render-server`).
5. Build command: `npm install`. Start command: `npm start`.
6. Leave **Instance Type** on the free plan.
7. (Optional) Add environment variable `PUBLIC_BASE_URL` = `https://<your-service-name>.onrender.com` — without it, the server infers its own base URL from the request, which works fine on Render.
8. Click **Create Web Service**. Wait for the first build/deploy (a few minutes).
9. Render gives you a URL like `https://<your-service-name>.onrender.com`. Test it: open `https://<your-service-name>.onrender.com/` in a browser — you should see `{"status":"ok","service":"locket-photobooth","frames":4}`.

## Wire it into the module

Open [Locket_Filter_Request.js](../Locket_Filter_Request.js) and change this line near the top:

```js
var PHOTOBOOTH_RENDER_SERVER = "https://your-photobooth-server.example.com";
```

to your real Render.com URL, e.g.:

```js
var PHOTOBOOTH_RENDER_SERVER = "https://your-service-name.onrender.com";
```

Bump the `?v=` query parameter on the two `script-path=` lines in `Locket_15s.sgmodule` (and the other config file formats, if you keep them in sync) so Shadowrocket re-fetches the updated script.

## Free-tier caveat

Render's free web services sleep after ~15 minutes of inactivity. The first request after a sleep takes 30-50 seconds to wake the server (the module will fall back to the original un-framed photo if the request times out before that — see `callPhotoboothCompose()`'s 20s timeout in `Locket_Filter_Request.js`). This is fine for personal use; not suitable if many people share the same module instance.

## Adding more frames

Add entries to `frames.json` (same `{id, name, frame_url, slots}` shape) and a matching `if (frameId === "...")` branch in `frameTemplates.js`'s `drawFrameSvg()`. Then add the new `id` to the `PHOTOBOOTH_FRAME_IDS` array in `Locket_Filter_Request.js` so the module routes that filter to this server.

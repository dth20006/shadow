"use strict";

// Standalone Cloudflare Worker: custom music-track storage for the camera's
// music caption. Stripped-down port of the music-track endpoints found in
// nguyenhominhquan0502-gif/LocketGold's worker/src/index.js (unrelated
// Firebase/photobooth/approved-users logic removed; no hardcoded secrets).
//
// Requires a KV namespace bound as CAPTURE in wrangler.toml, and an
// ADMIN_SECRET set via `wrangler secret put ADMIN_SECRET` for write access.

const MUSIC_TRACKS_KV_KEY = "music_tracks";
const MAX_MUSIC_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_MUSIC_DURATION_SEC = 300;

function corsHeadersFor(env) {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Admin-Secret"
  };
}

function json(data, corsHeaders, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

function isAdminAuthorized(request, env) {
  const expected = env.ADMIN_SECRET || "";
  if (!expected) return false;
  const provided = request.headers.get("X-Admin-Secret") || "";
  return timingSafeEqual(provided, expected);
}

async function getMusicTracksList(env) {
  if (!env.CAPTURE) return [];
  try {
    const raw = await env.CAPTURE.get(MUSIC_TRACKS_KV_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

async function serveMusicAsset(env, path, corsHeaders) {
  if (!env.CAPTURE) return new Response("storage unavailable", { status: 500 });
  const id = path.slice("/assets/music/".length).replace(/[^a-z0-9_]/gi, "");
  if (!id) return new Response("not found", { status: 404, headers: corsHeaders });
  const res = await env.CAPTURE.getWithMetadata("music:" + id, { type: "arrayBuffer" });
  if (!res || !res.value) return new Response("not found", { status: 404, headers: corsHeaders });
  const ct = (res.metadata && res.metadata.contentType) || "audio/mpeg";
  return new Response(res.value, {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": ct, "Cache-Control": "public, max-age=3600" }
  });
}

async function handleListMusicTracks(env, corsHeaders) {
  const tracks = await getMusicTracksList(env);
  return json({ ok: true, maxDuration: MAX_MUSIC_DURATION_SEC, tracks }, corsHeaders);
}

async function handleUploadMusicTrack(request, env, url, corsHeaders) {
  if (!isAdminAuthorized(request, env)) {
    return json({ error: "unauthorized" }, corsHeaders, 401);
  }
  if (!env.CAPTURE) {
    return json({ error: "storage_unavailable" }, corsHeaders, 502);
  }
  let form;
  try {
    form = await request.formData();
  } catch (_) {
    return json({ error: "invalid_multipart" }, corsHeaders, 400);
  }
  const file = form.get("audio");
  const title = String(form.get("title") || "").trim().slice(0, 80);
  const artist = String(form.get("artist") || "").trim().slice(0, 80);
  const theme = String(form.get("theme") || "dark").trim().toLowerCase();
  const duration = parseFloat(String(form.get("duration") || "0")) || 0;

  if (!file || typeof file.arrayBuffer !== "function") {
    return json({ error: "missing_audio" }, corsHeaders, 400);
  }
  if (file.size <= 0 || file.size > MAX_MUSIC_UPLOAD_BYTES) {
    return json({ error: "audio_too_large_max_15mb" }, corsHeaders, 400);
  }
  if (duration <= 0 || duration > MAX_MUSIC_DURATION_SEC) {
    return json({ error: "duration_exceeds_5m" }, corsHeaders, 400);
  }
  if (!title) {
    return json({ error: "missing_title" }, corsHeaders, 400);
  }

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28) || "track";
  const id = slug + "_" + Math.random().toString(36).slice(2, 8);
  const buf = await file.arrayBuffer();
  await env.CAPTURE.put("music:" + id, buf, {
    metadata: { contentType: file.type || "audio/mpeg" }
  });

  const tracks = await getMusicTracksList(env);
  const item = {
    id,
    title,
    artist: artist || "Unknown Artist",
    theme: ["dark", "light", "pink", "blue"].includes(theme) ? theme : "dark",
    duration: Math.round(duration * 10) / 10,
    audioUrl: url.origin + "/assets/music/" + id,
    createdAt: Date.now()
  };
  tracks.unshift(item);
  await env.CAPTURE.put(MUSIC_TRACKS_KV_KEY, JSON.stringify(tracks));
  return json({ ok: true, track: item }, corsHeaders);
}

async function handleDeleteMusicTrack(request, env, id, corsHeaders) {
  if (!isAdminAuthorized(request, env)) {
    return json({ error: "unauthorized" }, corsHeaders, 401);
  }
  if (!env.CAPTURE) {
    return json({ error: "storage_unavailable" }, corsHeaders, 502);
  }
  const cleanId = String(id || "").replace(/[^a-z0-9_]/gi, "");
  if (!cleanId) return json({ error: "invalid_id" }, corsHeaders, 400);

  const tracks = await getMusicTracksList(env);
  const next = tracks.filter((t) => t.id !== cleanId);
  if (next.length === tracks.length) {
    return json({ error: "not_found" }, corsHeaders, 404);
  }
  await env.CAPTURE.put(MUSIC_TRACKS_KV_KEY, JSON.stringify(next));
  await env.CAPTURE.delete("music:" + cleanId);
  return json({ ok: true, deleted: cleanId }, corsHeaders);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const corsHeaders = corsHeadersFor(env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (path === "/health") {
      return json({ status: "ok", service: "locket-music-library" }, corsHeaders);
    }
    if (path.indexOf("/assets/music/") === 0) {
      return serveMusicAsset(env, path, corsHeaders);
    }
    if (path === "/api/music-tracks" && request.method === "GET") {
      return handleListMusicTracks(env, corsHeaders);
    }
    if (path === "/api/music-tracks" && request.method === "POST") {
      return handleUploadMusicTrack(request, env, url, corsHeaders);
    }
    if (path.indexOf("/api/music-tracks/") === 0 && request.method === "DELETE") {
      const trackId = decodeURIComponent(path.slice("/api/music-tracks/".length));
      return handleDeleteMusicTrack(request, env, trackId, corsHeaders);
    }
    return json({ error: "not_found" }, corsHeaders, 404);
  }
};

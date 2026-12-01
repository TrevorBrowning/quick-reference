import { HASHES } from "./config.js";
import { S, hooks } from "./state.js";
import { text } from "./util.js";

async function sha(v) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function authed(id) {
  const clean = text(id);
  if (!clean) return false;
  if (!(window.crypto && crypto.subtle)) throw new Error("This page must be opened over HTTPS or localhost.");
  return HASHES.includes(await sha(clean));
}

export async function guard() {
  try {
    if (await authed(S.emp)) return true;
  } catch {}
  hooks.lock("Session expired. Enter your Employee ID.");
  return false;
}

// Site values come from Vercel environment variables (Project Settings > Environment Variables).
// Vite reads variables that start with VITE_ at build time, so redeploy after changing them.
// A value left empty falls back to the default below. Empty links stay disabled instead of
// opening a broken address.
const env = import.meta.env ?? {};
const read = (key, fallback = "") => String(env[key] ?? "").trim() || fallback;

export const siteConfig = Object.freeze({
  // The poster artwork prints bookworm-ai.app, so it is the default QR destination.
  appUrl: read("VITE_APP_URL", "https://bookworm-ai.app"),
  youtubeUrl: read("VITE_YOUTUBE_URL", "https://www.youtube.com/@Christopher_GODZ-i_Downer"),
  tiktokUrl: read("VITE_TIKTOK_URL", "https://www.tiktok.com/@bookworm_ai.app"),
  notifyDate: read("VITE_NOTIFY_DATE"),
  betaStartDate: read("VITE_BETA_START_DATE"),
  privacyUrl: read("VITE_PRIVACY_URL", "/privacy"),
  contactEmail: read("VITE_CONTACT_EMAIL"),
});

export const isMissing = (value) => !value || /^\{\{[A-Z_]+\}\}$/.test(value);

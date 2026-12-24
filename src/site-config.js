// Site values come from Vercel environment variables (Project Settings > Environment Variables).
// Vite reads variables that start with VITE_ at build time, so redeploy after changing them.
// A value left empty falls back to the default below. Empty links stay disabled instead of
// opening a broken address.
const env = import.meta.env ?? {};
const read = (key, fallback = "") => String(env[key] ?? "").trim() || fallback;

export const siteConfig = Object.freeze({
  // Same destination as the QR code image (public/assets/bookworm-qr.png).
  appUrl: read("VITE_APP_URL", "https://bookworm-ai.app/qr"),
  youtubeUrl: read("VITE_YOUTUBE_URL", "https://www.youtube.com/@Christopher_GODZ-i_Downer"),
  tiktokUrl: read("VITE_TIKTOK_URL", "https://www.tiktok.com/@bookworm_ai.app"),
  // Applications close January 13; selected readers are emailed by this date, before the beta starts January 18.
  notifyDate: read("VITE_NOTIFY_DATE", "January 15, 2027"),
  betaDates: read("VITE_BETA_DATES", "January 18 to February 17, 2027"),
  privacyUrl: read("VITE_PRIVACY_URL", "/beta/privacy"),
  contactEmail: read("VITE_CONTACT_EMAIL"),
});

export const isMissing = (value) => !value || /^\{\{[A-Z_]+\}\}$/.test(value);

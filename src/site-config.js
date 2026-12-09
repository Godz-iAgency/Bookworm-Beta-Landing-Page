export const siteConfig = Object.freeze({
  appUrl: "{{APP_URL}}",
  youtubeUrl: "{{YOUTUBE_URL}}",
  tiktokUrl: "{{TIKTOK_URL}}",
  notifyDate: "{{NOTIFY_DATE}}",
  betaStartDate: "{{BETA_START_DATE}}",
  privacyUrl: "{{PRIVACY_URL}}",
  contactEmail: "{{CONTACT_EMAIL}}",
});

export const isPlaceholder = (value) => /^\{\{[A-Z_]+\}\}$/.test(value);

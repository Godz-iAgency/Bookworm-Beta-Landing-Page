import { inject as injectAnalytics } from "@vercel/analytics";
import { isMissing, siteConfig } from "./site-config.js";
import "./styles.css";

const email = siteConfig.contactEmail;
document.querySelectorAll('[data-config-text="contactEmail"]').forEach((node) => {
  if (isMissing(email)) { node.hidden = true; return; }
  node.textContent = email;
  node.href = `mailto:${email}`;
  node.hidden = false;
});
document.querySelectorAll('[data-config-sentence="contactEmail"]').forEach((node) => { node.hidden = isMissing(email); });
injectAnalytics();

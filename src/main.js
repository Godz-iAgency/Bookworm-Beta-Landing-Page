import { inject as injectAnalytics, track } from "@vercel/analytics";
import { isMissing, siteConfig } from "./site-config.js";
import { applicationsOpenForReader, CHOICE_FIELDS, HEARD_FROM_OTHER, HEARD_FROM_OTHER_MAX, LINK_SOURCES } from "../lib/application.mjs";
import "./styles.css";

const STORAGE_KEY = "bookworm-founding-readers-v1";
const ANALYTICS_KEY = "bookworm-beta-counts-v1";
// One list for the page and the server, so an answer offered here is always one the server accepts.
const OPTION_LISTS = CHOICE_FIELDS;

// Two quick steps: who they are, then four pick-list questions on one screen.
const TOTAL_STEPS = 2;
const stepDefinitions = [
  { title: "About you", kind: "about" },
  { title: "Four quick questions", kind: "quick" },
];
const QUESTIONS = [
  { field: "booksPerMonth", label: "How many nonfiction books do you usually finish in a month?" },
  { field: "commitment", label: "Can you commit to reading 15 to 20 minutes a day for 30 days?", helper: "1 new book a week, plus a short survey after each book.", highlight: true },
  { field: "goal", label: "What do you most want to get better at?" },
  { field: "heardFrom", label: "Where did you hear about us?" },
];

// A draft saved by an earlier, longer version of this form may hold answers that no longer exist. Keep
// only what this form asks, and only answers that are still on its lists.
function keepKnownAnswers(answers = {}) {
  const kept = {};
  for (const key of ["firstName", "email", "consent"]) if (answers[key] !== undefined) kept[key] = answers[key];
  for (const question of QUESTIONS) {
    if (OPTION_LISTS[question.field].includes(answers[question.field])) kept[question.field] = answers[question.field];
  }
  if (kept.heardFrom === HEARD_FROM_OTHER && answers.heardFromOther) kept.heardFromOther = answers.heardFromOther;
  return kept;
}

function safeRead(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch { /* The application remains usable when browser storage is unavailable. */ }
}

const querySource = new URLSearchParams(window.location.search).get("src") ?? "";
const cleanSource = querySource.replace(/[\u0000-\u001F\u007F-\u009F]/g, "").trim().toLowerCase();
const normalizedSource = LINK_SOURCES.includes(cleanSource) ? cleanSource : cleanSource ? "other" : "";
const saved = safeRead(STORAGE_KEY, {});
const state = {
  applicationId: saved.applicationId || crypto.randomUUID(),
  startedAt: saved.startedAt || Date.now(),
  step: Math.min(TOTAL_STEPS, Math.max(1, Number(saved.step) || 1)),
  answers: keepKnownAnswers(saved.answers),
  linkSource: saved.linkSource || normalizedSource,
  submitted: Boolean(saved.submitted),
};
saveState();

const formStep = document.getElementById("form-step");
const stepCount = document.getElementById("step-count");
const progress = document.getElementById("progress-track");
const progressFill = document.getElementById("progress-fill");
const feedback = document.getElementById("form-feedback");
const applicationContent = document.getElementById("application-content");
const thankYou = document.getElementById("thank-you");
const honeypot = document.querySelector(".honeypot");

function trackEvent(name, data) {
  // Vercel Web Analytics custom events. Page views work on every plan; custom
  // events need a Vercel Pro plan and are ignored otherwise. No answers or emails are sent.
  try { track(name, data); } catch { /* Analytics must never block the form. */ }
}

function countOnly(eventName, stepNumber = 0) {
  if (eventName === "view") trackEvent("Application Step Viewed", { step: stepNumber, source: state.linkSource || "direct" });
  if (eventName === "complete") trackEvent("Application Submitted", { source: state.linkSource || "direct" });
  const counts = safeRead(ANALYTICS_KEY, { views: {}, dropoffs: {}, completions: 0 });
  if (eventName === "view") counts.views[stepNumber] = (counts.views[stepNumber] || 0) + 1;
  if (eventName === "dropoff") counts.dropoffs[stepNumber] = (counts.dropoffs[stepNumber] || 0) + 1;
  if (eventName === "complete") counts.completions += 1;
  try { localStorage.setItem(ANALYTICS_KEY, JSON.stringify(counts)); }
  catch { /* No answers or identifiers are included in these local counts. */ }
}

function cleanText(value) {
  return String(value ?? "").replace(/[\u0000-\u001F\u007F-\u009F]/g, "").trim();
}

function isStepValid(stepNumber = state.step) {
  if (stepNumber === 1) {
    const name = cleanText(state.answers.firstName);
    const email = cleanText(state.answers.email).toLowerCase();
    return name.length >= 1 && name.length <= 60 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 && state.answers.consent === true;
  }
  if (state.answers.heardFrom === HEARD_FROM_OTHER && !cleanText(state.answers.heardFromOther)) return false;
  return QUESTIONS.every((question) => OPTION_LISTS[question.field].includes(state.answers[question.field]));
}

// The Next button is never switched off: a switched-off button says nothing when pressed. It looks
// dimmed until the step is complete, then its edge blinks to say "press me now". Pressing it early says
// what is missing.
function setDisabledNext() {
  const next = formStep.querySelector(".next-button");
  if (!next) return;
  const incomplete = !isStepValid();
  next.classList.toggle("is-incomplete", incomplete);
  next.classList.toggle("is-calling", !incomplete);
  next.setAttribute("aria-disabled", String(incomplete));
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function stepContent(definition) {
  if (definition.kind === "about") {
    return `<div class="form-fields">
      <label class="field-label" for="firstName">First name <span aria-hidden="true">*</span></label>
      <input class="text-input" id="firstName" name="firstName" type="text" maxlength="60" autocomplete="given-name" required value="${esc(state.answers.firstName || "")}" />
      <label class="field-label" for="email">Email <span aria-hidden="true">*</span></label>
      <input class="text-input" id="email" name="email" type="email" maxlength="254" autocomplete="email" inputmode="email" required value="${esc(state.answers.email || "")}" />
      <p class="field-helper">Use the exact email you will sign in to Bookworm with. If you use Google sign-in, use your Gmail address.</p>
      <label class="consent-row"><input id="consent" name="consent" type="checkbox" required ${state.answers.consent ? "checked" : ""} /><span>I agree to be emailed about the Founding Readers beta. I understand being selected is not guaranteed.</span></label>
    </div>`;
  }
  return `<div class="form-fields">${QUESTIONS.map((question) => {
    const chosen = state.answers[question.field];
    return `<label class="field-label" for="${question.field}">${esc(question.label)} <span aria-hidden="true">*</span></label>
      <select class="text-input select-input${chosen ? "" : " is-empty"}" id="${question.field}" name="${question.field}" required>
        <option value="" disabled${chosen ? "" : " selected"}>Choose one</option>
        ${OPTION_LISTS[question.field].map((option) => `<option value="${esc(option)}"${chosen === option ? " selected" : ""}>${esc(option)}</option>`).join("")}
      </select>${question.helper ? `<p class="field-helper${question.highlight ? " is-highlighted" : ""}">${esc(question.helper)}</p>` : ""}`;
  }).join("")}
      <div id="heard-from-other"${state.answers.heardFrom === HEARD_FROM_OTHER ? "" : " hidden"}>
        <label class="field-label" for="heardFromOther">Tell us where <span aria-hidden="true">*</span></label>
        <input class="text-input" id="heardFromOther" name="heardFromOther" type="text" maxlength="${HEARD_FROM_OTHER_MAX}" placeholder="A friend, a podcast, a school..." value="${esc(state.answers.heardFromOther || "")}" />
      </div>
    </div>`;
}

function renderStep(moveFocus = false) {
  const number = state.step;
  const definition = stepDefinitions[number - 1];
  const isSubmit = number === TOTAL_STEPS;
  stepCount.textContent = `Step ${number} of ${TOTAL_STEPS}`;
  progress.setAttribute("aria-valuemax", String(TOTAL_STEPS));
  progress.setAttribute("aria-valuenow", String(number));
  progress.setAttribute("aria-valuetext", `Step ${number} of ${TOTAL_STEPS}`);
  progressFill.style.width = `${(number / TOTAL_STEPS) * 100}%`;
  formStep.innerHTML = `<form class="step-form" novalidate>
    <h3 class="step-title" tabindex="-1">${esc(definition.title)}</h3>
    ${stepContent(definition)}
    <div class="form-actions">
      ${number > 1 ? `<button class="back-button" type="button"><span aria-hidden="true">←</span> Back</button>` : "<span class='back-spacer'></span>"}
      <button class="button button-primary next-button" type="submit">${isSubmit ? "Submit my application" : "Next"} <span aria-hidden="true">${isSubmit ? "↗" : "→"}</span></button>
    </div>
    <p class="required-note">* Required</p>
  </form>`;
  feedback.textContent = "";
  setDisabledNext();

  formStep.querySelectorAll("input").forEach((input) => {
    input.addEventListener("input", () => {
      const key = input.name;
      state.answers[key] = input.type === "checkbox" ? input.checked : input.value;
      if (key === "email") state.answers.email = cleanText(input.value).toLowerCase();
      saveState();
      setDisabledNext();
      feedback.textContent = "";
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && input.type !== "checkbox") {
        event.preventDefault();
        formStep.querySelector("form").requestSubmit();
      }
    });
  });
  formStep.querySelectorAll("select").forEach((select) => {
    select.addEventListener("change", () => {
      state.answers[select.name] = select.value;
      select.classList.toggle("is-empty", !select.value);
      if (select.name === "heardFrom") {
        const isOther = select.value === HEARD_FROM_OTHER;
        document.getElementById("heard-from-other").hidden = !isOther;
        if (isOther) document.getElementById("heardFromOther").focus();
      }
      saveState();
      setDisabledNext();
      feedback.textContent = "";
    });
  });
  formStep.querySelector(".back-button")?.addEventListener("click", () => {
    state.step -= 1;
    saveState();
    countOnly("view", state.step);
    renderStep(true);
  });
  formStep.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!isStepValid()) {
      showInlineError(validationMessage());
      return;
    }
    if (isSubmit) submitApplication();
    else saveAndAdvance();
  });
  if (moveFocus) formStep.querySelector(".step-title").focus({ preventScroll: true });
}

function validationMessage() {
  if (state.step === 1) {
    if (!cleanText(state.answers.firstName)) return "Please add your first name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanText(state.answers.email).toLowerCase())) return "Please enter a valid email address.";
    if (state.answers.consent !== true) return "Please agree to be emailed about the beta to continue.";
    return "Please check your answers and try again.";
  }
  const missing = QUESTIONS.some((question) => !OPTION_LISTS[question.field].includes(state.answers[question.field]));
  return missing ? "Please choose an answer for each question." : "Please tell us where you heard about us.";
}

function showInlineError(message) {
  feedback.textContent = message;
  const otherBox = state.step === 2 && !formStep.querySelector("select:invalid") ? document.getElementById("heardFromOther") : null;
  const invalid = otherBox ?? formStep.querySelector("input:invalid, select:invalid");
  invalid?.focus();
  feedback.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

async function postApplication(action, throughStep) {
  const payload = {
    action,
    applicationId: state.applicationId,
    step: throughStep,
    startedAt: state.startedAt,
    linkSource: state.linkSource,
    honeypot: honeypot.value,
    answers: { ...state.answers },
  };
  const response = await fetch(`${import.meta.env.BASE_URL}api/application`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  let result = {};
  try { result = await response.json(); } catch { /* The friendly error below covers non-JSON responses. */ }
  if (!response.ok) throw new Error(result.message || "We could not save that step. Please try again.");
  state.applicationId = result.applicationId || state.applicationId;
  return result;
}

async function saveAndAdvance() {
  const next = formStep.querySelector(".next-button");
  next.disabled = true;
  next.setAttribute("aria-busy", "true");
  next.innerHTML = '<span class="button-spinner" aria-hidden="true"></span> Saving';
  try {
    const nextStep = state.step + 1;
    await postApplication("save", state.step);
    state.step = nextStep;
    saveState();
    countOnly("view", state.step);
    renderStep(true);
  } catch (error) {
    feedback.textContent = error.message;
    next.disabled = false;
    next.removeAttribute("aria-busy");
    next.innerHTML = 'Next <span aria-hidden="true">→</span>';
  }
}

// The hero button blinks while there is a form to fill in, and stops once it is sent or closed.
function callToApply(on) {
  document.querySelector(".hero-actions .button-primary")?.classList.toggle("is-calling", on);
}

function renderThankYou() {
  callToApply(false);
  applicationContent.hidden = true;
  thankYou.hidden = false;
  const notifyLine = isMissing(siteConfig.notifyDate)
    ? "We will email you with the result."
    : `We will email you by <strong>${esc(siteConfig.notifyDate)}</strong>.`;
  const waitItems = ["scan the QR code to try the app"];
  if (!isMissing(siteConfig.youtubeUrl)) waitItems.push('<a href="#" data-config-link="youtube" target="_blank" rel="noopener noreferrer" aria-label="Watch the 5-minute Bookworm AI walkthrough on YouTube">watch the 5-minute walkthrough</a>');
  if (!isMissing(siteConfig.tiktokUrl)) waitItems.push('<a href="#" data-config-link="tiktok" target="_blank" rel="noopener noreferrer">follow along on TikTok</a>');
  const waitSentence = waitItems.length === 1 ? waitItems[0]
    : `${waitItems.slice(0, -1).join(", ")}${waitItems.length > 2 ? "," : ""} and ${waitItems[waitItems.length - 1]}`;
  thankYou.innerHTML = `<div class="thank-you-mark" aria-hidden="true">✓</div>
    <p class="eyebrow">FOUNDING READERS APPLICATION</p>
    <h3 tabindex="-1">You are on the list.</h3>
    <p>Thank you. ${notifyLine} If you are selected, we will ask you to reply YES within 48 hours to hold your spot.</p>
    <div class="thank-you-next"><h4>While you wait</h4>
      <p>${waitSentence.charAt(0).toUpperCase()}${waitSentence.slice(1)}.</p>
    </div>
    <div class="thank-you-actions"><a class="button button-primary" href="#try-bookworm">Scan the app QR code <span aria-hidden="true">↓</span></a><p>Your application is not access to the beta.</p></div>`;
  wireConfigLinks();
  if (state.submitted) thankYou.querySelector("h3").focus({ preventScroll: true });
}

// After January 13: no form, a plain thank-you, and the way into Bookworm for anyone who still wants
// to try it. Someone who already applied still sees their own thank-you instead. Only the local
// development server can preview this early (?preview-closed); a published page never can.
const applicationsClosed = !applicationsOpenForReader()
  || (import.meta.env.DEV && new URLSearchParams(window.location.search).has("preview-closed"));

function renderClosed() {
  document.querySelectorAll(".header-link").forEach((link) => { link.hidden = true; });
  document.querySelectorAll(".hero-actions .button-primary").forEach((link) => {
    link.innerHTML = 'Applications are closed <span aria-hidden="true">↘</span>';
  });
  const intro = document.querySelector(".application-intro");
  if (intro) {
    intro.querySelector("h2").textContent = "Applications are closed.";
    intro.querySelector("h2 + p").textContent = "Thank you to everyone who applied.";
    const promise = intro.querySelector(".application-promise");
    if (promise) promise.hidden = true;
  }
  applicationContent.hidden = true;
  thankYou.hidden = false;
  thankYou.innerHTML = `<div class="thank-you-mark" aria-hidden="true">✓</div>
    <p class="eyebrow">FOUNDING READERS BETA</p>
    <h3 tabindex="-1">The 30 spots are being chosen.</h3>
    <p>Applications closed on January 13. If you applied, watch your email for news about your spot.</p>
    <div class="thank-you-next"><h4>Want to try Bookworm now?</h4>
      <p>You do not need the beta. Day 1 of your first book is free to read.</p>
    </div>
    <div class="thank-you-actions"><a class="button button-primary" href="https://bookworm-ai.app/">Try Bookworm <span aria-hidden="true">↗</span></a></div>`;
}

async function submitApplication() {
  const submit = formStep.querySelector(".next-button");
  submit.disabled = true;
  submit.setAttribute("aria-busy", "true");
  submit.innerHTML = '<span class="button-spinner" aria-hidden="true"></span> Sending';
  try {
    await postApplication("submit", TOTAL_STEPS);
    state.submitted = true;
    saveState();
    countOnly("complete");
    renderThankYou();
  } catch (error) {
    feedback.textContent = error.message;
    submit.disabled = false;
    submit.removeAttribute("aria-busy");
    submit.innerHTML = 'Submit my application <span aria-hidden="true">↗</span>';
  }
}

function wireConfigLinks() {
  const configByKey = {
    app: siteConfig.appUrl,
    youtube: siteConfig.youtubeUrl,
    tiktok: siteConfig.tiktokUrl,
    privacy: siteConfig.privacyUrl,
    email: siteConfig.contactEmail,
  };
  document.querySelectorAll("[data-config-link]").forEach((link) => {
    const key = link.dataset.configLink;
    const value = configByKey[key];
    if (isMissing(value)) {
      // Hide links that have no destination yet, so visitors never see a dead button.
      link.removeAttribute("href");
      link.hidden = true;
      return;
    }
    link.hidden = false;
    link.href = key === "email" ? `mailto:${value}` : value;
  });
}

function fillConfigText() {
  document.querySelectorAll("[data-config-text]").forEach((node) => {
    const value = siteConfig[node.dataset.configText];
    if (!isMissing(value)) node.textContent = value;
  });
  const dates = { notify: siteConfig.notifyDate };
  document.querySelectorAll("[data-date-sentence]").forEach((node) => {
    node.hidden = isMissing(dates[node.dataset.dateSentence]);
  });
  document.querySelectorAll("[data-date-fallback]").forEach((node) => {
    node.hidden = !isMissing(dates[node.dataset.dateFallback]);
  });
}

document.querySelectorAll('a[href="#apply"]').forEach((link) => {
  link.addEventListener("click", () => {
    window.setTimeout(() => formStep.querySelector(".step-title")?.focus({ preventScroll: true }), 200);
  });
});

window.addEventListener("pagehide", () => {
  if (!state.submitted) countOnly("dropoff", state.step);
});

injectAnalytics();
fillConfigText();
wireConfigLinks();
if (state.submitted) renderThankYou();
else if (applicationsClosed) renderClosed();
else {
  callToApply(true);
  countOnly("view", state.step);
  renderStep(false);
}

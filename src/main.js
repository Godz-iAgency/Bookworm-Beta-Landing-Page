import { inject as injectAnalytics, track } from "@vercel/analytics";
import { isMissing, siteConfig } from "./site-config.js";
import { applicationsOpenForReader } from "../lib/application.mjs";
import "./styles.css";

const STORAGE_KEY = "bookworm-founding-readers-v1";
const ANALYTICS_KEY = "bookworm-beta-counts-v1";
const OPTION_LISTS = {
  booksPerMonth: ["None right now", "About 1", "2 to 3", "4 or more"],
  readingSlot: ["Morning", "Lunch break", "Evening", "Right before bed", "I do not have a regular time yet"],
  commitment: ["Yes, all 4 weeks", "Probably 2 or 3 weeks", "I am not sure yet"],
  goal: ["Earn and manage money better", "Grow my business or career", "Lead and manage people", "Sell, persuade or negotiate", "Build better habits, focus and decisions", "Health, energy and mindset", "Relationships and communication", "Something else"],
  heardFrom: ["TikTok", "YouTube", "Scanned a QR code", "A friend", "Other"],
};

const stepDefinitions = [
  { title: "About you", kind: "about" },
  { field: "lastBook", title: "What is the last nonfiction book you finished, and roughly when?", kind: "textarea", placeholder: "e.g. Atomic Habits, in October.", helper: "If it has been a while, tell us that too.", min: 3, max: 300 },
  { field: "booksPerMonth", title: "How many nonfiction books do you usually finish in a month?", kind: "choice" },
  { field: "readingSlot", title: "Each Bookworm lesson takes about 15 to 20 minutes a day for 7 days. When would you do it?", kind: "choice" },
  { field: "commitment", title: "The beta is 4 books over 4 weeks, one new book each week, plus a short survey after each book. Can you commit to all 4 weeks?", kind: "choice" },
  { field: "goal", title: "What is the main thing you want to get better at in the next month?", kind: "choice" },
  { field: "heardFrom", title: "How did you hear about Bookworm?", kind: "choice" },
];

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
const normalizedSource = ["tiktok", "youtube", "qr"].includes(cleanSource) ? cleanSource : cleanSource ? "other" : "";
const saved = safeRead(STORAGE_KEY, {});
if (saved.answers && saved.answers.goal !== undefined && !OPTION_LISTS.goal.includes(saved.answers.goal)) delete saved.answers.goal;
const state = {
  applicationId: saved.applicationId || crypto.randomUUID(),
  startedAt: saved.startedAt || Date.now(),
  step: Math.min(7, Math.max(1, Number(saved.step) || 1)),
  answers: saved.answers || {},
  linkSource: saved.linkSource ?? normalizedSource,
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
  const definition = stepDefinitions[stepNumber - 1];
  if (stepNumber === 1) {
    const name = cleanText(state.answers.firstName);
    const email = cleanText(state.answers.email).toLowerCase();
    return name.length >= 1 && name.length <= 60 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 && state.answers.consent === true;
  }
  if (definition.kind === "choice") return OPTION_LISTS[definition.field].includes(state.answers[definition.field]);
  const value = cleanText(state.answers[definition.field]);
  return value.length >= definition.min && value.length <= definition.max;
}

function setDisabledNext() {
  const next = formStep.querySelector(".next-button");
  if (!next) return;
  const incomplete = !isStepValid();
  next.classList.toggle("is-incomplete", incomplete);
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
  if (definition.kind === "choice") {
    const options = OPTION_LISTS[definition.field];
    const answerField = definition.field;
    return `<div class="choice-list" role="group" aria-label="${esc(definition.title)}">${options.map((option) => `<button type="button" class="choice-button${state.answers[answerField] === option ? " is-selected" : ""}" data-answer="${esc(answerField)}" data-value="${esc(option)}" aria-pressed="${state.answers[answerField] === option}"><span class="choice-radio" aria-hidden="true"></span><span>${esc(option)}</span></button>`).join("")}</div>`;
  }
  return `<div class="form-fields"><label class="sr-only" for="${definition.field}">${esc(definition.title)}</label><textarea class="text-input text-area" id="${definition.field}" name="${definition.field}" rows="4" minlength="${definition.min}" maxlength="${definition.max}" placeholder="${esc(definition.placeholder)}" required>${esc(state.answers[definition.field] || "")}</textarea><div class="field-foot"><p class="field-helper">${esc(definition.helper)}</p><span class="character-count" data-count-for="${definition.field}">0 / ${definition.max}</span></div></div>`;
}

function renderStep(moveFocus = false) {
  const number = state.step;
  const definition = stepDefinitions[number - 1];
  const isSubmit = number === 7;
  stepCount.textContent = `Step ${number} of 7`;
  progress.setAttribute("aria-valuenow", String(number));
  progress.setAttribute("aria-valuetext", `Step ${number} of 7`);
  progressFill.style.width = `${(number / 7) * 100}%`;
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
  const textarea = formStep.querySelector("textarea");
  if (textarea) updateCharacterCount(textarea);
  setDisabledNext();

  formStep.querySelectorAll("input, textarea").forEach((input) => {
    input.addEventListener("input", () => {
      const key = input.name;
      state.answers[key] = input.type === "checkbox" ? input.checked : input.value;
      if (key === "email") state.answers.email = cleanText(input.value).toLowerCase();
      saveState();
      if (input.tagName === "TEXTAREA") updateCharacterCount(input);
      setDisabledNext();
      feedback.textContent = "";
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && input.type !== "checkbox" && input.tagName !== "TEXTAREA") {
        event.preventDefault();
        formStep.querySelector("form").requestSubmit();
      }
      if (event.key === "Enter" && input.tagName === "TEXTAREA" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        formStep.querySelector("form").requestSubmit();
      }
    });
  });
  formStep.querySelectorAll(".choice-button").forEach((button) => {
    button.addEventListener("click", () => {
      state.answers[button.dataset.answer] = button.dataset.value;
      saveState();
      formStep.querySelectorAll(".choice-button").forEach((option) => {
        const selected = option === button;
        option.classList.toggle("is-selected", selected);
        option.setAttribute("aria-pressed", String(selected));
      });
      setDisabledNext();
      feedback.textContent = "";
    });
    button.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (state.answers[button.dataset.answer] !== button.dataset.value) button.click();
        if (isStepValid()) formStep.querySelector("form").requestSubmit();
      }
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

function updateCharacterCount(textarea) {
  const counter = formStep.querySelector(`[data-count-for="${textarea.name}"]`);
  if (counter) counter.textContent = `${cleanText(textarea.value).length} / ${textarea.maxLength}`;
}

function validationMessage() {
  if (state.step === 1) {
    if (!cleanText(state.answers.firstName)) return "Please add your first name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanText(state.answers.email).toLowerCase())) return "Please enter a valid email address.";
    if (state.answers.consent !== true) return "Please agree to be emailed about the beta to continue.";
    return "Please check your answers and try again.";
  }
  const definition = stepDefinitions[state.step - 1];
  if (definition.kind === "choice") return "Please choose one of the options above to continue.";
  const length = cleanText(state.answers[definition.field]).length;
  if (length < definition.min) return `Please add at least ${definition.min} characters.`;
  if (length > definition.max) return `Please keep your answer under ${definition.max} characters.`;
  return "Please check your answer and try again.";
}

function showInlineError(message) {
  feedback.textContent = message;
  const invalid = formStep.querySelector("input:invalid, textarea:invalid");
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

function renderThankYou() {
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

// After December 28: no form, a plain thank-you, and the way into Bookworm for anyone who still wants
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
    <p>Applications closed on December 28. If you applied, watch your email for news about your spot.</p>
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
    await postApplication("submit", 7);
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
  countOnly("view", state.step);
  renderStep(false);
}

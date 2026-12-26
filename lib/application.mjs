export const HEADERS = [
  "ApplicationID", "Created At", "Updated At", "Status", "First Name", "Email", "Last Book",
  "Books Per Month", "Reading Slot", "Commitment", "Goal", "Heard From", "Link Source", "Consent",
  "Auto Score", "Last Book Score (0-2)", "Goal Score (0-2)", "Total Score", "Decision", "Reply YES By",
  "Confirmed YES", "Invited On", "Signed Up", "Notes", "Last Step Saved",
];

export const LAST_COLUMN = String.fromCharCode(64 + HEADERS.length);

// Applications close at the end of January 13, 2027 (the Bookworm landing page button says so and
// disappears then too). The page closes at midnight on the reader's own clock. The server refuses new
// saves from noon UTC on January 14, which is after midnight in every US time zone, so nobody who is
// still on January 13 is turned away mid-application.
export const APPLICATIONS_CLOSE_SERVER_AT = Date.UTC(2027, 0, 14, 12, 0, 0);
export const APPLICATIONS_CLOSED_MESSAGE = "Applications for the Founding Readers beta closed on January 13.";

export function applicationsOpenOnServer(now = Date.now()) {
  return now < APPLICATIONS_CLOSE_SERVER_AT;
}

export function applicationsOpenForReader(now = Date.now()) {
  return now < new Date(2027, 0, 14).getTime();
}

// The application is two quick steps: who they are, then four pick-list questions. Three tell the
// founder whether a reader is worth choosing; the fourth says where sign-ups come from. Everything else
// was left out to keep it quick. The Sheet's other columns (Last Book, Reading Slot) stay, and are
// simply left empty.
export const TOTAL_STEPS = 2;

export const CHOICE_FIELDS = Object.freeze({
  booksPerMonth: ["None right now", "About 1", "2 to 3", "4 or more"],
  commitment: ["Yes, all 30 days", "Most days", "I am not sure yet"],
  goal: ["Earn and manage money better", "Grow my business or career", "Lead and manage people", "Sell, persuade or negotiate", "Build better habits, focus and decisions", "Health, energy and mindset", "Relationships and communication", "Something else"],
  heardFrom: ["Instagram", "Facebook", "TikTok", "LinkedIn", "Other"],
});

// Until December 26, 2026 the commitment question was "Can you commit to all 4 weeks?". Its answers are
// still in the Sheet, and a page opened before the change can still send them, so both are understood.
const EARLIER_COMMITMENTS = Object.freeze(["Yes, all 4 weeks", "Probably 2 or 3 weeks"]);

// "Other" opens a short text box. The Sheet's Heard From column then reads "Other: a friend".
export const HEARD_FROM_OTHER = "Other";
export const HEARD_FROM_OTHER_MAX = 80;

// Where a link was posted, from ?src= in its address. Kept apart from Heard From, which is what the
// reader says: this one is filled in even for people who never finish the form.
export const LINK_SOURCES = Object.freeze(["tiktok", "youtube", "qr", "instagram", "facebook", "linkedin"]);

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
    this.statusCode = 400;
  }
}

export function cleanText(value) {
  return String(value ?? "").replace(CONTROL_CHARS, "").trim();
}

export function normalizeEmail(value) {
  return cleanText(value).toLowerCase();
}

function requiredText(answers, key, label, min, max) {
  const value = cleanText(answers[key]);
  if (!value) throw new ValidationError(`${label} is required.`);
  if (value.length < min || value.length > max) {
    throw new ValidationError(`${label} must be between ${min} and ${max} characters.`);
  }
  return value;
}

function choice(answers, key, label, required) {
  if (answers[key] === undefined || answers[key] === null || answers[key] === "") {
    if (required) throw new ValidationError(`Please choose ${label.toLowerCase()}.`);
    return undefined;
  }
  const accepted = key === "commitment" ? [...CHOICE_FIELDS[key], ...EARLIER_COMMITMENTS] : CHOICE_FIELDS[key];
  if (typeof answers[key] !== "string" || !accepted.includes(answers[key])) {
    throw new ValidationError(`Please choose a valid ${label.toLowerCase()}.`);
  }
  return answers[key];
}

export function validatePayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new ValidationError("Invalid application data.");
  if (!["save", "submit"].includes(payload.action)) throw new ValidationError("Invalid application action.");
  const step = Number(payload.step);
  if (!Number.isInteger(step) || step < 1 || step > TOTAL_STEPS) throw new ValidationError("Invalid application step.");
  if (payload.action === "submit" && step !== TOTAL_STEPS) throw new ValidationError("The final application step is required.");
  if (!payload.answers || typeof payload.answers !== "object" || Array.isArray(payload.answers)) throw new ValidationError("Application answers are required.");

  const answers = payload.answers;
  const allowedKeys = new Set(["firstName", "email", "consent", "lastBook", "booksPerMonth", "readingSlot", "commitment", "goal", "heardFrom", "heardFromOther"]);
  if (Object.keys(answers).some((key) => !allowedKeys.has(key))) throw new ValidationError("The application contains an unsupported field.");

  const cleaned = {};
  if (step >= 1) {
    cleaned.firstName = requiredText(answers, "firstName", "First name", 1, 60);
    cleaned.email = normalizeEmail(answers.email);
    if (cleaned.email.length > 254 || !EMAIL_PATTERN.test(cleaned.email)) throw new ValidationError("Enter a valid email address.");
    if (answers.consent !== true) throw new ValidationError("Email consent is required.");
    cleaned.consent = true;
  }

  // Step 2 asks four pick-list questions. They are only required once the reader reaches it.
  cleaned.booksPerMonth = choice(answers, "booksPerMonth", "Books per month", step >= 2);
  cleaned.commitment = choice(answers, "commitment", "Commitment", step >= 2);
  cleaned.goal = choice(answers, "goal", "Goal", step >= 2);
  // The page requires this one. The server lets it be missing, so that a reader who opened the form
  // before the question was added can still send their application.
  const heardFrom = choice(answers, "heardFrom", "Answer for where you heard about us", false);
  if (heardFrom === HEARD_FROM_OTHER) {
    const where = cleanText(answers.heardFromOther).slice(0, HEARD_FROM_OTHER_MAX);
    cleaned.heardFrom = where ? `${HEARD_FROM_OTHER}: ${where}` : HEARD_FROM_OTHER;
  } else if (heardFrom) cleaned.heardFrom = heardFrom;
  const linkSource = cleanText(payload.linkSource ?? "").slice(0, 100).toLowerCase();
  if (linkSource && ![...LINK_SOURCES, "other"].includes(linkSource)) throw new ValidationError("Invalid link source.");
  if (payload.applicationId !== undefined && (typeof payload.applicationId !== "string" || payload.applicationId.length > 80)) {
    throw new ValidationError("Invalid application identifier.");
  }
  if (payload.honeypot !== undefined && typeof payload.honeypot !== "string") throw new ValidationError("Invalid request.");

  return {
    action: payload.action,
    step,
    applicationId: cleanText(payload.applicationId ?? ""),
    startedAt: Number(payload.startedAt) || 0,
    linkSource,
    honeypot: cleanText(payload.honeypot ?? ""),
    answers: cleaned,
  };
}

export function headerRowStatus(existingHeaders) {
  const cells = (existingHeaders ?? []).map((value) => String(value ?? "").trim());
  if (!cells.some(Boolean)) return "empty";
  if (HEADERS.every((header, index) => cells[index] === header)) return "current";
  // An older version of this site wrote the same columns without the newest ones at the end.
  const used = cells.length;
  if (used < HEADERS.length && cells.every((cell, index) => cell === HEADERS[index])) return "upgrade";
  return "different";
}

export function originIsAllowed(origin, env = {}) {
  if (!origin) return false;
  const clean = (value) => String(value || "").trim().replace(/\/$/, "");
  const allowed = new Set(String(env.SITE_ORIGIN || "").split(",").map(clean).filter(Boolean));
  for (const key of ["VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_BRANCH_URL", "VERCEL_URL"]) {
    if (env[key]) allowed.add(`https://${clean(env[key])}`);
  }
  if (allowed.has(clean(origin))) return true;
  return env.NODE_ENV !== "production" && !env.VERCEL && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

export function selectExistingApplication(rows, { applicationId, email }) {
  const targetId = cleanText(applicationId ?? "");
  const targetEmail = normalizeEmail(email);
  let matchingId;
  let matchingEmail;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    if (!matchingId && targetId && cleanText(row[0] ?? "") === targetId) matchingId = { rowNumber: index + 2, row };
    if (!matchingEmail && targetEmail && normalizeEmail(row[5] ?? "") === targetEmail) {
      matchingEmail = { rowNumber: index + 2, row };
    }
  }
  return matchingEmail || matchingId;
}

export function applicationRow({ existingRow = [], applicationId, now, status, answers, linkSource, step }) {
  const row = [...existingRow];
  while (row.length < HEADERS.length) row.push("");
  row[0] = row[0] || applicationId;
  row[1] = row[1] || now;
  row[2] = now;
  row[3] = status;

  const columnByAnswer = {
    firstName: 4,
    email: 5,
    lastBook: 6,
    booksPerMonth: 7,
    readingSlot: 8,
    commitment: 9,
    goal: 10,
    heardFrom: 11,
  };
  for (const [key, column] of Object.entries(columnByAnswer)) {
    if (answers[key] !== undefined) row[column] = answers[key];
  }
  row[12] = linkSource;
  if (answers.consent !== undefined) row[13] = answers.consent ? "TRUE" : "FALSE";
  // Keep the furthest step reached, so drop-off points stay visible in the sheet.
  if (step !== undefined) row[24] = Math.max(Number(row[24]) || 0, step);
  return row.slice(0, HEADERS.length);
}

// Out of 4: how much they read (0 to 2) and whether they can read every day (0 to 2).
export function autoScoreFormula(rowNumber) {
  return `=IF($F${rowNumber}="","",IF($H${rowNumber}="None right now",0,IF($H${rowNumber}="About 1",1,IF(OR($H${rowNumber}="2 to 3",$H${rowNumber}="4 or more"),2,0)))+IF(OR($J${rowNumber}="Yes, all 30 days",$J${rowNumber}="Yes, all 4 weeks"),2,IF(OR($J${rowNumber}="Most days",$J${rowNumber}="Probably 2 or 3 weeks"),1,0)))`;
}

export function totalScoreFormula(rowNumber) {
  return `=IF($F${rowNumber}="","",$O${rowNumber}+IF($P${rowNumber}="",0,$P${rowNumber})+IF($Q${rowNumber}="",0,$Q${rowNumber}))`;
}

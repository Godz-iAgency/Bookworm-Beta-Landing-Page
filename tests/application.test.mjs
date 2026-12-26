import test from "node:test";
import assert from "node:assert/strict";
import {
  APPLICATIONS_CLOSE_SERVER_AT,
  applicationsOpenOnServer,
  applicationsOpenForReader,
  HEADERS,
  LAST_COLUMN,
  TOTAL_STEPS,
  autoScoreFormula,
  CHOICE_FIELDS,
  headerRowStatus,
  originIsAllowed,
  ValidationError,
  applicationRow,
  normalizeEmail,
  selectExistingApplication,
  validatePayload,
} from "../lib/application.mjs";

const startingAnswers = { firstName: "Ada", email: " ADA@EXAMPLE.COM ", consent: true };

function payload(answers = startingAnswers, step = 1, action = "save") {
  return { action, step, applicationId: "app-one", linkSource: "tiktok", answers };
}

test("step one trims the name and normalizes the email", () => {
  const result = validatePayload(payload({ ...startingAnswers, firstName: "  Ada\u0000 " }));
  assert.equal(result.answers.firstName, "Ada");
  assert.equal(result.answers.email, "ada@example.com");
  assert.equal(result.answers.consent, true);
});

test("accepts a missing campaign source and rejects non-campaign values", () => {
  assert.equal(validatePayload({ ...payload(), linkSource: "" }).linkSource, "");
  assert.throws(() => validatePayload({ ...payload(), linkSource: "person@example.com" }), /Invalid link source/);
});

test("rejects missing email consent", () => {
  assert.throws(() => validatePayload(payload({ ...startingAnswers, consent: false })), ValidationError);
});

const answersToStepTwo = { ...startingAnswers, booksPerMonth: "About 1", commitment: "Yes, all 30 days", goal: "Lead and manage people" };

test("the application is two steps", () => {
  assert.equal(TOTAL_STEPS, 2);
  assert.throws(() => validatePayload(payload(startingAnswers, 3)), /Invalid application step/);
  assert.throws(() => validatePayload(payload(startingAnswers, 0)), /Invalid application step/);
  assert.throws(() => validatePayload(payload(answersToStepTwo, 1, "submit")), /final application step is required/);
});

test("step one needs only the name, email and consent, and rejects a whitespace-only name", () => {
  assert.equal(validatePayload(payload(startingAnswers, 1)).answers.booksPerMonth, undefined);
  assert.throws(() => validatePayload(payload({ ...startingAnswers, firstName: "   " }, 1)), /required/);
});

test("rejects invalid choice values", () => {
  assert.throws(() => validatePayload(payload({ ...answersToStepTwo, booksPerMonth: "A dozen" }, 2)), /valid books per month/);
  assert.throws(() => validatePayload(payload({ ...answersToStepTwo, commitment: "Maybe" }, 2)), /valid commitment/);
});

test("the goal is picked from a list", () => {
  assert.equal(validatePayload(payload({ ...answersToStepTwo, goal: "Sell, persuade or negotiate" }, 2)).answers.goal, "Sell, persuade or negotiate");
  assert.throws(() => validatePayload(payload({ ...answersToStepTwo, goal: "Sales" }, 2)), /valid goal/);
  assert.throws(() => validatePayload(payload({ ...answersToStepTwo, goal: "" }, 2)), /choose goal/i);
});

test("the three choosing questions are required to submit, and a complete application passes", () => {
  assert.throws(() => validatePayload(payload(startingAnswers, 2, "submit")), /choose books per month/i);
  assert.throws(() => validatePayload(payload({ ...startingAnswers, booksPerMonth: "About 1" }, 2, "submit")), /choose commitment/i);
  const done = validatePayload(payload(answersToStepTwo, 2, "submit"));
  assert.deepEqual({ ...done.answers }, { firstName: "Ada", email: "ada@example.com", consent: true, booksPerMonth: "About 1", commitment: "Yes, all 30 days", goal: "Lead and manage people" });
});

test("rejects unsupported answer keys, and ignores answers an older form asked", () => {
  assert.throws(() => validatePayload(payload({ ...startingAnswers, password: "secret" })), /unsupported field/);
  // A browser holding a draft from the longer form may still send these. They are accepted and dropped.
  const old = validatePayload(payload({ ...answersToStepTwo, lastBook: "Atomic Habits", readingSlot: "Morning", heardFrom: "TikTok" }, 2, "submit"));
  assert.equal(old.answers.lastBook, undefined);
  assert.equal(old.answers.readingSlot, undefined);
});

test("where they heard about us is saved, with their own words for Other", () => {
  const heard = (extra) => validatePayload(payload({ ...answersToStepTwo, ...extra }, 2, "submit")).answers.heardFrom;
  for (const place of ["Instagram", "Facebook", "TikTok", "LinkedIn"]) assert.equal(heard({ heardFrom: place }), place);
  assert.equal(heard({ heardFrom: "Other", heardFromOther: "  My teacher\u0000 " }), "Other: My teacher");
  assert.equal(heard({ heardFrom: "Other", heardFromOther: "=IMPORTXML(1)" }), "Other: =IMPORTXML(1)", "never the start of a cell, so never a formula");
  assert.equal(heard({ heardFrom: "Other" }), "Other");
  assert.equal(heard({ heardFrom: "Other", heardFromOther: "x".repeat(200) }).length, "Other: ".length + 80);
  assert.equal(heard({ heardFrom: "Facebook", heardFromOther: "left over" }), "Facebook", "a typed answer only counts with Other");
  assert.equal(heard({}), undefined, "a page opened before the question existed can still apply");
  assert.throws(() => heard({ heardFrom: "MySpace" }), /valid answer for where you heard/);
  const row = applicationRow({ applicationId: "a", now: "t", status: "Applied", answers: { heardFrom: "Other: My teacher" }, linkSource: "facebook", step: 2 });
  assert.equal(row[HEADERS.indexOf("Heard From")], "Other: My teacher");
  assert.equal(row[HEADERS.indexOf("Link Source")], "facebook");
});

test("a link can say which platform it was posted on", () => {
  for (const source of ["instagram", "facebook", "linkedin", "tiktok", "youtube", "qr", "other"]) {
    assert.equal(validatePayload({ ...payload(), linkSource: source }).linkSource, source);
  }
});

test("the Sheet's auto score is out of four: reading (0 to 2) plus commitment (0 to 2)", () => {
  const formula = autoScoreFormula(5);
  assert.match(formula, /\$H5/);
  assert.match(formula, /\$J5/);
  assert.doesNotMatch(formula, /\$I5/, "the reading-time column is no longer used");
  assert.equal((formula.match(/\(/g) ?? []).length, (formula.match(/\)/g) ?? []).length, "every bracket is closed");
  for (const [answer, points] of [["Yes, all 30 days", 2], ["Yes, all 4 weeks", 2], ["Most days", 1], ["Probably 2 or 3 weeks", 1], ["I am not sure yet", 0]]) {
    const [, two, one] = formula.match(/IF\(OR\((\$J5[^)]*)\),2,IF\(OR\((\$J5[^)]*)\),1,0\)\)/);
    assert.equal(two.includes(`"${answer}"`) ? 2 : one.includes(`"${answer}"`) ? 1 : 0, points, answer);
  }
});

test("answers to the earlier commitment question are still accepted, but no longer offered", () => {
  for (const commitment of ["Yes, all 4 weeks", "Probably 2 or 3 weeks"]) {
    assert.equal(validatePayload(payload({ ...answersToStepTwo, commitment }, 2)).answers.commitment, commitment);
    assert.ok(!CHOICE_FIELDS.commitment.includes(commitment));
  }
});

test("normalizes email for duplicate matching and returns the existing row", () => {
  const rows = [
    ["application-1", "2026-12-07T10:00:00.000Z", "2026-12-07T10:00:00.000Z", "Started", "Ada", "ada@example.com"],
    ["application-2", "2026-12-07T10:01:00.000Z", "2026-12-07T10:01:00.000Z", "Started", "Grace", "grace@example.com"],
  ];
  const match = selectExistingApplication(rows, { email: " ADA@Example.com ", applicationId: "new-id" });
  assert.equal(match.rowNumber, 2);
  assert.equal(match.row[0], "application-1");
  assert.equal(normalizeEmail(" ADA@Example.com "), "ada@example.com");
});

test("application ID match wins when the same applicant resumes a draft", () => {
  const rows = [["application-1", "", "", "Started", "Ada", "ada@example.com"]];
  const match = selectExistingApplication(rows, { email: "new@example.com", applicationId: "application-1" });
  assert.equal(match.rowNumber, 2);
  assert.equal(match.row[0], "application-1");
});

test("email match takes priority to avoid a second row when an applicant restarts", () => {
  const rows = [
    ["old-draft", "", "", "Started", "Ada", "old@example.com"],
    ["existing-email", "", "", "Applied", "Ada", "ada@example.com"],
  ];
  const match = selectExistingApplication(rows, { email: "ADA@example.com", applicationId: "old-draft" });
  assert.equal(match.rowNumber, 3);
  assert.equal(match.row[0], "existing-email");
});

test("reapplications preserve founder-entered scores, decisions, and notes", () => {
  const oldRow = Array(24).fill("");
  oldRow[0] = "application-1";
  oldRow[14] = 5;
  oldRow[15] = 2;
  oldRow[16] = 1;
  oldRow[17] = 8;
  oldRow[18] = "Selected";
  oldRow[23] = "Follow up";
  const row = applicationRow({
    existingRow: oldRow,
    applicationId: "application-1",
    now: "2026-12-07T12:00:00.000Z",
    status: "Applied",
    answers: { firstName: "Ada", email: "ada@example.com", consent: true },
    linkSource: "youtube",
  });
  assert.equal(row[14], 5);
  assert.equal(row[15], 2);
  assert.equal(row[16], 1);
  assert.equal(row[17], 8);
  assert.equal(row[18], "Selected");
  assert.equal(row[23], "Follow up");
});

test("records the furthest step reached without moving backward", () => {
  const first = applicationRow({ applicationId: "a", now: "t1", status: "Started", answers: {}, linkSource: "", step: 2 });
  assert.equal(first[24], 2);
  const later = applicationRow({ existingRow: first, applicationId: "a", now: "t2", status: "Started", answers: {}, linkSource: "", step: 1 });
  assert.equal(later[24], 2);
  assert.equal(HEADERS[24], "Last Step Saved");
  assert.equal(LAST_COLUMN, "Y");
});

test("header row status accepts the older 24-column header and rejects other headers", () => {
  assert.equal(headerRowStatus([]), "empty");
  assert.equal(headerRowStatus(HEADERS), "current");
  assert.equal(headerRowStatus(HEADERS.slice(0, 24)), "upgrade");
  assert.equal(headerRowStatus(["Name", "Email"]), "different");
});

test("allows the configured domain, Vercel URLs, and no unknown origins", () => {
  const env = { NODE_ENV: "production", VERCEL: "1", SITE_ORIGIN: "https://join.example.com/, https://www.example.com", VERCEL_PROJECT_PRODUCTION_URL: "bookworm.vercel.app", VERCEL_URL: "bookworm-abc.vercel.app" };
  assert.equal(originIsAllowed("https://join.example.com", env), true);
  assert.equal(originIsAllowed("https://www.example.com", env), true);
  assert.equal(originIsAllowed("https://bookworm.vercel.app", env), true);
  assert.equal(originIsAllowed("https://bookworm-abc.vercel.app", env), true);
  assert.equal(originIsAllowed("https://evil.example", env), false);
  assert.equal(originIsAllowed("http://localhost:5173", env), false);
  assert.equal(originIsAllowed("http://localhost:5173", { NODE_ENV: "development" }), true);
  assert.equal(originIsAllowed(undefined, env), false);
});

test("applications close at the end of January 13, 2027", () => {
  assert.equal(applicationsOpenForReader(new Date(2027, 0, 13, 23, 59, 59).getTime()), true);
  assert.equal(applicationsOpenForReader(new Date(2027, 0, 14, 0, 0, 0).getTime()), false);
  assert.equal(APPLICATIONS_CLOSE_SERVER_AT, Date.UTC(2027, 0, 14, 12, 0, 0));
  // Midnight starting January 14 in Hawaii, the last US time zone, is 10:00 UTC: still open on the server.
  assert.equal(applicationsOpenOnServer(Date.UTC(2027, 0, 14, 9, 59, 0)), true);
  assert.equal(applicationsOpenOnServer(Date.UTC(2027, 0, 14, 12, 0, 0)), false);
  assert.equal(applicationsOpenOnServer(Date.UTC(2027, 0, 20)), false);
});

test("after the close the server refuses a save before touching anything", async () => {
  const { handler } = await import("../api/application.mjs");
  const realNow = Date.now;
  Date.now = () => Date.UTC(2027, 0, 15);
  try {
    let status = 0;
    let body = "";
    const res = { setHeader() {}, end(text) { body = text; }, set statusCode(code) { status = code; }, get statusCode() { return status; } };
    const req = {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
      socket: { remoteAddress: "127.0.0.1" },
      body: { action: "save", step: 1, answers: { firstName: "A", email: "a@example.com", consent: true } },
    };
    await handler(req, res);
    assert.equal(status, 410);
    assert.match(JSON.parse(body).message, /closed on January 13/);
  } finally {
    Date.now = realNow;
  }
});


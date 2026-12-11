import test from "node:test";
import assert from "node:assert/strict";
import {
  APPLICATIONS_CLOSE_SERVER_AT,
  applicationsOpenOnServer,
  applicationsOpenForReader,
  HEADERS,
  LAST_COLUMN,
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

test("rejects invalid choice values", () => {
  const answers = { ...startingAnswers, lastBook: "A book", booksPerMonth: "A dozen" };
  assert.throws(() => validatePayload(payload(answers, 3)), /valid books per month/);
});

test("enforces text length limits and rejects whitespace-only answers", () => {
  assert.throws(() => validatePayload(payload({ ...startingAnswers, lastBook: "  " }, 2)), /required/);
  assert.throws(() => validatePayload(payload({ ...startingAnswers, lastBook: "ab" }, 2)), /between 3 and 300/);
  assert.throws(() => validatePayload(payload({ ...startingAnswers, lastBook: `a${"b".repeat(300)}` }, 2)), /between 3 and 300/);
});

test("rejects unsupported answer keys and invalid final source", () => {
  assert.throws(() => validatePayload(payload({ ...startingAnswers, password: "secret" })), /unsupported field/);
  const answers = { ...startingAnswers, lastBook: "A book", booksPerMonth: "About 1", readingSlot: "Morning", commitment: "Yes, all 4 weeks", goal: "Lead and manage people", heardFrom: "Discord" };
  assert.throws(() => validatePayload(payload(answers, 7, "submit")), /valid how you heard about bookworm/i);
});

test("requires all seven answers before submit", () => {
  assert.throws(() => validatePayload(payload(startingAnswers, 7, "submit")), /Last book is required/);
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
  const first = applicationRow({ applicationId: "a", now: "t1", status: "Started", answers: {}, linkSource: "", step: 4 });
  assert.equal(first[24], 4);
  const later = applicationRow({ existingRow: first, applicationId: "a", now: "t2", status: "Started", answers: {}, linkSource: "", step: 2 });
  assert.equal(later[24], 4);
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

test("applications close at the end of December 28, 2026", () => {
  assert.equal(applicationsOpenForReader(new Date(2026, 11, 28, 23, 59, 59).getTime()), true);
  assert.equal(applicationsOpenForReader(new Date(2026, 11, 29, 0, 0, 0).getTime()), false);
  assert.equal(APPLICATIONS_CLOSE_SERVER_AT, Date.UTC(2026, 11, 29, 12, 0, 0));
  // Midnight starting December 29 in Hawaii, the last US time zone, is 10:00 UTC: still open on the server.
  assert.equal(applicationsOpenOnServer(Date.UTC(2026, 11, 29, 9, 59, 0)), true);
  assert.equal(applicationsOpenOnServer(Date.UTC(2026, 11, 29, 12, 0, 0)), false);
  assert.equal(applicationsOpenOnServer(Date.UTC(2027, 0, 5)), false);
});

test("after the close the server refuses a save before touching anything", async () => {
  const { handler } = await import("../api/application.mjs");
  const realNow = Date.now;
  Date.now = () => Date.UTC(2026, 11, 30);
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
    assert.match(JSON.parse(body).message, /closed on December 28/);
  } finally {
    Date.now = realNow;
  }
});

test("the goal is picked from a list, like the other choice questions", () => {
  const base = { ...startingAnswers, lastBook: "A book", booksPerMonth: "About 1", readingSlot: "Morning", commitment: "Yes, all 4 weeks" };
  assert.equal(validatePayload(payload({ ...base, goal: "Sell, persuade or negotiate" }, 6)).answers.goal, "Sell, persuade or negotiate");
  assert.throws(() => validatePayload(payload({ ...base, goal: "Sales" }, 6)), /valid goal/);
  assert.throws(() => validatePayload(payload({ ...base, goal: "" }, 6)), /choose goal/i);
  assert.equal(validatePayload(payload(base, 5)).answers.goal, undefined, "not needed before step 6");
});

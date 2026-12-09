import test from "node:test";
import assert from "node:assert/strict";
import {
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
  const answers = { ...startingAnswers, lastBook: "A book", booksPerMonth: "About 1", readingSlot: "Morning", commitment: "Yes, all 4 weeks", goal: "Build a steady daily reading habit", heardFrom: "Discord" };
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

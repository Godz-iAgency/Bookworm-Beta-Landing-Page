import { randomUUID, createSign } from "node:crypto";
import {
  HEADERS,
  LAST_COLUMN,
  ValidationError,
  headerRowStatus,
  originIsAllowed,
  applicationRow,
  applicationsOpenOnServer,
  APPLICATIONS_CLOSED_MESSAGE,
  autoScoreFormula,
  selectExistingApplication,
  totalScoreFormula,
  validatePayload,
} from "../lib/application.mjs";

const SHEET_NAME = "Applications";
const SHEET_RANGE = "'Applications'";
const DECISIONS = ["Selected", "Backup", "Waitlist", "Declined"];
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX = 30;
const requestsByIp = new Map();
let accessTokenCache;
let writeQueue = Promise.resolve();
let sheetInitialized = false;

function json(res, statusCode, body, headers = {}) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.end(JSON.stringify(body));
}

function originAllowed(req) {
  return originIsAllowed(req.headers.origin, process.env);
}

function consumeRateLimit(ip) {
  const now = Date.now();
  const old = (requestsByIp.get(ip) || []).filter((time) => now - time < RATE_LIMIT_WINDOW_MS);
  if (old.length >= RATE_LIMIT_MAX) return false;
  old.push(now);
  requestsByIp.set(ip, old);
  if (requestsByIp.size > 5000) {
    for (const [key, times] of requestsByIp) {
      if (!times.some((time) => now - time < RATE_LIMIT_WINDOW_MS)) requestsByIp.delete(key);
    }
  }
  return true;
}

function requiredEnvironment() {
  const missing = ["GOOGLE_SHEETS_CLIENT_EMAIL", "GOOGLE_SHEETS_PRIVATE_KEY", "GOOGLE_SHEETS_SPREADSHEET_ID"].filter((key) => !process.env[key]);
  if (missing.length) {
    const error = new Error("Applications are not open yet. Please try again later.");
    error.statusCode = 503;
    error.missingEnvironment = missing;
    throw error;
  }
}

const base64url = (input) => Buffer.from(input).toString("base64url");

async function googleAccessToken() {
  if (accessTokenCache && accessTokenCache.expiresAt > Date.now() + 60_000) return accessTokenCache.value;
  const nowSeconds = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({
    iss: process.env.GOOGLE_SHEETS_CLIENT_EMAIL,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  const privateKey = process.env.GOOGLE_SHEETS_PRIVATE_KEY.replace(/\\n/g, "\n");
  const signature = createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url");
  const assertion = `${unsigned}.${signature}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.access_token) throw new Error("Google Sheets authentication failed. Check the service account settings.");
  accessTokenCache = { value: result.access_token, expiresAt: Date.now() + (result.expires_in || 3600) * 1000 };
  return accessTokenCache.value;
}

async function sheetsRequest(path, { method = "GET", body, token } = {}) {
  const auth = token || await googleAccessToken();
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(process.env.GOOGLE_SHEETS_SPREADSHEET_ID)}${path}`, {
    method,
    headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(response.status === 403
      ? "The spreadsheet is not shared with the Bookworm service account yet."
      : response.status === 404 ? "The spreadsheet ID could not be found." : "Google Sheets could not save this application.");
    error.statusCode = response.status === 429 ? 503 : 502;
    throw error;
  }
  return result;
}

function encodedRange(range) {
  return encodeURIComponent(range).replace(/%21/g, "!");
}

async function valuesGet(range) {
  return sheetsRequest(`/values/${encodedRange(range)}`);
}

async function valuesUpdate(range, values, inputOption = "RAW") {
  return sheetsRequest(`/values/${encodedRange(range)}?valueInputOption=${inputOption}`, {
    method: "PUT",
    body: { majorDimension: "ROWS", values },
  });
}

async function valuesAppend(range, values) {
  return sheetsRequest(`/values/${encodedRange(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: "POST",
    body: { majorDimension: "ROWS", values },
  });
}

async function valuesBatchUpdate(data) {
  return sheetsRequest("/values:batchUpdate", { method: "POST", body: { valueInputOption: "USER_ENTERED", data } });
}

async function formatSheet(sheetId, hasFilter) {
  const requests = [
    { updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: "gridProperties.frozenRowCount" } },
    { repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: HEADERS.length }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: "userEnteredFormat.textFormat.bold" } },
    { setDataValidation: { range: { sheetId, startRowIndex: 1, endRowIndex: 1000, startColumnIndex: 18, endColumnIndex: 19 }, rule: { condition: { type: "ONE_OF_LIST", values: DECISIONS.map((value) => ({ userEnteredValue: value })) }, strict: true, showCustomUi: true } } },
  ];
  if (!hasFilter) requests.push({ setBasicFilter: { filter: { range: { sheetId, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: HEADERS.length } } } });
  await sheetsRequest(":batchUpdate", { method: "POST", body: { requests } });
}

async function ensureApplicationsSheet() {
  let spreadsheet = await sheetsRequest("?fields=sheets(properties(sheetId,title,gridProperties(frozenRowCount,columnCount)),basicFilter)");
  let sheet = spreadsheet.sheets?.find((item) => item.properties.title === SHEET_NAME);
  if (!sheet) {
    try {
      await sheetsRequest(":batchUpdate", { method: "POST", body: { requests: [{ addSheet: { properties: { title: SHEET_NAME, gridProperties: { rowCount: 1000, columnCount: HEADERS.length, frozenRowCount: 1 } } } }] } });
    } catch {
      // A simultaneous first request can create the tab. Fetch again below.
    }
    spreadsheet = await sheetsRequest("?fields=sheets(properties(sheetId,title,gridProperties(frozenRowCount,columnCount)),basicFilter)");
    sheet = spreadsheet.sheets?.find((item) => item.properties.title === SHEET_NAME);
  }
  if (!sheet) throw new Error("Could not create the Applications tab.");

  const headerResult = await valuesGet(`${SHEET_RANGE}!A1:${LAST_COLUMN}1`);
  const headerStatus = headerRowStatus(headerResult.values?.[0]);
  const columnCount = sheet.properties.gridProperties?.columnCount || 0;
  if (columnCount && columnCount < HEADERS.length) {
    await sheetsRequest(":batchUpdate", { method: "POST", body: { requests: [{ appendDimension: { sheetId: sheet.properties.sheetId, dimension: "COLUMNS", length: HEADERS.length - columnCount } }] } });
  }
  if (headerStatus === "empty" || headerStatus === "upgrade") {
    await valuesUpdate(`${SHEET_RANGE}!A1:${LAST_COLUMN}1`, [HEADERS]);
    if (headerStatus === "upgrade") sheetInitialized = false;
  } else if (headerStatus === "different") {
    throw new Error("The Applications tab has a different header row. Keep the existing data and make its first row match the supplied header list.");
  }
  if (!sheetInitialized) {
    await formatSheet(sheet.properties.sheetId, Boolean(sheet.basicFilter));
    sheetInitialized = true;
  }
  return sheet.properties.sheetId;
}

async function writeApplication(application) {
  const sheetId = await ensureApplicationsSheet();
  const rows = (await valuesGet(`${SHEET_RANGE}!A2:F`)).values || [];
  const existing = selectExistingApplication(rows, {
    applicationId: application.applicationId,
    email: application.answers.email,
  });
  const now = new Date().toISOString();
  let existingRow = existing?.row || [];
  if (existing) {
    const fullRow = await valuesGet(`${SHEET_RANGE}!A${existing.rowNumber}:${LAST_COLUMN}${existing.rowNumber}`);
    existingRow = fullRow.values?.[0] || existing.row;
  }
  const applicationId = existingRow?.[0] || application.applicationId || randomUUID();
  const values = applicationRow({
    existingRow,
    applicationId,
    now,
    status: application.action === "submit" ? "Applied" : "Started",
    answers: application.answers,
    linkSource: application.linkSource,
    step: application.step,
  });

  let rowNumber = existing?.rowNumber;
  if (rowNumber) await valuesUpdate(`${SHEET_RANGE}!A${rowNumber}:${LAST_COLUMN}${rowNumber}`, [values], "RAW");
  else {
    const appended = await valuesAppend(`${SHEET_RANGE}!A:${LAST_COLUMN}`, [values]);
    const updatedRange = appended.updates?.updatedRange || "";
    rowNumber = Number(updatedRange.match(/!A(\d+):[A-Z]+\d+$/)?.[1]);
    if (!Number.isInteger(rowNumber) || rowNumber < 2) throw new Error("The new application row could not be confirmed.");
  }
  await valuesBatchUpdate([
    { range: `${SHEET_RANGE}!O${rowNumber}`, values: [[autoScoreFormula(rowNumber)]] },
    { range: `${SHEET_RANGE}!R${rowNumber}`, values: [[totalScoreFormula(rowNumber)]] },
  ]);

  return { applicationId, duplicate: Boolean(existing), sheetId };
}

function limitedApplicationWrite(application) {
  const operation = writeQueue.then(() => writeApplication(application));
  writeQueue = operation.catch(() => undefined);
  return operation;
}

export async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { message: "Use POST to save an application." }, { Allow: "POST" });
  if (!originAllowed(req)) return json(res, 403, { message: "This request origin is not allowed." });
  if (!applicationsOpenOnServer()) return json(res, 410, { message: APPLICATIONS_CLOSED_MESSAGE });
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const ip = forwarded || req.socket?.remoteAddress || "unknown";
  if (!consumeRateLimit(ip)) return json(res, 429, { message: "Too many attempts from this connection. Please wait a little and try again." });

  try {
    const application = validatePayload(req.body);
    if (application.honeypot) return json(res, 200, { ok: true, applicationId: application.applicationId || randomUUID() });
    if (application.action === "submit" && application.startedAt && Date.now() - application.startedAt < 10_000) {
      return json(res, 400, { message: "Please take a moment to review your answers, then try again." });
    }
    requiredEnvironment();
    const result = await limitedApplicationWrite(application);
    return json(res, 200, { ok: true, applicationId: result.applicationId });
  } catch (error) {
    const status = error instanceof ValidationError ? 400 : error.statusCode || 500;
    const message = status === 500 ? "We could not save that step. Please try again in a moment." : error.message;
    return json(res, status, { message });
  }
}

export default handler;

import { getSheetsClient, getDriveClient } from "../config/googleAuth.js";
import { escapeForQuery } from "../utils/query.js";

const SHEET_NAME = process.env.GOOGLE_SIGNUP_SHEET_NAME || "Salon Signups";
const TAB_NAME = "Signups";
const SHARED_DRIVE_ID = process.env.GOOGLE_SHARED_DRIVE_ID || undefined;
const ROOT_FOLDER_ID = process.env.DRIVE_ROOT_FOLDER_ID || undefined;

// Column order == header row order. Keep these in sync with appendSignup().
export const SIGNUP_COLUMNS = [
  "Signup Date",
  "Full Name",
  "Email",
  "Phone",
  "Date of Birth",
  "Gender",
  "Preferred Location",
  "Preferred Stylist",
  "Hair Type",
  "Skin Type",
  "Allergies / Sensitivities",
  "Referral Source",
  "Marketing Consent",
  "Notes",
];

let cachedSpreadsheetId = null;

function driveScopeParams() {
  const params = { supportsAllDrives: true, includeItemsFromAllDrives: true };
  if (SHARED_DRIVE_ID) {
    params.corpora = "drive";
    params.driveId = SHARED_DRIVE_ID;
  }
  return params;
}

async function findSpreadsheetId() {
  const drive = await getDriveClient();
  const parentId = ROOT_FOLDER_ID || SHARED_DRIVE_ID;
  const parentClause = parentId ? ` and '${escapeForQuery(parentId)}' in parents` : "";
  const q = `mimeType='application/vnd.google-apps.spreadsheet' and name='${escapeForQuery(
    SHEET_NAME
  )}' and trashed=false${parentClause}`;

  const { data } = await drive.files.list({
    q,
    fields: "files(id, name)",
    pageSize: 5,
    ...driveScopeParams(),
  });

  return data.files && data.files.length > 0 ? data.files[0].id : null;
}

async function createSpreadsheet() {
  const sheets = await getSheetsClient();
  const { data } = await sheets.spreadsheets.create({
    requestBody: {
      properties: { title: SHEET_NAME },
      sheets: [{ properties: { title: TAB_NAME } }],
    },
    fields: "spreadsheetId",
  });

  const spreadsheetId = data.spreadsheetId;

  // Write header row + a bit of formatting so it's immediately usable.
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `${TAB_NAME}!A1`,
    valueInputOption: "RAW",
    requestBody: { values: [SIGNUP_COLUMNS] },
  });

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          repeatCell: {
            range: { sheetId: 0, startRowIndex: 0, endRowIndex: 1 },
            cell: { userEnteredFormat: { textFormat: { bold: true } } },
            fields: "userEnteredFormat.textFormat.bold",
          },
        },
        {
          updateSheetProperties: {
            properties: { sheetId: 0, gridProperties: { frozenRowCount: 1 } },
            fields: "gridProperties.frozenRowCount",
          },
        },
      ],
    },
  });

  // If a root/shared drive folder is configured, move the newly created
  // spreadsheet into it (spreadsheets.create always lands in the service
  // account's own Drive root otherwise).
  const parentId = ROOT_FOLDER_ID || SHARED_DRIVE_ID;
  if (parentId) {
    const drive = await getDriveClient();
    await drive.files.update({
      fileId: spreadsheetId,
      addParents: parentId,
      fields: "id, parents",
      ...driveScopeParams(),
    });
  }

  return spreadsheetId;
}

/**
 * Returns the id of the signups spreadsheet, creating it (with header row)
 * the first time it's needed. Cached in-process after the first lookup.
 */
export async function getOrCreateSignupSpreadsheetId() {
  if (cachedSpreadsheetId) return cachedSpreadsheetId;

  const existingId = await findSpreadsheetId();
  cachedSpreadsheetId = existingId || (await createSpreadsheet());
  return cachedSpreadsheetId;
}

/**
 * Appends one signup row. `entry` keys should map to SIGNUP_COLUMNS order;
 * missing fields are written as blank cells.
 */
export async function appendSignup(entry) {
  const spreadsheetId = await getOrCreateSignupSpreadsheetId();
  const sheets = await getSheetsClient();

  const row = [
    entry.signupDate || new Date().toISOString(),
    entry.fullName || "",
    entry.email || "",
    entry.phone || "",
    entry.dateOfBirth || "",
    entry.gender || "",
    entry.preferredLocation || "",
    entry.preferredStylist || "",
    entry.hairType || "",
    entry.skinType || "",
    entry.allergies || "",
    entry.referralSource || "",
    entry.marketingConsent === true || entry.marketingConsent === "true" ? "Yes" : "No",
    entry.notes || "",
  ];

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${TAB_NAME}!A1`,
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: [row] },
  });

  return { spreadsheetId };
}

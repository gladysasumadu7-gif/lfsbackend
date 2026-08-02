import { google } from "googleapis";

const SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets",
];

let authClientPromise = null;

/**
 * Builds a single, cached GoogleAuth instance for the whole process.
 * Supports two ways of providing credentials:
 *  1. GOOGLE_CLIENT_EMAIL + GOOGLE_PRIVATE_KEY (inline, good for platforms with no file mounting)
 *  2. GOOGLE_APPLICATION_CREDENTIALS pointing at a service account JSON file (default googleapis behavior)
 */
function buildAuth() {
  const { GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY } = process.env;

  if (GOOGLE_CLIENT_EMAIL && GOOGLE_PRIVATE_KEY) {
    return new google.auth.GoogleAuth({
      credentials: {
        client_email: GOOGLE_CLIENT_EMAIL,
        // .env files can't hold real newlines, so keys are stored with literal \n
        private_key: GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
      },
      scopes: SCOPES,
    });
  }

  // Falls back to GOOGLE_APPLICATION_CREDENTIALS env var (a file path) automatically.
  return new google.auth.GoogleAuth({ scopes: SCOPES });
}

export function getAuth() {
  if (!authClientPromise) {
    authClientPromise = buildAuth().getClient();
  }
  return authClientPromise;
}

export async function getDriveClient() {
  const auth = await getAuth();
  return google.drive({ version: "v3", auth });
}

export async function getSheetsClient() {
  const auth = await getAuth();
  return google.sheets({ version: "v4", auth });
}

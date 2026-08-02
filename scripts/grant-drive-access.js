import "dotenv/config";
import http from "http";
import { google } from "googleapis";

const PORT = 8787;
const REDIRECT_URI = `http://localhost:${PORT}/oauth2callback`;

const { OAUTH_CLIENT_ID, OAUTH_CLIENT_SECRET, FOLDER_ID, SERVICE_ACCOUNT_EMAIL } = process.env;

function requireEnv(name, value) {
  if (!value) {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
}
requireEnv("OAUTH_CLIENT_ID", OAUTH_CLIENT_ID);
requireEnv("OAUTH_CLIENT_SECRET", OAUTH_CLIENT_SECRET);
requireEnv("FOLDER_ID", FOLDER_ID);
requireEnv("SERVICE_ACCOUNT_EMAIL", SERVICE_ACCOUNT_EMAIL);

const oauth2Client = new google.auth.OAuth2(OAUTH_CLIENT_ID, OAUTH_CLIENT_SECRET, REDIRECT_URI);

const authUrl = oauth2Client.generateAuthUrl({
  access_type: "offline",
  scope: ["https://www.googleapis.com/auth/drive"],
  prompt: "consent",
});

console.log("\nOpen this URL, log in as the Google account that owns the folder, and approve access:\n");
console.log(authUrl);
console.log("\nWaiting for you to complete the sign-in...\n");

const server = http.createServer(async (req, res) => {
  if (!req.url.startsWith("/oauth2callback")) {
    res.writeHead(404);
    res.end();
    return;
  }

  const url = new URL(req.url, REDIRECT_URI);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");

  if (error) {
    res.writeHead(400, { "Content-Type": "text/html" });
    res.end(`<h2>Authorization failed: ${error}</h2>You can close this tab.`);
    server.close();
    console.error("Authorization failed:", error);
    process.exit(1);
  }

  try {
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    const drive = google.drive({ version: "v3", auth: oauth2Client });

    const permission = await drive.permissions.create({
      fileId: FOLDER_ID,
      supportsAllDrives: true,
      sendNotificationEmail: false,
      requestBody: {
        type: "user",
        role: "writer",
        emailAddress: SERVICE_ACCOUNT_EMAIL,
      },
    });

    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<h2>Done! The service account now has access.</h2>You can close this tab.");

    console.log(`Success. Granted ${SERVICE_ACCOUNT_EMAIL} "writer" access to folder ${FOLDER_ID}.`);
    console.log("Permission id:", permission.data.id);
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/html" });
    res.end("<h2>Something went wrong.</h2>Check the terminal for details.");
    console.error("Failed to grant access:", err.response?.data || err.message);
  } finally {
    server.close();
    process.exit(0);
  }
});

server.listen(PORT, () => {
  // Server is up, waiting for the OAuth redirect after the user approves access.
});
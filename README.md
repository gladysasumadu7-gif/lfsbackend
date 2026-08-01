# lfseffect-backend

Express backend that uploads/reads files & folders to/from Google Drive for
your salon app, proxies file bytes so your frontend never sees a Google URL,
and logs signups to a Google Sheet (auto-created if it doesn't exist).

## 1. Google Cloud setup (do this first)

1. In [Google Cloud Console](https://console.cloud.google.com/), create/select a project.
2. Enable **Google Drive API** and **Google Sheets API**.
3. Create a **Service Account** (IAM & Admin → Service Accounts).
4. Create a JSON key for it and download it as `service-account.json`.
5. **Important — storage quota gotcha:** service accounts have 0 bytes of
   personal Drive storage. You have two options:
   - **Recommended:** Use a **Shared Drive** (Google Workspace). Create a
     Shared Drive, add the service account's email (looks like
     `xxx@your-project.iam.gserviceaccount.com`) as a **Content Manager**,
     and put `lfseffect` and any other folders inside it. Set
     `GOOGLE_SHARED_DRIVE_ID` in `.env` to that Shared Drive's ID (found in
     its URL).
   - **Alternative (personal Gmail/Drive, no Workspace):** Share a specific
     folder in your own Drive with the service account email as **Editor**.
     New files created there are billed against your quota, not the service
     account's, so uploads work — but the service account still can't create
     brand-new top-level items outside a shared parent. Set
     `DRIVE_ROOT_FOLDER_ID` to that folder's ID and keep `lfseffect` and the
     signup sheet inside it.
6. Either:
   - Put `service-account.json` in the project root and set
     `GOOGLE_APPLICATION_CREDENTIALS=./service-account.json` in `.env`, **or**
   - Copy the `client_email` and `private_key` from the JSON into
     `GOOGLE_CLIENT_EMAIL` / `GOOGLE_PRIVATE_KEY` in `.env` (useful for hosts
     where you can't upload a file, e.g. many PaaS dashboards). Keep the
     `\n` escapes as-is in the private key string.

## 2. Install & run

```bash
npm install
cp .env.example .env   # then fill in the Google auth values above
npm start               # http://localhost:5175
```

`npm run dev` uses `node --watch` for auto-restart during development.

## 3. Endpoints

### Uploads
- `POST /api/upload` — multipart form, field `file`. Optional `folderName`
  field (default: `uploads`, created automatically if missing).
- `POST /api/upload/batch` — multipart form, field `files` (multiple).
  Optional `relativePaths` field: a JSON array of strings the same length as
  `files`, e.g. `["gallery/jane/1.jpg", "gallery/jane/2.jpg"]`, used to
  recreate a folder structure in Drive — this is how you support uploading
  an entire folder from the browser (`<input webkitdirectory>` gives you
  each file's `webkitRelativePath`, send those as `relativePaths`).

Both return file objects shaped like:
```json
{ "id": "1AbC...", "name": "photo.jpg", "mimeType": "image/jpeg", "url": "/api/files/1AbC..." }
```
`url` is the only thing your frontend should ever use — it's an opaque,
same-origin path, not a Google link.

### Reading files (proxied — no Drive links ever hit the client)
- `GET /api/files/:id` — streams the raw file bytes with the right
  `Content-Type`. Supports `Range` requests, so `<video>` seeking/scrubbing
  works normally.
- `GET /api/files/:id/info` — metadata only (name, mimeType, size, etc).
- `GET /api/lfseffect/images` — finds the folder named `lfseffect` (change
  via `LFSEFFECT_FOLDER_NAME` env var) and returns every image/video in it,
  each with a ready-to-use proxied `url`.
- `GET /api/folders/:id/contents` — lists a folder's direct children
  (files + subfolders), if you need to browse folder structure generically.

### Signups
- `POST /api/signup` — JSON body. Appends a row to the "Salon Signups"
  spreadsheet (name configurable via `GOOGLE_SIGNUP_SHEET_NAME`), creating
  the spreadsheet with headers the first time it's called.

  Required: `fullName`, `email`, `phone`.
  Optional (salon-specific): `dateOfBirth`, `gender`, `preferredLocation`,
  `preferredStylist`, `hairType`, `skinType`, `allergies`, `referralSource`,
  `marketingConsent` (boolean), `notes`.

## 4. Frontend usage example

```js
// Uploading
const form = new FormData();
form.append("file", fileInput.files[0]);
const { file } = await fetch("http://localhost:5175/api/upload", {
  method: "POST",
  body: form,
}).then((r) => r.json());

// Rendering — always use the proxied url, never a Drive link
<img src={`http://localhost:5175${file.url}`} />

// Gallery
const { files } = await fetch("http://localhost:5175/api/lfseffect/images").then((r) => r.json());
```

## 5. Notes for production

- Set `CORS_ORIGINS` in `.env` to your real frontend domain(s) — a wildcard
  is used only if you leave it blank, which is fine for local dev but you
  should lock it down before going live.
- `MAX_UPLOAD_SIZE_MB` (default 200) caps individual file size — bump it if
  you expect longer salon videos.
- Folder ID lookups (like `lfseffect`) are cached in-memory for 5 minutes
  (`node-cache`) so repeated gallery loads don't re-hit the Drive API every
  time. Restart the server or wait 5 minutes if you rename a folder.
- Everything here uses a single service account with full Drive/Sheets
  scope. If you later need per-user Google accounts (OAuth) instead of one
  shared service account, that's a different auth flow — happy to add it if
  your use case grows into that.
# lfsbackend

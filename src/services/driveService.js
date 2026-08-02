import { Readable } from "stream";
import NodeCache from "node-cache";
import { getDriveClient } from "../config/googleAuth.js";
import { escapeForQuery } from "../utils/query.js";

const FOLDER_MIME = "application/vnd.google-apps.folder";

// Cache folder id lookups for a few minutes so we're not hitting Drive's API
// on every single request for folders that basically never move.
const folderCache = new NodeCache({ stdTTL: 300, checkperiod: 60 });

const SHARED_DRIVE_ID = process.env.GOOGLE_SHARED_DRIVE_ID || undefined;
const ROOT_FOLDER_ID = process.env.DRIVE_ROOT_FOLDER_ID || undefined;

/**
 * Extra params required so the API behaves correctly whether the content
 * lives in a Shared Drive or a regular My Drive folder shared with the
 * service account.
 */
function driveScopeParams() {
  const params = {
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  };
  if (SHARED_DRIVE_ID) {
    params.corpora = "drive";
    params.driveId = SHARED_DRIVE_ID;
  }
  return params;
}

function effectiveRootParent() {
  return ROOT_FOLDER_ID || SHARED_DRIVE_ID || undefined;
}

/**
 * Finds a folder by exact name under a given parent (or the configured root).
 * Returns null if not found. Throws if more than one match exists, so we
 * never silently pick the wrong folder.
 */
export async function findFolderByName(name, parentId = effectiveRootParent()) {
  const cacheKey = `folder:${parentId || "root"}:${name}`;
  const cached = folderCache.get(cacheKey);
  if (cached) return cached;

  const drive = await getDriveClient();
  const parentClause = parentId ? ` and '${escapeForQuery(parentId)}' in parents` : "";
  const q = `mimeType='${FOLDER_MIME}' and name='${escapeForQuery(name)}' and trashed=false${parentClause}`;

  const { data } = await drive.files.list({
    q,
    fields: "files(id, name, parents)",
    pageSize: 10,
    ...driveScopeParams(),
  });

  if (!data.files || data.files.length === 0) return null;
  if (data.files.length > 1) {
    throw new Error(
      `Multiple folders named "${name}" found under the same parent. Please rename so there's only one.`
    );
  }

  const folder = data.files[0];
  folderCache.set(cacheKey, folder);
  return folder;
}

/**
 * Finds a folder by name, creating it if it doesn't exist yet.
 */
export async function ensureFolder(name, parentId = effectiveRootParent()) {
  const existing = await findFolderByName(name, parentId);
  if (existing) return existing;

  const drive = await getDriveClient();
  const requestBody = {
    name,
    mimeType: FOLDER_MIME,
    ...(parentId ? { parents: [parentId] } : {}),
  };

  const { data } = await drive.files.create({
    requestBody,
    fields: "id, name, parents",
    ...driveScopeParams(),
  });

  folderCache.set(`folder:${parentId || "root"}:${name}`, data);
  return data;
}

/**
 * Ensures a nested folder path exists (e.g. ["clients", "jane-doe", "before-after"])
 * and returns the id of the deepest folder. Used for folder uploads from the client.
 */
export async function ensureFolderPath(segments, rootParentId = effectiveRootParent()) {
  let parentId = rootParentId;
  for (const segment of segments) {
    if (!segment) continue;
    const folder = await ensureFolder(segment, parentId);
    parentId = folder.id;
  }
  return parentId;
}

/**
 * Lists image/video files inside a folder (non-recursive, excludes trashed and subfolders).
 */
export async function listMediaInFolder(folderId, { pageSize = 200 } = {}) {
  const drive = await getDriveClient();
  const q = `'${escapeForQuery(folderId)}' in parents and trashed=false and (mimeType contains 'image/' or mimeType contains 'video/')`;

  const files = [];
  let pageToken;
  do {
    const { data } = await drive.files.list({
      q,
      fields: "nextPageToken, files(id, name, mimeType, size, createdTime, imageMediaMetadata, videoMediaMetadata)",
      pageSize,
      pageToken,
      orderBy: "createdTime desc",
      ...driveScopeParams(),
    });
    files.push(...(data.files || []));
    pageToken = data.nextPageToken;
  } while (pageToken);

  return files;
}

/**
 * Lists all non-trashed files+folders directly inside a folder.
 */
export async function listFolderContents(folderId, { pageSize = 200 } = {}) {
  const drive = await getDriveClient();
  const q = `'${escapeForQuery(folderId)}' in parents and trashed=false`;

  const { data } = await drive.files.list({
    q,
    fields: "files(id, name, mimeType, size, createdTime, modifiedTime)",
    pageSize,
    orderBy: "folder,name",
    ...driveScopeParams(),
  });

  return data.files || [];
}

export async function getFileMetadata(fileId) {
  const drive = await getDriveClient();
  const { data } = await drive.files.get({
    fileId,
    fields: "id, name, mimeType, size, createdTime, modifiedTime, imageMediaMetadata, videoMediaMetadata",
    ...driveScopeParams(),
  });
  return data;
}

// Cache thumbnailLink lookups. Drive's thumbnailLink URLs are signed and
// expire after a while, so we refresh proactively rather than caching
// forever — same folderCache pattern used above.
const thumbnailCache = new NodeCache({ stdTTL: 3 * 60 * 60, checkperiod: 300 });

/**
 * Returns the CDN-hosted (googleusercontent.com) thumbnail URL for a file,
 * caching the lookup. Used so image display can redirect straight to
 * Google's CDN instead of proxying bytes through streamFileFromDrive/this
 * server — much faster for <img> tags, since it skips both the Drive API
 * round trip *and* this server's bandwidth on every render.
 */
export async function getThumbnailLink(fileId) {
  const cached = thumbnailCache.get(fileId);
  if (cached) return cached;

  const drive = await getDriveClient();
  const { data } = await drive.files.get({
    fileId,
    fields: "thumbnailLink, mimeType",
    ...driveScopeParams(),
  });

  if (!data.thumbnailLink) {
    throw new Error("No thumbnail available for this file.");
  }

  thumbnailCache.set(fileId, data);
  return data;
}

/**
 * Drive's thumbnailLink comes back as e.g. ".../drive-storage/xxx=s220" —
 * the trailing =sNNN controls pixel width. Swap it for a different size
 * instead of Google's ~220px default.
 */
export function withThumbnailSize(thumbnailLink, size) {
  if (!size) return thumbnailLink;
  const clamped = Math.max(32, Math.min(Number(size) || 220, 1600));
  return thumbnailLink.replace(/=s\d+$/, `=s${clamped}`);
}

/**
 * Uploads a Buffer to Drive and returns the created file's metadata.
 */
export async function uploadBuffer({ buffer, filename, mimeType, parentId }) {
  const drive = await getDriveClient();
  const { data } = await drive.files.create({
    requestBody: {
      name: filename,
      ...(parentId ? { parents: [parentId] } : {}),
    },
    media: {
      mimeType,
      body: Readable.from(buffer),
    },
    fields: "id, name, mimeType, size, createdTime",
    ...driveScopeParams(),
  });
  return data;
}

/**
 * Streams a file's raw bytes straight from Drive, passing through an
 * optional Range header so video scrubbing/seeking works. Returns the
 * upstream response so the caller can pipe .data and read status/headers.
 */
export async function streamFileFromDrive(fileId, rangeHeader) {
  const drive = await getDriveClient();
  const response = await drive.files.get(
    {
      fileId,
      alt: "media",
      ...driveScopeParams(),
    },
    {
      responseType: "stream",
      headers: rangeHeader ? { Range: rangeHeader } : {},
    }
  );
  return response;
}

export async function deleteFile(fileId) {
  const drive = await getDriveClient();
  await drive.files.delete({ fileId, ...driveScopeParams() });
}

export function clearFolderCache() {
  folderCache.flushAll();
}
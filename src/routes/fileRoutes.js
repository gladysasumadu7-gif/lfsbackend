import { Router } from "express";
import {
  findFolderByName,
  getFileMetadata,
  listFolderContents,
  listMediaInFolder,
  streamFileFromDrive,
} from "../services/driveService.js";

const router = Router();
const LFSEFFECT_FOLDER_NAME = process.env.LFSEFFECT_FOLDER_NAME || "lfseffect";

function toPublicMedia(driveFile) {
  return {
    id: driveFile.id,
    name: driveFile.name,
    mimeType: driveFile.mimeType,
    size: driveFile.size ? Number(driveFile.size) : undefined,
    createdTime: driveFile.createdTime,
    width: driveFile.imageMediaMetadata?.width,
    height: driveFile.imageMediaMetadata?.height,
    durationMillis: driveFile.videoMediaMetadata?.durationMillis,
    // Opaque, same-origin URL. The frontend only ever sees this, never a
    // drive.google.com / googleusercontent.com link.
    url: `/api/files/${driveFile.id}`,
  };
}

/**
 * GET /api/files/:id
 * Streams the raw file bytes through our server so no Google Drive URL is
 * ever exposed to the frontend. Supports Range requests for video seeking.
 */
router.get("/files/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    const meta = await getFileMetadata(id);
    const rangeHeader = req.headers.range;

    const upstream = await streamFileFromDrive(id, rangeHeader);

    res.setHeader("Content-Type", meta.mimeType || "application/octet-stream");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Accept-Ranges", "bytes");

    // Pass through range/partial-content headers when Drive gave us a 206.
    if (upstream.status === 206) {
      res.status(206);
      if (upstream.headers["content-range"]) {
        res.setHeader("Content-Range", upstream.headers["content-range"]);
      }
      if (upstream.headers["content-length"]) {
        res.setHeader("Content-Length", upstream.headers["content-length"]);
      }
    } else if (meta.size) {
      res.setHeader("Content-Length", meta.size);
    }

    upstream.data.on("error", (err) => next(err));
    upstream.data.pipe(res);
  } catch (err) {
    if (err.code === 404 || err.response?.status === 404) {
      return res.status(404).json({ error: "File not found." });
    }
    next(err);
  }
});

/**
 * GET /api/files/:id/info
 * Metadata only, no bytes. Handy for showing a filename/size before loading media.
 */
router.get("/files/:id/info", async (req, res, next) => {
  try {
    const meta = await getFileMetadata(req.params.id);
    res.json({ file: toPublicMedia(meta) });
  } catch (err) {
    if (err.code === 404 || err.response?.status === 404) {
      return res.status(404).json({ error: "File not found." });
    }
    next(err);
  }
});

/**
 * GET /api/lfseffect/images
 * Convenience endpoint: finds the "lfseffect" folder and returns all
 * images/videos in it as proxied URLs, ready to drop into an <img>/<video> src.
 */
router.get("/lfseffect/images", async (req, res, next) => {
  try {
    const folder = await findFolderByName(LFSEFFECT_FOLDER_NAME);
    if (!folder) {
      return res.status(404).json({
        error: `Folder "${LFSEFFECT_FOLDER_NAME}" was not found. Make sure it exists and is shared with the service account.`,
      });
    }

    const files = await listMediaInFolder(folder.id);
    res.json({ folderId: folder.id, count: files.length, files: files.map(toPublicMedia) });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/folders/:id/contents
 * Generic listing of a folder's direct contents (files + subfolders).
 */
router.get("/folders/:id/contents", async (req, res, next) => {
  try {
    const items = await listFolderContents(req.params.id);
    res.json({
      items: items.map((item) =>
        item.mimeType === "application/vnd.google-apps.folder"
          ? { id: item.id, name: item.name, type: "folder" }
          : { ...toPublicMedia(item), type: "file" }
      ),
    });
  } catch (err) {
    next(err);
  }
});

export default router;

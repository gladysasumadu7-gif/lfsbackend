import { Router } from "express";
import pLimit from "p-limit";
import { upload } from "../middleware/upload.js";
import {
  ensureFolder,
  ensureFolderPath,
  uploadBuffer,
} from "../services/driveService.js";

const router = Router();
const DEFAULT_UPLOAD_FOLDER_NAME = process.env.DEFAULT_UPLOAD_FOLDER_NAME || "uploads";

function toPublicFile(driveFile) {
  return {
    id: driveFile.id,
    name: driveFile.name,
    mimeType: driveFile.mimeType,
    size: driveFile.size ? Number(driveFile.size) : undefined,
    createdTime: driveFile.createdTime,
    url: `/api/files/${driveFile.id}`,
  };
}

/**
 * POST /api/upload
 * multipart/form-data
 *   file        - the file (required)
 *   folderName  - optional folder name to upload into (created if missing)
 */
router.post("/upload", upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file provided. Use form field 'file'." });
    }

    const folderName = req.body.folderName || DEFAULT_UPLOAD_FOLDER_NAME;
    const folder = await ensureFolder(folderName);

    const created = await uploadBuffer({
      buffer: req.file.buffer,
      filename: req.file.originalname,
      mimeType: req.file.mimetype,
      parentId: folder.id,
    });

    res.status(201).json({ file: toPublicFile(created) });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/upload/batch
 * multipart/form-data
 *   files          - one or more files (required)
 *   relativePaths  - optional JSON array of strings, same length/order as `files`,
 *                    e.g. ["before-after/jane/1.jpg", "before-after/jane/2.jpg"].
 *                    Used to recreate a folder structure in Drive when the
 *                    client uploads a whole folder (e.g. <input webkitdirectory>).
 *   folderName     - optional base folder all of this lands under (default: uploads)
 */
router.post("/upload/batch", upload.array("files", 100), async (req, res, next) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: "No files provided. Use form field 'files'." });
    }

    const baseFolderName = req.body.folderName || DEFAULT_UPLOAD_FOLDER_NAME;
    const baseFolder = await ensureFolder(baseFolderName);

    let relativePaths = [];
    if (req.body.relativePaths) {
      try {
        relativePaths = JSON.parse(req.body.relativePaths);
      } catch {
        return res.status(400).json({ error: "relativePaths must be a JSON array of strings." });
      }
    }

    const folderIdCache = new Map(); // path string -> folder id, avoids re-resolving per file
    const limit = pLimit(5); // don't hammer the Drive API with 100 parallel requests

    const results = await Promise.all(
      req.files.map((file, i) =>
        limit(async () => {
          const relativePath = relativePaths[i];
          let parentId = baseFolder.id;

          if (relativePath) {
            const segments = relativePath.split("/").filter(Boolean);
            const filename = segments.pop(); // last segment is the file itself
            const dirKey = segments.join("/");

            if (segments.length > 0) {
              if (folderIdCache.has(dirKey)) {
                parentId = folderIdCache.get(dirKey);
              } else {
                parentId = await ensureFolderPath(segments, baseFolder.id);
                folderIdCache.set(dirKey, parentId);
              }
            }

            const created = await uploadBuffer({
              buffer: file.buffer,
              filename: filename || file.originalname,
              mimeType: file.mimetype,
              parentId,
            });
            return toPublicFile(created);
          }

          const created = await uploadBuffer({
            buffer: file.buffer,
            filename: file.originalname,
            mimeType: file.mimetype,
            parentId,
          });
          return toPublicFile(created);
        })
      )
    );

    res.status(201).json({ files: results });
  } catch (err) {
    next(err);
  }
});

export default router;

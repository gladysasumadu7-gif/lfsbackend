import multer from "multer";

const maxSizeMb = Number(process.env.MAX_UPLOAD_SIZE_MB || 200);

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxSizeMb * 1024 * 1024 },
});

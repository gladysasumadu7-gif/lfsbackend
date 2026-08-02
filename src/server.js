import "dotenv/config";
import express from "express";
import cors from "cors";

import uploadRoutes from "./routes/uploadRoutes.js";
import fileRoutes from "./routes/fileRoutes.js";
import signupRoutes from "./routes/signupRoutes.js";
import { notFoundHandler, errorHandler } from "./middleware/errorHandler.js";

const app = express();
const PORT = process.env.PORT || 5175;

const allowedOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
    credentials: true,
  })
);
app.use(express.json());

app.get("/health", (req, res) => res.json({ status: "ok" }));

app.use("/api", uploadRoutes);
app.use("/api", fileRoutes);
app.use("/api", signupRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`lfseffect-backend listening on http://localhost:${PORT}`);
});

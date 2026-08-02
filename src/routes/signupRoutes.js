import { Router } from "express";
import { appendSignup } from "../services/sheetsService.js";

const router = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * POST /api/signup
 * Body (JSON): fullName, email, phone are required.
 * Everything else is optional and salon-specific:
 *   dateOfBirth, gender, preferredLocation, preferredStylist,
 *   hairType, skinType, allergies, referralSource, marketingConsent, notes
 */
router.post("/signup", async (req, res, next) => {
  try {
    const { fullName, email, phone } = req.body || {};

    if (!fullName || !email || !phone) {
      return res.status(400).json({ error: "fullName, email, and phone are required." });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: "Please provide a valid email address." });
    }

    const { spreadsheetId } = await appendSignup({
      ...req.body,
      signupDate: new Date().toISOString(),
    });

    res.status(201).json({ success: true, spreadsheetId });
  } catch (err) {
    next(err);
  }
});

export default router;

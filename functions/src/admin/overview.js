import { Timestamp } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { db } from "../firebaseAdmin.js";
import { requireAdmin } from "./guard.js";
import { computeOverview } from "./computeOverview.js";

export const getAdminOverview = onCall(async (request) => {
  requireAdmin(request);
  return computeOverview(db, Timestamp);
});

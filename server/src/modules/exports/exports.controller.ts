import type { NextFunction, Request, Response } from "express";
import type { AuthContext } from "../../middleware/auth.js";
import { ApiError } from "../../middleware/errorHandler.js";
import { writeAudit } from "../audit/audit.service.js";
import { listExportRows } from "./exports.repository.js";
import { buildFhirBundle, toReferralsCsv } from "./exports.service.js";

function actor(req: Request): AuthContext {
  if (!req.authUser) {
    throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
  }
  return req.authUser;
}

/** GET /exports/referrals.csv — DINKES, tanpa PII mentah. */
export async function getReferralsCsv(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rows = await listExportRows();
    const csv = toReferralsCsv(rows);
    const auth = actor(req);
    await writeAudit({
      actorUserId: auth.userId,
      actorRole: auth.role,
      action: "DATA_EXPORTED",
      entityType: "EXPORT",
      entityId: null,
      metadata: { format: "CSV", rows: rows.length, pseudonymized: true },
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="referrals-export.csv"',
    );
    res.send(csv);
  } catch (error) {
    next(error);
  }
}

/** GET /fhir/Bundle — DINKES, Bundle minimal tanpa PII mentah. */
export async function getFhirBundle(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rows = await listExportRows();
    const bundle = buildFhirBundle(rows);
    const auth = actor(req);
    await writeAudit({
      actorUserId: auth.userId,
      actorRole: auth.role,
      action: "DATA_EXPORTED",
      entityType: "EXPORT",
      entityId: null,
      metadata: {
        format: "FHIR",
        rows: rows.length,
        entries: bundle.entry.length,
        pseudonymized: true,
      },
    });
    res.setHeader("Content-Type", "application/fhir+json; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="fhir-bundle.json"',
    );
    res.json(bundle);
  } catch (error) {
    next(error);
  }
}

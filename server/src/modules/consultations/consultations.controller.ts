import type { NextFunction, Request, Response } from "express";
import { createConsultationSchema } from "@sehatkepulauan/shared";
import { createConsultation, listConsultations } from "./consultations.service.js";

export async function getConsultations(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({
      data: await listConsultations(),
      pagination: { nextCursor: null, hasMore: false, limit: 20 },
    });
  } catch (error) {
    next(error);
  }
}

export async function postConsultation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const input = createConsultationSchema.parse(req.body);
    await createConsultation(input);
    res.status(501).json({
      error: { code: "NOT_IMPLEMENTED", message: "Konsultasi jarak jauh adalah stub Iterasi 2." },
    });
  } catch (error) {
    next(error);
  }
}

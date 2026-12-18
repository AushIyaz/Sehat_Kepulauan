import type { NextFunction, Request, Response } from "express";
import { cursorPageQuerySchema } from "@sehatkepulauan/shared";
import { sendWithEtag } from "../../lib/httpCache.js";
import { listFacilities, listIcd10, listVillages } from "./master.repository.js";

/**
 * Master cache: respons ringkas (maks. 50 baris/halaman) + ETag.
 * `If-None-Match` yang cocok dibalas 304 tanpa body sehingga PWA hemat
 * kuota di wilayah kepulauan.
 */
export async function getFacilities(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = cursorPageQuerySchema.parse(req.query);
    sendWithEtag(req, res, await listFacilities(query));
  } catch (error) {
    next(error);
  }
}

export async function getVillages(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = cursorPageQuerySchema.parse(req.query);
    sendWithEtag(req, res, await listVillages(query));
  } catch (error) {
    next(error);
  }
}

export async function getIcd10(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = cursorPageQuerySchema.parse(req.query);
    sendWithEtag(req, res, await listIcd10(query));
  } catch (error) {
    next(error);
  }
}

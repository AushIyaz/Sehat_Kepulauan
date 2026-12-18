import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import {
  loginRequestSchema,
  logoutRequestSchema,
  mfaEnrollRequestSchema,
  mfaVerifyRequestSchema,
  cursorPageQuerySchema,
  refreshRequestSchema,
  revokeDeviceRequestSchema,
} from "@sehatkepulauan/shared";
import { ApiError } from "../../middleware/errorHandler.js";
import type { AuthContext } from "../../middleware/auth.js";
import {
  acknowledgeWipe,
  enrollMfa,
  getSessionStatus,
  listAdminDevices,
  login,
  logout,
  refreshTokens,
  revokeDevice,
  triggerRemoteWipe,
  verifyMfa,
} from "./auth.service.js";

function mustAuth(req: Request): AuthContext {
  if (!req.authUser) {
    throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
  }
  return req.authUser;
}

const deviceParamSchema = z.string().uuid();

export async function postLogin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = loginRequestSchema.parse(req.body);
    res.json({ data: await login(input) });
  } catch (error) {
    next(error);
  }
}

export async function postMfaEnroll(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    mfaEnrollRequestSchema.parse(req.body ?? {});
    const auth = mustAuth(req);
    res.json({ data: await enrollMfa(auth.userId, auth.did) });
  } catch (error) {
    next(error);
  }
}

export async function postMfaVerify(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = mfaVerifyRequestSchema.parse(req.body);
    const auth = mustAuth(req);
    const outcome = await verifyMfa(auth.userId, auth.did, input.otp_code);
    res.json({
      data: {
        ...outcome.tokens,
        ...(outcome.recoveryCodes
          ? { recovery_codes: outcome.recoveryCodes }
          : {}),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function postRefresh(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = refreshRequestSchema.parse(req.body);
    res.json({ data: await refreshTokens(input) });
  } catch (error) {
    next(error);
  }
}

export async function postLogout(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = logoutRequestSchema.parse(req.body ?? {});
    const auth = mustAuth(req);
    res.json({
      data: await logout(
        { userId: auth.userId, role: auth.role, did: auth.did, sid: auth.sid },
        input,
      ),
    });
  } catch (error) {
    next(error);
  }
}

export async function getSession(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = mustAuth(req);
    res.json({
      data: await getSessionStatus({ userId: auth.userId, did: auth.did }),
    });
  } catch (error) {
    next(error);
  }
}

export async function getAdminDevices(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = cursorPageQuerySchema.parse(req.query);
    res.json(await listAdminDevices(query));
  } catch (error) {
    next(error);
  }
}

export async function postRevokeDevice(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const deviceId = deviceParamSchema.parse(req.params.id);
    const body = revokeDeviceRequestSchema.parse(req.body ?? {});
    if (body.device_id !== deviceId) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "device_id pada body harus sama dengan parameter endpoint.",
      );
    }
    const auth = mustAuth(req);
    res.json({
      data: await revokeDevice(
        { userId: auth.userId, role: auth.role },
        deviceId,
        body.reason,
      ),
    });
  } catch (error) {
    next(error);
  }
}

export async function postRemoteWipe(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const deviceId = deviceParamSchema.parse(req.params.id);
    const auth = mustAuth(req);
    res.json({
      data: await triggerRemoteWipe(
        { userId: auth.userId, role: auth.role },
        deviceId,
      ),
    });
  } catch (error) {
    next(error);
  }
}

export async function postWipeAck(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const deviceId = deviceParamSchema.parse(req.params.id);
    const auth = mustAuth(req);
    res.json({
      data: await acknowledgeWipe(
        { userId: auth.userId, role: auth.role, did: auth.did },
        deviceId,
      ),
    });
  } catch (error) {
    next(error);
  }
}

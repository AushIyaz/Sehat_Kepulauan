import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getJwtSecret, signToken, verifyToken } from "./token.js";

const SECRET = "x".repeat(40);

function craft(payload: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
    "base64url",
  );
  const body = Buffer.from(payload, "utf8").toString("base64url");
  const signature = createHmac("sha256", SECRET)
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${signature}`;
}

describe("token JWT HS256", () => {
  it("getJwtSecret fail-closed bila kosong/pendek", () => {
    expect(() => getJwtSecret("")).toThrow(/JWT_SECRET/);
    expect(() => getJwtSecret("pendek")).toThrow(/JWT_SECRET/);
    expect(getJwtSecret(SECRET)).toBe(SECRET);
  });

  it("sign/verify sukses; token kedaluwarsa hanya lolos dengan allowExpired", () => {
    const fresh = signToken({
      sub: "user-1",
      role: "RS",
      purpose: "ACCESS",
      ttlMinutes: 15,
      secret: SECRET,
    });
    expect(verifyToken(fresh.token, { secret: SECRET }).sub).toBe("user-1");

    const expired = signToken({
      sub: "user-1",
      role: "RS",
      purpose: "ACCESS",
      ttlMinutes: -5,
      secret: SECRET,
    });
    expect(() => verifyToken(expired.token, { secret: SECRET })).toThrow(
      /kedaluwarsa/,
    );
    expect(
      verifyToken(expired.token, { secret: SECRET, allowExpired: true }).sub,
    ).toBe("user-1");
  });

  it("token rusak, signature salah, payload bukan JSON, dan claims invalid ditolak", () => {
    expect(() => verifyToken("a.b", { secret: SECRET })).toThrow(/tidak valid/);

    const good = signToken({
      sub: "user-1",
      role: "RS",
      purpose: "ACCESS",
      ttlMinutes: 5,
      secret: SECRET,
    }).token;
    const [header, payload] = good.split(".");
    expect(() =>
      verifyToken(`${header}.${payload}.${"A".repeat(43)}`, { secret: SECRET }),
    ).toThrow(/tidak valid/);

    expect(() => verifyToken(craft("bukan-json"), { secret: SECRET })).toThrow(
      /tidak valid/,
    );
    expect(() =>
      verifyToken(
        craft(
          JSON.stringify({
            sub: "u",
            role: "PASIEN",
            purpose: "ACCESS",
            jti: "j",
            exp: Math.floor(Date.now() / 1000) + 60,
          }),
        ),
        { secret: SECRET },
      ),
    ).toThrow(/tidak valid/);
    expect(() =>
      verifyToken(
        craft(
          JSON.stringify({
            sub: "u",
            role: "RS",
            purpose: "TIDAK_ADA",
            jti: "j",
            exp: Math.floor(Date.now() / 1000) + 60,
          }),
        ),
        { secret: SECRET },
      ),
    ).toThrow(/tidak valid/);
  });
});

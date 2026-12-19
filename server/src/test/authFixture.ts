import type { Role } from "@sehatkepulauan/shared";
import type { TestAppHarness } from "./appHarness.js";

/** Fasilitas + akun + token uji untuk test integrasi F5/F6. */
export interface AuthFixture {
  facilityId: { pkm: string; rs: string; rs2: string; dinkes: string };
  tokens: { pkm: string; rs: string; rs2: string; dinkes: string; transport: string };
  villageId: string;
}

export async function seedAuthFixture(h: TestAppHarness): Promise<AuthFixture> {
  const facilities = await h.db("facilities")
    .insert([
      { code: "PKM-TST-01", name: "Puskesmas Uji", facility_type: "PUSKESMAS" },
      { code: "RSU-TST-01", name: "RS Uji 1", facility_type: "RS" },
      { code: "RSU-TST-02", name: "RS Uji 2", facility_type: "RS" },
      { code: "DINKES-TST-01", name: "Dinkes Uji", facility_type: "DINKES" },
    ])
    .returning(["id", "code"]);
  const byCode = new Map(
    facilities.map((row: { id: string; code: string }) => [row.code, row.id]),
  );
  const facilityId = {
    pkm: byCode.get("PKM-TST-01") as string,
    rs: byCode.get("RSU-TST-01") as string,
    rs2: byCode.get("RSU-TST-02") as string,
    dinkes: byCode.get("DINKES-TST-01") as string,
  };
  const [village] = await h.db("villages")
    .insert({ code: "DESA-TST-01", name: "Desa Uji", facility_id: facilityId.pkm })
    .returning(["id"]);
  await h.db("icd10_codes").insert([
    { code: "A09.9", description: "Diare uji" },
    { code: "J18.9", description: "Pneumonia uji" },
  ]);

  async function makeUser(
    username: string,
    role: Role,
    fid: string | null,
  ): Promise<{ id: string; token: string }> {
    const mfa = role === "RS";
    const [row] = await h.db("users")
      .insert({
        username,
        password_hash: "test-only-bukan-hash",
        role,
        name: `Uji ${username}`,
        facility_id: fid,
        mfa_enabled: mfa,
        mfa_status: mfa ? "ENABLED" : "DISABLED",
      })
      .returning(["id"]);
    const id = row.id as string;
    return {
      id,
      token: h.signToken({
        sub: id,
        role,
        purpose: "ACCESS",
        ttlMinutes: 15,
        mfaVerified: true,
        did: null,
        dv: 0,
        tv: 0,
      }).token,
    };
  }

  const pkm = await makeUser("f5.pkm", "PUSKESMAS", facilityId.pkm);
  const rs = await makeUser("f5.rs", "RS", facilityId.rs);
  const rs2 = await makeUser("f5.rs2", "RS", facilityId.rs2);
  const dinkes = await makeUser("f5.dinkes", "DINKES", facilityId.dinkes);
  const transport = await makeUser("f5.transport", "TRANSPORT", null);

  return {
    facilityId,
    villageId: village.id,
    tokens: {
      pkm: pkm.token,
      rs: rs.token,
      rs2: rs2.token,
      dinkes: dinkes.token,
      transport: transport.token,
    },
  };
}

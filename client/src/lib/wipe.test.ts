import { describe, expect, it, vi } from "vitest";
import { executeLocalWipe } from "./wipe";
import type { KeyValueStorage } from "./api";

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function authStorage(): KeyValueStorage {
  return memoryStorage({
    "sehatkepulauan.deviceId": "44444444-4444-4444-8444-444444444444",
    "sehatkepulauan.refreshToken": "refresh-rahasia",
  });
}

describe("executeLocalWipe", () => {
  it("mengirim wipe-ack, menghapus database, lalu membersihkan storage sesi", async () => {
    const storage = authStorage();
    const acknowledge = vi.fn(async () => ({ status: "WIPED" }));
    const remove = vi.fn(async () => undefined);
    const clearSession = vi.fn();

    const result = await executeLocalWipe({
      deviceId: "44444444-4444-4444-8444-444444444444",
      accessToken: "access-lama",
      storage,
      database: { delete: remove },
      acknowledge,
      clearSession,
      clearSessionStorage: false,
    });

    expect(acknowledge).toHaveBeenCalledWith(
      "44444444-4444-4444-8444-444444444444",
      "access-lama",
    );
    expect(remove).toHaveBeenCalledTimes(1);
    expect(clearSession).toHaveBeenCalledTimes(1);
    expect(storage.getItem("sehatkepulauan.refreshToken")).toBeNull();
    expect(storage.getItem("sehatkepulauan.deviceId")).toBeNull();
    expect(result).toEqual({
      deviceId: "44444444-4444-4444-8444-444444444444",
      acknowledged: "sent",
      localDataDeleted: true,
    });
  });

  it("tetap menghapus data lokal bila ack gagal (offline)", async () => {
    const remove = vi.fn(async () => undefined);
    const result = await executeLocalWipe({
      deviceId: "44444444-4444-4444-8444-444444444444",
      storage: authStorage(),
      database: { delete: remove },
      acknowledge: vi.fn(async () => {
        throw new Error("offline");
      }),
      clearSessionStorage: false,
    });

    expect(remove).toHaveBeenCalledTimes(1);
    expect(result.acknowledged).toBe("failed");
    expect(result.localDataDeleted).toBe(true);
  });

  it("menghapus cache master/API tetapi mempertahankan precache app-shell", async () => {
    const cacheStorage = {
      keys: vi.fn(async () => [
        "workbox-precache-v2-app",
        "sehatkepulauan-master-v1",
        "api-runtime",
      ]),
      delete: vi.fn(async () => true),
    };
    await executeLocalWipe({
      storage: authStorage(),
      database: { delete: vi.fn(async () => undefined) },
      cacheStorage,
      clearSessionStorage: false,
    });
    expect(cacheStorage.delete).toHaveBeenCalledWith("sehatkepulauan-master-v1");
    expect(cacheStorage.delete).toHaveBeenCalledWith("api-runtime");
    expect(cacheStorage.delete).not.toHaveBeenCalledWith("workbox-precache-v2-app");
  });

  it("melaporkan localDataDeleted=false bila penghapusan database gagal", async () => {
    const result = await executeLocalWipe({
      storage: authStorage(),
      database: {
        delete: vi.fn(async () => {
          throw new Error("gagal hapus");
        }),
      },
      cacheStorage: null,
      clearSessionStorage: false,
    });
    expect(result.localDataDeleted).toBe(false);
  });

  it("panggilan bersamaan berbagi satu eksekusi (tidak dobel ack/delete)", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const acknowledge = vi.fn(async () => {
      await gate;
      return {};
    });
    const remove = vi.fn(async () => undefined);
    const options = {
      deviceId: "44444444-4444-4444-8444-444444444444",
      storage: authStorage(),
      database: { delete: remove },
      acknowledge,
      clearSessionStorage: false,
    };

    const first = executeLocalWipe(options);
    const second = executeLocalWipe(options);
    expect(second).toBe(first);
    release?.();
    await Promise.all([first, second]);

    expect(acknowledge).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

/**
 * Klien API tipis (stub Iterasi 1).
 * Mutasi selalu menyertakan header Idempotency-Key (AGENTS.md §3).
 * Payload dibatasi ≤ 50 KB di sisi server (express json limit).
 */
const baseUrl =
  import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export async function postJson<T>(
  path: string,
  body: unknown,
  idempotencyKey = newIdempotencyKey(),
): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Permintaan gagal: HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

import type { Knex } from "knex";

/**
 * Migrasi Slice 3 (F7) — perluasan ringan `sync_conflicts`.
 *
 * HANYA menambah kolom kunci mutasi klien + index. Tidak menyentuh
 * migrasi Gate 0/F8/Slice 2, tabel `sync_queue` (tidak ada di server),
 * maupun F10/`migration_batches` (BR-08 tetap terkunci).
 *
 * `client_payload`/`server_payload` tetap disanitasi oleh service sebelum
 * insert (tanpa NIK/kontak/token/recovery code mentah).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE sync_conflicts
      ADD COLUMN IF NOT EXISTS client_mutation_key varchar(128)
  `);
  // Unique biasa (bukan partial): Postgres memperlakukan NULL sebagai
  // berbeda, dan ON CONFLICT (client_mutation_key) butuh index yang cocok.
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS sync_conflicts_client_mutation_unique
    ON sync_conflicts (client_mutation_key)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS sync_conflicts_cursor_idx
    ON sync_conflicts (received_at_server, id)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS sync_conflicts_resolution_idx
    ON sync_conflicts (resolution_status, entity_type)
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP INDEX IF EXISTS sync_conflicts_resolution_idx");
  await knex.raw("DROP INDEX IF EXISTS sync_conflicts_cursor_idx");
  await knex.raw("DROP INDEX IF EXISTS sync_conflicts_client_mutation_unique");
  await knex.raw(`
    ALTER TABLE sync_conflicts
      DROP COLUMN IF EXISTS client_mutation_key
  `);
}

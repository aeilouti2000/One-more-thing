import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Two indexes for the daily clean-up (MaintenanceService.housekeeping):
 *
 * - `items_loose_bought_idx`: bought items without a trip. There should be
 *   none, so the index is nearly empty, and the daily "are there any?" check
 *   (attachLoosePurchases) reads it instead of every bought item in every home.
 * - `refresh_tokens_expires_idx`: the daily removal of expired sign-in tokens
 *   finds them without reading the whole table.
 *
 * Built in the migration's transaction: both tables are small in production,
 * and the loose index covers almost no rows.
 */
export class HousekeepingIndexes1740000000035 implements MigrationInterface {
  name = "HousekeepingIndexes1740000000035";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      create index if not exists items_loose_bought_idx
        on items (home_id, list_id, bought_at)
        where status = 'bought' and receipt_id is null and bought_at is not null
    `);
    await queryRunner.query(`
      create index if not exists refresh_tokens_expires_idx on refresh_tokens (expires_at)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`drop index if exists refresh_tokens_expires_idx`);
    await queryRunner.query(`drop index if exists items_loose_bought_idx`);
  }
}

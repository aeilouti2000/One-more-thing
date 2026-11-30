import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Android phones also register their own Firebase token. "Anything missing?"
 * is sent straight to Firebase with it as a data-only message, so the phone's
 * notification library draws it with the answer buttons even when the app is
 * closed (Expo's push service can't send that kind of message).
 */
export class PushFcmToken1740000000034 implements MigrationInterface {
  name = "PushFcmToken1740000000034";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`alter table push_tokens add column if not exists fcm_token varchar`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`alter table push_tokens drop column if exists fcm_token`);
  }
}

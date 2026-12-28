import { MigrationInterface, QueryRunner } from "typeorm";

export class CandidateMessageIdempotency1729000000064
  implements MigrationInterface
{
  name = "CandidateMessageIdempotency1729000000064";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_application_messages
        ADD COLUMN idempotency_key uuid NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX UQ_candidate_application_messages_idempotency
      ON candidate_application_messages
        (application_id, sender_user_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "DROP INDEX UQ_candidate_application_messages_idempotency",
    );
    await queryRunner.query(`
      ALTER TABLE candidate_application_messages
        DROP COLUMN idempotency_key
    `);
  }
}

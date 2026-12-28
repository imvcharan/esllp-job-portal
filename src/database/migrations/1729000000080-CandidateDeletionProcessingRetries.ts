import { MigrationInterface, QueryRunner } from "typeorm";

export class CandidateDeletionProcessingRetries1729000000080 implements MigrationInterface {
  name = "CandidateDeletionProcessingRetries1729000000080";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_deletion_requests
        ADD COLUMN processing_attempts integer NOT NULL DEFAULT 0,
        ADD COLUMN next_attempt_at timestamptz NULL,
        ADD COLUMN last_processing_error varchar(100) NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_deletion_requests
        DROP COLUMN last_processing_error,
        DROP COLUMN next_attempt_at,
        DROP COLUMN processing_attempts
    `);
  }
}

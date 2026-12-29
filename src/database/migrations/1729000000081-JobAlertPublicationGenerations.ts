import { MigrationInterface, QueryRunner } from "typeorm";

export class JobAlertPublicationGenerations1729000000081
  implements MigrationInterface
{
  name = "JobAlertPublicationGenerations1729000000081";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE job_alert_generation_outbox
        ADD COLUMN generation integer NOT NULL DEFAULT 1
          CHECK (generation >= 1)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE job_alert_generation_outbox
        DROP COLUMN generation
    `);
  }
}

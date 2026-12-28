import { MigrationInterface, QueryRunner } from "typeorm";

export class JobSeoPublicationDates1729000000077
  implements MigrationInterface
{
  name = "JobSeoPublicationDates1729000000077";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE jobs
        ADD COLUMN published_at timestamptz NULL,
        ADD COLUMN updated_at timestamptz NULL
    `);
    await queryRunner.query(`
      UPDATE jobs
      SET published_at = CASE WHEN is_active THEN created_at ELSE NULL END,
          updated_at = created_at
    `);
    await queryRunner.query(`
      ALTER TABLE jobs
        ALTER COLUMN updated_at SET DEFAULT CURRENT_TIMESTAMP,
        ALTER COLUMN updated_at SET NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE jobs
        DROP COLUMN updated_at,
        DROP COLUMN published_at
    `);
  }
}

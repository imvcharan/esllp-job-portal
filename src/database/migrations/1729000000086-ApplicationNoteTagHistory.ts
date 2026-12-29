import { MigrationInterface, QueryRunner } from "typeorm";

export class ApplicationNoteTagHistory1729000000086
  implements MigrationInterface
{
  name = "ApplicationNoteTagHistory1729000000086";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employer_application_notes
        ADD COLUMN updated_at timestamptz NULL,
        ADD COLUMN deleted_at timestamptz NULL
    `);
    await queryRunner.query(`
      ALTER TABLE employer_application_tags
        ADD COLUMN removed_at timestamptz NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employer_application_tags DROP COLUMN removed_at
    `);
    await queryRunner.query(`
      ALTER TABLE employer_application_notes
        DROP COLUMN deleted_at,
        DROP COLUMN updated_at
    `);
  }
}

import { MigrationInterface, QueryRunner } from "typeorm";

export class ApplicationMessageReadState1729000000084
  implements MigrationInterface
{
  name = "ApplicationMessageReadState1729000000084";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_application_messages
        ADD COLUMN employer_read_at timestamptz NULL,
        ADD COLUMN candidate_read_at timestamptz NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_application_messages
        DROP COLUMN candidate_read_at,
        DROP COLUMN employer_read_at
    `);
  }
}

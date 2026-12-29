import { MigrationInterface, QueryRunner } from "typeorm";

export class ApplicantFilterViews1729000000087
  implements MigrationInterface
{
  name = "ApplicantFilterViews1729000000087";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employer_saved_candidate_searches
        ADD COLUMN filters jsonb NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN view_type varchar(30) NOT NULL DEFAULT 'candidate'
    `);
    await queryRunner.query(`
      ALTER TABLE employer_saved_candidate_searches
        ADD CONSTRAINT employer_saved_candidate_searches_view_type_check
        CHECK (view_type IN ('candidate', 'applicant'))
    `);
    await queryRunner.query(`
      UPDATE employer_saved_candidate_searches
      SET view_type = 'applicant'
      WHERE COALESCE(filters, '{}'::jsonb) <> '{}'::jsonb
        AND view_type = 'candidate'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employer_saved_candidate_searches
        DROP COLUMN view_type,
        DROP COLUMN filters
    `);
  }
}

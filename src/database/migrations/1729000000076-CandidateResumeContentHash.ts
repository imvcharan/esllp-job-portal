import { MigrationInterface, QueryRunner } from "typeorm";

export class CandidateResumeContentHash1729000000076
  implements MigrationInterface
{
  name = "CandidateResumeContentHash1729000000076";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_resume_versions
        ADD COLUMN content_sha256 char(64) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE candidate_resume_versions
        ADD COLUMN content_hash_checked_at timestamptz NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX UQ_candidate_resume_versions_user_sha256
        ON candidate_resume_versions (user_id, content_sha256)
        WHERE content_sha256 IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "DROP INDEX IF EXISTS UQ_candidate_resume_versions_user_sha256",
    );
    await queryRunner.query(`
      ALTER TABLE candidate_resume_versions
        DROP COLUMN content_hash_checked_at,
        DROP COLUMN content_sha256
    `);
  }
}

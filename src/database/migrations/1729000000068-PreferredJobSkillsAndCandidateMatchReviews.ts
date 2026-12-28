import { MigrationInterface, QueryRunner } from "typeorm";

export class PreferredJobSkillsAndCandidateMatchReviews1729000000068
  implements MigrationInterface
{
  name = "PreferredJobSkillsAndCandidateMatchReviews1729000000068";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE jobs
        ADD COLUMN preferred_skills jsonb NOT NULL DEFAULT '[]'::jsonb
    `);
    await queryRunner.query(`
      CREATE TABLE employer_candidate_match_reviews (
        id SERIAL PRIMARY KEY,
        organization_id integer NOT NULL
          REFERENCES employer_organizations(id) ON DELETE CASCADE,
        job_id integer NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        candidate_user_id integer NOT NULL
          REFERENCES users(id) ON DELETE CASCADE,
        reviewer_user_id integer NULL
          REFERENCES users(id) ON DELETE SET NULL,
        decision varchar(20) NOT NULL
          CHECK (decision IN ('reviewed', 'follow_up', 'not_relevant')),
        reason varchar(500) NOT NULL,
        algorithm varchar(40) NOT NULL DEFAULT 'local-rules-v1',
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT UQ_employer_candidate_match_reviews_organization_job_candidate
          UNIQUE (organization_id, job_id, candidate_user_id)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IDX_employer_candidate_match_reviews_updated_at
      ON employer_candidate_match_reviews (updated_at)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS IDX_employer_candidate_match_reviews_updated_at
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS employer_candidate_match_reviews
    `);
    await queryRunner.query(`
      ALTER TABLE jobs DROP COLUMN IF EXISTS preferred_skills
    `);
  }
}

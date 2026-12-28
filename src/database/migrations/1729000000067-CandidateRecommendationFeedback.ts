import { MigrationInterface, QueryRunner } from "typeorm";

export class CandidateRecommendationFeedback1729000000067
  implements MigrationInterface
{
  name = "CandidateRecommendationFeedback1729000000067";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE candidate_recommendation_feedback (
        id SERIAL PRIMARY KEY,
        candidate_user_id integer NOT NULL
          REFERENCES users(id) ON DELETE CASCADE,
        job_id integer NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        helpful boolean NOT NULL,
        algorithm varchar(40) NOT NULL DEFAULT 'rules-v1',
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT UQ_candidate_recommendation_feedback_candidate_job_algorithm
          UNIQUE (candidate_user_id, job_id, algorithm)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IDX_candidate_recommendation_feedback_updated_at
      ON candidate_recommendation_feedback (updated_at)
    `);
    await queryRunner.query(`
      INSERT INTO candidate_recommendation_feedback (
        candidate_user_id,
        job_id,
        helpful,
        algorithm,
        created_at,
        updated_at
      )
      SELECT DISTINCT ON (
        audit.actor_user_id,
        audit.target_id::integer,
        COALESCE(audit.details::jsonb ->> 'algorithm', 'rules-v1')
      )
        audit.actor_user_id,
        audit.target_id::integer,
        (audit.details::jsonb ->> 'helpful')::boolean,
        COALESCE(audit.details::jsonb ->> 'algorithm', 'rules-v1'),
        audit.created_at,
        audit.created_at
      FROM audit_logs audit
      WHERE audit.action = 'candidate.recommendation_feedback'
        AND audit.target_type = 'job'
        AND audit.actor_user_id IS NOT NULL
        AND audit.target_id ~ '^[0-9]+$'
        AND audit.details::jsonb ->> 'helpful' IN ('true', 'false')
      ORDER BY
        audit.actor_user_id,
        audit.target_id::integer,
        COALESCE(audit.details::jsonb ->> 'algorithm', 'rules-v1'),
        audit.created_at DESC,
        audit.id DESC
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS IDX_candidate_recommendation_feedback_updated_at
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS candidate_recommendation_feedback
    `);
  }
}

import { MigrationInterface, QueryRunner } from "typeorm";

export class AtsWorkflowImprovements1729000000065
  implements MigrationInterface
{
  name = "AtsWorkflowImprovements1729000000065";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_applications
        DROP CONSTRAINT CHK_candidate_application_status
    `);
    await queryRunner.query(`
      ALTER TABLE employer_interviews
        ADD COLUMN round_name varchar(80) NOT NULL DEFAULT 'Interview',
        ADD COLUMN round_number smallint NOT NULL DEFAULT 1
          CHECK (round_number BETWEEN 1 AND 20)
    `);
    await queryRunner.query(`
      CREATE TABLE employer_interview_participants (
        interview_id integer NOT NULL
          REFERENCES employer_interviews(id) ON DELETE CASCADE,
        user_id integer NOT NULL
          REFERENCES users(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (interview_id, user_id)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX employer_interview_participants_user_idx
      ON employer_interview_participants (user_id, interview_id)
    `);
    await queryRunner.query(`
      CREATE INDEX IDX_candidate_applications_job_assignee
      ON candidate_applications (job_id, assigned_to_user_id)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS IDX_candidate_applications_job_assignee
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS employer_interview_participants_user_idx
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS employer_interview_participants
    `);
    await queryRunner.query(`
      ALTER TABLE employer_interviews
        DROP COLUMN IF EXISTS round_number,
        DROP COLUMN IF EXISTS round_name
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM candidate_applications
          WHERE status NOT IN (
            'submitted', 'in_review', 'interview', 'offer', 'rejected',
            'withdrawn', 'withdrawal_requested', 'offer_accepted',
            'offer_declined', 'hired'
          )
        ) THEN
          RAISE EXCEPTION
            'Cannot restore the fixed application status constraint while custom stages are in use.';
        END IF;
      END;
      $$
    `);
    await queryRunner.query(`
      ALTER TABLE candidate_applications
        ADD CONSTRAINT CHK_candidate_application_status CHECK (
          status IN (
            'submitted', 'in_review', 'interview', 'offer', 'rejected',
            'withdrawn', 'withdrawal_requested', 'offer_accepted',
            'offer_declined', 'hired'
          )
        )
    `);
  }
}

import { MigrationInterface, QueryRunner } from "typeorm";

export class InterviewFeedbackLifecycle1729000000089
  implements MigrationInterface
{
  name = "InterviewFeedbackLifecycle1729000000089";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employer_interviews
        ADD COLUMN feedback_due_at timestamptz NULL
    `);
    await queryRunner.query(`
      ALTER TABLE employer_interview_feedback
        ADD COLUMN revision integer NOT NULL DEFAULT 1
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employer_interview_feedback DROP COLUMN revision
    `);
    await queryRunner.query(`
      ALTER TABLE employer_interviews DROP COLUMN feedback_due_at
    `);
  }
}

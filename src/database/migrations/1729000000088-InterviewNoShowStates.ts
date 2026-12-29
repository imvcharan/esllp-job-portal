import { MigrationInterface, QueryRunner } from "typeorm";

export class InterviewNoShowStates1729000000088
  implements MigrationInterface
{
  name = "InterviewNoShowStates1729000000088";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employer_interviews
        DROP CONSTRAINT employer_interviews_status_check
    `);
    await queryRunner.query(`
      ALTER TABLE employer_interviews
        ADD CONSTRAINT employer_interviews_status_check
        CHECK (status IN (
          'scheduled', 'cancelled', 'completed',
          'candidate_no_show', 'employer_no_show'
        ))
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE employer_interviews
      SET status = 'completed'
      WHERE status IN ('candidate_no_show', 'employer_no_show')
    `);
    await queryRunner.query(`
      ALTER TABLE employer_interviews
        DROP CONSTRAINT employer_interviews_status_check
    `);
    await queryRunner.query(`
      ALTER TABLE employer_interviews
        ADD CONSTRAINT employer_interviews_status_check
        CHECK (status IN ('scheduled', 'cancelled', 'completed'))
    `);
  }
}

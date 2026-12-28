import { MigrationInterface, QueryRunner } from "typeorm";

export class CandidateProfileOptimisticVersion1729000000079
  implements MigrationInterface
{
  name = "CandidateProfileOptimisticVersion1729000000079";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_profiles
        ADD COLUMN profile_version integer NOT NULL DEFAULT 1
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_profiles
        DROP COLUMN profile_version
    `);
  }
}

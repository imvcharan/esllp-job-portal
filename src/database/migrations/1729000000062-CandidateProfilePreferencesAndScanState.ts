import { MigrationInterface, QueryRunner } from "typeorm";

export class CandidateProfilePreferencesAndScanState1729000000062 implements MigrationInterface {
  name = "CandidateProfilePreferencesAndScanState1729000000062";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_profiles
        ADD COLUMN preferred_locations jsonb NOT NULL DEFAULT '[]'::jsonb
    `);
    await queryRunner.query(`
      UPDATE candidate_profiles
      SET preferred_locations = jsonb_build_array(location)
      WHERE btrim(location) <> ''
    `);
    await queryRunner.query(`
      ALTER TABLE candidate_private_file_scans
        DROP CONSTRAINT candidate_private_file_scans_status_check,
        ADD CONSTRAINT candidate_private_file_scans_status_check
          CHECK (status IN ('pending', 'clean', 'infected', 'failed'))
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE candidate_private_file_scans
      SET status = 'pending'
      WHERE status = 'failed'
    `);
    await queryRunner.query(`
      ALTER TABLE candidate_private_file_scans
        DROP CONSTRAINT candidate_private_file_scans_status_check,
        ADD CONSTRAINT candidate_private_file_scans_status_check
          CHECK (status IN ('pending', 'clean', 'infected'))
    `);
    await queryRunner.query(`
      ALTER TABLE candidate_profiles DROP COLUMN preferred_locations
    `);
  }
}

import { MigrationInterface, QueryRunner } from "typeorm";

export class FeaturedPlacementControls1729000000069
  implements MigrationInterface
{
  name = "FeaturedPlacementControls1729000000069";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE featured_job_placements
        ADD COLUMN funding_type varchar(20) NOT NULL DEFAULT 'complimentary',
        ADD COLUMN complimentary_reason varchar(500) NULL,
        ADD COLUMN cancellation_reason varchar(500) NULL
    `);
    await queryRunner.query(`
      UPDATE featured_job_placements
      SET payment_reference = NULLIF(BTRIM(payment_reference), '')
    `);
    await queryRunner.query(`
      UPDATE featured_job_placements
      SET funding_type = 'paid_reference'
      WHERE payment_reference IS NOT NULL
    `);
    await queryRunner.query(`
      UPDATE featured_job_placements
      SET complimentary_reason = 'Legacy placement; authorization reason was not recorded.'
      WHERE funding_type = 'complimentary'
    `);
    await queryRunner.query(`
      ALTER TABLE featured_job_placements
        ADD CONSTRAINT featured_job_placements_funding_type_check
          CHECK (funding_type IN ('paid_reference', 'complimentary')),
        ADD CONSTRAINT featured_job_placements_funding_details_check
          CHECK (
            (funding_type = 'paid_reference' AND payment_reference IS NOT NULL)
            OR (funding_type = 'complimentary' AND complimentary_reason IS NOT NULL)
          )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE featured_job_placements
        DROP CONSTRAINT IF EXISTS featured_job_placements_funding_details_check,
        DROP CONSTRAINT IF EXISTS featured_job_placements_funding_type_check,
        DROP COLUMN IF EXISTS cancellation_reason,
        DROP COLUMN IF EXISTS complimentary_reason,
        DROP COLUMN IF EXISTS funding_type
    `);
  }
}

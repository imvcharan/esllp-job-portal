import { MigrationInterface, QueryRunner } from "typeorm";

export class CommercialRefundSource1729000000075
  implements MigrationInterface
{
  name = "CommercialRefundSource1729000000075";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE payment_refunds
        DROP CONSTRAINT payment_refunds_payment_source_check,
        ADD CONSTRAINT payment_refunds_payment_source_check
          CHECK (payment_source IN ('candidate', 'employer', 'commercial'))
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM payment_refunds WHERE payment_source = 'commercial'
        ) THEN
          RAISE EXCEPTION
            'Cannot remove commercial refund source while records exist.';
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      ALTER TABLE payment_refunds
        DROP CONSTRAINT payment_refunds_payment_source_check,
        ADD CONSTRAINT payment_refunds_payment_source_check
          CHECK (payment_source IN ('candidate', 'employer'))
    `);
  }
}

import { MigrationInterface, QueryRunner } from "typeorm";

export class EmployerEntitlementReconciliation1729000000082
  implements MigrationInterface
{
  name = "EmployerEntitlementReconciliation1729000000082";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employer_organizations
        ADD COLUMN subscription_reconciled_at timestamptz NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IDX_employer_organizations_subscription_reconcile
      ON employer_organizations (subscription_reconciled_at NULLS FIRST, id)
      WHERE razorpay_subscription_id IS NOT NULL
         OR pending_razorpay_subscription_id IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "DROP INDEX IDX_employer_organizations_subscription_reconcile",
    );
    await queryRunner.query(
      "ALTER TABLE employer_organizations DROP COLUMN subscription_reconciled_at",
    );
  }
}

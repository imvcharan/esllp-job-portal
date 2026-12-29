import { MigrationInterface, QueryRunner } from "typeorm";

export class SubscriptionReconciliationFailures1729000000083
  implements MigrationInterface
{
  name = "SubscriptionReconciliationFailures1729000000083";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employer_organizations
        ADD COLUMN subscription_reconciliation_failed_at timestamptz NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employer_organizations
        DROP COLUMN subscription_reconciliation_failed_at
    `);
  }
}

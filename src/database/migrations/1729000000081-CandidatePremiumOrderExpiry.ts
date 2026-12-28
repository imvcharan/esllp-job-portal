import { MigrationInterface, QueryRunner } from "typeorm";

export class CandidatePremiumOrderExpiry1729000000081 implements MigrationInterface {
  name = "CandidatePremiumOrderExpiry1729000000081";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE candidate_premium_orders
        DROP CONSTRAINT candidate_premium_orders_payment_status_check,
        ADD CONSTRAINT candidate_premium_orders_payment_status_check
          CHECK (payment_status IN (
            'pending', 'expired', 'paid', 'partially_refunded', 'refunded'
          ))
    `);
    await queryRunner.query(`
      CREATE INDEX IDX_candidate_premium_orders_pending_updated
      ON candidate_premium_orders (updated_at)
      WHERE payment_status = 'pending'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "DROP INDEX IF EXISTS IDX_candidate_premium_orders_pending_updated",
    );
    await queryRunner.query(`
      UPDATE candidate_premium_orders
      SET payment_status = 'pending'
      WHERE payment_status = 'expired'
    `);
    await queryRunner.query(`
      ALTER TABLE candidate_premium_orders
        DROP CONSTRAINT candidate_premium_orders_payment_status_check,
        ADD CONSTRAINT candidate_premium_orders_payment_status_check
          CHECK (payment_status IN (
            'pending', 'paid', 'partially_refunded', 'refunded'
          ))
    `);
  }
}

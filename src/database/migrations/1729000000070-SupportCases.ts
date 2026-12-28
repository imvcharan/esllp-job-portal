import { MigrationInterface, QueryRunner } from "typeorm";

export class SupportCases1729000000070 implements MigrationInterface {
  name = "SupportCases1729000000070";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE support_cases (
        id SERIAL PRIMARY KEY,
        requester_user_id integer NOT NULL
          REFERENCES users(id) ON DELETE CASCADE,
        subject varchar(160) NOT NULL,
        category varchar(40) NOT NULL
          CHECK (category IN ('account', 'job_listing', 'employer_workspace', 'billing', 'other')),
        status varchar(20) NOT NULL DEFAULT 'open'
          CHECK (status IN ('open', 'in_progress', 'waiting_for_user', 'resolved', 'closed')),
        priority varchar(20) NOT NULL DEFAULT 'normal'
          CHECK (priority IN ('normal', 'high')),
        assigned_to_user_id integer NULL
          REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IDX_support_cases_requester_updated
      ON support_cases (requester_user_id, updated_at)
    `);
    await queryRunner.query(`
      CREATE INDEX IDX_support_cases_status_updated
      ON support_cases (status, updated_at)
    `);
    await queryRunner.query(`
      CREATE TABLE support_case_messages (
        id SERIAL PRIMARY KEY,
        case_id integer NOT NULL
          REFERENCES support_cases(id) ON DELETE CASCADE,
        sender_user_id integer NULL
          REFERENCES users(id) ON DELETE SET NULL,
        is_internal boolean NOT NULL DEFAULT false,
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IDX_support_case_messages_case_created
      ON support_case_messages (case_id, created_at)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "DROP INDEX IF EXISTS IDX_support_case_messages_case_created",
    );
    await queryRunner.query("DROP TABLE IF EXISTS support_case_messages");
    await queryRunner.query(
      "DROP INDEX IF EXISTS IDX_support_cases_status_updated",
    );
    await queryRunner.query(
      "DROP INDEX IF EXISTS IDX_support_cases_requester_updated",
    );
    await queryRunner.query("DROP TABLE IF EXISTS support_cases");
  }
}

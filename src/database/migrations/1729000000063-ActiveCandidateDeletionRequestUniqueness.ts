import { MigrationInterface, QueryRunner } from "typeorm";

export class ActiveCandidateDeletionRequestUniqueness1729000000063
  implements MigrationInterface
{
  name = "ActiveCandidateDeletionRequestUniqueness1729000000063";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      WITH ranked_requests AS (
        SELECT id,
               ROW_NUMBER() OVER (
                 PARTITION BY requester_user_id
                 ORDER BY
                   CASE WHEN status = 'scheduled' THEN 0 ELSE 1 END,
                   scheduled_for ASC NULLS LAST,
                   created_at ASC,
                   id ASC
               ) AS position
        FROM candidate_deletion_requests
        WHERE requester_user_id IS NOT NULL
          AND status IN ('open', 'reviewing', 'scheduled')
      )
      UPDATE candidate_deletion_requests request
      SET status = 'cancelled',
          review_note = COALESCE(
            request.review_note,
            'Duplicate active request closed during lifecycle update.'
          )
      FROM ranked_requests
      WHERE request.id = ranked_requests.id
        AND ranked_requests.position > 1
    `);
    await queryRunner.query(
      "DROP INDEX UQ_candidate_deletion_requests_active_user",
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX UQ_candidate_deletion_requests_active_user
      ON candidate_deletion_requests (requester_user_id)
      WHERE requester_user_id IS NOT NULL
        AND status IN ('open', 'reviewing', 'scheduled')
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "DROP INDEX UQ_candidate_deletion_requests_active_user",
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX UQ_candidate_deletion_requests_active_user
      ON candidate_deletion_requests (requester_user_id)
      WHERE requester_user_id IS NOT NULL
        AND status IN ('open', 'reviewing')
    `);
  }
}

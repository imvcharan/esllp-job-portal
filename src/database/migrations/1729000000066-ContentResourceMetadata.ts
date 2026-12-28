import { MigrationInterface, QueryRunner } from "typeorm";

export class ContentResourceMetadata1729000000066
  implements MigrationInterface
{
  name = "ContentResourceMetadata1729000000066";

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ["content_entries", "content_entry_revisions"]) {
      await queryRunner.query(`
        ALTER TABLE ${table}
          ADD COLUMN category varchar(80) NULL,
          ADD COLUMN author_name varchar(120) NULL,
          ADD COLUMN tags text[] NOT NULL DEFAULT ARRAY[]::text[]
      `);
    }
    await queryRunner.query(`
      CREATE INDEX "IDX_content_entries_category_published"
      ON content_entries (category, published_at DESC)
      WHERE is_published = true
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX "IDX_content_entries_category_published"',
    );
    for (const table of ["content_entry_revisions", "content_entries"]) {
      await queryRunner.query(`
        ALTER TABLE ${table}
          DROP COLUMN tags,
          DROP COLUMN author_name,
          DROP COLUMN category
      `);
    }
  }
}

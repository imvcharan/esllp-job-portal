import { MigrationInterface, QueryRunner } from "typeorm";

export class BackfillContentEntryRevisions1729000000078
  implements MigrationInterface
{
  name = "BackfillContentEntryRevisions1729000000078";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO content_entry_revisions (
        content_entry_id, version, type, slug, title, summary, body, seo_title,
        seo_description, is_published, published_at, created_by_user_id,
        created_at, category, author_name, tags, review_status,
        reviewed_by_user_id, reviewed_at, banner_placement, image_url,
        image_alt, cta_label, cta_url
      )
      SELECT
        entry.id, 1, entry.type, entry.slug, entry.title, entry.summary,
        entry.body, entry.seo_title, entry.seo_description, entry.is_published,
        entry.published_at, entry.created_by_user_id, entry.created_at,
        entry.category, entry.author_name, entry.tags, entry.review_status::text,
        entry.reviewed_by_user_id, entry.reviewed_at,
        entry.banner_placement::text, entry.image_url, entry.image_alt,
        entry.cta_label, entry.cta_url
      FROM content_entries entry
      WHERE NOT EXISTS (
        SELECT 1
        FROM content_entry_revisions revision
        WHERE revision.content_entry_id = entry.id
      )
    `);
  }

  async down(_queryRunner: QueryRunner): Promise<void> {
    // Keep the baseline snapshots so a rollback does not erase content history.
  }
}

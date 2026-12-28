import { MigrationInterface, QueryRunner } from "typeorm";

export class CmsEditorialSeoBannersEmailVersions1729000000071
  implements MigrationInterface
{
  name = "CmsEditorialSeoBannersEmailVersions1729000000071";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE content_entries_review_status_enum
        AS ENUM ('draft', 'in_review', 'approved', 'published')
    `);
    await queryRunner.query(`
      CREATE TYPE content_entries_banner_placement_enum
        AS ENUM ('home_hero', 'home_inline', 'jobs_header',
                 'candidate_dashboard', 'employer_dashboard')
    `);
    await queryRunner.query(`
      ALTER TABLE content_entries
        ADD COLUMN review_status content_entries_review_status_enum NOT NULL
          DEFAULT 'draft',
        ADD COLUMN reviewed_by_user_id integer NULL REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN reviewed_at timestamp NULL,
        ADD COLUMN banner_placement content_entries_banner_placement_enum NULL,
        ADD COLUMN image_url varchar(2048) NULL,
        ADD COLUMN image_alt varchar(300) NULL,
        ADD COLUMN cta_label varchar(100) NULL,
        ADD COLUMN cta_url varchar(2048) NULL
    `);
    await queryRunner.query(`
      UPDATE content_entries
      SET review_status = CASE WHEN is_published
        THEN 'published'::content_entries_review_status_enum
        ELSE 'draft'::content_entries_review_status_enum END
    `);
    await queryRunner.query(`
      ALTER TABLE content_entry_revisions
        ADD COLUMN review_status varchar(20) NOT NULL DEFAULT 'draft',
        ADD COLUMN reviewed_by_user_id integer NULL,
        ADD COLUMN reviewed_at timestamp NULL,
        ADD COLUMN banner_placement varchar(40) NULL,
        ADD COLUMN image_url varchar(2048) NULL,
        ADD COLUMN image_alt varchar(300) NULL,
        ADD COLUMN cta_label varchar(100) NULL,
        ADD COLUMN cta_url varchar(2048) NULL
    `);
    await queryRunner.query(`
      UPDATE content_entry_revisions revision
      SET review_status = CASE WHEN revision.is_published THEN 'published' ELSE 'draft' END
    `);
    await queryRunner.query(`
      CREATE TABLE content_seo_settings (
        id integer PRIMARY KEY CHECK (id = 1),
        site_title varchar(200) NOT NULL,
        site_description varchar(300) NOT NULL,
        default_seo_title varchar(200) NOT NULL,
        default_seo_description varchar(300) NOT NULL,
        updated_by_user_id integer NULL REFERENCES users(id) ON DELETE SET NULL,
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      INSERT INTO content_seo_settings
        (id, site_title, site_description, default_seo_title, default_seo_description)
      VALUES
        (1, 'esllp', 'Find work that moves you forward.',
         'Find your next move — esllp',
         'Find work that moves you forward with esllp.')
    `);
    await queryRunner.query(`
      ALTER TABLE notification_email_templates
        ADD COLUMN version integer NOT NULL DEFAULT 1
    `);
    await queryRunner.query(`
      CREATE TABLE notification_email_template_revisions (
        id serial PRIMARY KEY,
        template_key varchar(60) NOT NULL
          REFERENCES notification_email_templates(template_key) ON DELETE CASCADE,
        version integer NOT NULL,
        subject varchar(300) NOT NULL,
        body text NOT NULL,
        customized boolean NOT NULL,
        reason varchar(500) NOT NULL,
        created_by_user_id integer NULL REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_notification_email_template_revisions_version"
          UNIQUE (template_key, version)
      )
    `);
    await queryRunner.query(`
      INSERT INTO notification_email_template_revisions
        (template_key, version, subject, body, customized, reason, created_by_user_id)
      SELECT template_key, version, subject, body, customized,
             'Initial template version', updated_by_user_id
      FROM notification_email_templates
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_notification_email_template_revisions_history"
      ON notification_email_template_revisions (template_key, version DESC)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IDX_notification_email_template_revisions_history"');
    await queryRunner.query("DROP TABLE notification_email_template_revisions");
    await queryRunner.query("ALTER TABLE notification_email_templates DROP COLUMN version");
    await queryRunner.query("DROP TABLE content_seo_settings");
    await queryRunner.query(`
      ALTER TABLE content_entry_revisions
        DROP COLUMN cta_url, DROP COLUMN cta_label, DROP COLUMN image_alt,
        DROP COLUMN image_url, DROP COLUMN banner_placement, DROP COLUMN reviewed_at,
        DROP COLUMN reviewed_by_user_id, DROP COLUMN review_status
    `);
    await queryRunner.query(`
      ALTER TABLE content_entries
        DROP COLUMN cta_url, DROP COLUMN cta_label, DROP COLUMN image_alt,
        DROP COLUMN image_url, DROP COLUMN banner_placement, DROP COLUMN reviewed_at,
        DROP COLUMN reviewed_by_user_id, DROP COLUMN review_status
    `);
    await queryRunner.query("DROP TYPE content_entries_banner_placement_enum");
    await queryRunner.query("DROP TYPE content_entries_review_status_enum");
  }
}

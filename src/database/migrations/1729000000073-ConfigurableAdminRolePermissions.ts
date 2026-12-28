import { MigrationInterface, QueryRunner } from "typeorm";

export class ConfigurableAdminRolePermissions1729000000073
  implements MigrationInterface
{
  name = "ConfigurableAdminRolePermissions1729000000073";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE admin_role_permissions (
        role varchar(20) NOT NULL CHECK (role IN ('staff', 'admin')),
        permission varchar(40) NOT NULL CHECK (permission IN (
          'jobs', 'employers', 'reports', 'support', 'content',
          'analytics', 'operations', 'notifications', 'billing'
        )),
        enabled boolean NOT NULL DEFAULT false,
        updated_by_user_id integer NULL REFERENCES users(id) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (role, permission)
      )
    `);
    await queryRunner.query(`
      INSERT INTO admin_role_permissions (role, permission, enabled)
      VALUES
        ('staff', 'jobs', true),
        ('staff', 'employers', true),
        ('staff', 'reports', true),
        ('staff', 'support', true),
        ('staff', 'content', true),
        ('staff', 'analytics', false),
        ('staff', 'operations', false),
        ('staff', 'notifications', false),
        ('staff', 'billing', false),
        ('admin', 'jobs', true),
        ('admin', 'employers', true),
        ('admin', 'reports', true),
        ('admin', 'support', true),
        ('admin', 'content', true),
        ('admin', 'analytics', true),
        ('admin', 'operations', true),
        ('admin', 'notifications', true),
        ('admin', 'billing', false)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("DROP TABLE admin_role_permissions");
  }
}

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseEnumPipe,
  Patch,
  UseGuards,
} from "@nestjs/common";
import { IsArray, IsIn, ArrayUnique } from "class-validator";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { AuditService } from "../audit/audit.service";
import { AuthenticatedUser } from "./auth.types";
import { CurrentUser } from "./current-user.decorator";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { Roles } from "./roles.decorator";
import { RolesGuard } from "./roles.guard";
import { UserRole } from "../users/user.entity";
import { ADMIN_PERMISSION_KEYS } from "./admin-permissions";

enum ManagedAdminRole {
  STAFF = UserRole.STAFF,
  ADMIN = UserRole.ADMIN,
}

class UpdateAdminRolePermissionsDto {
  @IsArray()
  @ArrayUnique()
  @IsIn(ADMIN_PERMISSION_KEYS, { each: true })
  permissions!: string[];
}

@Controller("admin/permissions")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPERADMIN)
export class AdminPermissionsController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  async list() {
    const rows = (await this.dataSource.query(
      `SELECT role, permission, enabled, updated_at AS "updatedAt"
       FROM admin_role_permissions
       ORDER BY role, permission`,
    )) as Array<{
      role: ManagedAdminRole;
      permission: string;
      enabled: boolean;
      updatedAt: Date;
    }>;
    return {
      permissionKeys: ADMIN_PERMISSION_KEYS,
      roles: [ManagedAdminRole.STAFF, ManagedAdminRole.ADMIN].map((role) => ({
        role,
        permissions: rows
          .filter((row) => row.role === role)
          .map((row) => ({
            key: row.permission,
            enabled: row.enabled,
            updatedAt: row.updatedAt,
          })),
      })),
    };
  }

  @Get("mine")
  @Header("Cache-Control", "private, no-store")
  @Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPERADMIN)
  async mine(@CurrentUser() actor: AuthenticatedUser) {
    if (actor.role === UserRole.SUPERADMIN)
      return { role: actor.role, permissions: ADMIN_PERMISSION_KEYS };
    const rows = (await this.dataSource.query(
      `SELECT permission FROM admin_role_permissions
       WHERE role = $1 AND enabled = true
       ORDER BY permission`,
      [actor.role],
    )) as Array<{ permission: string }>;
    return {
      role: actor.role,
      permissions: rows.map((row) => row.permission),
    };
  }

  @Patch("roles/:role")
  async update(
    @Param("role", new ParseEnumPipe(ManagedAdminRole))
    role: ManagedAdminRole,
    @Body() dto: UpdateAdminRolePermissionsDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const enabled = new Set(dto.permissions);
    if (
      role === ManagedAdminRole.STAFF &&
      (enabled.has("billing") || enabled.has("operations"))
    )
      throw new BadRequestException(
        "Billing and operations permissions can only be assigned to the admin role.",
      );
    return this.dataSource.transaction(async (manager) => {
      await manager.query(
        `SELECT permission FROM admin_role_permissions
         WHERE role = $1 ORDER BY permission FOR UPDATE`,
        [role],
      );
      const before = (await manager.query(
        `SELECT permission FROM admin_role_permissions
         WHERE role = $1 AND enabled = true
         ORDER BY permission`,
        [role],
      )) as Array<{ permission: string }>;
      for (const permission of ADMIN_PERMISSION_KEYS) {
        await manager.query(
          `INSERT INTO admin_role_permissions
             (role, permission, enabled, updated_by_user_id, updated_at)
           VALUES ($1, $2, $3, $4, now())
           ON CONFLICT (role, permission)
           DO UPDATE SET enabled = EXCLUDED.enabled,
                         updated_by_user_id = EXCLUDED.updated_by_user_id,
                         updated_at = now()`,
          [role, permission, enabled.has(permission), actor.id],
        );
      }
      const after = ADMIN_PERMISSION_KEYS.filter((permission) =>
        enabled.has(permission),
      );
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "admin.role_permissions_updated",
          targetType: "admin_role",
          targetId: role,
          details: {
            before: JSON.stringify(before.map((row) => row.permission)),
            after: JSON.stringify(after),
          },
        },
        manager,
      );
      return { role, permissions: after };
    });
  }
}

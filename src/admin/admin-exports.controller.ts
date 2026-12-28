import {
  Body,
  Controller,
  ForbiddenException,
  Post,
  UseGuards,
} from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { IsIn, IsInt, Max, Min } from "class-validator";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "../users/user.entity";
import { AuditService } from "../audit/audit.service";

class AuditAdminExportDto {
  @IsIn(["jobs", "candidate_accounts", "audit_log", "payment_reconciliation"])
  exportType!:
    | "jobs"
    | "candidate_accounts"
    | "audit_log"
    | "payment_reconciliation";

  @IsInt()
  @Min(0)
  @Max(50_000)
  rowCount!: number;

}

@Controller("admin/exports")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPERADMIN)
export class AdminExportsController {
  constructor(
    private readonly audit: AuditService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  @Post()
  async recordExport(
    @Body() dto: AuditAdminExportDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    if (
      actor.role !== UserRole.SUPERADMIN &&
      !["jobs", "payment_reconciliation"].includes(dto.exportType)
    )
      throw new ForbiddenException(
        "This export is restricted to superadmins.",
      );
    if (actor.role !== UserRole.SUPERADMIN) {
      const requiredPermission =
        dto.exportType === "jobs" ? "jobs" : "billing";
      const rows = (await this.dataSource.query(
        `SELECT enabled FROM admin_role_permissions
         WHERE role = $1 AND permission = $2`,
        [actor.role, requiredPermission],
      )) as Array<{ enabled: boolean }>;
      if (!rows[0]?.enabled)
        throw new ForbiddenException(
          "Your admin role does not have permission to export this data.",
        );
    }
    await this.audit.record({
      actorUserId: actor.id,
      action: "admin.data_exported",
      targetType: "admin_export",
      targetId: dto.exportType,
      details: { rowCount: dto.rowCount },
    });
    return { recorded: true };
  }
}

import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  UseGuards,
  ConflictException,
  DefaultValuePipe,
  Query,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { AdminPermissions } from "../auth/admin-permissions";
import { CurrentUser } from "../auth/current-user.decorator";
import { AuthenticatedUser } from "../auth/auth.types";
import { AuditService } from "../audit/audit.service";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { EmployerApprovalStatus, User, UserRole } from "../users/user.entity";
import { EmployerOrganization } from "../employers/organization.entity";
import { ReviewCompanyVerificationDto } from "./dto/review-company-verification.dto";

@Controller("admin/employers")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPERADMIN)
@AdminPermissions("employers")
export class AdminEmployersController {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(EmployerOrganization)
    private readonly organizations: Repository<EmployerOrganization>,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list() {
    return this.usersRepository.find({
      select: { id: true, email: true, displayName: true },
      where: {
        role: UserRole.EMPLOYER,
        isActive: true,
        employerApprovalStatus: EmployerApprovalStatus.APPROVED,
      },
      order: { displayName: "ASC", id: "ASC" },
    });
  }

  @Get("organizations/verification")
  async pendingCompanyVerifications(
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(25), ParseIntPipe) limit = 25,
  ) {
    const safePage = Math.min(1_000_000, Math.max(1, page));
    const safeLimit = Math.min(100, Math.max(1, limit));
    const [items, total] = await this.organizations.findAndCount({
      select: {
        id: true,
        name: true,
        website: true,
        industry: true,
        verificationStatus: true,
        verificationDetails: true,
        verificationRequestedAt: true,
      },
      where: { verificationStatus: "pending" },
      order: { verificationRequestedAt: "ASC", id: "ASC" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    });
    return { items, total, page: safePage, limit: safeLimit };
  }

  @Patch("organizations/:id/verification")
  async reviewCompanyVerification(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ReviewCompanyVerificationDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const saved = await this.organizations.manager.transaction(
      async (manager) => {
        const organizations = manager.getRepository(EmployerOrganization);
        const organization = await organizations.findOne({
          where: { id },
          lock: { mode: "pessimistic_write" },
        });
        if (!organization)
          throw new NotFoundException("Company workspace was not found.");
        if (organization.verificationStatus !== "pending")
          throw new ConflictException(
            "Only pending company-verification requests can be reviewed.",
          );
        organization.verificationStatus = dto.status;
        organization.verificationNote = dto.reason.trim();
        organization.verifiedAt = dto.status === "verified" ? new Date() : null;
        const updated = await organizations.save(organization);
        await this.audit.record(
          {
            actorUserId: actor.id,
            action: `admin.company_verification_${dto.status}`,
            targetType: "employer_organization",
            targetId: updated.id,
            details: { reason: updated.verificationNote },
          },
          manager,
        );
        return updated;
      },
    );
    return {
      id: saved.id,
      verificationStatus: saved.verificationStatus,
      verificationNote: saved.verificationNote,
      verifiedAt: saved.verifiedAt,
    };
  }
}

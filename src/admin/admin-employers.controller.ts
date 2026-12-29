import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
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
import { In, Repository } from "typeorm";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { AdminPermissions } from "../auth/admin-permissions";
import { CurrentUser } from "../auth/current-user.decorator";
import { AuthenticatedUser } from "../auth/auth.types";
import { AuditService } from "../audit/audit.service";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { EmployerApprovalStatus, User, UserRole } from "../users/user.entity";
import { EmployerOrganization } from "../employers/organization.entity";
import {
  EmployerOrganizationMember,
  OrganizationMemberRole,
} from "../employers/organization-member.entity";
import { EmployerCompanyVerificationRequest } from "../employers/company-verification-request.entity";
import { EmployerCompanyVerificationDocument } from "../employers/company-verification-document.entity";
import { UserNotification } from "../employers/user-notification.entity";
import { CandidateFileStorageService } from "../users/candidate-file-storage.service";
import { ReviewCompanyVerificationDto } from "./dto/review-company-verification.dto";
import { RecoverCompanyOwnershipDto } from "./dto/recover-company-ownership.dto";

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
    private readonly fileStorage: CandidateFileStorageService,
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
  @Header("Cache-Control", "private, no-store")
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
        verificationLegalName: true,
        verificationRegistrationNumber: true,
        verificationJurisdiction: true,
        verificationEvidenceUrl: true,
      },
      where: { verificationStatus: "pending" },
      order: { verificationRequestedAt: "ASC", id: "ASC" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    });
    if (!items.length)
      return { items, total, page: safePage, limit: safeLimit };
    const organizationIds = items.map(({ id }) => id);
    const requests = await this.organizations.manager
      .getRepository(EmployerCompanyVerificationRequest)
      .find({
        where: {
          organizationId: In(organizationIds),
          status: "pending",
        },
      });
    const requestByOrganization = new Map(
      requests.map((request) => [request.organizationId, request]),
    );
    const requestIds = requests.map(({ id }) => id);
    const documents = requestIds.length
      ? await this.organizations.manager
          .getRepository(EmployerCompanyVerificationDocument)
          .find({ where: { requestId: In(requestIds) } })
      : [];
    const documentsByRequest = new Map<number, typeof documents>();
    for (const document of documents) {
      const requestDocuments = documentsByRequest.get(document.requestId) ?? [];
      requestDocuments.push(document);
      documentsByRequest.set(document.requestId, requestDocuments);
    }
    return {
      items: items.map((organization) => {
        const request = requestByOrganization.get(organization.id);
        return {
          ...organization,
          requestId: request?.id ?? null,
          legalName: request?.legalName ?? organization.verificationLegalName,
          registrationNumber:
            request?.registrationNumber ??
            organization.verificationRegistrationNumber,
          jurisdiction:
            request?.jurisdiction ?? organization.verificationJurisdiction,
          evidenceUrl:
            request?.evidenceUrl ?? organization.verificationEvidenceUrl,
          details: request?.details ?? organization.verificationDetails,
          documents: request
            ? (documentsByRequest.get(request.id) ?? []).map((document) => ({
                id: document.id,
                originalName: document.originalName,
                contentType: document.contentType,
              }))
            : [],
        };
      }),
      total,
      page: safePage,
      limit: safeLimit,
    };
  }

  @Get("organizations/:id/ownership-candidates")
  @Header("Cache-Control", "private, no-store")
  async ownershipCandidates(@Param("id", ParseIntPipe) id: number) {
    if (!(await this.organizations.exist({ where: { id } })))
      throw new NotFoundException("Company workspace was not found.");
    const members = await this.organizations.manager
      .getRepository(EmployerOrganizationMember)
      .find({
        where: {
          organizationId: id,
          status: "active",
        },
        relations: { user: true },
        order: { createdAt: "ASC", id: "ASC" },
      });
    return {
      items: members
        .filter(
          (member) =>
            member.role !== OrganizationMemberRole.OWNER &&
            member.user?.role === UserRole.EMPLOYER &&
            member.user.isActive &&
            member.user.emailVerified &&
            member.user.employerApprovalStatus ===
              EmployerApprovalStatus.APPROVED,
        )
        .map((member) => ({
          memberId: member.id,
          email: member.email,
          displayName: member.user?.displayName ?? null,
          role: member.role,
        })),
    };
  }

  @Patch("organizations/:id/ownership")
  async recoverOrganizationOwnership(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: RecoverCompanyOwnershipDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const { memberId } = dto;
    const result = await this.organizations.manager.transaction(
      async (manager) => {
        const organization = await manager
          .getRepository(EmployerOrganization)
          .findOne({
            where: { id },
            lock: { mode: "pessimistic_write" },
          });
        if (!organization)
          throw new NotFoundException("Company workspace was not found.");
        const members = manager.getRepository(EmployerOrganizationMember);
        const target = await members.findOne({
          where: {
            id: memberId,
            organizationId: id,
            status: "active",
          },
          lock: { mode: "pessimistic_write" },
        });
        const targetUser = target?.userId
          ? await manager.getRepository(User).findOne({
              where: { id: target.userId },
              lock: { mode: "pessimistic_write" },
            })
          : null;
        if (
          !target ||
          target.role === OrganizationMemberRole.OWNER ||
          !targetUser ||
          targetUser.role !== UserRole.EMPLOYER ||
          !targetUser.isActive ||
          !targetUser.emailVerified ||
          targetUser.employerApprovalStatus !== EmployerApprovalStatus.APPROVED
        ) {
          throw new BadRequestException(
            "Choose an active, email-verified, approved employer member who is not already the owner.",
          );
        }
        const owners = await members.find({
          where: {
            organizationId: id,
            role: OrganizationMemberRole.OWNER,
          },
          lock: { mode: "pessimistic_write" },
        });
        for (const owner of owners) {
          if (owner.id === target.id) continue;
          owner.role = OrganizationMemberRole.ADMIN;
          await members.save(owner);
        }
        target.role = OrganizationMemberRole.OWNER;
        await members.save(target);
        const notifications = manager.getRepository(UserNotification);
        const affectedMembers = owners.filter(
          ({ id: ownerId }) => ownerId !== target.id,
        );
        await notifications.save(
          notifications.create({
            userId: targetUser.id,
            type: "organization_ownership_transferred",
            title: "Company ownership transferred",
            message: `An administrator transferred ownership of ${organization.name} to you.`,
            link: "/#dashboard/team",
            readAt: null,
          }),
        );
        for (const previousOwner of affectedMembers) {
          if (!previousOwner.userId) continue;
          await notifications.save(
            notifications.create({
              userId: previousOwner.userId,
              type: "organization_ownership_transferred",
              title: "Company ownership changed",
              message: `An administrator changed ownership of ${organization.name}. Your role is now admin.`,
              link: "/#dashboard/team",
              readAt: null,
            }),
          );
        }
        await this.audit.record(
          {
            actorUserId: actor.id,
            action: "admin.organization_ownership_recovered",
            targetType: "employer_organization",
            targetId: id,
            details: {
              previousOwnerMemberCount: owners.filter(
                ({ id: ownerId }) => ownerId !== target.id,
              ).length,
              newOwnerMemberId: target.id,
            },
          },
          manager,
        );
        return {
          organizationId: id,
          memberId: target.id,
          email: target.email,
        };
      },
    );
    return result;
  }

  @Get("organizations/:id/verification-documents/:documentId")
  @Header("Cache-Control", "private, no-store")
  async companyVerificationDocument(
    @Param("id", ParseIntPipe) id: number,
    @Param("documentId", ParseIntPipe) documentId: number,
  ) {
    const document = await this.organizations.manager
      .getRepository(EmployerCompanyVerificationDocument)
      .findOneBy({ id: documentId, organizationId: id });
    if (!document)
      throw new NotFoundException(
        "Company verification document was not found.",
      );
    return {
      originalName: document.originalName,
      contentType: document.contentType,
      url: await this.fileStorage.createSignedUrl(document.storagePath),
    };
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
        const request = await manager
          .getRepository(EmployerCompanyVerificationRequest)
          .findOne({
            where: { organizationId: id, status: "pending" },
            lock: { mode: "pessimistic_write" },
          });
        if (request) {
          request.status = dto.status;
          request.reviewNote = dto.reason.trim();
          request.reviewedByUserId = actor.id;
          request.reviewedAt = new Date();
          await manager
            .getRepository(EmployerCompanyVerificationRequest)
            .save(request);
        }
        organization.verificationStatus = dto.status;
        organization.verificationNote = dto.reason.trim();
        organization.verifiedAt = dto.status === "verified" ? new Date() : null;
        const updated = await organizations.save(organization);
        const owner = request?.requestedByUserId
          ? null
          : await manager.getRepository(EmployerOrganizationMember).findOne({
              where: {
                organizationId: id,
                role: OrganizationMemberRole.OWNER,
                status: "active",
              },
            });
        const recipientUserId = request?.requestedByUserId ?? owner?.userId;
        if (recipientUserId) {
          const notifications = manager.getRepository(UserNotification);
          await notifications.save(
            notifications.create({
              userId: recipientUserId,
              type: `company_verification_${dto.status}`,
              title: `Company verification ${dto.status}`,
              message: `${organization.name}: ${dto.reason.trim()}`,
              link: "/#dashboard/company",
              readAt: null,
            }),
          );
        }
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

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, Repository } from "typeorm";
import { AuditService } from "../audit/audit.service";
import { AuthenticatedUser } from "../auth/auth.types";
import { User, UserRole } from "../users/user.entity";
import { CreateSupportCaseDto } from "./dto/create-support-case.dto";
import { CreateSupportCaseMessageDto } from "./dto/create-support-case-message.dto";
import { UpdateSupportCaseDto } from "./dto/update-support-case.dto";
import { SupportCase, SupportCaseStatus } from "./support-case.entity";
import { SupportCaseMessage } from "./support-case-message.entity";

@Injectable()
export class SupportCasesService {
  constructor(
    @InjectRepository(SupportCase)
    private readonly cases: Repository<SupportCase>,
    @InjectRepository(SupportCaseMessage)
    private readonly messages: Repository<SupportCaseMessage>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async create(
    actor: AuthenticatedUser,
    dto: CreateSupportCaseDto,
  ): Promise<{ id: number; status: SupportCaseStatus }> {
    const subject = dto.subject.trim();
    const messageBody = dto.message.trim();
    if (subject.length < 5 || messageBody.length < 10) {
      throw new BadRequestException(
        "Enter a subject of at least 5 characters and a message of at least 10 characters.",
      );
    }
    return this.dataSource.transaction(async (manager) => {
      const cases = manager.getRepository(SupportCase);
      const messages = manager.getRepository(SupportCaseMessage);
      const supportCase = await cases.save(
        cases.create({
          requesterUserId: actor.id,
          subject,
          category: dto.category,
          status: SupportCaseStatus.OPEN,
          priority: "normal",
          assignedToUserId: null,
        }),
      );
      await messages.save(
        messages.create({
          caseId: supportCase.id,
          senderUserId: actor.id,
          isInternal: false,
          body: messageBody,
        }),
      );
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "support.case_created",
          targetType: "support_case",
          targetId: supportCase.id,
          details: { category: supportCase.category },
        },
        manager,
      );
      return { id: supportCase.id, status: supportCase.status };
    });
  }

  async listMine(
    requesterUserId: number,
    page = 1,
    limit = 25,
  ) {
    const safePage = Math.min(1_000_000, Math.max(1, page));
    const safeLimit = Math.min(50, Math.max(1, limit));
    const [items, total] = await this.cases.findAndCount({
      where: { requesterUserId },
      order: { updatedAt: "DESC", id: "DESC" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    });
    return { items, total, page: safePage, limit: safeLimit };
  }

  async getMine(requesterUserId: number, caseId: number) {
    const supportCase = await this.cases.findOneBy({
      id: caseId,
      requesterUserId,
    });
    if (!supportCase) throw new NotFoundException("Support case was not found.");
    const messages = await this.messages.find({
      where: { caseId, isInternal: false },
      order: { createdAt: "ASC", id: "ASC" },
    });
    return { ...supportCase, messages };
  }

  async addMineMessage(
    actor: AuthenticatedUser,
    caseId: number,
    dto: CreateSupportCaseMessageDto,
  ) {
    const body = dto.body.trim();
    if (body.length < 2) {
      throw new BadRequestException(
        "A reply must contain at least 2 non-space characters.",
      );
    }
    return this.dataSource.transaction(async (manager) => {
      const cases = manager.getRepository(SupportCase);
      const supportCase = await cases.findOne({
        where: { id: caseId, requesterUserId: actor.id },
        lock: { mode: "pessimistic_write" },
      });
      if (!supportCase)
        throw new NotFoundException("Support case was not found.");
      if (
        supportCase.status === SupportCaseStatus.RESOLVED ||
        supportCase.status === SupportCaseStatus.CLOSED
      ) {
        throw new ConflictException(
          "This case is closed. Create a new support case for further help.",
        );
      }
      if (dto.internal) {
        throw new BadRequestException(
          "Customers cannot create internal support notes.",
        );
      }
      const message = await manager.getRepository(SupportCaseMessage).save({
        caseId,
        senderUserId: actor.id,
        isInternal: false,
        body,
      });
      if (supportCase.status === SupportCaseStatus.WAITING_FOR_USER) {
        supportCase.status = SupportCaseStatus.OPEN;
        await cases.save(supportCase);
      }
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "support.case_message_added",
          targetType: "support_case",
          targetId: caseId,
          details: { internal: false },
        },
        manager,
      );
      return message;
    });
  }

  async listForAdmin(
    page = 1,
    limit = 25,
    status?: SupportCaseStatus,
  ) {
    const safePage = Math.min(1_000_000, Math.max(1, page));
    const safeLimit = Math.min(100, Math.max(1, limit));
    const query = this.cases
      .createQueryBuilder("supportCase")
      .orderBy("supportCase.updatedAt", "ASC")
      .addOrderBy("supportCase.id", "ASC")
      .skip((safePage - 1) * safeLimit)
      .take(safeLimit);
    if (status) query.andWhere("supportCase.status = :status", { status });
    const [entities, total] = await query.getManyAndCount();
    const requesterIds = [...new Set(entities.map((entry) => entry.requesterUserId))];
    const requesters = requesterIds.length
      ? await this.users.find({
          select: { id: true, displayName: true, email: true },
          where: requesterIds.map((id) => ({ id })),
        })
      : [];
    const requesterMap = new Map(requesters.map((user) => [user.id, user]));
    return {
      items: entities.map((entry) => ({
        ...entry,
        requester: requesterMap.get(entry.requesterUserId) ?? null,
      })),
      total,
      page: safePage,
      limit: safeLimit,
    };
  }

  async getForAdmin(caseId: number) {
    const supportCase = await this.cases.findOneBy({ id: caseId });
    if (!supportCase) throw new NotFoundException("Support case was not found.");
    const [requester, messages] = await Promise.all([
      this.users.findOne({
        select: { id: true, displayName: true, email: true },
        where: { id: supportCase.requesterUserId },
      }),
      this.messages.find({
        where: { caseId },
        order: { createdAt: "ASC", id: "ASC" },
      }),
    ]);
    return { ...supportCase, requester, messages };
  }

  async addAdminMessage(
    actor: AuthenticatedUser,
    caseId: number,
    dto: CreateSupportCaseMessageDto,
  ) {
    const body = dto.body.trim();
    if (body.length < 2) {
      throw new BadRequestException(
        "A reply must contain at least 2 non-space characters.",
      );
    }
    return this.dataSource.transaction(async (manager) => {
      const cases = manager.getRepository(SupportCase);
      const supportCase = await cases.findOne({
        where: { id: caseId },
        lock: { mode: "pessimistic_write" },
      });
      if (!supportCase)
        throw new NotFoundException("Support case was not found.");
      const internal = dto.internal ?? false;
      if (
        !internal &&
        supportCase.status === SupportCaseStatus.CLOSED
      ) {
        throw new ConflictException(
          "A public reply cannot be added to a closed case.",
        );
      }
      const message = await manager.getRepository(SupportCaseMessage).save({
        caseId,
        senderUserId: actor.id,
        isInternal: internal,
        body,
      });
      if (!internal && supportCase.status !== SupportCaseStatus.CLOSED) {
        supportCase.status = SupportCaseStatus.WAITING_FOR_USER;
        await cases.save(supportCase);
      }
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: internal
            ? "support.case_internal_note_added"
            : "support.case_reply_sent",
          targetType: "support_case",
          targetId: caseId,
          details: { internal },
        },
        manager,
      );
      return message;
    });
  }

  async updateForAdmin(
    actor: AuthenticatedUser,
    caseId: number,
    dto: UpdateSupportCaseDto,
  ) {
    if (
      dto.assignedToUserId !== undefined &&
      dto.assignedToUserId !== null
    ) {
      const assignee = await this.users.findOneBy({
        id: dto.assignedToUserId,
        isActive: true,
      });
      if (
        !assignee ||
        ![UserRole.STAFF, UserRole.ADMIN, UserRole.SUPERADMIN].includes(
          assignee.role,
        )
      ) {
        throw new BadRequestException(
          "Choose an active staff, admin, or superadmin assignee.",
        );
      }
    }
    return this.dataSource.transaction(async (manager) => {
      const cases = manager.getRepository(SupportCase);
      const supportCase = await cases.findOne({
        where: { id: caseId },
        lock: { mode: "pessimistic_write" },
      });
      if (!supportCase)
        throw new NotFoundException("Support case was not found.");
      if (dto.status !== undefined) supportCase.status = dto.status;
      if (dto.priority !== undefined) supportCase.priority = dto.priority;
      if (dto.assignedToUserId !== undefined) {
        supportCase.assignedToUserId = dto.assignedToUserId;
      }
      const updated = await cases.save(supportCase);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "support.case_updated",
          targetType: "support_case",
          targetId: caseId,
          details: {
            status: updated.status,
            priority: updated.priority,
            assignedToUserId: updated.assignedToUserId,
          },
        },
        manager,
      );
      return updated;
    });
  }

  async dashboardCounts(): Promise<{
    openCases: number;
    overdueCases: number;
  }> {
    const activeStatuses = [
      SupportCaseStatus.OPEN,
      SupportCaseStatus.IN_PROGRESS,
      SupportCaseStatus.WAITING_FOR_USER,
    ];
    const staffActionStatuses = [
      SupportCaseStatus.OPEN,
      SupportCaseStatus.IN_PROGRESS,
    ];
    const [openCases, overdueCases] = await Promise.all([
      this.cases.count({ where: activeStatuses.map((status) => ({ status })) }),
      this.cases
        .createQueryBuilder("supportCase")
        .where("supportCase.status IN (:...statuses)", {
          statuses: staffActionStatuses,
        })
        .andWhere("supportCase.createdAt < now() - INTERVAL '24 hours'")
        .getCount(),
    ]);
    return { openCases, overdueCases };
  }
}

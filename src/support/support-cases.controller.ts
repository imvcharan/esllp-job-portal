import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Header,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/current-user.decorator";
import { AdminPermissions } from "../auth/admin-permissions";
import { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "../users/user.entity";
import { CreateSupportCaseDto } from "./dto/create-support-case.dto";
import { CreateSupportCaseMessageDto } from "./dto/create-support-case-message.dto";
import { UpdateSupportCaseDto } from "./dto/update-support-case.dto";
import { SupportCaseStatus } from "./support-case.entity";
import { SupportCasesService } from "./support-cases.service";

@Controller("support/cases")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CANDIDATE, UserRole.EMPLOYER)
export class SupportCasesController {
  constructor(private readonly supportCases: SupportCasesService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(25), ParseIntPipe) limit = 25,
  ) {
    return this.supportCases.listMine(actor.id, page, limit);
  }

  @Post()
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateSupportCaseDto,
  ) {
    return this.supportCases.create(actor, dto);
  }

  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @Param("id", ParseIntPipe) caseId: number,
  ) {
    return this.supportCases.getMine(actor.id, caseId);
  }

  @Post(":id/messages")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  addMessage(
    @CurrentUser() actor: AuthenticatedUser,
    @Param("id", ParseIntPipe) caseId: number,
    @Body() dto: CreateSupportCaseMessageDto,
  ) {
    return this.supportCases.addMineMessage(actor, caseId, dto);
  }
}

@Controller("admin/support/cases")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPERADMIN)
@AdminPermissions("support")
export class AdminSupportCasesController {
  constructor(private readonly supportCases: SupportCasesService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  list(
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(25), ParseIntPipe) limit = 25,
    @Query(
      "status",
      new ParseEnumPipe(SupportCaseStatus, { optional: true }),
    )
    status?: SupportCaseStatus,
  ) {
    return this.supportCases.listForAdmin(page, limit, status);
  }

  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  get(@Param("id", ParseIntPipe) caseId: number) {
    return this.supportCases.getForAdmin(caseId);
  }

  @Post(":id/messages")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  addMessage(
    @CurrentUser() actor: AuthenticatedUser,
    @Param("id", ParseIntPipe) caseId: number,
    @Body() dto: CreateSupportCaseMessageDto,
  ) {
    return this.supportCases.addAdminMessage(actor, caseId, dto);
  }

  @Patch(":id")
  @Header("Cache-Control", "private, no-store")
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param("id", ParseIntPipe) caseId: number,
    @Body() dto: UpdateSupportCaseDto,
  ) {
    return this.supportCases.updateForAdmin(actor, caseId, dto);
  }
}

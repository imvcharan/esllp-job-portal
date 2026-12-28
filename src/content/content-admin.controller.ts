import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Request } from "express";
import { CurrentUser } from "../auth/current-user.decorator";
import { AdminPermissions } from "../auth/admin-permissions";
import { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "../users/user.entity";
import { ContentService } from "./content.service";
import { CreateContentEntryDto } from "./dto/create-content-entry.dto";
import { UpdateContentEntryDto } from "./dto/update-content-entry.dto";
import { ReviewContentEntryDto } from "./dto/review-content-entry.dto";
import { UpdateContentSeoSettingsDto } from "./dto/update-content-seo-settings.dto";
import { ContentReviewStatus, ContentType } from "./content-entry.entity";

@Controller("admin/content")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPERADMIN)
@AdminPermissions("content")
export class ContentAdminController {
  constructor(private readonly contentService: ContentService) {}

  @Get()
  list(
    @Query("page") page = "1",
    @Query("limit") limit = "25",
    @Query("q") query?: string,
    @Query("type", new ParseEnumPipe(ContentType, { optional: true }))
    type?: ContentType,
    @Query(
      "status",
      new ParseEnumPipe(ContentReviewStatus, { optional: true }),
    )
    status?: ContentReviewStatus,
  ) {
    return this.contentService.listAdminPage(
      Number(page),
      Number(limit),
      query,
      type,
      status,
    );
  }

  @Get("seo-settings")
  seoSettings() {
    return this.contentService.getSeoSettings();
  }

  @Put("seo-settings")
  updateSeoSettings(
    @Body() dto: UpdateContentSeoSettingsDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.contentService.updateSeoSettings(actor.id, dto, request.ip);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  create(
    @Body() dto: CreateContentEntryDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.contentService.create(actor.id, dto, request.ip);
  }

  @Patch(":id")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateContentEntryDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.contentService.update(actor.id, id, dto, request.ip);
  }

  @Post(":id/submit-for-review")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  submitForReview(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.contentService.submitForReview(actor.id, id, request.ip);
  }

  @Post(":id/review")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  review(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ReviewContentEntryDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.contentService.review(
      actor.id,
      id,
      dto.approved,
      dto.reason,
      request.ip,
    );
  }

  @Get(":id/revisions")
  revisions(@Param("id", ParseIntPipe) id: number) {
    return this.contentService.listRevisions(id);
  }

  @Post(":id/revisions/:revisionId/restore")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  restoreRevision(
    @Param("id", ParseIntPipe) id: number,
    @Param("revisionId", ParseIntPipe) revisionId: number,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.contentService.restoreRevision(
      actor.id,
      id,
      revisionId,
      request.ip,
    );
  }
}

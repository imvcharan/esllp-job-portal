import {
  Body,
  Controller,
  Delete,
  DefaultValuePipe,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { AuthenticatedUser } from "../auth/auth.types";
import { AdminPermissions } from "../auth/admin-permissions";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "../users/user.entity";
import { CreateJobDto } from "./dto/create-job.dto";
import { UpdateJobDto } from "./dto/update-job.dto";
import { ModerateJobDto } from "./dto/moderate-job.dto";
import { CreateFeaturedPlacementDto } from "./dto/create-featured-placement.dto";
import { CancelFeaturedPlacementDto } from "./dto/cancel-featured-placement.dto";
import { JobsService } from "./jobs.service";

@Controller("admin/jobs")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPERADMIN)
@AdminPermissions("jobs")
export class AdminJobsController {
  constructor(private readonly jobsService: JobsService) {}

  @Get()
  findAll(
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(25), ParseIntPipe) limit = 25,
    @Query("q") query?: string,
    @Query("status") status?: string,
    @Query("company") company?: string,
  ) {
    return this.jobsService.findAllForAdministration(page, limit, {
      query,
      status,
      company,
    });
  }

  @Get("featured-placements")
  featuredPlacements() {
    return this.jobsService.listFeaturedPlacements();
  }

  @Get(":id/revisions")
  jobRevisions(@Param("id", ParseIntPipe) id: number) {
    return this.jobsService.getJobRevisions(id);
  }

  @Post("featured-placements")
  createFeaturedPlacement(
    @Body() dto: CreateFeaturedPlacementDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.jobsService.createFeaturedPlacement(dto, actor);
  }

  @Patch("featured-placements/:id/cancel")
  cancelFeaturedPlacement(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: CancelFeaturedPlacementDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.jobsService.cancelFeaturedPlacement(id, dto.reason, actor);
  }

  @Post()
  create(
    @Body() dto: CreateJobDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.jobsService.create(dto, actor, request.ip);
  }

  @Patch(":id")
  async update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateJobDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    const job = await this.jobsService.update(id, dto, actor, request.ip);
    if (!job) {
      throw new NotFoundException(`Job ${id} was not found`);
    }
    return job;
  }

  @Patch(":id/moderation")
  moderate(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ModerateJobDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.jobsService.moderate(
      id,
      dto.status,
      dto.reason,
      actor,
      request.ip,
    );
  }

  @Delete(":id")
  async archive(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    const job = await this.jobsService.archive(id, actor, request.ip);
    if (!job) {
      throw new NotFoundException(`Job ${id} was not found`);
    }
    return { success: true };
  }

  @Delete(":id/permanent")
  permanentlyDelete(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.jobsService.permanentlyDelete(id, actor, request.ip);
  }
}

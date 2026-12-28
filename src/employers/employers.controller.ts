import {
  BadRequestException,
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  Header,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/current-user.decorator";
import { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "../users/user.entity";
import {
  BulkCreateEmployerJobsDto,
  BulkValidateEmployerJobsDto,
  CreateEmployerJobDto,
  UpdateEmployerJobDto,
} from "./dto/employer-job.dto";
import { UpdateCompanyDto } from "./dto/update-company.dto";
import { RequestCompanyVerificationDto } from "./dto/request-company-verification.dto";
import {
  AcceptTeamInviteDto,
  AssignApplicationDto,
  CreateEmployerSubscriptionDto,
  CreateEmployerInterviewDto,
  CreateEmployerOfferDto,
  CreateEmployerNoteDto,
  EmployerInterviewFeedbackDto,
  EmployerApplicantsQueryDto,
  EmployerHiringReportQueryDto,
  EmployerTagDto,
  InviteTeamMemberDto,
  UpdateTeamMemberDto,
  UpdateEmployerInterviewDto,
  VerifyRazorpaySubscriptionDto,
} from "./dto/employer-workflow.dto";
import { UpdateApplicationStatusDto } from "../users/dto/update-application-status.dto";
import { EmployersService } from "./employers.service";
import { CreateEmployerSavedSearchDto } from "./dto/employer-saved-search.dto";
import { UpdateEmployerSavedSearchDto } from "./dto/update-employer-saved-search.dto";
import { EmployerApplicationScorecardDto } from "./dto/employer-application-scorecard.dto";
import { UpdateEmployerBillingProfileDto } from "./dto/update-employer-billing-profile.dto";
import { EmployerCandidateMatchReviewDto } from "./dto/employer-candidate-match-review.dto";
import { LocalJobAssistanceDto } from "./dto/local-job-assistance.dto";
import { CreateCandidateApplicationMessageDto } from "../users/dto/create-candidate-application-message.dto";
import { ResolveCandidateWithdrawalDto } from "../users/dto/resolve-candidate-withdrawal.dto";
import {
  AllowPendingEmployerReadOnly,
  EmployerApprovalGuard,
} from "./employer-approval.guard";

function optionalOrganizationId(value?: string): number | undefined {
  if (value === undefined) return undefined;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1)
    throw new BadRequestException(
      "X-Organization-Id must be a positive integer.",
    );
  return id;
}

@Controller("employer")
@UseGuards(JwtAuthGuard, RolesGuard, EmployerApprovalGuard)
@Roles(UserRole.EMPLOYER)
export class EmployersController {
  constructor(private readonly employersService: EmployersService) {}

  @Get("organizations")
  @Header("Cache-Control", "private, no-store")
  @AllowPendingEmployerReadOnly()
  organizations(@CurrentUser() user: AuthenticatedUser) {
    return this.employersService.listOrganizations(user);
  }

  @Get("dashboard")
  @Header("Cache-Control", "private, no-store")
  @AllowPendingEmployerReadOnly()
  dashboard(
    @CurrentUser() user: AuthenticatedUser,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.getDashboard(
      user,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("company")
  @Header("Cache-Control", "private, no-store")
  @AllowPendingEmployerReadOnly()
  company(
    @CurrentUser() user: AuthenticatedUser,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.getCompany(
      user,
      optionalOrganizationId(organizationId),
    );
  }

  @Patch("company")
  updateCompany(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateCompanyDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.updateCompany(
      user,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("company/verification")
  requestCompanyVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RequestCompanyVerificationDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.requestCompanyVerification(
      user,
      dto.details,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("jobs")
  @Header("Cache-Control", "private, no-store")
  @AllowPendingEmployerReadOnly()
  jobs(
    @CurrentUser() user: AuthenticatedUser,
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(25), ParseIntPipe) limit = 25,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.listJobs(
      user,
      page,
      limit,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("jobs")
  createJob(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateEmployerJobDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.createJob(
      user,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("jobs/assistance")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  localJobAssistance(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: LocalJobAssistanceDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.localJobAssistance(
      user,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("jobs/bulk")
  bulkCreateJobs(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: BulkCreateEmployerJobsDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.bulkCreateJobs(
      user,
      dto.jobs,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("jobs/bulk/validate")
  validateBulkJobs(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: BulkValidateEmployerJobsDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.validateBulkJobs(
      user,
      dto.jobs,
      optionalOrganizationId(organizationId),
    );
  }

  @Patch("jobs/:jobId")
  updateJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param("jobId", ParseIntPipe) jobId: number,
    @Body() dto: UpdateEmployerJobDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.updateJob(
      user,
      jobId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("jobs/:jobId/publish")
  publishJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param("jobId", ParseIntPipe) jobId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.publishJob(
      user,
      jobId,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("jobs/:jobId/candidate-matches")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  candidatesForJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param("jobId", ParseIntPipe) jobId: number,
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(20), ParseIntPipe) limit = 20,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.matchCandidatesToJob(
      user,
      jobId,
      page,
      limit,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("jobs/:jobId/candidate-match-reviews")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  saveCandidateMatchReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("jobId", ParseIntPipe) jobId: number,
    @Body() dto: EmployerCandidateMatchReviewDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.saveCandidateMatchReview(
      user,
      jobId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("jobs/:jobId/close")
  closeJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param("jobId", ParseIntPipe) jobId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.closeJob(
      user,
      jobId,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("applications")
  @Header("Cache-Control", "private, no-store")
  applications(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: EmployerApplicantsQueryDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.listApplicants(
      user,
      query,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("reports/hiring")
  @Header("Cache-Control", "private, no-store")
  hiringReport(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: EmployerHiringReportQueryDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.hiringReport(
      user,
      query,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("applications/:applicationId/resume-url")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  applicationResumeUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.createApplicationFileUrl(
      user,
      applicationId,
      null,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("applications/:applicationId/documents/:documentId/url")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  applicationDocumentUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Param("documentId", ParseIntPipe) documentId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.createApplicationFileUrl(
      user,
      applicationId,
      documentId,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("candidates")
  @Header("Cache-Control", "private, no-store")
  candidates(
    @CurrentUser() user: AuthenticatedUser,
    @Query("q") query = "",
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(20), ParseIntPipe) limit = 20,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.searchCandidates(
      user,
      query,
      page,
      limit,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("candidates/:candidateId/resume")
  @Header("Cache-Control", "private, no-store")
  unlockCandidateResume(
    @CurrentUser() user: AuthenticatedUser,
    @Param("candidateId", ParseIntPipe) candidateId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.unlockCandidateResume(
      user,
      candidateId,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("candidate-searches")
  candidateSearches(
    @CurrentUser() user: AuthenticatedUser,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.listCandidateSearches(
      user,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("candidate-searches")
  saveCandidateSearch(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateEmployerSavedSearchDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.saveCandidateSearch(
      user,
      body,
      optionalOrganizationId(organizationId),
    );
  }

  @Patch("candidate-searches/:searchId")
  updateCandidateSearch(
    @CurrentUser() user: AuthenticatedUser,
    @Param("searchId", ParseIntPipe) searchId: number,
    @Body() dto: UpdateEmployerSavedSearchDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.updateCandidateSearch(
      user,
      searchId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Delete("candidate-searches/:searchId")
  deleteCandidateSearch(
    @CurrentUser() user: AuthenticatedUser,
    @Param("searchId", ParseIntPipe) searchId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.deleteCandidateSearch(
      user,
      searchId,
      optionalOrganizationId(organizationId),
    );
  }

  @Patch("applications/:applicationId/status")
  updateApplicationStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Body() body: UpdateApplicationStatusDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.updateApplicationStatus(
      user,
      applicationId,
      body.status,
      body.note,
      optionalOrganizationId(organizationId),
    );
  }

  @Patch("applications/:applicationId/assignee")
  assignApplication(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Body() dto: AssignApplicationDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.assignApplication(
      user,
      applicationId,
      dto.assigneeUserId,
      optionalOrganizationId(organizationId),
    );
  }

  @Put("applications/:applicationId/scorecard")
  saveApplicationScorecard(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Body() dto: EmployerApplicationScorecardDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.saveApplicationScorecard(
      user,
      applicationId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("applications/:applicationId/offer")
  createApplicationOffer(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Body() dto: CreateEmployerOfferDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.createApplicationOffer(
      user,
      applicationId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("applications/:applicationId/withdrawal")
  resolveWithdrawal(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Body() dto: ResolveCandidateWithdrawalDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.resolveWithdrawalRequest(
      user,
      applicationId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("applications/:applicationId/messages")
  @Header("Cache-Control", "private, no-store")
  applicationMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(25), ParseIntPipe) limit = 25,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.listApplicationMessages(
      user,
      applicationId,
      page,
      limit,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("applications/:applicationId/messages")
  sendApplicationMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Body() dto: CreateCandidateApplicationMessageDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.sendApplicationMessage(
      user,
      applicationId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("applications/:applicationId/notes")
  addApplicationNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Body() dto: CreateEmployerNoteDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.addApplicationNote(
      user,
      applicationId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("applications/:applicationId/tags")
  addApplicationTag(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Body() dto: EmployerTagDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.addApplicationTag(
      user,
      applicationId,
      dto.label,
      optionalOrganizationId(organizationId),
    );
  }

  @Delete("applications/:applicationId/tags/:tagId")
  removeApplicationTag(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Param("tagId", ParseIntPipe) tagId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.removeApplicationTag(
      user,
      applicationId,
      tagId,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("interviews")
  interviews(
    @CurrentUser() user: AuthenticatedUser,
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(25), ParseIntPipe) limit = 25,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.listInterviews(
      user,
      page,
      limit,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("applications/:applicationId/interviews")
  createInterview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("applicationId", ParseIntPipe) applicationId: number,
    @Body() dto: CreateEmployerInterviewDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.createInterview(
      user,
      applicationId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("interviews/:interviewId/cancel")
  cancelInterview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("interviewId", ParseIntPipe) interviewId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.cancelInterview(
      user,
      interviewId,
      optionalOrganizationId(organizationId),
    );
  }

  @Patch("interviews/:interviewId")
  rescheduleInterview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("interviewId", ParseIntPipe) interviewId: number,
    @Body() dto: UpdateEmployerInterviewDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.rescheduleInterview(
      user,
      interviewId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("interviews/:interviewId/complete")
  completeInterview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("interviewId", ParseIntPipe) interviewId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.completeInterview(
      user,
      interviewId,
      optionalOrganizationId(organizationId),
    );
  }

  @Put("interviews/:interviewId/feedback")
  saveInterviewFeedback(
    @CurrentUser() user: AuthenticatedUser,
    @Param("interviewId", ParseIntPipe) interviewId: number,
    @Body() dto: EmployerInterviewFeedbackDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.saveInterviewFeedback(
      user,
      interviewId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("team")
  team(
    @CurrentUser() user: AuthenticatedUser,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.listTeam(
      user,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("team/invitations")
  inviteTeamMember(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: InviteTeamMemberDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.inviteTeamMember(
      user,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("team/:memberId/resend")
  resendTeamInvite(
    @CurrentUser() user: AuthenticatedUser,
    @Param("memberId", ParseIntPipe) memberId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.resendTeamInvite(
      user,
      memberId,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("team/accept")
  acceptTeamInvite(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: AcceptTeamInviteDto,
  ) {
    return this.employersService.acceptTeamInvite(user, body.token);
  }

  @Patch("team/:memberId")
  updateTeamMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param("memberId", ParseIntPipe) memberId: number,
    @Body() dto: UpdateTeamMemberDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.updateTeamMember(
      user,
      memberId,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("team/:memberId/transfer-ownership")
  transferOwnership(
    @CurrentUser() user: AuthenticatedUser,
    @Param("memberId", ParseIntPipe) memberId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.transferOrganizationOwnership(
      user,
      memberId,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("notifications")
  notifications(
    @CurrentUser() user: AuthenticatedUser,
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
  ) {
    return this.employersService.listNotifications(user, page);
  }

  @Patch("notifications/:notificationId/read")
  markNotificationRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notificationId", ParseIntPipe) notificationId: number,
  ) {
    return this.employersService.markNotificationRead(user, notificationId);
  }

  @Get("billing")
  billing(
    @CurrentUser() user: AuthenticatedUser,
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.billingSummary(
      user,
      optionalOrganizationId(organizationId),
      page,
    );
  }

  @Patch("billing/profile")
  updateBillingProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateEmployerBillingProfileDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.updateBillingProfile(
      user,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("billing/invoices/:paymentId")
  @Header("Cache-Control", "private, no-store")
  subscriptionInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param("paymentId", ParseIntPipe) paymentId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.subscriptionInvoiceUrl(
      user,
      paymentId,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("billing/subscribe")
  subscribe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateEmployerSubscriptionDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.createSubscription(
      user,
      body.planKey,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("billing/verify")
  verifySubscription(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: VerifyRazorpaySubscriptionDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.verifySubscription(
      user,
      body,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("billing/cancel")
  cancelSubscription(
    @CurrentUser() user: AuthenticatedUser,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.employersService.cancelSubscription(
      user,
      optionalOrganizationId(organizationId),
    );
  }
}

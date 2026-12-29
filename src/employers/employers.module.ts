import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AuthModule } from "../auth/auth.module";
import { AuditModule } from "../audit/audit.module";
import { JobsModule } from "../jobs/jobs.module";
import { CandidateProfileModule } from "../users/candidate-profile.module";
import { CandidateApplication } from "../users/candidate-application.entity";
import { CandidateApplicationStatus } from "../users/candidate-application-status.entity";
import { CandidateFileStorageService } from "../users/candidate-file-storage.service";
import { Job } from "../jobs/job.entity";
import { User } from "../users/user.entity";
import { EmployerApplicationNote } from "./employer-application-note.entity";
import { EmployerApplicationTag } from "./employer-application-tag.entity";
import { EmployerApplicationTagCatalog } from "./employer-application-tag-catalog.entity";
import { EmployerJobImportBatch } from "./employer-job-import.entity";
import { EmployerInterview } from "./employer-interview.entity";
import { EmployerInterviewFeedback } from "./employer-interview-feedback.entity";
import { EmployerInterviewParticipant } from "./employer-interview-participant.entity";
import { EmployerOrganizationMember } from "./organization-member.entity";
import { EmployerOrganization } from "./organization.entity";
import { EmployerCompanyVerificationRequest } from "./company-verification-request.entity";
import { EmployerCompanyVerificationDocument } from "./company-verification-document.entity";
import { RazorpayWebhookEvent } from "./razorpay-webhook-event.entity";
import { UserNotification } from "./user-notification.entity";
import { EmployersController } from "./employers.controller";
import { RazorpayWebhookController } from "./razorpay-webhook.controller";
import { EmployersService } from "./employers.service";
import { EmployerApprovalGuard } from "./employer-approval.guard";
import { CandidateApplicationOffer } from "../users/candidate-application-offer.entity";
import { CandidateApplicationMessage } from "../users/candidate-application-message.entity";
import { CandidateProfile } from "../users/candidate-profile.entity";
import { PaymentsModule } from "../payments/payments.module";
import { EmployerSavedSearch } from "./employer-saved-search.entity";
import {
  PublicCompaniesApiController,
  PublicCompanyPagesController,
} from "./public-company-pages.controller";
import { EmployerApplicationScorecard } from "./employer-application-scorecard.entity";
import { CandidateApplicationDocument } from "../users/candidate-application-document.entity";
import { CandidateResumeVersion } from "../users/candidate-resume-version.entity";
import { PlatformConfigurationModule } from "../platform-config/platform-configuration.module";
import { InterviewReminderService } from "./interview-reminder.service";
import { FeaturedJobPlacement } from "./featured-job-placement.entity";
import { GoogleCalendarService } from "./google-calendar.service";
import { InfrastructureModule } from "../infrastructure/infrastructure.module";
import { EmployerCandidateMatchReview } from "./employer-candidate-match-review.entity";
import { EmployerCommercialOrder } from "../payments/employer-commercial-order.entity";
import { EmployerCommercialProduct } from "../payments/employer-commercial-product.entity";
import { EmployerCommercialRequest } from "./commercial-request.entity";
import { EmployerCommercialController } from "./employer-commercial.controller";
import { EmployerCommercialWebhookController } from "./employer-commercial.controller";
import { EmployerCommercialService } from "./employer-commercial.service";
import { AdminEmployerCommercialController } from "./admin-employer-commercial.controller";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EmployerOrganization,
      EmployerOrganizationMember,
      EmployerCompanyVerificationRequest,
      EmployerCompanyVerificationDocument,
      EmployerApplicationNote,
      EmployerApplicationTag,
      EmployerApplicationTagCatalog,
      EmployerJobImportBatch,
      EmployerInterview,
      EmployerInterviewFeedback,
      EmployerInterviewParticipant,
      UserNotification,
      RazorpayWebhookEvent,
      CandidateApplication,
      CandidateApplicationStatus,
      CandidateApplicationOffer,
      CandidateApplicationMessage,
      CandidateProfile,
      Job,
      User,
      EmployerSavedSearch,
      EmployerApplicationScorecard,
      CandidateApplicationDocument,
      CandidateResumeVersion,
      FeaturedJobPlacement,
      EmployerCandidateMatchReview,
      EmployerCommercialOrder,
      EmployerCommercialProduct,
      EmployerCommercialRequest,
    ]),
    AuthModule,
    AuditModule,
    JobsModule,
    CandidateProfileModule,
    PaymentsModule,
    PlatformConfigurationModule,
    InfrastructureModule,
  ],
  controllers: [
    EmployersController,
    RazorpayWebhookController,
    PublicCompanyPagesController,
    PublicCompaniesApiController,
    EmployerCommercialController,
    EmployerCommercialWebhookController,
    AdminEmployerCommercialController,
  ],
  providers: [
    EmployersService,
    EmployerApprovalGuard,
    InterviewReminderService,
    GoogleCalendarService,
    EmployerCommercialService,
  ],
  exports: [EmployersService, InterviewReminderService],
})
export class EmployersModule {}

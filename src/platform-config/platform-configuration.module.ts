import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AuditModule } from "../audit/audit.module";
import { EmployerOrganization } from "../employers/organization.entity";
import { CandidateApplication } from "../users/candidate-application.entity";
import { Job } from "../jobs/job.entity";
import { PlatformConfiguration } from "./platform-configuration.entity";
import { PlatformConfigurationService } from "./platform-configuration.service";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PlatformConfiguration,
      CandidateApplication,
      Job,
      EmployerOrganization,
    ]),
    AuditModule,
  ],
  providers: [PlatformConfigurationService],
  exports: [PlatformConfigurationService],
})
export class PlatformConfigurationModule {}

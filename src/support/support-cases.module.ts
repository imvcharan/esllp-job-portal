import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { User } from "../users/user.entity";
import { AdminSupportCasesController, SupportCasesController } from "./support-cases.controller";
import { SupportCaseMessage } from "./support-case-message.entity";
import { SupportCase } from "./support-case.entity";
import { SupportCasesService } from "./support-cases.service";

@Module({
  imports: [
    TypeOrmModule.forFeature([SupportCase, SupportCaseMessage, User]),
    AuthModule,
    AuditModule,
  ],
  controllers: [SupportCasesController, AdminSupportCasesController],
  providers: [SupportCasesService],
  exports: [SupportCasesService],
})
export class SupportCasesModule {}

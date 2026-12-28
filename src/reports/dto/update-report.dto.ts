import { IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { ReportStatus } from "../report.entity";

export class UpdateReportDto {
  @IsIn([ReportStatus.REVIEWING, ReportStatus.ACTIONED, ReportStatus.DISMISSED])
  status!: ReportStatus;

  @IsOptional()
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  resolutionNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reporterMessage?: string;
}

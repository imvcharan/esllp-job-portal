import { IsIn, IsInt, IsOptional, Min } from "class-validator";
import { SupportCaseStatus } from "../support-case.entity";

export class UpdateSupportCaseDto {
  @IsOptional()
  @IsIn(Object.values(SupportCaseStatus))
  status?: SupportCaseStatus;

  @IsOptional()
  @IsIn(["normal", "high"])
  priority?: "normal" | "high";

  @IsOptional()
  @IsInt()
  @Min(1)
  assignedToUserId?: number | null;
}

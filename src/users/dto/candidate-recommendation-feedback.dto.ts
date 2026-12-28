import { Type } from "class-transformer";
import { IsBoolean, IsInt, Min } from "class-validator";

export class CandidateRecommendationFeedbackDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  jobId!: number;

  @IsBoolean()
  helpful!: boolean;
}

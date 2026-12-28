import { IsIn, IsInt, IsString, MaxLength, Min, MinLength } from "class-validator";
import { Type } from "class-transformer";

export class EmployerCandidateMatchReviewDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  candidateUserId!: number;

  @IsIn(["reviewed", "follow_up", "not_relevant"])
  decision!: "reviewed" | "follow_up" | "not_relevant";

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;
}

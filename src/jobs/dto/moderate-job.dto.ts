import { IsIn, IsString, Matches, MaxLength, MinLength } from "class-validator";

export class ModerateJobDto {
  @IsIn(["approved", "rejected", "paused"])
  status!: "approved" | "rejected" | "paused";

  @IsString()
  @MinLength(3)
  @Matches(/\S/)
  @MaxLength(1000)
  reason!: string;
}

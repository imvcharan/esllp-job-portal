import { IsIn, IsString, MaxLength, MinLength } from "class-validator";

export class CreateSupportCaseDto {
  @IsString()
  @MinLength(5)
  @MaxLength(160)
  subject!: string;

  @IsIn(["account", "job_listing", "employer_workspace", "billing", "other"])
  category!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  message!: string;
}

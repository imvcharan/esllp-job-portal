import {
  IsBoolean,
  IsOptional,
  IsObject,
  IsIn,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateEmployerSavedSearchDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  query!: string;

  @IsOptional()
  @IsBoolean()
  shareWithTeam?: boolean;

  @IsOptional()
  @IsObject()
  filters?: Record<string, string | number | null>;

  @IsOptional()
  @IsIn(["candidate", "applicant"])
  viewType?: "candidate" | "applicant";
}

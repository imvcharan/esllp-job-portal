import {
  IsBoolean,
  IsOptional,
  IsObject,
  IsIn,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export class UpdateEmployerSavedSearchDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  query?: string;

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

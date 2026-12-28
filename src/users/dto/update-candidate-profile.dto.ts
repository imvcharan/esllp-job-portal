import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  ArrayUnique,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsNumber,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Matches,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from "class-validator";

export class CandidateExperienceDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title!: string;

  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  company!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @IsString()
  @MaxLength(7)
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  startDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(7)
  @Matches(/^(?:\d{4}-(0[1-9]|1[0-2]))?$/)
  endDate?: string;

  @IsBoolean()
  current!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}

export class CandidateEducationDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  institution!: string;

  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  qualification!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fieldOfStudy?: string;

  @IsString()
  @MaxLength(7)
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  startDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(7)
  @Matches(/^(?:\d{4}-(0[1-9]|1[0-2]))?$/)
  endDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;
}

export class CandidateLinksDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @ValidateIf((_object, value) => value !== "")
  @IsString()
  @MaxLength(500)
  @IsUrl({ protocols: ["http", "https"], require_protocol: true })
  linkedin?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @ValidateIf((_object, value) => value !== "")
  @IsString()
  @MaxLength(500)
  @IsUrl({ protocols: ["http", "https"], require_protocol: true })
  portfolio?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @ValidateIf((_object, value) => value !== "")
  @IsString()
  @MaxLength(500)
  @IsUrl({ protocols: ["http", "https"], require_protocol: true })
  github?: string;
}

export class CandidateCertificationDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  issuer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  @Matches(/^(?:\d{4}-(0[1-9]|1[0-2]))?$/)
  issueDate?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @ValidateIf((_object, value) => value !== "")
  @IsString()
  @MaxLength(500)
  @IsUrl({ protocols: ["http", "https"], require_protocol: true })
  credentialUrl?: string;
}

export class CandidateSalaryPreferencesDto {
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  minimum?: number | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000)
  maximum?: number | null;

  @IsOptional()
  @IsIn(["INR", "USD", "EUR", "GBP", "AUD", "CAD", "SGD"])
  currency?: string;

  @IsOptional()
  @IsIn(["year", "month", "hour"])
  period?: "year" | "month" | "hour";
}

export class CandidateResumeBuilderDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  summary?: string;

  @IsOptional()
  @IsBoolean()
  includeEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  includePhone?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @ArrayUnique()
  @IsIn(
    ["summary", "experience", "education", "certifications", "skills", "links"],
    { each: true },
  )
  sectionOrder?: string[];
}

export class UpdateCandidateProfileDto {
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  expectedProfileVersion?: number | null;

  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  displayName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  headline?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  preferredLocations?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  summary?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  skills?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  desiredJobTitles?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  employmentTypes?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  workplaceTypes?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CandidateExperienceDto)
  experience?: CandidateExperienceDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CandidateEducationDto)
  education?: CandidateEducationDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CandidateCertificationDto)
  certifications?: CandidateCertificationDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => CandidateSalaryPreferencesDto)
  salaryPreferences?: CandidateSalaryPreferencesDto;

  @IsOptional()
  @IsIn(["private", "applications", "recruiters"])
  profileVisibility?: "private" | "applications" | "recruiters";

  @IsOptional()
  @IsBoolean()
  publicProfileEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  allowRecruiterContact?: boolean;

  @IsOptional()
  @IsBoolean()
  allowRecruiterResumeAccess?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => CandidateResumeBuilderDto)
  resumeBuilder?: CandidateResumeBuilderDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => CandidateLinksDto)
  links?: CandidateLinksDto;

  @IsOptional()
  @IsBoolean()
  shareProfileOnApplication?: boolean;

  @IsOptional()
  @IsBoolean()
  applicationEmailUpdates?: boolean;

  @IsOptional()
  @IsBoolean()
  jobAlertEmails?: boolean;

  @IsOptional()
  @IsBoolean()
  whatsappInterviewReminders?: boolean;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(5)
  onboardingStep?: number;
}

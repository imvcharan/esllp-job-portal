import { IsString, IsUrl, MaxLength, MinLength } from "class-validator";

export class RequestCompanyVerificationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  legalName!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  registrationNumber!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  jurisdiction!: string;

  @IsString()
  @MaxLength(500)
  @IsUrl({ protocols: ["https"], require_protocol: true })
  evidenceUrl!: string;

  @IsString()
  @MaxLength(2000)
  details!: string;
}

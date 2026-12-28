import { IsIn, IsString, MaxLength, MinLength } from "class-validator";
import { EmployerCommercialRequestType } from "../commercial-request.entity";

export class CreateEmployerCommercialRequestDto {
  @IsIn([
    "employer_branding",
    "agency_plan",
    "managed_hiring",
    "enterprise_integration",
  ])
  requestType!: EmployerCommercialRequestType;

  @IsString()
  @MinLength(3)
  @MaxLength(160)
  title!: string;

  @IsString()
  @MinLength(20)
  @MaxLength(4000)
  details!: string;
}

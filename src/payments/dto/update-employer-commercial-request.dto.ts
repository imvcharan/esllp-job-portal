import {
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";
import { EmployerCommercialRequestStatus } from "../../employers/commercial-request.entity";

export class UpdateEmployerCommercialRequestDto {
  @IsIn([
    "submitted",
    "reviewing",
    "quoted",
    "accepted",
    "in_progress",
    "fulfilled",
    "declined",
    "cancelled",
  ])
  status!: EmployerCommercialRequestStatus;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10000000)
  quoteAmountInr?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsDateString()
  quoteExpiresAt?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  customerNote?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  internalNote?: string | null;
}

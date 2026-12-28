import { Type } from "class-transformer";
import {
  IsDateString,
  IsIn,
  IsInt,
  IsString,
  Matches,
  MaxLength,
  Min,
} from "class-validator";

export class CreateEmployerJobPostingCheckoutDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  jobId!: number;
}

export class CreateEmployerFeaturedCheckoutDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  jobId!: number;

  @IsIn(["homepage", "search", "email"])
  placementType!: "homepage" | "search" | "email";

  @IsDateString()
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  startsAt!: string;

  @IsDateString()
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  endsAt!: string;
}

export class VerifyEmployerCommercialPaymentDto {
  @IsString()
  @MaxLength(100)
  orderId!: string;

  @IsString()
  @MaxLength(100)
  paymentId!: string;

  @IsString()
  @Matches(/^[a-f0-9]{64}$/i)
  signature!: string;
}

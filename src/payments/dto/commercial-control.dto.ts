import {
  IsIn,
  IsInt,
  IsOptional,
  IsBoolean,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export class CreatePaymentCouponDto {
  @IsString()
  @MaxLength(40)
  code!: string;

  @IsIn(["percentage", "fixed"])
  discountType!: "percentage" | "fixed";

  @IsInt()
  @Min(1)
  @Max(100_000_000)
  discountValuePaise!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxRedemptions?: number;

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string;
}

export class UpdatePaymentCouponDto {
  @IsOptional()
  @IsIn(["percentage", "fixed"])
  discountType?: "percentage" | "fixed";

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  discountValuePaise?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxRedemptions?: number | null;

  @IsOptional()
  @IsString()
  startsAt?: string | null;

  @IsOptional()
  @IsString()
  endsAt?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreatePaymentRefundDto {
  @IsIn(["candidate", "employer", "commercial"])
  paymentSource!: "candidate" | "employer" | "commercial";

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  paymentReference!: string;

  @IsInt()
  @Min(1)
  @Max(100_000_000)
  amountPaise!: number;

  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}

export class ReviewPaymentRefundDto {
  @IsIn(["approved", "rejected"])
  status!: "approved" | "rejected";

  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reviewNote!: string;
}

export class ReconcilePaymentDto {
  @IsIn(["candidate", "employer", "commercial"])
  paymentSource!: "candidate" | "employer" | "commercial";

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  reference!: string;
}

export class AdminInvoiceAccessDto {
  @IsIn(["candidate", "employer", "commercial"])
  paymentSource!: "candidate" | "employer" | "commercial";

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  paymentReference!: string;
}

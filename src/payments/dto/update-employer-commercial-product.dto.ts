import {
  IsBoolean,
  IsNumber,
  IsOptional,
  Max,
  Min,
} from "class-validator";

export class UpdateEmployerCommercialProductDto {
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10000000)
  amountInr?: number | null;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

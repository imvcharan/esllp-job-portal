import { Type } from "class-transformer";
import { IsInt, Min } from "class-validator";

export class RecoverCompanyOwnershipDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  memberId!: number;
}

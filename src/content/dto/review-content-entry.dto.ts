import { IsBoolean, IsString, MaxLength, MinLength } from "class-validator";

export class ReviewContentEntryDto {
  @IsBoolean()
  approved!: boolean;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

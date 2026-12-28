import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateSupportCaseMessageDto {
  @IsString()
  @MinLength(2)
  @MaxLength(5000)
  body!: string;

  @IsOptional()
  @IsBoolean()
  internal?: boolean;
}

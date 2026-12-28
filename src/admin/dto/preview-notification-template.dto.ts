import {
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";

export class PreviewNotificationTemplateDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  subject?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  body?: string;

  @IsOptional()
  @IsObject()
  @IsString({ each: true })
  @MaxLength(1000, { each: true })
  values?: Record<string, string>;
}

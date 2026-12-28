import { IsIn } from "class-validator";

export class RespondEmployerCommercialRequestDto {
  @IsIn(["accepted", "cancelled"])
  status!: "accepted" | "cancelled";
}

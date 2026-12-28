import {
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import { AuthenticatedUser } from "../auth/auth.types";
import { AdminPermissions } from "../auth/admin-permissions";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "../users/user.entity";
import { EmployerCommercialService } from "./employer-commercial.service";

@Controller("admin/employer-commercial")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPERADMIN)
@AdminPermissions("billing")
export class AdminEmployerCommercialController {
  constructor(private readonly commercial: EmployerCommercialService) {}

  @Get("action-required")
  @Header("Cache-Control", "private, no-store")
  actionRequiredOrders() {
    return this.commercial.actionRequiredOrders();
  }

  @Post("orders/:id/retry-fulfillment")
  retryFulfillment(
    @Param("id", ParseIntPipe) orderId: number,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.commercial.retryFulfillment(orderId, actor);
  }
}

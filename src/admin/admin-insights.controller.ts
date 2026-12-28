import {
  Controller,
  DefaultValuePipe,
  Get,
  Header,
  ParseIntPipe,
  Query,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { AdminPermissions } from "../auth/admin-permissions";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "../users/user.entity";
import { AdminInsightsService } from "./admin-insights.service";

@Controller("admin")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPERADMIN)
export class AdminInsightsController {
  constructor(private readonly insightsService: AdminInsightsService) {}

  @Get("insights")
  overview() {
    return this.insightsService.overview();
  }

  @Get("companies")
  @AdminPermissions("employers")
  companies(
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(25), ParseIntPipe) limit = 25,
    @Query("q") query?: string,
  ) {
    return this.insightsService.companies(page, limit, query);
  }

  @Get("activity")
  @Roles(UserRole.ADMIN, UserRole.SUPERADMIN)
  @AdminPermissions("analytics")
  @Header("Cache-Control", "private, no-store")
  activity() {
    return this.insightsService.activity();
  }

  @Get("revenue/employer-subscriptions")
  @Roles(UserRole.ADMIN, UserRole.SUPERADMIN)
  @AdminPermissions("billing")
  @Header("Cache-Control", "private, no-store")
  employerSubscriptionRevenue() {
    return this.insightsService.employerSubscriptionRevenue();
  }

  @Get("revenue/reconciliation")
  @Roles(UserRole.ADMIN, UserRole.SUPERADMIN)
  @AdminPermissions("billing")
  @Header("Cache-Control", "private, no-store")
  paymentReconciliation() {
    return this.insightsService.paymentReconciliation();
  }
}

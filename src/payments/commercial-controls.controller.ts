import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { AdminPermissions } from "../auth/admin-permissions";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "../users/user.entity";
import { CommercialControlsService } from "./commercial-controls.service";
import {
  AdminInvoiceAccessDto,
  CreatePaymentCouponDto,
  CreatePaymentRefundDto,
  ReconcilePaymentDto,
  ReviewPaymentRefundDto,
  UpdatePaymentCouponDto,
} from "./dto/commercial-control.dto";
import { UpdateEmployerCommercialProductDto } from "./dto/update-employer-commercial-product.dto";
import { UpdateEmployerCommercialRequestDto } from "./dto/update-employer-commercial-request.dto";

@Controller("admin/commercial")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPERADMIN)
@AdminPermissions("billing")
export class AdminCommercialControlsController {
  constructor(private readonly service: CommercialControlsService) {}

  @Get("coupons")
  @Header("Cache-Control", "private, no-store")
  coupons() { return this.service.listCoupons(); }
  @Post("coupons") createCoupon(@Body() dto: CreatePaymentCouponDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.service.createCoupon(dto, actor);
  }
  @Patch("coupons/:id") updateCoupon(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdatePaymentCouponDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.service.updateCoupon(id, dto, actor);
  }

  @Get("products")
  @Header("Cache-Control", "private, no-store")
  commercialProducts() {
    return this.service.listEmployerCommercialProducts();
  }
  @Patch("products/:key")
  updateCommercialProduct(
    @Param("key") key: string,
    @Body() dto: UpdateEmployerCommercialProductDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.service.updateEmployerCommercialProduct(key, dto, actor);
  }
  @Get("revenue")
  @Header("Cache-Control", "private, no-store")
  employerCommercialRevenue() {
    return this.service.employerCommercialRevenue();
  }
  @Get("requests")
  @Header("Cache-Control", "private, no-store")
  commercialRequests() {
    return this.service.listEmployerCommercialRequests();
  }
  @Patch("requests/:id")
  updateCommercialRequest(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateEmployerCommercialRequestDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.service.updateEmployerCommercialRequest(id, dto, actor);
  }
  @Get("refunds")
  @Header("Cache-Control", "private, no-store")
  refunds() { return this.service.listRefunds(); }
  @Post("refunds") createRefund(@Body() dto: CreatePaymentRefundDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.service.createRefund(dto, actor);
  }
  @Patch("refunds/:id") reviewRefund(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ReviewPaymentRefundDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.service.reviewRefund(id, dto, actor);
  }

  @Post("reconcile/payment")
  @Header("Cache-Control", "private, no-store")
  reconcilePayment(
    @Body() dto: ReconcilePaymentDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.service.reconcilePayment(
      dto.paymentSource,
      dto.reference,
      actor,
    );
  }

  @Post("invoices/access")
  @Header("Cache-Control", "private, no-store")
  invoice(
    @Body() dto: AdminInvoiceAccessDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.service.adminInvoiceUrl(dto, actor);
  }

  @Post("refunds/:id/reconcile")
  @Header("Cache-Control", "private, no-store")
  reconcileRefund(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.service.reconcileRefund(id, actor);
  }
}

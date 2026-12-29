import {
  BadRequestException,
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  RawBodyRequest,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Request } from "express";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "../users/user.entity";
import {
  CreateEmployerFeaturedCheckoutDto,
  CreateEmployerJobPostingCheckoutDto,
  VerifyEmployerCommercialPaymentDto,
} from "./dto/create-employer-commercial-order.dto";
import { CreateEmployerCommercialRequestDto } from "./dto/create-employer-commercial-request.dto";
import { RespondEmployerCommercialRequestDto } from "./dto/respond-employer-commercial-request.dto";
import {
  AllowPendingEmployerReadOnly,
  EmployerApprovalGuard,
} from "./employer-approval.guard";
import { EmployerCommercialService } from "./employer-commercial.service";
import { EmployersService } from "./employers.service";

function optionalOrganizationId(value?: string): number | undefined {
  if (value === undefined) return undefined;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1)
    throw new BadRequestException(
      "X-Organization-Id must be a positive integer.",
    );
  return id;
}

@Controller("employer/commercial")
@UseGuards(JwtAuthGuard, RolesGuard, EmployerApprovalGuard)
@Roles(UserRole.EMPLOYER)
export class EmployerCommercialController {
  constructor(private readonly commercial: EmployerCommercialService) {}

  @Get("products")
  @AllowPendingEmployerReadOnly()
  catalog(
    @CurrentUser() user: AuthenticatedUser,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.commercial.catalog(user, optionalOrganizationId(organizationId));
  }

  @Get("orders")
  orders(
    @CurrentUser() user: AuthenticatedUser,
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.commercial.organizationOrders(
      user,
      optionalOrganizationId(organizationId),
      page,
    );
  }

  @Get("orders/:id/invoice")
  commercialOrderInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseIntPipe) orderId: number,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.commercial.commercialOrderInvoiceUrl(
      user,
      orderId,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("job-posting/checkout")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  jobPostingCheckout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateEmployerJobPostingCheckoutDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.commercial.createJobPostingCheckout(
      user,
      dto.jobId,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("featured/checkout")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  featuredCheckout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateEmployerFeaturedCheckoutDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.commercial.createFeaturedCheckout(
      user,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("verify")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verify(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: VerifyEmployerCommercialPaymentDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.commercial.verifyPayment(
      user,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Get("requests")
  requests(
    @CurrentUser() user: AuthenticatedUser,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.commercial.listRequests(
      user,
      optionalOrganizationId(organizationId),
    );
  }

  @Post("requests")
  createRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateEmployerCommercialRequestDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.commercial.createRequest(
      user,
      dto,
      optionalOrganizationId(organizationId),
    );
  }

  @Patch("requests/:id/respond")
  respondToRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseIntPipe) requestId: number,
    @Body() dto: RespondEmployerCommercialRequestDto,
    @Headers("x-organization-id") organizationId?: string,
  ) {
    return this.commercial.respondToRequest(
      user,
      requestId,
      dto.status,
      optionalOrganizationId(organizationId),
    );
  }
}

@Controller("billing/razorpay")
export class EmployerCommercialWebhookController {
  constructor(
    private readonly commercial: EmployerCommercialService,
    private readonly employers: EmployersService,
  ) {}

  @Post("commercial-webhook")
  @HttpCode(HttpStatus.OK)
  handle(@Req() request: RawBodyRequest<Request>) {
    const body = request.body as Record<string, unknown>;
    if (body.event === "refund.processed") {
      return this.employers.handleRazorpayWebhook(
        request.rawBody,
        request.get("x-razorpay-signature"),
        request.get("x-razorpay-event-id"),
        body,
      );
    }
    return this.commercial.handleRazorpayWebhook(
      request.rawBody,
      request.get("x-razorpay-signature"),
      body,
    );
  }
}

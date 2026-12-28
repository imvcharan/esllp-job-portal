import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, Repository } from "typeorm";
import { AuditService } from "../audit/audit.service";
import { AuthenticatedUser } from "../auth/auth.types";
import { PaymentCoupon } from "./payment-coupon.entity";
import { PaymentRefund } from "./payment-refund.entity";
import { RazorpayConfigurationService } from "./razorpay-configuration.service";
import { EmployerCommercialProduct } from "./employer-commercial-product.entity";
import { EmployerCommercialOrder } from "./employer-commercial-order.entity";
import { EmployerCommercialRequest } from "../employers/commercial-request.entity";
import {
  CreatePaymentCouponDto,
  CreatePaymentRefundDto,
  AdminInvoiceAccessDto,
  ReviewPaymentRefundDto,
  UpdatePaymentCouponDto,
} from "./dto/commercial-control.dto";
import { UpdateEmployerCommercialProductDto } from "./dto/update-employer-commercial-product.dto";
import { UpdateEmployerCommercialRequestDto } from "./dto/update-employer-commercial-request.dto";

@Injectable()
export class CommercialControlsService {
  constructor(
    @InjectRepository(PaymentCoupon)
    private readonly coupons: Repository<PaymentCoupon>,
    @InjectRepository(PaymentRefund)
    private readonly refunds: Repository<PaymentRefund>,
    @InjectRepository(EmployerCommercialProduct)
    private readonly employerProducts: Repository<EmployerCommercialProduct>,
    @InjectRepository(EmployerCommercialOrder)
    private readonly employerOrders: Repository<EmployerCommercialOrder>,
    @InjectRepository(EmployerCommercialRequest)
    private readonly employerRequests: Repository<EmployerCommercialRequest>,
    private readonly audit: AuditService,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly razorpayConfiguration: RazorpayConfigurationService,
  ) {}

  async createCoupon(dto: CreatePaymentCouponDto, actor: AuthenticatedUser) {
    const code = dto.code.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code)) {
      throw new BadRequestException(
        "Coupon codes may contain letters, numbers, hyphens, and underscores.",
      );
    }
    if (dto.discountType === "percentage" && dto.discountValuePaise > 10_000) {
      throw new BadRequestException(
        "Percentage coupons cannot exceed 100 percent.",
      );
    }
    const startsAt = dto.startsAt ? new Date(dto.startsAt) : null;
    const endsAt = dto.endsAt ? new Date(dto.endsAt) : null;
    if (
      (startsAt && Number.isNaN(startsAt.getTime())) ||
      (endsAt && Number.isNaN(endsAt.getTime()))
    ) {
      throw new BadRequestException(
        "Coupon dates must be valid ISO timestamps.",
      );
    }
    if (startsAt && endsAt && endsAt <= startsAt) {
      throw new BadRequestException(
        "Coupon end date must be after its start date.",
      );
    }
    const coupon = await this.dataSource.transaction(async (manager) => {
      const coupons = manager.getRepository(PaymentCoupon);
      const created = await coupons.save(
        coupons.create({
          code,
          discountType: dto.discountType,
          discountValuePaise: dto.discountValuePaise,
          maxRedemptions: dto.maxRedemptions ?? null,
          redeemedCount: 0,
          startsAt,
          endsAt,
          isActive: true,
        }),
      );
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "payment.coupon_created",
          targetType: "payment_coupon",
          targetId: created.id,
          details: { code, discountType: dto.discountType },
        },
        manager,
      );
      return created;
    });
    return coupon;
  }

  async listCoupons() {
    const coupons = await this.coupons.find({ order: { createdAt: "DESC" } });
    const reservations = (await this.dataSource.query(
      `SELECT coupon_id AS "couponId", COUNT(*)::int AS count
       FROM payment_coupon_redemptions
       WHERE status = 'reserved' AND expires_at > now()
       GROUP BY coupon_id`,
    )) as Array<{ couponId: number; count: number }>;
    const reservedByCoupon = new Map(
      reservations.map((reservation) => [
        reservation.couponId,
        reservation.count,
      ]),
    );
    return coupons.map((coupon) => ({
      ...coupon,
      reservedCount: reservedByCoupon.get(coupon.id) ?? 0,
    }));
  }

  async listEmployerCommercialProducts() {
    const products = await this.employerProducts.find({ order: { key: "ASC" } });
    return products.map((product) => ({
      key: product.key,
      name: product.name,
      description: product.description,
      amountInr:
        product.amountPaise === null ? null : product.amountPaise / 100,
      enabled: product.enabled,
    }));
  }

  async updateEmployerCommercialProduct(
    key: string,
    dto: UpdateEmployerCommercialProductDto,
    actor: AuthenticatedUser,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const products = manager.getRepository(EmployerCommercialProduct);
      const product = await products.findOne({
        where: { key },
        lock: { mode: "pessimistic_write" },
      });
      if (!product)
        throw new NotFoundException("Commercial product was not found.");
      const before = {
        amountPaise: product.amountPaise,
        enabled: product.enabled,
      };
      if (dto.amountInr !== undefined)
        product.amountPaise =
          dto.amountInr === null ? null : Math.round(dto.amountInr * 100);
      if (dto.enabled !== undefined) product.enabled = dto.enabled;
      if (product.enabled && (!product.amountPaise || product.amountPaise < 1))
        throw new BadRequestException(
          "Set a positive price before enabling this product.",
        );
      const saved = await products.save(product);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "admin.employer_commercial_product_updated",
          targetType: "employer_commercial_product",
          targetId: saved.key,
          details: {
            enabled: saved.enabled,
            amountPaise: saved.amountPaise,
            previousAmountPaise: before.amountPaise,
            previousEnabled: before.enabled,
          },
        },
        manager,
      );
      return {
        key: saved.key,
        name: saved.name,
        description: saved.description,
        amountInr:
          saved.amountPaise === null ? null : saved.amountPaise / 100,
        enabled: saved.enabled,
      };
    });
  }

  async listEmployerCommercialRequests() {
    const requests = (await this.dataSource.query(
      `SELECT request.id, request.organization_id AS "organizationId",
              organization.name AS "organizationName",
              request.requested_by_user_id AS "requestedByUserId",
              requester.email AS "requesterEmail",
              request.request_type AS "requestType", request.title,
              request.details, request.status,
              request.quoted_amount_paise::text AS "quotedAmountPaise",
              request.quote_expires_at AS "quoteExpiresAt",
              request.customer_note AS "customerNote",
              request.internal_note AS "internalNote",
              request.assigned_admin_user_id AS "assignedAdminUserId",
              request.quoted_at AS "quotedAt",
              request.created_at AS "createdAt",
              request.updated_at AS "updatedAt"
       FROM employer_commercial_requests request
       INNER JOIN employer_organizations organization
         ON organization.id = request.organization_id
       LEFT JOIN users requester ON requester.id = request.requested_by_user_id
       ORDER BY request.created_at DESC, request.id DESC
       LIMIT 500`,
    )) as Array<Record<string, unknown> & { quotedAmountPaise?: string | null }>;
    return requests.map((request) => ({
      ...request,
      quotedAmountInr:
        request.quotedAmountPaise === null ||
        request.quotedAmountPaise === undefined
          ? null
          : Number(request.quotedAmountPaise) / 100,
    }));
  }

  async updateEmployerCommercialRequest(
    id: number,
    dto: UpdateEmployerCommercialRequestDto,
    actor: AuthenticatedUser,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const requests = manager.getRepository(EmployerCommercialRequest);
      const request = await requests.findOne({
        where: { id },
        lock: { mode: "pessimistic_write" },
      });
      if (!request)
        throw new NotFoundException("Commercial request was not found.");
      const allowedTransitions: Record<string, string[]> = {
        submitted: ["reviewing", "declined"],
        reviewing: ["quoted", "declined"],
        quoted: ["reviewing", "declined"],
        accepted: ["in_progress", "fulfilled"],
        in_progress: ["fulfilled"],
        fulfilled: [],
        declined: [],
        cancelled: [],
      };
      if (
        dto.status !== request.status &&
        !allowedTransitions[request.status]?.includes(dto.status)
      )
        throw new BadRequestException(
          `A request cannot move from ${request.status} to ${dto.status}.`,
        );
      if (dto.status === "quoted") {
        if (dto.quoteAmountInr === undefined && !request.quotedAmountPaise)
          throw new BadRequestException(
            "A positive quote amount is required before sending a quote.",
          );
        if (dto.quoteAmountInr !== undefined)
          request.quotedAmountPaise = Math.round(dto.quoteAmountInr * 100);
        const quoteExpiresAt = dto.quoteExpiresAt
          ? new Date(dto.quoteExpiresAt)
          : request.quoteExpiresAt;
        if (
          quoteExpiresAt &&
          (Number.isNaN(quoteExpiresAt.getTime()) ||
            quoteExpiresAt <= new Date())
        )
          throw new BadRequestException(
            "The quote expiry must be a future date.",
          );
        request.quoteExpiresAt =
          quoteExpiresAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        request.quotedAt ??= new Date();
      } else if (dto.quoteAmountInr !== undefined) {
        throw new BadRequestException(
          "Quote amounts can only be changed when sending or updating a quote.",
        );
      }
      request.status = dto.status;
      if (dto.customerNote !== undefined)
        request.customerNote = dto.customerNote?.trim() || null;
      if (dto.internalNote !== undefined)
        request.internalNote = dto.internalNote?.trim() || null;
      request.assignedAdminUserId = actor.id;
      const saved = await requests.save(request);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "admin.employer_commercial_request_updated",
          targetType: "employer_commercial_request",
          targetId: saved.id,
          details: {
            status: saved.status,
            quotedAmountPaise: saved.quotedAmountPaise,
          },
        },
        manager,
      );
      return saved;
    });
  }

  async employerCommercialRevenue() {
    const refundedAmountExpression =
      `COALESCE((SELECT SUM(refund.amount_paise) FROM payment_refunds refund ` +
      `WHERE refund.payment_source = 'commercial' ` +
      `AND refund.payment_reference = "order"."razorpay_payment_id" ` +
      `AND refund.status = 'processed'), 0)`;
    const [totals, byProduct, monthly, operational] = await Promise.all([
      this.dataSource.query(
        `SELECT "order".currency,
                COUNT(*) FILTER (WHERE "order".payment_status = 'paid')::text AS "paidOrders",
                ROUND(COALESCE(SUM("order".amount_paise) FILTER (WHERE "order".payment_status = 'paid'), 0)::numeric / 100, 2)::text AS "grossAmount",
                ROUND(COALESCE(SUM(${refundedAmountExpression}) FILTER (WHERE "order".payment_status = 'paid'), 0)::numeric / 100, 2)::text AS "refundedAmount",
                ROUND(COALESCE(SUM("order".amount_paise - ${refundedAmountExpression}) FILTER (WHERE "order".payment_status = 'paid'), 0)::numeric / 100, 2)::text AS "netAmount"
         FROM employer_commercial_orders "order"
         GROUP BY "order".currency ORDER BY "order".currency`,
      ),
      this.dataSource.query(
        `SELECT "order".product_key AS "productKey",
                "order".product_name AS "productName", "order".currency,
                COUNT(*) FILTER (WHERE "order".payment_status = 'paid')::text AS "paidOrders",
                ROUND(COALESCE(SUM("order".amount_paise) FILTER (WHERE "order".payment_status = 'paid'), 0)::numeric / 100, 2)::text AS "grossAmount",
                ROUND(COALESCE(SUM(${refundedAmountExpression}) FILTER (WHERE "order".payment_status = 'paid'), 0)::numeric / 100, 2)::text AS "refundedAmount",
                ROUND(COALESCE(SUM("order".amount_paise - ${refundedAmountExpression}) FILTER (WHERE "order".payment_status = 'paid'), 0)::numeric / 100, 2)::text AS "netAmount"
         FROM employer_commercial_orders "order"
         GROUP BY "order".product_key, "order".product_name, "order".currency
         ORDER BY "order".product_key, "order".currency`,
      ),
      this.dataSource.query(
        `SELECT to_char(date_trunc('month', "order".paid_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM') AS month,
                "order".currency,
                COUNT(*)::text AS "paidOrders",
                ROUND(COALESCE(SUM("order".amount_paise), 0)::numeric / 100, 2)::text AS "grossAmount",
                ROUND(COALESCE(SUM(${refundedAmountExpression}), 0)::numeric / 100, 2)::text AS "refundedAmount",
                ROUND(COALESCE(SUM("order".amount_paise - ${refundedAmountExpression}), 0)::numeric / 100, 2)::text AS "netAmount"
         FROM employer_commercial_orders "order"
         WHERE "order".payment_status = 'paid'
           AND "order".paid_at >= ((date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata') - INTERVAL '11 months') AT TIME ZONE 'Asia/Kolkata')
         GROUP BY month, "order".currency ORDER BY month, "order".currency`,
      ),
      this.dataSource.query(
        `SELECT status, COUNT(*)::text AS count
         FROM employer_commercial_orders
         GROUP BY status ORDER BY status`,
      ),
    ]);
    return {
      scope: "employer_commercial_orders",
      totals,
      byProduct,
      monthly,
      operational,
      currency: "INR",
    };
  }

  async updateCoupon(
    id: number,
    dto: UpdatePaymentCouponDto,
    actor: AuthenticatedUser,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const coupons = manager.getRepository(PaymentCoupon);
      const coupon = await coupons.findOne({
        where: { id },
        lock: { mode: "pessimistic_write" },
      });
      if (!coupon) throw new NotFoundException("Coupon was not found.");
      const before = {
        discountType: coupon.discountType,
        discountValuePaise: coupon.discountValuePaise,
        maxRedemptions: coupon.maxRedemptions,
        startsAt: coupon.startsAt,
        endsAt: coupon.endsAt,
        isActive: coupon.isActive,
      };
      if (
        (dto.discountType ?? coupon.discountType) === "percentage" &&
        (dto.discountValuePaise ?? coupon.discountValuePaise) > 10_000
      )
        throw new BadRequestException(
          "Percentage coupons cannot exceed 100 percent.",
        );
      const startsAt =
        dto.startsAt === undefined
          ? coupon.startsAt
          : dto.startsAt === null
            ? null
            : new Date(dto.startsAt);
      const endsAt =
        dto.endsAt === undefined
          ? coupon.endsAt
          : dto.endsAt === null
            ? null
            : new Date(dto.endsAt);
      if (
        (startsAt && Number.isNaN(startsAt.getTime())) ||
        (endsAt && Number.isNaN(endsAt.getTime()))
      )
        throw new BadRequestException(
          "Coupon dates must be valid ISO timestamps.",
        );
      if (startsAt && endsAt && endsAt <= startsAt)
        throw new BadRequestException(
          "Coupon end date must be after its start date.",
        );
      const maxRedemptions =
        dto.maxRedemptions === undefined
          ? coupon.maxRedemptions
          : dto.maxRedemptions;
      if (maxRedemptions !== null) {
        const reservations = (await manager.query(
          `SELECT COUNT(*)::int AS count
           FROM payment_coupon_redemptions
           WHERE coupon_id = $1 AND status IN ('reserved', 'redeemed')
             AND (status = 'redeemed' OR expires_at > now())`,
          [coupon.id],
        )) as Array<{ count: number }>;
        if (maxRedemptions < reservations[0].count)
          throw new BadRequestException(
            "The redemption limit cannot be lower than existing reservations and redemptions.",
          );
      }
      coupon.discountType = dto.discountType ?? coupon.discountType;
      coupon.discountValuePaise =
        dto.discountValuePaise ?? coupon.discountValuePaise;
      coupon.maxRedemptions = maxRedemptions;
      coupon.startsAt = startsAt;
      coupon.endsAt = endsAt;
      coupon.isActive = dto.isActive ?? coupon.isActive;
      const saved = await coupons.save(coupon);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "payment.coupon_updated",
          targetType: "payment_coupon",
          targetId: coupon.id,
          details: {
            before: JSON.stringify(before),
            after: JSON.stringify({
              discountType: saved.discountType,
              discountValuePaise: saved.discountValuePaise,
              maxRedemptions: saved.maxRedemptions,
              startsAt: saved.startsAt,
              endsAt: saved.endsAt,
              isActive: saved.isActive,
            }),
          },
        },
        manager,
      );
      return saved;
    });
  }

  async createRefund(dto: CreatePaymentRefundDto, actor: AuthenticatedUser) {
    const requestedReference = dto.paymentReference.trim();
    const refund = await this.dataSource.transaction(async (manager) => {
      const payments = (await manager.query(
        dto.paymentSource === "candidate"
          ? `
            SELECT razorpay_payment_id AS "paymentReference",
                   amount_paise::text AS "amountPaise"
            FROM candidate_premium_orders
            WHERE payment_status IN ('paid', 'partially_refunded')
              AND (razorpay_payment_id = $1 OR razorpay_order_id = $1)
            ORDER BY (razorpay_payment_id = $1) DESC
            LIMIT 1
            FOR UPDATE
          `
          : dto.paymentSource === "employer"
            ? `
            SELECT razorpay_payment_id AS "paymentReference",
                   amount_paise::text AS "amountPaise"
            FROM employer_subscription_payments
            WHERE razorpay_payment_id = $1
            FOR UPDATE
          `
            : `
            SELECT razorpay_payment_id AS "paymentReference",
                   amount_paise::text AS "amountPaise"
            FROM employer_commercial_orders
            WHERE payment_status = 'paid'
              AND razorpay_payment_id = $1
            FOR UPDATE
          `,
        [requestedReference],
      )) as Array<{ paymentReference: string | null; amountPaise: string }>;
      const payment = payments[0];
      if (!payment?.paymentReference) {
        throw new BadRequestException(
          "Refunds must reference a captured payment in the selected payment source.",
        );
      }

      const [existingRefunds] = (await manager.query(
        `
        SELECT COALESCE(SUM(amount_paise), 0)::text AS "refundedAmountPaise"
        FROM payment_refunds
        WHERE payment_source = $1
          AND payment_reference = $2
          AND status IN ('pending', 'approved', 'processing', 'processed')
      `,
        [dto.paymentSource, payment.paymentReference],
      )) as Array<{ refundedAmountPaise: string }>;
      const remainingAmount =
        BigInt(payment.amountPaise) -
        BigInt(existingRefunds.refundedAmountPaise);
      if (BigInt(dto.amountPaise) > remainingAmount) {
        throw new BadRequestException(
          "The refund amount exceeds the remaining captured payment balance.",
        );
      }

      const entity = manager.create(PaymentRefund, {
        paymentSource: dto.paymentSource,
        paymentReference: payment.paymentReference,
        requesterUserId: actor.id,
        amountPaise: dto.amountPaise,
        reason: dto.reason.trim(),
        status: "pending",
      });
      const created = await manager.save(entity);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "payment.refund_requested",
          targetType: "payment_refund",
          targetId: created.id,
          details: {
            paymentSource: dto.paymentSource,
            amountPaise: dto.amountPaise,
          },
        },
        manager,
      );
      return created;
    });
    return refund;
  }

  async listRefunds() {
    return this.refunds.find({ order: { createdAt: "DESC" }, take: 500 });
  }

  async reconcilePayment(
    paymentSource: "candidate" | "employer" | "commercial",
    reference: string,
    actor: AuthenticatedUser,
  ) {
    const requestedReference = reference.trim();
    if (!requestedReference || requestedReference.length > 100)
      throw new BadRequestException("A valid payment reference is required.");
    const ledgerRows = (await this.dataSource.query(
      paymentSource === "candidate"
        ? `SELECT razorpay_payment_id AS "paymentId",
                  razorpay_order_id AS "referenceId",
                  amount_paise::text AS "amountPaise",
                  currency, payment_status AS status
           FROM candidate_premium_orders
           WHERE razorpay_payment_id = $1 OR razorpay_order_id = $1
           ORDER BY (razorpay_payment_id = $1) DESC
           LIMIT 1`
        : paymentSource === "employer"
          ? `SELECT razorpay_payment_id AS "paymentId",
                  subscription_id AS "referenceId",
                  amount_paise::text AS "amountPaise",
                  currency, 'captured' AS status
           FROM employer_subscription_payments
           WHERE razorpay_payment_id = $1
           LIMIT 1`
          : `SELECT razorpay_payment_id AS "paymentId",
                    razorpay_order_id AS "referenceId",
                    amount_paise::text AS "amountPaise",
                    currency, payment_status AS status
             FROM employer_commercial_orders
             WHERE razorpay_payment_id = $1 OR razorpay_order_id = $1
             ORDER BY (razorpay_payment_id = $1) DESC
             LIMIT 1`,
      [requestedReference],
    )) as Array<{
      paymentId: string | null;
      referenceId: string;
      amountPaise: string;
      currency: string;
      status: string;
    }>;
    const payment = ledgerRows[0];
    if (!payment)
      throw new NotFoundException("The local payment record was not found.");
    if (!payment.paymentId) {
      await this.audit.record({
        actorUserId: actor.id,
        action: "payment.reconciliation_unavailable",
        targetType: "payment",
        targetId: payment.referenceId,
        details: { paymentSource, reason: "missing_payment_id" },
      });
      return {
        reconciled: false,
        reason: "missing_payment_id",
        ledger: payment,
        provider: null,
      };
    }
    const credentials = await this.razorpayConfiguration.credentials();
    if (!credentials.keyId || !credentials.apiSecret)
      throw new ServiceUnavailableException(
        "Razorpay credentials are required to reconcile payments.",
      );
    let response: Response;
    try {
      response = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.paymentId)}`,
        {
          headers: {
            Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.apiSecret}`).toString("base64")}`,
            "Content-Type": "application/json",
          },
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      throw new ServiceUnavailableException(
        "Razorpay could not be reached. The local ledger has not been changed.",
        { cause: error },
      );
    }
    if (!response.ok)
      throw new ServiceUnavailableException(
        `Razorpay payment lookup failed (HTTP ${response.status}).`,
      );
    const provider: unknown = await response.json().catch(() => null);
    if (typeof provider !== "object" || provider === null || Array.isArray(provider))
      throw new ServiceUnavailableException(
        "Razorpay returned an invalid payment response.",
      );
    const providerPayment = provider as Record<string, unknown>;
    if (
      providerPayment.id !== payment.paymentId ||
      typeof providerPayment.amount !== "number" ||
      !Number.isSafeInteger(providerPayment.amount) ||
      typeof providerPayment.currency !== "string" ||
      typeof providerPayment.status !== "string" ||
      typeof providerPayment.amount_refunded !== "number" ||
      !Number.isSafeInteger(providerPayment.amount_refunded) ||
      providerPayment.amount_refunded < 0
    )
      throw new ServiceUnavailableException(
        "Razorpay returned a payment response that could not be matched.",
      );
    const refundedRows = (await this.dataSource.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::text AS "amountPaise"
       FROM payment_refunds
       WHERE payment_source = $1
         AND payment_reference = $2
         AND status = 'processed'`,
      [paymentSource, payment.paymentId],
    )) as Array<{ amountPaise: string }>;
    const refundedAmountPaise = BigInt(refundedRows[0]?.amountPaise ?? "0");
    const amountMatches =
      BigInt(String(providerPayment.amount)) === BigInt(payment.amountPaise);
    const currencyMatches = providerPayment.currency === payment.currency;
    const providerRefundedAmount = BigInt(providerPayment.amount_refunded);
    const refundsMatch = providerRefundedAmount === refundedAmountPaise;
    const statusMatches =
      payment.status === "pending"
        ? ["created", "authorized", "captured"].includes(
            providerPayment.status,
          )
        : providerPayment.status === "captured";
    const reconciled =
      amountMatches && currencyMatches && refundsMatch && statusMatches;
    await this.audit.record({
      actorUserId: actor.id,
      action: "payment.reconciled",
      targetType: "payment",
      targetId: payment.paymentId,
      details: {
        paymentSource,
        reconciled,
        localAmountPaise: payment.amountPaise,
        providerAmountPaise: providerPayment.amount,
        localRefundedPaise: String(refundedAmountPaise),
        providerRefundedPaise: String(providerRefundedAmount),
        providerStatus: providerPayment.status,
      },
    });
    return {
      reconciled,
      ledger: {
        ...payment,
        amountPaise: payment.amountPaise,
        refundedAmountPaise: String(refundedAmountPaise),
        netAmountPaise: String(
          BigInt(payment.amountPaise) - refundedAmountPaise,
        ),
      },
      provider: {
        id: providerPayment.id,
        amountPaise: String(providerPayment.amount),
        currency: providerPayment.currency,
        status: providerPayment.status,
        refundedAmountPaise: String(providerRefundedAmount),
      },
      discrepancies: {
        amount: !amountMatches,
        currency: !currencyMatches,
        status: !statusMatches,
        refunds: !refundsMatch,
      },
    };
  }

  async reconcileRefund(id: number, actor: AuthenticatedUser) {
    const refund = await this.refunds.findOneBy({ id });
    if (!refund)
      throw new NotFoundException("Refund request was not found.");
    if (!["processing", "failed"].includes(refund.status))
      throw new BadRequestException(
        "Only processing or failed refunds can be reconciled.",
      );
    const credentials = await this.razorpayConfiguration.credentials();
    if (!credentials.keyId || !credentials.apiSecret)
      throw new ServiceUnavailableException(
        "Razorpay credentials are required to reconcile refunds.",
      );
    let response: Response;
    try {
      response = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(refund.paymentReference)}/refunds`,
        {
          headers: {
            Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.apiSecret}`).toString("base64")}`,
            "Content-Type": "application/json",
          },
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      throw new ServiceUnavailableException(
        "Razorpay could not be reached. The refund record has not been changed.",
        { cause: error },
      );
    }
    if (!response.ok)
      throw new ServiceUnavailableException(
        `Razorpay refund lookup failed (HTTP ${response.status}).`,
      );
    const payload: unknown = await response.json().catch(() => null);
    const refundList =
      typeof payload === "object" &&
      payload !== null &&
      !Array.isArray(payload) &&
      Array.isArray((payload as Record<string, unknown>).items)
        ? ((payload as Record<string, unknown>).items as unknown[])
        : null;
    if (!refundList)
      throw new ServiceUnavailableException(
        "Razorpay returned an invalid refund list.",
      );
    const providerRefund = refundList
      .map((item) =>
        typeof item === "object" && item !== null && !Array.isArray(item)
          ? (item as Record<string, unknown>)
          : null,
      )
      .find(
        (item) =>
          item?.id === refund.providerRefundId ||
          item?.receipt === refund.providerReceipt,
      );
    if (!providerRefund) {
      await this.audit.record({
        actorUserId: actor.id,
        action: "payment.refund_reconciliation_not_found",
        targetType: "payment_refund",
        targetId: refund.id,
        details: { providerReceipt: refund.providerReceipt },
      });
      return {
        found: false,
        status: refund.status,
        message:
          "No matching provider refund was found. Do not resubmit until the payment provider confirms the outcome.",
      };
    }
    if (
      typeof providerRefund.id !== "string" ||
      providerRefund.payment_id !== refund.paymentReference ||
      providerRefund.amount !== refund.amountPaise ||
      !["pending", "processed", "failed"].includes(
        String(providerRefund.status),
      )
    )
      throw new ServiceUnavailableException(
        "The provider refund does not match the recorded refund request.",
      );
    return this.dataSource.transaction(async (manager) => {
      const refunds = manager.getRepository(PaymentRefund);
      const current = await refunds.findOne({
        where: { id },
        lock: { mode: "pessimistic_write" },
      });
      if (!current)
        throw new NotFoundException("Refund request was not found.");
      if (current.status === "processed") return { found: true, refund: current };
      if (!["processing", "failed"].includes(current.status))
        throw new BadRequestException(
          "The refund changed while it was being reconciled. Refresh and retry.",
        );
      current.providerRefundId = providerRefund.id as string;
      current.processingError =
        providerRefund.status === "failed"
          ? "Razorpay reports this refund as failed."
          : null;
      current.status =
        providerRefund.status === "processed"
          ? "processed"
          : providerRefund.status === "failed"
            ? "failed"
            : "processing";
      if (current.status === "processed") current.processedAt = new Date();
      const saved = await refunds.save(current);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "payment.refund_reconciled",
          targetType: "payment_refund",
          targetId: saved.id,
          details: {
            providerRefundId: saved.providerRefundId,
            status: saved.status,
          },
        },
        manager,
      );
      return { found: true, refund: saved };
    });
  }

  async adminInvoiceUrl(dto: AdminInvoiceAccessDto, actor: AuthenticatedUser) {
    const reference = dto.paymentReference.trim();
    const rows = (await this.dataSource.query(
      dto.paymentSource === "candidate"
        ? `SELECT id, invoice_id AS "invoiceId"
           FROM candidate_premium_orders
           WHERE razorpay_payment_id = $1 OR razorpay_order_id = $1
           ORDER BY (razorpay_payment_id = $1) DESC LIMIT 1`
        : dto.paymentSource === "employer"
          ? `SELECT id, invoice_id AS "invoiceId"
           FROM employer_subscription_payments
           WHERE razorpay_payment_id = $1 LIMIT 1`
          : `SELECT id, invoice_id AS "invoiceId"
             FROM employer_commercial_orders
             WHERE razorpay_payment_id = $1 LIMIT 1`,
      [reference],
    )) as Array<{ id: number; invoiceId: string | null }>;
    const order = rows[0];
    if (!order?.invoiceId)
      throw new NotFoundException("An invoice is not available for this payment.");
    const credentials = await this.razorpayConfiguration.credentials();
    if (!credentials.keyId || !credentials.apiSecret)
      throw new ServiceUnavailableException(
        "Razorpay credentials are required to access invoices.",
      );
    let response: Response;
    try {
      response = await fetch(
        `https://api.razorpay.com/v1/invoices/${encodeURIComponent(order.invoiceId)}`,
        {
          headers: {
            Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.apiSecret}`).toString("base64")}`,
            "Content-Type": "application/json",
          },
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      throw new ServiceUnavailableException(
        "Razorpay could not be reached. The local invoice record has not been changed.",
        { cause: error },
      );
    }
    if (!response.ok)
      throw new ServiceUnavailableException(
        `Razorpay invoice lookup failed (HTTP ${response.status}).`,
      );
    const invoice: unknown = await response.json().catch(() => null);
    if (
      typeof invoice !== "object" ||
      invoice === null ||
      Array.isArray(invoice) ||
      (invoice as Record<string, unknown>).id !== order.invoiceId ||
      typeof (invoice as Record<string, unknown>).short_url !== "string"
    )
      throw new ServiceUnavailableException(
        "Razorpay did not return the expected invoice.",
      );
    let invoiceUrl: URL;
    try {
      invoiceUrl = new URL(
        (invoice as Record<string, unknown>).short_url as string,
      );
    } catch {
      throw new ServiceUnavailableException(
        "Razorpay returned an invalid invoice URL.",
      );
    }
    if (
      invoiceUrl.protocol !== "https:" ||
      !(
        invoiceUrl.hostname === "rzp.io" ||
        invoiceUrl.hostname === "razorpay.com" ||
        invoiceUrl.hostname.endsWith(".razorpay.com")
      )
    )
      throw new ServiceUnavailableException(
        "Razorpay returned an untrusted invoice URL.",
      );
    await this.audit.record({
      actorUserId: actor.id,
      action: "admin.payment_invoice_accessed",
      targetType:
        dto.paymentSource === "candidate"
          ? "candidate_premium_order"
          : dto.paymentSource === "employer"
            ? "employer_subscription_payment"
            : "employer_commercial_order",
      targetId: order.id,
      details: { invoiceId: order.invoiceId },
    });
    return { invoiceUrl: invoiceUrl.toString() };
  }

  async reviewRefund(
    id: number,
    dto: ReviewPaymentRefundDto,
    actor: AuthenticatedUser,
  ) {
    const credentials =
      dto.status === "approved"
        ? await this.razorpayConfiguration.credentials()
        : null;
    if (
      credentials &&
      (!credentials.keyId || !credentials.apiSecret)
    )
      throw new ServiceUnavailableException(
        "Razorpay credentials are required before approving refunds.",
      );

    const reviewed = await this.dataSource.transaction(async (manager) => {
      const refunds = manager.getRepository(PaymentRefund);
      const refund = await refunds.findOne({
        where: { id },
        lock: { mode: "pessimistic_write" },
      });
      if (!refund)
        throw new NotFoundException("Refund request was not found.");
      if (refund.status !== "pending")
        throw new BadRequestException(
          "This refund request has already been reviewed.",
        );
      if (refund.requesterUserId === actor.id)
        throw new BadRequestException(
          "A refund request must be reviewed by a different administrator.",
        );
      refund.status = dto.status === "approved" ? "processing" : "rejected";
      refund.reviewedByUserId = actor.id;
      refund.reviewNote = dto.reviewNote.trim();
      refund.providerReceipt =
        dto.status === "approved" ? `esllp_refund_${refund.id}` : null;
      const saved = await refunds.save(refund);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: dto.status === "approved"
            ? "payment.refund_approved"
            : "payment.refund_rejected",
          targetType: "payment_refund",
          targetId: saved.id,
          details: { reviewNote: saved.reviewNote },
        },
        manager,
      );
      return saved;
    });
    if (reviewed.status === "rejected" || !credentials) return reviewed;
    return this.submitRefund(reviewed, credentials, actor.id);
  }

  private async submitRefund(
    refund: PaymentRefund,
    credentials: { keyId: string; apiSecret: string },
    actorUserId: number,
  ) {
    let response: Response;
    try {
      response = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(refund.paymentReference)}/refund`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.apiSecret}`).toString("base64")}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount: refund.amountPaise,
            receipt: refund.providerReceipt,
            notes: { internalRefundId: String(refund.id) },
          }),
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      await this.recordRefundSubmissionError(
        refund.id,
        "Provider request outcome is unknown; reconcile before retrying.",
        false,
        actorUserId,
      );
      throw new ServiceUnavailableException(
        "Razorpay refund submission could not be confirmed. Reconcile this request before retrying.",
        { cause: error },
      );
    }

    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const isDefinitiveRejection =
        response.status >= 400 && response.status < 500;
      const message = isDefinitiveRejection
        ? `Razorpay rejected the refund request (HTTP ${response.status}).`
        : `Razorpay refund submission outcome is unknown (HTTP ${response.status}); reconcile before retrying.`;
      await this.recordRefundSubmissionError(
        refund.id,
        message,
        isDefinitiveRejection,
        actorUserId,
      );
      throw new ServiceUnavailableException(message);
    }

    if (
      typeof payload !== "object" ||
      payload === null ||
      Array.isArray(payload)
    ) {
      await this.recordRefundSubmissionError(
        refund.id,
        "Razorpay returned an invalid refund response; reconcile before retrying.",
        false,
        actorUserId,
      );
      throw new ServiceUnavailableException(
        "Razorpay returned an invalid refund response. Reconcile this request before retrying.",
      );
    }
    const providerRefund = payload as Record<string, unknown>;
    if (
      typeof providerRefund.id !== "string" ||
      providerRefund.payment_id !== refund.paymentReference ||
      providerRefund.amount !== refund.amountPaise ||
      !["pending", "processed", "failed"].includes(
        String(providerRefund.status),
      )
    ) {
      await this.recordRefundSubmissionError(
        refund.id,
        "Razorpay response did not match the refund request; reconcile before retrying.",
        false,
        actorUserId,
      );
      throw new ServiceUnavailableException(
        "Razorpay returned a refund response that could not be matched. Reconcile this request before retrying.",
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const refunds = manager.getRepository(PaymentRefund);
      const current = await refunds.findOne({
        where: { id: refund.id },
        lock: { mode: "pessimistic_write" },
      });
      if (!current)
        throw new NotFoundException("Refund request was not found.");
      if (current.status === "processed") return current;
      current.providerRefundId = providerRefund.id as string;
      current.processingError = null;
      current.status =
        providerRefund.status === "processed"
          ? "processed"
          : providerRefund.status === "failed"
            ? "failed"
            : "processing";
      if (current.status === "processed")
        current.processedAt = new Date();
      const saved = await refunds.save(current);
      await this.audit.record(
        {
          actorUserId,
          action: "payment.refund_provider_submitted",
          targetType: "payment_refund",
          targetId: saved.id,
          details: {
            providerRefundId: saved.providerRefundId,
            status: saved.status,
          },
        },
        manager,
      );
      return saved;
    });
  }

  private async recordRefundSubmissionError(
    refundId: number,
    message: string,
    definitive: boolean,
    actorUserId: number,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const refunds = manager.getRepository(PaymentRefund);
      const refund = await refunds.findOne({
        where: { id: refundId },
        lock: { mode: "pessimistic_write" },
      });
      if (!refund || refund.status === "processed") return;
      refund.processingError = message;
      if (definitive) refund.status = "failed";
      const saved = await refunds.save(refund);
      await this.audit.record(
        {
          actorUserId,
          action: definitive
            ? "payment.refund_provider_rejected"
            : "payment.refund_provider_outcome_unknown",
          targetType: "payment_refund",
          targetId: saved.id,
          details: { status: saved.status, error: message },
        },
        manager,
      );
    });
  }
}

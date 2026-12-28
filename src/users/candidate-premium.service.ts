import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { DataSource, EntityManager, In, Repository } from "typeorm";
import { AuditService } from "../audit/audit.service";
import { AuthenticatedUser } from "../auth/auth.types";
import { RazorpayConfigurationService } from "../payments/razorpay-configuration.service";
import { CandidateProfile } from "./candidate-profile.entity";
import {
  CandidatePremiumFulfillmentStatus,
  CandidatePremiumOrder,
} from "./candidate-premium-order.entity";
import { CandidatePremiumProduct } from "./candidate-premium-product.entity";
import {
  UpdateCandidatePremiumFulfillmentDto,
  CreateCandidatePremiumProductDto,
  UpdateCandidatePremiumProductDto,
  VerifyCandidatePremiumPaymentDto,
} from "./dto/candidate-premium.dto";

type JsonObject = Record<string, unknown>;

function asJsonObject(value: unknown): JsonObject | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

@Injectable()
export class CandidatePremiumService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(CandidatePremiumProduct)
    private readonly products: Repository<CandidatePremiumProduct>,
    @InjectRepository(CandidatePremiumOrder)
    private readonly orders: Repository<CandidatePremiumOrder>,
    @InjectRepository(CandidateProfile)
    private readonly profiles: Repository<CandidateProfile>,
    private readonly audit: AuditService,
    private readonly razorpayConfiguration: RazorpayConfigurationService,
  ) {}

  async candidateSummary(user: AuthenticatedUser, requestedPage = 1) {
    const ordersPage = Math.min(1_000, Math.max(1, requestedPage));
    const ordersLimit = 20;
    const [products, orderResult, profile, configuration] = await Promise.all([
      this.products.find({
        where: { enabled: true },
        order: { id: "ASC" },
      }),
      this.orders.findAndCount({
        where: { userId: user.id },
        order: { createdAt: "DESC", id: "DESC" },
        skip: (ordersPage - 1) * ordersLimit,
        take: ordersLimit,
      }),
      this.profiles.findOneBy({ userId: user.id }),
      this.razorpayConfiguration.adminView(),
    ]);
    return {
      currency: "INR",
      checkoutReady: Boolean(
        configuration.enabled &&
        configuration.apiSecretConfigured &&
        Boolean(configuration.keyId),
      ),
      profileVisibility: profile?.profileVisibility ?? null,
      premiumBoostUntil: profile?.premiumBoostUntil ?? null,
      products: products.map((product) => this.publicProduct(product)),
      orders: orderResult[0].map((order) => this.publicOrder(order)),
      ordersPage,
      ordersLimit,
      ordersTotal: orderResult[1],
      ordersHasMore:
        ordersPage < 1_000 && ordersPage * ordersLimit < orderResult[1],
      ordersPageLimitReached:
        ordersPage === 1_000 && ordersPage * ordersLimit < orderResult[1],
    };
  }

  async createCheckout(
    user: AuthenticatedUser,
    productKey: string,
    couponCode?: string,
  ) {
    const product = await this.products.findOneBy({
      key: productKey,
      enabled: true,
    });
    if (!product) throw new NotFoundException("This service is not available.");
    if (product.key === "profile-boost") {
      const profile = await this.profiles.findOneBy({ userId: user.id });
      if (!profile)
        throw new BadRequestException(
          "Complete your candidate profile before purchasing a profile boost.",
        );
      if (profile.profileVisibility !== "recruiters")
        throw new BadRequestException(
          "Set your profile visibility to recruiters before purchasing a profile boost.",
        );
      if (product.fulfillmentDays < 1)
        throw new ServiceUnavailableException(
          "The profile boost duration is not configured. Please contact support.",
        );
    }
    const credentials = await this.razorpayConfiguration.credentials();
    if (!credentials.enabled || !credentials.keyId || !credentials.apiSecret)
      throw new ServiceUnavailableException(
        "Candidate checkout is disabled or not configured. Please contact support.",
      );

    const normalizedCouponCode = couponCode?.trim().toUpperCase() || null;
    return this.dataSource.transaction(async (manager) => {
      const users = (await manager.query(
        "SELECT id FROM users WHERE id = $1 FOR UPDATE",
        [user.id],
      )) as Array<{ id: number }>;
      if (!users.length)
        throw new NotFoundException("Candidate account was not found.");
      const orders = manager.getRepository(CandidatePremiumOrder);
      const pendingOrder = await orders.findOne({
        where: {
          userId: user.id,
          productKey: product.key,
          paymentStatus: In(["pending", "expired"]),
        },
        order: { createdAt: "DESC" },
      });
      if (pendingOrder) {
        const pendingResponse = await this.razorpayRequest(
          `/orders/${encodeURIComponent(pendingOrder.razorpayOrderId)}`,
          { method: "GET" },
        );
        if (pendingResponse.status === 404) {
          pendingOrder.paymentStatus = "expired";
          await orders.save(pendingOrder);
          await manager.query(
            `UPDATE payment_coupon_redemptions
             SET status = 'released', updated_at = now()
             WHERE order_id = $1 AND status = 'reserved'`,
            [pendingOrder.id],
          );
        } else {
          const existingOrder =
            await this.readProviderResponse(pendingResponse);
          const providerStatus = String(existingOrder.status);
          if (providerStatus === "closed") {
            pendingOrder.paymentStatus = "expired";
            await orders.save(pendingOrder);
            await manager.query(
              `UPDATE payment_coupon_redemptions
               SET status = 'released', updated_at = now()
               WHERE order_id = $1 AND status = 'reserved'`,
              [pendingOrder.id],
            );
          } else if (["created", "attempted"].includes(providerStatus)) {
            if (
              existingOrder.id !== pendingOrder.razorpayOrderId ||
              existingOrder.amount !== pendingOrder.amountPaise ||
              existingOrder.currency !== pendingOrder.currency
            )
              throw new ServiceUnavailableException(
                "The pending Razorpay order does not match the recorded checkout.",
              );
            if ((pendingOrder.couponCode ?? null) !== normalizedCouponCode)
              throw new ConflictException(
                "Finish or wait for the existing checkout before starting another checkout for this service.",
              );
            if (pendingOrder.paymentStatus === "expired") {
              pendingOrder.paymentStatus = "pending";
              await orders.save(pendingOrder);
            }
            return this.checkoutPayload(
              credentials.keyId,
              pendingOrder.razorpayOrderId,
              pendingOrder.amountPaise,
              pendingOrder.productName,
              user,
            );
          } else {
            throw new ConflictException(
              "The existing checkout is being processed. Please refresh your service history before trying again.",
            );
          }
        }
      }

      let couponRedemptionId: number | null = null;
      let discountAmountPaise = 0;
      let couponReservationExpiresAt: Date | null = null;
      if (normalizedCouponCode) {
        const reservation = await this.reserveCoupon(
          user,
          normalizedCouponCode,
          product.amountPaise,
          manager,
        );
        couponRedemptionId = reservation.id;
        discountAmountPaise = reservation.discountAmountPaise;
        couponReservationExpiresAt = reservation.expiresAt;
      }
      const checkoutAmountPaise = product.amountPaise - discountAmountPaise;
      const expiresAt =
        couponReservationExpiresAt ?? new Date(Date.now() + 30 * 60 * 1000);
      const receipt = `cp_${user.id}_${randomBytes(8).toString("hex")}`;
      const response = await this.razorpayRequest("/orders", {
        method: "POST",
        body: JSON.stringify({
          amount: checkoutAmountPaise,
          currency: "INR",
          receipt,
          expire_by: Math.floor(expiresAt.getTime() / 1000),
          notes: {
            userId: String(user.id),
            productKey: product.key,
            couponCode: normalizedCouponCode ?? "",
          },
        }),
      });
      const payload = await this.readProviderResponse(response);
      if (
        typeof payload.id !== "string" ||
        payload.amount !== checkoutAmountPaise ||
        payload.currency !== "INR"
      )
        throw new ServiceUnavailableException(
          "Razorpay returned an invalid order response.",
        );
      const created = await orders.save(
        orders.create({
          razorpayOrderId: payload.id as string,
          razorpayPaymentId: null,
          userId: user.id,
          productKey: product.key,
          productName: product.name,
          productDescription: product.description,
          amountPaise: checkoutAmountPaise,
          couponCode: normalizedCouponCode,
          discountAmountPaise,
          fulfillmentDays: product.fulfillmentDays,
          currency: "INR",
          paymentStatus: "pending",
          fulfillmentStatus: "pending",
          fulfillmentNote: null,
          paidAt: null,
          fulfilledAt: null,
        }),
      );
      if (couponRedemptionId !== null) {
        const linked = (await manager.query(
          `UPDATE payment_coupon_redemptions
           SET order_id = $2, updated_at = now()
           WHERE id = $1 AND status = 'reserved'
           RETURNING id`,
          [couponRedemptionId, created.id],
        )) as Array<{ id: number }>;
        if (!linked.length)
          throw new ConflictException(
            "The coupon reservation expired before checkout could be recorded. Please retry.",
          );
      }
      await this.audit.record(
        {
          actorUserId: user.id,
          action: "candidate.premium_checkout_started",
          targetType: "candidate_premium_order",
          targetId: created.id,
          details: {
            productKey: product.key,
            amountPaise: checkoutAmountPaise,
            discountAmountPaise,
            couponCode: normalizedCouponCode,
          },
        },
        manager,
      );
      return this.checkoutPayload(
        credentials.keyId,
        payload.id,
        checkoutAmountPaise,
        product.name,
        user,
      );
    });
  }

  private async reserveCoupon(
    user: AuthenticatedUser,
    code: string,
    amountPaise: number,
    transactionManager?: EntityManager,
  ) {
    const reserve = async (manager: EntityManager) => {
      const coupons = (await manager.query(
        `SELECT id, discount_type AS "discountType",
                discount_value_paise AS "discountValuePaise",
                max_redemptions AS "maxRedemptions",
                starts_at AS "startsAt", ends_at AS "endsAt", is_active AS "isActive"
         FROM payment_coupons
         WHERE code = $1
         FOR UPDATE`,
        [code],
      )) as Array<{
        id: number;
        discountType: "percentage" | "fixed";
        discountValuePaise: number;
        maxRedemptions: number | null;
        startsAt: Date | null;
        endsAt: Date | null;
        isActive: boolean;
      }>;
      const coupon = coupons[0];
      const now = new Date();
      if (
        !coupon ||
        !coupon.isActive ||
        (coupon.startsAt && coupon.startsAt > now) ||
        (coupon.endsAt && coupon.endsAt <= now)
      )
        throw new BadRequestException("This coupon is not currently valid.");
      const discountAmountPaise =
        coupon.discountType === "percentage"
          ? Math.floor((amountPaise * coupon.discountValuePaise) / 10_000)
          : coupon.discountValuePaise;
      if (discountAmountPaise < 1 || discountAmountPaise >= amountPaise)
        throw new BadRequestException(
          "This coupon cannot be applied to the selected service.",
        );
      await manager.query(
        `UPDATE payment_coupon_redemptions
         SET status = 'released', updated_at = now()
         WHERE coupon_id = $1 AND status = 'reserved' AND expires_at <= now()`,
        [coupon.id],
      );
      const counts = (await manager.query(
        `SELECT COUNT(*)::int AS count
         FROM payment_coupon_redemptions
         WHERE coupon_id = $1 AND status IN ('reserved', 'redeemed')
           AND (status = 'redeemed' OR expires_at > now())`,
        [coupon.id],
      )) as Array<{ count: number }>;
      if (
        coupon.maxRedemptions !== null &&
        counts[0].count >= coupon.maxRedemptions
      )
        throw new BadRequestException(
          "This coupon has reached its redemption limit.",
        );
      const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
      const rows = (await manager.query(
        `INSERT INTO payment_coupon_redemptions
           (coupon_id, user_id, status, discount_amount_paise, expires_at)
         VALUES ($1, $2, 'reserved', $3, $4)
         RETURNING id`,
        [coupon.id, user.id, discountAmountPaise, expiresAt],
      )) as Array<{ id: number }>;
      await this.audit.record(
        {
          actorUserId: user.id,
          action: "payment.coupon_reserved",
          targetType: "payment_coupon_redemption",
          targetId: rows[0].id,
          details: { code, discountAmountPaise },
        },
        manager,
      );
      return { id: rows[0].id, discountAmountPaise, expiresAt };
    };
    return transactionManager
      ? reserve(transactionManager)
      : this.dataSource.transaction(reserve);
  }

  async verifyPayment(
    user: AuthenticatedUser,
    dto: VerifyCandidatePremiumPaymentDto,
  ) {
    const { apiSecret: secret } =
      await this.razorpayConfiguration.credentials();
    if (!secret)
      throw new ServiceUnavailableException(
        "Candidate payments are not configured.",
      );
    const expected = createHmac("sha256", secret)
      .update(`${dto.orderId}|${dto.paymentId}`)
      .digest();
    const received = /^[a-f0-9]{64}$/i.test(dto.signature)
      ? Buffer.from(dto.signature, "hex")
      : Buffer.alloc(0);
    if (
      received.length !== expected.length ||
      !timingSafeEqual(expected, received)
    )
      throw new BadRequestException("The payment signature is invalid.");

    const order = await this.orders.findOneBy({
      razorpayOrderId: dto.orderId,
      userId: user.id,
    });
    if (!order) throw new NotFoundException("Payment order was not found.");
    if (order.paymentStatus === "paid") {
      if (order.razorpayPaymentId !== dto.paymentId)
        throw new ConflictException(
          "This order was verified with another payment.",
        );
      return this.publicOrder(order);
    }

    let paymentResponse = await this.razorpayRequest(
      `/payments/${encodeURIComponent(dto.paymentId)}`,
      { method: "GET" },
    );
    let payment = await this.readProviderResponse(paymentResponse);
    if (
      payment.order_id === order.razorpayOrderId &&
      payment.status === "authorized" &&
      payment.amount === order.amountPaise &&
      payment.currency === order.currency
    ) {
      paymentResponse = await this.razorpayRequest(
        `/payments/${encodeURIComponent(dto.paymentId)}/capture`,
        {
          method: "POST",
          body: JSON.stringify({
            amount: order.amountPaise,
            currency: order.currency,
          }),
        },
      );
      payment = await this.readProviderResponse(paymentResponse);
    }
    if (
      payment.order_id !== order.razorpayOrderId ||
      payment.status !== "captured" ||
      payment.amount !== order.amountPaise ||
      payment.currency !== order.currency
    )
      throw new BadRequestException(
        "Razorpay has not confirmed the expected captured payment.",
      );

    const result = await this.markPaid(
      order.id,
      user.id,
      dto.paymentId,
      this.providerInvoiceId(payment.invoice_id),
    );
    return this.publicOrder(result.order);
  }

  async handleRazorpayWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    body: Record<string, unknown>,
  ) {
    const { webhookSecret: secret } =
      await this.razorpayConfiguration.credentials();
    if (!secret)
      throw new ServiceUnavailableException(
        "Razorpay webhook verification is not configured.",
      );
    if (!rawBody || !signature || !/^[a-f0-9]{64}$/i.test(signature))
      throw new UnauthorizedException(
        "The Razorpay webhook signature is invalid.",
      );
    const expected = createHmac("sha256", secret).update(rawBody).digest();
    const received = Buffer.from(signature, "hex");
    if (
      received.length !== expected.length ||
      !timingSafeEqual(expected, received)
    )
      throw new UnauthorizedException(
        "The Razorpay webhook signature is invalid.",
      );

    if (body.event === "refund.processed") {
      return this.processCandidateRefund(body);
    }
    if (body.event !== "payment.captured") return { received: true };
    const eventPayload = body.payload;
    const paymentEnvelope =
      typeof eventPayload === "object" && eventPayload !== null
        ? (eventPayload as JsonObject).payment
        : null;
    const payment =
      typeof paymentEnvelope === "object" && paymentEnvelope !== null
        ? (paymentEnvelope as JsonObject).entity
        : null;
    if (typeof payment !== "object" || payment === null)
      throw new BadRequestException("The Razorpay payment event is malformed.");
    const paymentEntity = payment as JsonObject;
    if (
      typeof paymentEntity.id !== "string" ||
      typeof paymentEntity.order_id !== "string"
    )
      throw new BadRequestException("The Razorpay payment event is malformed.");
    const order = await this.orders.findOneBy({
      razorpayOrderId: paymentEntity.order_id,
    });
    if (!order) return { received: true };
    if (
      paymentEntity.status !== "captured" ||
      paymentEntity.amount !== order.amountPaise ||
      paymentEntity.currency !== order.currency
    )
      throw new BadRequestException(
        "The Razorpay event does not match the candidate order.",
      );
    if (order.userId === null) {
      const updated = (await this.dataSource.query(
        `UPDATE candidate_premium_orders
         SET payment_status = CASE WHEN payment_status = 'pending'
                                   THEN 'paid' ELSE payment_status END,
             razorpay_payment_id = COALESCE(razorpay_payment_id, $2),
             invoice_id = COALESCE(invoice_id, $3),
             paid_at = COALESCE(paid_at, now()), updated_at = now()
         WHERE id = $1
           AND (razorpay_payment_id IS NULL OR razorpay_payment_id = $2)
         RETURNING id`,
        [
          order.id,
          paymentEntity.id,
          this.providerInvoiceId(paymentEntity.invoice_id),
        ],
      )) as Array<{ id: number }>;
      if (!updated.length)
        throw new ConflictException(
          "This order was verified with another payment.",
        );
      return { received: true, fulfillmentSkipped: true };
    }
    const result = await this.markPaid(
      order.id,
      order.userId,
      paymentEntity.id,
      this.providerInvoiceId(paymentEntity.invoice_id),
    );
    return { received: true, order: this.publicOrder(result.order) };
  }

  private async processCandidateRefund(body: Record<string, unknown>) {
    const payload = asJsonObject(body.payload);
    const refundEnvelope = asJsonObject(payload?.refund);
    const refund = asJsonObject(refundEnvelope?.entity);
    if (
      !refund ||
      typeof refund.id !== "string" ||
      typeof refund.payment_id !== "string" ||
      refund.status !== "processed" ||
      typeof refund.amount !== "number" ||
      !Number.isSafeInteger(refund.amount) ||
      refund.amount < 1
    )
      throw new BadRequestException("The Razorpay refund event is malformed.");
    const providerRefundId = refund.id;
    const paymentReference = refund.payment_id;
    const providerReceipt =
      typeof refund.receipt === "string" ? refund.receipt : null;
    const refundAmount = refund.amount;

    return this.dataSource.transaction(async (manager) => {
      const orders = (await manager.query(
        `SELECT id, user_id AS "userId", product_key AS "productKey",
                fulfillment_days AS "fulfillmentDays",
                amount_paise AS "amountPaise"
         FROM candidate_premium_orders
         WHERE razorpay_payment_id = $1
         FOR UPDATE`,
        [paymentReference],
      )) as Array<{
        id: number;
        userId: number | null;
        productKey: string;
        fulfillmentDays: number;
        amountPaise: number;
      }>;
      const order = orders[0];
      if (!order) return { received: true, ignored: true };
      const existingRefunds = (await manager.query(
        `SELECT id, amount_paise AS "amountPaise", status
         FROM payment_refunds
         WHERE payment_source = 'candidate'
           AND payment_reference = $1
           AND (provider_refund_id = $2 OR provider_receipt = $3)
         FOR UPDATE`,
        [paymentReference, providerRefundId, providerReceipt],
      )) as Array<{ id: number; amountPaise: number; status: string }>;
      const existingRefund = existingRefunds[0];
      if (existingRefund && Number(existingRefund.amountPaise) !== refundAmount)
        throw new BadRequestException(
          "The Razorpay refund amount does not match the recorded refund request.",
        );
      if (existingRefund?.status === "processed")
        return { received: true, duplicate: true };
      if (existingRefund) {
        await manager.query(
          `UPDATE payment_refunds
           SET provider_refund_id = $2, status = 'processed',
               processing_error = NULL, processed_at = now(), updated_at = now()
           WHERE id = $1`,
          [existingRefund.id, providerRefundId],
        );
      } else {
        const inserted = (await manager.query(
          `INSERT INTO payment_refunds (
             payment_source, payment_reference, amount_paise, reason,
             status, provider_refund_id, processed_at
           )
           VALUES ('candidate', $1, $2, 'Razorpay refund', 'processed', $3, now())
           ON CONFLICT (provider_refund_id) DO NOTHING
           RETURNING id`,
          [paymentReference, refundAmount, providerRefundId],
        )) as Array<{ id: number }>;
        if (!inserted.length) return { received: true, duplicate: true };
        await this.audit.record(
          {
            actorUserId: null,
            action: "payment.refund_provider_processed",
            targetType: "payment_refund",
            targetId: providerRefundId,
            details: {
              paymentSource: "candidate",
              paymentReference,
              amountPaise: refundAmount,
            },
          },
          manager,
        );
      }
      const totals = (await manager.query(
        `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS refunded
         FROM payment_refunds
         WHERE payment_source = 'candidate'
           AND payment_reference = $1
           AND status = 'processed'`,
        [paymentReference],
      )) as Array<{ refunded: number | string }>;
      const refunded = Number(totals[0]?.refunded ?? 0);
      if (refunded > order.amountPaise)
        throw new BadRequestException(
          "The Razorpay refunds exceed the captured candidate payment.",
        );
      const capturedAmount = Number(order.amountPaise);
      const priorRefunded = refunded - refundAmount;
      const fullyRefunded = refunded === capturedAmount;
      if (existingRefund) {
        await this.audit.record(
          {
            actorUserId: null,
            action: "payment.refund_provider_processed",
            targetType: "payment_refund",
            targetId: existingRefund.id,
            details: {
              paymentSource: "candidate",
              paymentReference,
              providerRefundId,
              amountPaise: refundAmount,
            },
          },
          manager,
        );
      }
      await manager.query(
        `UPDATE candidate_premium_orders
         SET payment_status = $2,
             fulfillment_status = CASE WHEN $2 = 'refunded' THEN 'cancelled'
                                       ELSE fulfillment_status END,
             fulfillment_note = CASE WHEN $2 = 'refunded'
               THEN 'Payment refunded by the payment provider.'
               ELSE fulfillment_note END,
             updated_at = now()
         WHERE id = $1`,
        [order.id, fullyRefunded ? "refunded" : "partially_refunded"],
      );
      if (order.userId && order.productKey === "profile-boost") {
        const profiles = manager.getRepository(CandidateProfile);
        const profile = await profiles.findOne({
          where: { userId: order.userId },
          lock: { mode: "pessimistic_write" },
        });
        const daysToRevoke =
          Math.floor((order.fulfillmentDays * refunded) / capturedAmount) -
          Math.floor((order.fulfillmentDays * priorRefunded) / capturedAmount);
        if (daysToRevoke > 0 && profile?.premiumBoostUntil) {
          const revisedEnd = new Date(
            profile.premiumBoostUntil.getTime() -
              daysToRevoke * 24 * 60 * 60 * 1000,
          );
          profile.premiumBoostUntil =
            revisedEnd > new Date() ? revisedEnd : null;
          await profiles.save(profile);
        }
      }
      return {
        received: true,
        refundedPaise: refunded,
        fullyRefunded,
      };
    });
  }

  async adminProducts() {
    return (await this.products.find({ order: { id: "ASC" } })).map((product) =>
      this.publicProduct(product),
    );
  }

  async createProduct(
    dto: CreateCandidatePremiumProductDto,
    actor: AuthenticatedUser,
  ) {
    const key = dto.key.trim();
    if (key === "profile-boost" && (dto.fulfillmentDays ?? 0) < 1)
      throw new BadRequestException(
        "A profile boost must last at least one day.",
      );
    if (dto.fulfillmentDays && key !== "profile-boost")
      throw new BadRequestException(
        "Fulfillment days can only be set for profile boosts.",
      );
    const saved = await this.dataSource.transaction(async (manager) => {
      const products = manager.getRepository(CandidatePremiumProduct);
      if (await products.findOneBy({ key }))
        throw new ConflictException(
          "A candidate service with this key already exists.",
        );
      const product = products.create({
        key,
        name: dto.name.trim(),
        description: dto.description.trim(),
        amountPaise: Math.round(dto.amountInr * 100),
        fulfillmentDays: dto.fulfillmentDays ?? 0,
        enabled: dto.enabled ?? true,
      });
      const created = await products.save(product);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "admin.candidate_premium_product_created",
          targetType: "candidate_premium_product",
          targetId: created.key,
          details: {
            amountPaise: created.amountPaise,
            enabled: created.enabled,
            fulfillmentDays: created.fulfillmentDays,
          },
        },
        manager,
      );
      return created;
    });
    return this.publicProduct(saved);
  }

  async updateProduct(
    key: string,
    dto: UpdateCandidatePremiumProductDto,
    actor: AuthenticatedUser,
  ) {
    if (
      key === "profile-boost" &&
      dto.fulfillmentDays !== undefined &&
      dto.fulfillmentDays < 1
    )
      throw new BadRequestException(
        "A profile boost must last at least one day.",
      );
    if (
      key !== "profile-boost" &&
      dto.fulfillmentDays !== undefined &&
      dto.fulfillmentDays !== 0
    )
      throw new BadRequestException(
        "Fulfillment days can only be set for profile boosts.",
      );
    const saved = await this.dataSource.transaction(async (manager) => {
      const products = manager.getRepository(CandidatePremiumProduct);
      const product = await products.findOne({
        where: { key },
        lock: { mode: "pessimistic_write" },
      });
      if (!product)
        throw new NotFoundException("Premium service was not found.");
      if (dto.name !== undefined) product.name = dto.name.trim();
      product.amountPaise = Math.round(dto.amountInr * 100);
      if (dto.fulfillmentDays !== undefined)
        product.fulfillmentDays = dto.fulfillmentDays;
      if (dto.enabled !== undefined) product.enabled = dto.enabled;
      if (dto.description !== undefined)
        product.description = dto.description.trim();
      const updated = await products.save(product);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "admin.candidate_premium_product_updated",
          targetType: "candidate_premium_product",
          targetId: updated.key,
          details: {
            name: updated.name,
            amountPaise: updated.amountPaise,
            enabled: updated.enabled,
            fulfillmentDays: updated.fulfillmentDays,
          },
        },
        manager,
      );
      return updated;
    });
    return this.publicProduct(saved);
  }

  async disableProduct(key: string, reason: string, actor: AuthenticatedUser) {
    const saved = await this.dataSource.transaction(async (manager) => {
      const products = manager.getRepository(CandidatePremiumProduct);
      const product = await products.findOne({
        where: { key },
        lock: { mode: "pessimistic_write" },
      });
      if (!product)
        throw new NotFoundException("Premium service was not found.");
      if (!product.enabled) return product;
      product.enabled = false;
      const disabled = await products.save(product);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "admin.candidate_premium_product_disabled",
          targetType: "candidate_premium_product",
          targetId: disabled.key,
          details: { reason: reason.trim() },
        },
        manager,
      );
      return disabled;
    });
    return this.publicProduct(saved);
  }

  async adminOrders() {
    const orders = await this.orders.find({
      relations: { user: true },
      order: { createdAt: "DESC", id: "DESC" },
      take: 200,
    });
    return orders.map((order) => ({
      ...this.publicOrder(order),
      candidateName: order.user?.displayName ?? "Deleted candidate",
      candidateEmail: order.user?.email ?? null,
      candidateId: order.userId,
    }));
  }

  async candidateInvoiceUrl(user: AuthenticatedUser, orderId: number) {
    const order = await this.orders.findOneBy({ id: orderId, userId: user.id });
    if (!order?.invoiceId)
      throw new NotFoundException(
        "An invoice is not available for this order.",
      );
    const response = await this.razorpayRequest(
      `/invoices/${encodeURIComponent(order.invoiceId)}`,
      { method: "GET" },
    );
    const invoice = await this.readProviderResponse(response);
    if (invoice.id !== order.invoiceId || typeof invoice.short_url !== "string")
      throw new ServiceUnavailableException(
        "The payment provider did not return this invoice.",
      );
    const invoiceUrl = this.trustedInvoiceUrl(invoice.short_url);
    await this.audit.record({
      actorUserId: user.id,
      action: "candidate.premium_invoice_accessed",
      targetType: "candidate_premium_order",
      targetId: order.id,
      details: { invoiceId: order.invoiceId },
    });
    return { invoiceUrl };
  }

  async adminInvoiceUrl(actor: AuthenticatedUser, orderId: number) {
    const order = await this.orders.findOneBy({ id: orderId });
    if (!order?.invoiceId)
      throw new NotFoundException(
        "An invoice is not available for this order.",
      );
    const response = await this.razorpayRequest(
      `/invoices/${encodeURIComponent(order.invoiceId)}`,
      { method: "GET" },
    );
    const invoice = await this.readProviderResponse(response);
    if (invoice.id !== order.invoiceId || typeof invoice.short_url !== "string")
      throw new ServiceUnavailableException(
        "The payment provider did not return this invoice.",
      );
    const invoiceUrl = this.trustedInvoiceUrl(invoice.short_url);
    await this.audit.record({
      actorUserId: actor.id,
      action: "admin.candidate_premium_invoice_accessed",
      targetType: "candidate_premium_order",
      targetId: order.id,
      details: { invoiceId: order.invoiceId },
    });
    return { invoiceUrl };
  }

  async adminRevenue() {
    const paidCondition =
      "order.paymentStatus IN ('paid', 'partially_refunded', 'refunded') AND order.paidAt IS NOT NULL";
    const refundedAmountExpression =
      `COALESCE((SELECT SUM(refund.amount_paise) FROM payment_refunds refund ` +
      `WHERE refund.payment_source = 'candidate' ` +
      `AND refund.payment_reference = "order"."razorpay_payment_id" ` +
      `AND refund.status = 'processed'), 0)`;
    const monthExpression =
      "to_char(date_trunc('month', order.paidAt AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM')";
    const totalsQuery = this.orders
      .createQueryBuilder("order")
      .select(`COUNT(*) FILTER (WHERE ${paidCondition})::text`, "paidOrders")
      .addSelect(
        `ROUND(COALESCE(SUM(order.amountPaise) FILTER (WHERE ${paidCondition}), 0)::numeric / 100, 2)::text`,
        "grossPaidInr",
      )
      .addSelect(
        `ROUND(COALESCE(SUM(${refundedAmountExpression}) FILTER (WHERE ${paidCondition}), 0)::numeric / 100, 2)::text`,
        "refundedInr",
      )
      .addSelect(
        `ROUND(COALESCE(SUM(order.amountPaise - ${refundedAmountExpression}) FILTER (WHERE ${paidCondition}), 0)::numeric / 100, 2)::text`,
        "netPaidInr",
      )
      .addSelect(
        "COUNT(*) FILTER (WHERE order.paymentStatus = 'pending')::text",
        "pendingOrders",
      );
    const productsQuery = this.orders
      .createQueryBuilder("order")
      .select("order.productKey", "productKey")
      .addSelect("order.productName", "productName")
      .addSelect("COUNT(*)::text", "paidOrders")
      .addSelect(
        "ROUND(COALESCE(SUM(order.amountPaise), 0)::numeric / 100, 2)::text",
        "grossPaidInr",
      )
      .addSelect(
        `ROUND(COALESCE(SUM(${refundedAmountExpression}), 0)::numeric / 100, 2)::text`,
        "refundedInr",
      )
      .addSelect(
        `ROUND(COALESCE(SUM(order.amountPaise - ${refundedAmountExpression}), 0)::numeric / 100, 2)::text`,
        "netPaidInr",
      )
      .where(paidCondition)
      .groupBy("order.productKey")
      .addGroupBy("order.productName")
      .orderBy("order.productName", "ASC");
    const monthlyQuery = this.orders
      .createQueryBuilder("order")
      .select(monthExpression, "month")
      .addSelect("COUNT(*)::text", "paidOrders")
      .addSelect(
        "ROUND(COALESCE(SUM(order.amountPaise), 0)::numeric / 100, 2)::text",
        "grossPaidInr",
      )
      .addSelect(
        `ROUND(COALESCE(SUM(${refundedAmountExpression}), 0)::numeric / 100, 2)::text`,
        "refundedInr",
      )
      .addSelect(
        `ROUND(COALESCE(SUM(order.amountPaise - ${refundedAmountExpression}), 0)::numeric / 100, 2)::text`,
        "netPaidInr",
      )
      .where(paidCondition)
      .andWhere(
        "order.paidAt >= ((date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata') - INTERVAL '11 months') AT TIME ZONE 'Asia/Kolkata')",
      )
      .groupBy(monthExpression)
      .orderBy(monthExpression, "ASC");

    const [totals, products, monthly] = await Promise.all([
      totalsQuery.getRawOne<{
        paidOrders?: string;
        pendingOrders?: string;
        grossPaidInr?: string;
        refundedInr?: string;
        netPaidInr?: string;
      }>(),
      productsQuery.getRawMany<{
        productKey: string;
        productName: string;
        paidOrders: string;
        grossPaidInr: string;
        refundedInr: string;
        netPaidInr: string;
      }>(),
      monthlyQuery.getRawMany<{
        month: string;
        paidOrders: string;
        grossPaidInr: string;
        refundedInr: string;
        netPaidInr: string;
      }>(),
    ]);

    const indiaParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date());
    const currentYear = Number(
      indiaParts.find((part) => part.type === "year")?.value,
    );
    const currentMonth =
      Number(indiaParts.find((part) => part.type === "month")?.value) - 1;
    const currentMonthIndex = currentYear * 12 + currentMonth;
    const monthlyByMonth = new Map(monthly.map((row) => [row.month, row]));

    return {
      currency: "INR",
      scope: "candidate_service_payments",
      totals: {
        paidOrders: totals?.paidOrders ?? "0",
        pendingOrders: totals?.pendingOrders ?? "0",
        grossPaidInr: totals?.grossPaidInr ?? "0",
        refundedInr: totals?.refundedInr ?? "0",
        netPaidInr: totals?.netPaidInr ?? "0",
      },
      byProduct: products,
      monthly: Array.from({ length: 12 }, (_, index) => {
        const monthIndex = currentMonthIndex - 11 + index;
        const year = Math.floor(monthIndex / 12);
        const month = String((monthIndex % 12) + 1).padStart(2, "0");
        const key = `${year}-${month}`;
        const row = monthlyByMonth.get(key);
        return {
          month: key,
          paidOrders: row?.paidOrders ?? "0",
          grossPaidInr: row?.grossPaidInr ?? "0",
          refundedInr: row?.refundedInr ?? "0",
          netPaidInr: row?.netPaidInr ?? "0",
        };
      }),
    };
  }

  async updateFulfillment(
    orderId: number,
    dto: UpdateCandidatePremiumFulfillmentDto,
    actor: AuthenticatedUser,
  ) {
    const saved = await this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(CandidatePremiumOrder);
      const order = await orders.findOne({
        where: { id: orderId },
        lock: { mode: "pessimistic_write" },
      });
      if (!order) throw new NotFoundException("Premium order was not found.");
      if (!["paid", "partially_refunded"].includes(order.paymentStatus))
        throw new BadRequestException("Only paid orders can be fulfilled.");
      if (order.productKey === "profile-boost")
        throw new BadRequestException(
          "Profile boosts are activated automatically after payment.",
        );
      if (
        ["completed", "cancelled"].includes(order.fulfillmentStatus) &&
        order.fulfillmentStatus !== dto.status
      )
        throw new ConflictException(
          "A completed fulfillment cannot be changed.",
        );
      if (order.fulfillmentStatus === "in_progress" && dto.status === "pending")
        throw new ConflictException(
          "A service in progress cannot be returned to pending.",
        );
      if (dto.status === "completed") {
        order.fulfilledAt = new Date();
      } else if (dto.status === "cancelled") {
        order.fulfilledAt = null;
      }
      order.fulfillmentStatus = dto.status as CandidatePremiumFulfillmentStatus;
      order.fulfillmentNote = dto.note?.trim() || null;
      const updated = await orders.save(order);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "admin.candidate_premium_fulfillment_updated",
          targetType: "candidate_premium_order",
          targetId: updated.id,
          details: { fulfillmentStatus: updated.fulfillmentStatus },
        },
        manager,
      );
      return updated;
    });
    return this.publicOrder(saved);
  }

  private publicProduct(product: CandidatePremiumProduct) {
    return {
      key: product.key,
      name: product.name,
      description: product.description,
      amountInr: product.amountPaise / 100,
      fulfillmentDays: product.fulfillmentDays,
      enabled: product.enabled,
    };
  }

  private checkoutPayload(
    keyId: string,
    orderId: string,
    amount: number,
    description: string,
    user: AuthenticatedUser,
  ) {
    return {
      keyId,
      orderId,
      amount,
      currency: "INR",
      name: "esllp",
      description,
      prefill: { email: user.email, name: user.displayName },
      theme: { color: "#176b4b" },
    };
  }

  private async markPaid(
    orderId: number,
    userId: number,
    paymentId: string,
    invoiceId: string | null = null,
  ) {
    const result = await this.dataSource.transaction(async (manager) => {
      const orderRepository = manager.getRepository(CandidatePremiumOrder);
      const lockedOrder = await orderRepository.findOne({
        where: { id: orderId, userId },
        lock: { mode: "pessimistic_write" },
      });
      if (!lockedOrder)
        throw new NotFoundException("Payment order was not found.");
      if (
        lockedOrder.paymentStatus !== "pending" &&
        lockedOrder.paymentStatus !== "expired"
      ) {
        if (lockedOrder.razorpayPaymentId !== paymentId)
          throw new ConflictException(
            "This order was verified with another payment.",
          );
        if (!lockedOrder.invoiceId && invoiceId) {
          lockedOrder.invoiceId = invoiceId;
          await orderRepository.save(lockedOrder);
        }
        return { order: lockedOrder, changed: false };
      }
      if (
        lockedOrder.paymentStatus === "expired" &&
        lockedOrder.razorpayPaymentId !== null &&
        lockedOrder.razorpayPaymentId !== paymentId
      )
        throw new ConflictException(
          "This expired order was verified with another payment.",
        );

      const product = await manager
        .getRepository(CandidatePremiumProduct)
        .findOneBy({ key: lockedOrder.productKey });
      if (!product)
        throw new NotFoundException("Purchased service was not found.");
      lockedOrder.paymentStatus = "paid";
      lockedOrder.razorpayPaymentId = paymentId;
      lockedOrder.invoiceId = invoiceId;
      lockedOrder.paidAt = new Date();
      if (product.key === "profile-boost") {
        const profileRepository = manager.getRepository(CandidateProfile);
        const profile = await profileRepository.findOne({
          where: { userId },
          lock: { mode: "pessimistic_write" },
        });
        if (!profile)
          throw new BadRequestException(
            "The candidate profile is unavailable for the purchased boost.",
          );
        const now = new Date();
        const start =
          profile.premiumBoostUntil && profile.premiumBoostUntil > now
            ? profile.premiumBoostUntil
            : now;
        profile.premiumBoostUntil = new Date(
          start.getTime() + lockedOrder.fulfillmentDays * 24 * 60 * 60 * 1000,
        );
        await profileRepository.save(profile);
        lockedOrder.fulfillmentStatus = "completed";
        lockedOrder.fulfilledAt = now;
        lockedOrder.fulfillmentNote = "Profile boost activated automatically.";
      }
      if (lockedOrder.couponCode) {
        const redemptions = (await manager.query(
          `UPDATE payment_coupon_redemptions
           SET status = 'redeemed', updated_at = now()
           WHERE order_id = $1 AND status IN ('reserved', 'released')
           RETURNING coupon_id AS "couponId"`,
          [lockedOrder.id],
        )) as Array<{ couponId: number }>;
        if (redemptions[0]) {
          await manager.query(
            `UPDATE payment_coupons
             SET redeemed_count = redeemed_count + 1, updated_at = now()
             WHERE id = $1`,
            [redemptions[0].couponId],
          );
        }
      }
      const savedOrder = await orderRepository.save(lockedOrder);
      await this.audit.record(
        {
          actorUserId: userId,
          action: "candidate.premium_payment_verified",
          targetType: "candidate_premium_order",
          targetId: savedOrder.id,
          details: {
            productKey: savedOrder.productKey,
            amountPaise: savedOrder.amountPaise,
          },
        },
        manager,
      );
      return {
        order: savedOrder,
        changed: true,
      };
    });
    return result;
  }

  private publicOrder(order: CandidatePremiumOrder) {
    return {
      id: order.id,
      productKey: order.productKey,
      productName: order.productName,
      productDescription: order.productDescription,
      amountInr: order.amountPaise / 100,
      couponCode: order.couponCode,
      discountAmountInr: order.discountAmountPaise / 100,
      fulfillmentDays: order.fulfillmentDays,
      currency: order.currency,
      paymentStatus: order.paymentStatus,
      fulfillmentStatus: order.fulfillmentStatus,
      fulfillmentNote: order.fulfillmentNote,
      paidAt: order.paidAt,
      fulfilledAt: order.fulfilledAt,
      invoiceAvailable: Boolean(order.invoiceId),
      createdAt: order.createdAt,
    };
  }

  private providerInvoiceId(value: unknown): string | null {
    return typeof value === "string" && value.trim().length <= 100
      ? value.trim() || null
      : null;
  }

  private trustedInvoiceUrl(value: string) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new ServiceUnavailableException(
        "The payment provider returned an invalid invoice URL.",
      );
    }
    if (
      url.protocol !== "https:" ||
      !(
        url.hostname === "rzp.io" ||
        url.hostname === "razorpay.com" ||
        url.hostname.endsWith(".razorpay.com")
      )
    )
      throw new ServiceUnavailableException(
        "The payment provider returned an untrusted invoice URL.",
      );
    return url.toString();
  }

  private async razorpayRequest(
    path: string,
    init: RequestInit,
  ): Promise<Response> {
    const credentials = await this.razorpayConfiguration.credentials();
    if (!credentials.keyId || !credentials.apiSecret)
      throw new ServiceUnavailableException("Razorpay is not configured.");
    return fetch(`https://api.razorpay.com/v1${path}`, {
      ...init,
      headers: {
        Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.apiSecret}`).toString("base64")}`,
        "Content-Type": "application/json",
        ...init.headers,
      },
      signal: AbortSignal.timeout(15_000),
    });
  }

  private async readProviderResponse(response: Response): Promise<JsonObject> {
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok)
      throw new ServiceUnavailableException(
        `Razorpay request failed (HTTP ${response.status}).`,
      );
    if (
      typeof payload !== "object" ||
      payload === null ||
      Array.isArray(payload)
    )
      throw new ServiceUnavailableException(
        "Razorpay returned an invalid response.",
      );
    return payload as JsonObject;
  }
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { DataSource, In, Repository } from "typeorm";
import { AuditService } from "../audit/audit.service";
import { AuthenticatedUser } from "../auth/auth.types";
import {
  currentJobDeadlineDate,
  jobDeadlineEndExclusive,
  jobPublicationError,
} from "../jobs/job.constants";
import { JobsService } from "../jobs/jobs.service";
import { EmployerCommercialOrder } from "../payments/employer-commercial-order.entity";
import { EmployerCommercialProduct } from "../payments/employer-commercial-product.entity";
import { RazorpayConfigurationService } from "../payments/razorpay-configuration.service";
import { CreateEmployerCommercialRequestDto } from "./dto/create-employer-commercial-request.dto";
import {
  CreateEmployerFeaturedCheckoutDto,
  VerifyEmployerCommercialPaymentDto,
} from "./dto/create-employer-commercial-order.dto";
import { EmployerCommercialRequest } from "./commercial-request.entity";
import {
  EmployerOrganizationMember,
  OrganizationMemberRole,
} from "./organization-member.entity";
import { EmployerOrganization } from "./organization.entity";
import { employerPlanLimits } from "./employer-entitlements";
import { Job } from "../jobs/job.entity";
import { User } from "../users/user.entity";
import { FeaturedJobPlacement } from "./featured-job-placement.entity";

type CommercialContext = {
  organization: EmployerOrganization;
  membership: EmployerOrganizationMember;
};

type RazorpayOrderResponse = {
  id?: unknown;
  amount?: unknown;
  currency?: unknown;
};

@Injectable()
export class EmployerCommercialService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(EmployerOrganization)
    private readonly organizations: Repository<EmployerOrganization>,
    @InjectRepository(EmployerOrganizationMember)
    private readonly members: Repository<EmployerOrganizationMember>,
    @InjectRepository(EmployerCommercialProduct)
    private readonly products: Repository<EmployerCommercialProduct>,
    @InjectRepository(EmployerCommercialOrder)
    private readonly orders: Repository<EmployerCommercialOrder>,
    @InjectRepository(EmployerCommercialRequest)
    private readonly requests: Repository<EmployerCommercialRequest>,
    @InjectRepository(Job)
    private readonly jobs: Repository<Job>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(FeaturedJobPlacement)
    private readonly featuredPlacements: Repository<FeaturedJobPlacement>,
    private readonly razorpayConfiguration: RazorpayConfigurationService,
    private readonly jobsService: JobsService,
    private readonly audit: AuditService,
  ) {}

  async catalog(user: AuthenticatedUser, organizationId?: number) {
    await this.context(user.id, organizationId);
    const credentials = await this.razorpayConfiguration.credentials();
    const products = await this.products.find({
      where: { enabled: true },
      order: { key: "ASC" },
    });
    return {
      currency: "INR",
      checkoutReady: Boolean(
        credentials.enabled &&
          credentials.keyId &&
          credentials.apiSecret &&
          credentials.webhookSecret,
      ),
      products: products
        .filter((product) => product.amountPaise !== null)
        .map((product) => ({
          key: product.key,
          name: product.name,
          description: product.description,
          amountInr: (product.amountPaise ?? 0) / 100,
          currency: "INR",
        })),
    };
  }

  async organizationOrders(
    user: AuthenticatedUser,
    organizationId?: number,
    requestedPage = 1,
  ) {
    const context = await this.context(user.id, organizationId);
    const page = Math.max(1, requestedPage);
    const limit = 20;
    const maxPage = Math.max(
      1,
      Math.ceil(
        Number(
          (
            (await this.dataSource.query(
              `SELECT COUNT(*)::text AS total
               FROM employer_commercial_orders
               WHERE organization_id = $1`,
              [context.organization.id],
            )) as Array<{ total: string }>
          )[0]?.total ?? 0,
        ) / limit,
      ),
    );
    const safePage = Math.min(page, maxPage);
    const [orders, total] = await this.orders.findAndCount({
      where: { organizationId: context.organization.id },
      order: { createdAt: "DESC", id: "DESC" },
      skip: (safePage - 1) * limit,
      take: limit,
    });
    const paymentReferences = orders
      .map((order) => order.razorpayPaymentId)
      .filter((reference): reference is string => Boolean(reference));
    const refundRows = paymentReferences.length
      ? ((await this.dataSource.query(
          `SELECT payment_reference AS "paymentReference",
                  SUM(amount_paise)::bigint AS "refundedPaise"
           FROM payment_refunds
           WHERE payment_source = 'commercial'
             AND payment_reference = ANY($1::varchar[])
             AND status = 'processed'
           GROUP BY payment_reference`,
          [paymentReferences],
        )) as Array<{ paymentReference: string; refundedPaise: string }>)
      : [];
    const refundsByPayment = new Map(
      refundRows.map((row) => [
        row.paymentReference,
        Number(row.refundedPaise),
      ]),
    );
    const items = orders.map((order) => {
      const refundedPaise = order.razorpayPaymentId
        ? (refundsByPayment.get(order.razorpayPaymentId) ?? 0)
        : 0;
      const refundState =
        refundedPaise <= 0
          ? "none"
          : refundedPaise >= order.amountPaise
            ? "fully_refunded"
            : "partially_refunded";
      return this.publicOrder(order, refundState, refundedPaise);
    });
    return {
      items,
      total,
      page: safePage,
      limit,
      maxPage,
    };
  }

  async actionRequiredOrders() {
    const orders = await this.orders
      .createQueryBuilder("order")
      .where("order.status = :actionRequired", {
        actionRequired: "action_required",
      })
      .orWhere(
        "order.status = :fulfilling AND order.updatedAt < :staleBefore",
        {
          fulfilling: "fulfilling",
          staleBefore: new Date(Date.now() - 2 * 60 * 1000),
        },
      )
      .orderBy("order.updatedAt", "ASC")
      .take(100)
      .getMany();
    const organizations = orders.length
      ? await this.organizations.findBy({
          id: In([...new Set(orders.map((order) => order.organizationId))]),
        })
      : [];
    const names = new Map(
      organizations.map((organization) => [organization.id, organization.name]),
    );
    return orders.map((order) => ({
      id: order.id,
      organizationName: names.get(order.organizationId) ?? "Company unavailable",
      productName: order.productName,
      amountInr: order.amountPaise / 100,
      currency: order.currency,
      paymentId: order.razorpayPaymentId,
      status: order.status,
      fulfillmentNote: order.fulfillmentNote,
      paidAt: order.paidAt,
      updatedAt: order.updatedAt,
    }));
  }

  async retryFulfillment(orderId: number, actor: AuthenticatedUser) {
    const order = await this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(EmployerCommercialOrder);
      const lockedOrder = await orders.findOne({
        where: { id: orderId },
        lock: { mode: "pessimistic_write" },
      });
      if (!lockedOrder)
        throw new NotFoundException("Commercial payment was not found.");
      const staleClaim =
        lockedOrder.status === "fulfilling" &&
        lockedOrder.updatedAt.getTime() <= Date.now() - 2 * 60 * 1000;
      if (
        lockedOrder.paymentStatus !== "paid" ||
        !lockedOrder.razorpayPaymentId ||
        (lockedOrder.status !== "action_required" && !staleClaim)
      )
        throw new ConflictException(
          "This order is not currently eligible for a fulfillment retry.",
        );
      lockedOrder.status = "fulfilling";
      lockedOrder.fulfillmentNote = null;
      const saved = await orders.save(lockedOrder);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: "admin.employer_commercial_fulfillment_retry_started",
          targetType: "employer_commercial_order",
          targetId: saved.id,
          details: { productKey: saved.productKey },
        },
        manager,
      );
      return saved;
    });

    const failure = await this.fulfill(order);
    order.status = failure ? "action_required" : "completed";
    order.fulfillmentNote = failure;
    const saved = await this.orders.save(order);
    await this.audit.record({
      actorUserId: actor.id,
      action: failure
        ? "admin.employer_commercial_fulfillment_retry_failed"
        : "admin.employer_commercial_fulfillment_retry_completed",
      targetType: "employer_commercial_order",
      targetId: saved.id,
      details: { productKey: saved.productKey, note: failure },
    });
    return this.publicOrder(saved);
  }

  async commercialOrderInvoiceUrl(
    user: AuthenticatedUser,
    orderId: number,
    organizationId?: number,
  ) {
    const context = await this.context(user.id, organizationId);
    this.requireBillingRole(context.membership);
    const order = await this.orders.findOneBy({
      id: orderId,
      organizationId: context.organization.id,
      paymentStatus: "paid",
    });
    if (!order?.invoiceId)
      throw new NotFoundException("An invoice is not available for this payment.");
    const invoice = await this.providerRequest(
      `/invoices/${encodeURIComponent(order.invoiceId)}`,
      { method: "GET" },
    );
    if (
      invoice.id !== order.invoiceId ||
      typeof invoice.short_url !== "string"
    )
      throw new ServiceUnavailableException(
        "Razorpay did not return this commercial invoice.",
      );
    let invoiceUrl: URL;
    try {
      invoiceUrl = new URL(invoice.short_url);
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
      actorUserId: user.id,
      action: "employer.commercial_invoice_accessed",
      targetType: "employer_commercial_order",
      targetId: order.id,
      details: { invoiceId: order.invoiceId },
    });
    return { invoiceUrl: invoiceUrl.toString() };
  }

  async createJobPostingCheckout(
    user: AuthenticatedUser,
    jobId: number,
    organizationId?: number,
  ) {
    const context = await this.context(user.id, organizationId);
    this.requireBillingRole(context.membership);
    const job = await this.jobs.findOneBy({
      id: jobId,
      organizationId: context.organization.id,
    });
    if (!job) throw new NotFoundException("Job was not found in this company.");
    if (job.moderationStatus !== "approved" || job.isActive)
      throw new ConflictException(
        "A one-time posting purchase is available only for an approved job that is not yet active.",
      );
    if (job.paidPostingOrderId)
      throw new ConflictException(
        "This job already has a paid posting entitlement. Publish it from your jobs page without another purchase.",
      );
    const readinessError = jobPublicationError(job);
    if (readinessError) throw new BadRequestException(readinessError);
    if (
      job.applicationDeadline &&
      job.applicationDeadline < currentJobDeadlineDate()
    )
      throw new BadRequestException(
        "A job with a past application deadline cannot be published.",
      );

    const limits = await employerPlanLimits(
      context.organization,
      this.razorpayConfiguration,
    );
    const activeJobs = await this.jobs
      .createQueryBuilder("job")
      .where("job.organizationId = :organizationId", {
        organizationId: context.organization.id,
      })
      .andWhere("job.isActive = true")
      .andWhere("job.paidPostingOrderId IS NULL")
      .andWhere(
        "(job.applicationDeadline IS NULL OR job.applicationDeadline >= :today)",
        { today: currentJobDeadlineDate() },
      )
      .getCount();
    if (activeJobs < limits.activeJobs)
      throw new ConflictException(
        "Your current plan has an available job slot. Publish this approved job from your jobs page without an extra charge.",
      );

    return this.createCheckout(
      user,
      context,
      "job-posting",
      1,
      { jobId },
    );
  }

  async createFeaturedCheckout(
    user: AuthenticatedUser,
    dto: CreateEmployerFeaturedCheckoutDto,
    organizationId?: number,
  ) {
    const context = await this.context(user.id, organizationId);
    this.requireBillingRole(context.membership);
    const job = await this.jobs.findOneBy({
      id: dto.jobId,
      organizationId: context.organization.id,
    });
    if (!job) throw new NotFoundException("Job was not found in this company.");
    if (!job.isActive || job.moderationStatus !== "approved")
      throw new BadRequestException(
        "Only an approved, currently published job can be promoted.",
      );
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    const now = new Date();
    const durationDays = Math.ceil(
      (endsAt.getTime() - startsAt.getTime()) / (24 * 60 * 60 * 1000),
    );
    if (
      Number.isNaN(startsAt.getTime()) ||
      Number.isNaN(endsAt.getTime()) ||
      startsAt <= now ||
      endsAt <= startsAt ||
      durationDays < 1 ||
      durationDays > 30
    )
      throw new BadRequestException(
        "Choose a future promotion window lasting between one and 30 days.",
      );
    const deadlineEnd = jobDeadlineEndExclusive(job.applicationDeadline);
    if (deadlineEnd && endsAt > deadlineEnd)
      throw new BadRequestException(
        "The promotion must end by the job's application deadline.",
      );
    return this.createCheckout(
      user,
      context,
      `featured-${dto.placementType}-day`,
      durationDays,
      {
        jobId: job.id,
        placementType: dto.placementType,
        startsAt,
        endsAt,
      },
    );
  }

  async verifyPayment(
    user: AuthenticatedUser,
    dto: VerifyEmployerCommercialPaymentDto,
    organizationId?: number,
  ) {
    const context = await this.context(user.id, organizationId);
    this.requireBillingRole(context.membership);
    const order = await this.orders.findOneBy({
      razorpayOrderId: dto.orderId,
      organizationId: context.organization.id,
    });
    if (!order) throw new NotFoundException("Payment order was not found.");
    const credentials = await this.razorpayConfiguration.credentials();
    if (!credentials.enabled || !credentials.apiSecret)
      throw new ServiceUnavailableException(
        "Employer checkout is not configured.",
      );
    const expected = createHmac("sha256", credentials.apiSecret)
      .update(`${dto.orderId}|${dto.paymentId}`)
      .digest();
    const received = Buffer.from(dto.signature, "hex");
    if (
      received.length !== expected.length ||
      !timingSafeEqual(expected, received)
    )
      throw new UnauthorizedException(
        "Razorpay checkout signature verification failed.",
      );
    const payment = await this.providerRequest(
      `/payments/${encodeURIComponent(dto.paymentId)}`,
      { method: "GET" },
    );
    if (
      payment.order_id !== order.razorpayOrderId ||
      payment.status !== "captured" ||
      payment.amount !== order.amountPaise ||
      payment.currency !== order.currency
    )
      throw new BadRequestException(
        "Razorpay has not confirmed the expected captured payment.",
      );
    return this.captureOrder(
      order,
      dto.paymentId,
      this.invoiceId(payment.invoice_id),
    );
  }

  async handleRazorpayWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    body: Record<string, unknown>,
  ) {
    const credentials = await this.razorpayConfiguration.credentials();
    if (!credentials.webhookSecret)
      throw new ServiceUnavailableException(
        "Razorpay webhook verification is not configured.",
      );
    if (!rawBody || !signature || !/^[a-f0-9]{64}$/i.test(signature))
      throw new UnauthorizedException(
        "The Razorpay webhook signature is invalid.",
      );
    const expected = createHmac("sha256", credentials.webhookSecret)
      .update(rawBody)
      .digest();
    const received = Buffer.from(signature, "hex");
    if (
      received.length !== expected.length ||
      !timingSafeEqual(expected, received)
    )
      throw new UnauthorizedException(
        "The Razorpay webhook signature is invalid.",
      );
    if (body.event !== "payment.captured") return { received: true };

    const payload =
      typeof body.payload === "object" && body.payload !== null
        ? (body.payload as Record<string, unknown>)
        : null;
    const paymentEnvelope =
      payload?.payment && typeof payload.payment === "object"
        ? (payload.payment as Record<string, unknown>)
        : null;
    const payment =
      paymentEnvelope?.entity && typeof paymentEnvelope.entity === "object"
        ? (paymentEnvelope.entity as Record<string, unknown>)
        : null;
    if (
      !payment ||
      typeof payment.id !== "string" ||
      typeof payment.order_id !== "string"
    )
      throw new BadRequestException("The Razorpay payment event is malformed.");
    const order = await this.orders.findOneBy({
      razorpayOrderId: payment.order_id,
    });
    if (!order) return { received: true };
    if (
      payment.status !== "captured" ||
      payment.amount !== order.amountPaise ||
      payment.currency !== order.currency
    )
      throw new BadRequestException(
        "The Razorpay event does not match the employer order.",
      );
    return this.captureOrder(
      order,
      payment.id,
      this.invoiceId(payment.invoice_id),
    );
  }

  async createRequest(
    user: AuthenticatedUser,
    dto: CreateEmployerCommercialRequestDto,
    organizationId?: number,
  ) {
    const context = await this.context(user.id, organizationId);
    const request = await this.requests.save(
      this.requests.create({
        organizationId: context.organization.id,
        requestedByUserId: user.id,
        requestType: dto.requestType,
        title: dto.title.trim(),
        details: dto.details.trim(),
        status: "submitted",
        quotedAmountPaise: null,
        quoteExpiresAt: null,
        customerNote: null,
        internalNote: null,
        assignedAdminUserId: null,
        quotedAt: null,
      }),
    );
    await this.audit.record({
      actorUserId: user.id,
      action: "employer.commercial_request_submitted",
      targetType: "employer_commercial_request",
      targetId: request.id,
      details: {
        requestType: request.requestType,
        organizationId: context.organization.id,
      },
    });
    return this.publicRequest(request);
  }

  async listRequests(user: AuthenticatedUser, organizationId?: number) {
    const context = await this.context(user.id, organizationId);
    const requests = await this.requests.find({
      where: { organizationId: context.organization.id },
      order: { createdAt: "DESC" },
      take: 100,
    });
    return requests.map((request) => this.publicRequest(request));
  }

  async respondToRequest(
    user: AuthenticatedUser,
    requestId: number,
    status: "accepted" | "cancelled",
    organizationId?: number,
  ) {
    const context = await this.context(user.id, organizationId);
    return this.dataSource.transaction(async (manager) => {
      const requests = manager.getRepository(EmployerCommercialRequest);
      const request = await requests.findOne({
        where: { id: requestId, organizationId: context.organization.id },
        lock: { mode: "pessimistic_write" },
      });
      if (!request) throw new NotFoundException("Commercial request was not found.");
      const canManage =
        request.requestedByUserId === user.id ||
        [
          OrganizationMemberRole.OWNER,
          OrganizationMemberRole.ADMIN,
          OrganizationMemberRole.BILLING,
        ].includes(context.membership.role);
      if (!canManage)
        throw new ForbiddenException(
          "You cannot respond to this commercial request.",
        );
      if (status === "accepted") {
        if (request.status !== "quoted")
          throw new ConflictException("This request has no open quote to accept.");
        if (request.quoteExpiresAt && request.quoteExpiresAt <= new Date())
          throw new ConflictException("This quote has expired.");
        request.status = "accepted";
      } else {
        if (
          !["submitted", "reviewing", "quoted"].includes(request.status)
        )
          throw new ConflictException(
            "This request can no longer be cancelled.",
          );
        request.status = "cancelled";
      }
      const saved = await requests.save(request);
      await this.audit.record(
        {
          actorUserId: user.id,
          action: `employer.commercial_request_${status}`,
          targetType: "employer_commercial_request",
          targetId: saved.id,
          details: { organizationId: context.organization.id },
        },
        manager,
      );
      return this.publicRequest(saved);
    });
  }

  private async createCheckout(
    user: AuthenticatedUser,
    context: CommercialContext,
    productKey: string,
    quantity: number,
    fulfillment: {
      jobId: number;
      placementType?: "homepage" | "search" | "email";
      startsAt?: Date;
      endsAt?: Date;
    },
  ) {
    const credentials = await this.razorpayConfiguration.credentials();
    if (
      !credentials.enabled ||
      !credentials.keyId ||
      !credentials.apiSecret ||
      !credentials.webhookSecret
    )
      throw new ServiceUnavailableException(
        "Employer checkout is disabled until Razorpay credentials and its commercial webhook are configured.",
      );
    const product = await this.products.findOneBy({
      key: productKey,
      enabled: true,
    });
    if (!product || !product.amountPaise)
      throw new ServiceUnavailableException(
        "This commercial product is not yet configured for purchase.",
      );
    const amountPaise = product.amountPaise * quantity;
    if (
      !Number.isSafeInteger(amountPaise) ||
      amountPaise < 1 ||
      amountPaise > 2_147_483_647
    )
      throw new BadRequestException(
        "The configured price is too large for this purchase.",
      );

    return this.dataSource.transaction(async (manager) => {
      const organizations = manager.getRepository(EmployerOrganization);
      const organization = await organizations.findOne({
        where: { id: context.organization.id },
        lock: { mode: "pessimistic_write" },
      });
      if (!organization)
        throw new NotFoundException("Company workspace was not found.");
      const lockedJob = await manager.getRepository(Job).findOne({
        where: { id: fulfillment.jobId, organizationId: organization.id },
        lock: { mode: "pessimistic_write" },
      });
      if (!lockedJob)
        throw new NotFoundException("Job was not found in this company.");
      if (productKey === "job-posting") {
        if (
          lockedJob.moderationStatus !== "approved" ||
          lockedJob.isActive ||
          lockedJob.paidPostingOrderId
        )
          throw new ConflictException(
            "This job is no longer eligible for a one-time posting purchase.",
          );
        const limits = await employerPlanLimits(
          organization,
          this.razorpayConfiguration,
        );
        const planJobsUsed = await manager
          .getRepository(Job)
          .createQueryBuilder("job")
          .where("job.organizationId = :organizationId", {
            organizationId: organization.id,
          })
          .andWhere("job.isActive = true")
          .andWhere("job.paidPostingOrderId IS NULL")
          .andWhere(
            "(job.applicationDeadline IS NULL OR job.applicationDeadline >= :today)",
            { today: currentJobDeadlineDate() },
          )
          .getCount();
        if (planJobsUsed < limits.activeJobs)
          throw new ConflictException(
            "An included plan job slot became available. Publish this approved job without another purchase.",
          );
      } else {
        if (
          !lockedJob.isActive ||
          lockedJob.moderationStatus !== "approved" ||
          (lockedJob.applicationDeadline &&
            lockedJob.applicationDeadline < currentJobDeadlineDate())
        )
          throw new ConflictException(
            "This job is no longer eligible for a featured placement.",
          );
        const deadlineEnd = jobDeadlineEndExclusive(
          lockedJob.applicationDeadline,
        );
        if (
          fulfillment.endsAt &&
          deadlineEnd &&
          fulfillment.endsAt > deadlineEnd
        )
          throw new ConflictException(
            "The promotion window no longer fits the job's application deadline.",
          );
      }
      const orders = manager.getRepository(EmployerCommercialOrder);
      const existing = await orders
        .createQueryBuilder("order")
        .where("order.organizationId = :organizationId", {
          organizationId: organization.id,
        })
        .andWhere("order.productKey = :productKey", { productKey })
        .andWhere("order.jobId = :jobId", { jobId: fulfillment.jobId })
        .andWhere("order.placementType IS NOT DISTINCT FROM :placementType", {
          placementType: fulfillment.placementType ?? null,
        })
        .andWhere("order.startsAt IS NOT DISTINCT FROM :startsAt", {
          startsAt: fulfillment.startsAt ?? null,
        })
        .andWhere("order.endsAt IS NOT DISTINCT FROM :endsAt", {
          endsAt: fulfillment.endsAt ?? null,
        })
        .andWhere("order.paymentStatus = :paymentStatus", {
          paymentStatus: "pending",
        })
        .andWhere("order.status = :status", { status: "open" })
        .orderBy("order.createdAt", "DESC")
        .getOne();
      const now = new Date();
      if (existing && existing.expiresAt > now)
        return this.checkoutPayload(credentials.keyId, existing);
      if (existing) {
        existing.status = "expired";
        await orders.save(existing);
      }
      if (
        fulfillment.placementType &&
        fulfillment.startsAt &&
        fulfillment.endsAt
      ) {
        const overlapping = await manager.query(
          `SELECT id
           FROM (
             SELECT placement.id
             FROM featured_job_placements placement
             WHERE placement.job_id = $1
               AND placement.placement_type = $2
               AND placement.status IN ('scheduled', 'active')
               AND placement.starts_at < $4
               AND placement.ends_at > $3
             UNION ALL
             SELECT pending.id
             FROM employer_commercial_orders pending
             WHERE pending.job_id = $1
               AND pending.placement_type = $2
               AND pending.payment_status = 'pending'
               AND pending.status = 'open'
               AND pending.expires_at > $5
               AND pending.starts_at < $4
               AND pending.ends_at > $3
           ) placement_conflicts
           LIMIT 1`,
          [
            fulfillment.jobId,
            fulfillment.placementType,
            fulfillment.startsAt,
            fulfillment.endsAt,
            now,
          ],
        );
        if (overlapping.length)
          throw new ConflictException(
            "This placement window overlaps an existing or pending promotion. Choose another window.",
          );
      }
      const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
      const receipt = `ec_${organization.id}_${randomBytes(8).toString("hex")}`;
      const providerOrder = (await this.providerRequest("/orders", {
        method: "POST",
        body: JSON.stringify({
          amount: amountPaise,
          currency: "INR",
          receipt,
          expire_by: Math.floor(expiresAt.getTime() / 1000),
          notes: {
            organizationId: String(organization.id),
            productKey,
            jobId: String(fulfillment.jobId),
          },
        }),
      })) as RazorpayOrderResponse;
      if (
        typeof providerOrder.id !== "string" ||
        providerOrder.amount !== amountPaise ||
        providerOrder.currency !== "INR"
      )
        throw new ServiceUnavailableException(
          "Razorpay returned an invalid commercial order.",
        );
      const order = await orders.save(
        orders.create({
          razorpayOrderId: providerOrder.id,
          razorpayPaymentId: null,
          invoiceId: null,
          organizationId: organization.id,
          requesterUserId: user.id,
          productKey,
          productName: product.name,
          amountPaise,
          currency: "INR",
          paymentStatus: "pending",
          status: "open",
          fulfillmentNote: null,
          jobId: fulfillment.jobId,
          placementType: fulfillment.placementType ?? null,
          startsAt: fulfillment.startsAt ?? null,
          endsAt: fulfillment.endsAt ?? null,
          expiresAt,
          paidAt: null,
        }),
      );
      await this.audit.record(
        {
          actorUserId: user.id,
          action: "employer.commercial_checkout_started",
          targetType: "employer_commercial_order",
          targetId: order.id,
          details: {
            productKey,
            amountPaise,
            organizationId: organization.id,
            jobId: fulfillment.jobId,
          },
        },
        manager,
      );
      return this.checkoutPayload(credentials.keyId, order);
    });
  }

  private async captureOrder(
    observedOrder: EmployerCommercialOrder,
    paymentId: string,
    invoiceId: string | null,
  ) {
    const claim = await this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(EmployerCommercialOrder);
      const lockedOrder = await orders.findOne({
        where: { id: observedOrder.id },
        lock: { mode: "pessimistic_write" },
      });
      if (!lockedOrder)
        throw new NotFoundException("Payment order was not found.");
      const alreadyPaid = lockedOrder.paymentStatus === "paid";
      if (lockedOrder.paymentStatus === "paid") {
        if (lockedOrder.razorpayPaymentId !== paymentId)
          throw new ConflictException(
            "This commercial order was already captured by another payment.",
          );
        if (!lockedOrder.invoiceId && invoiceId) lockedOrder.invoiceId = invoiceId;
      }
      if (["completed", "action_required"].includes(lockedOrder.status))
        return { order: lockedOrder, claimed: false };
      const claimIsFresh =
        lockedOrder.status === "fulfilling" &&
        lockedOrder.updatedAt.getTime() > Date.now() - 2 * 60 * 1000;
      if (claimIsFresh) return { order: lockedOrder, claimed: false };
      lockedOrder.paymentStatus = "paid";
      lockedOrder.razorpayPaymentId = paymentId;
      lockedOrder.invoiceId ??= invoiceId;
      lockedOrder.paidAt ??= new Date();
      lockedOrder.status = "fulfilling";
      const saved = await orders.save(lockedOrder);
      if (!alreadyPaid)
        await this.audit.record(
          {
            actorUserId: lockedOrder.requesterUserId,
            action: "employer.commercial_payment_captured",
            targetType: "employer_commercial_order",
            targetId: lockedOrder.id,
            details: {
              productKey: lockedOrder.productKey,
              amountPaise: lockedOrder.amountPaise,
            },
          },
          manager,
        );
      return { order: saved, claimed: true };
    });

    const order = claim.order;
    if (!claim.claimed) return this.publicOrder(order);
    const failure = await this.fulfill(order);
    order.status = failure ? "action_required" : "completed";
    order.fulfillmentNote = failure;
    const saved = await this.orders.save(order);
    await this.audit.record({
      actorUserId: order.requesterUserId,
      action: failure
        ? "employer.commercial_fulfillment_action_required"
        : "employer.commercial_order_fulfilled",
      targetType: "employer_commercial_order",
      targetId: order.id,
      details: {
        productKey: order.productKey,
        jobId: order.jobId,
        note: failure,
      },
    });
    return this.publicOrder(saved);
  }

  private async fulfill(order: EmployerCommercialOrder): Promise<string | null> {
    if (order.productKey === "job-posting") {
      if (!order.jobId)
        return "The purchased job reference is unavailable; administrator review is required.";
      const activated = await this.jobsService.activatePaidJob(
        order.jobId,
        order.organizationId,
        order.id,
      );
      return activated
        ? null
        : "Payment was received, but the job is no longer eligible for publication. Contact support for review.";
    }

    if (
      !order.jobId ||
      !order.placementType ||
      !order.startsAt ||
      !order.endsAt ||
      !order.razorpayPaymentId
    )
      return "The promotion details are incomplete; administrator review is required.";
    const job = await this.jobs.findOneBy({
      id: order.jobId,
      organizationId: order.organizationId,
    });
    const actor = order.requesterUserId
      ? await this.users.findOneBy({ id: order.requesterUserId })
      : null;
    if (!job || !actor)
      return "The job or purchasing account is unavailable; administrator review is required.";
    const existingPlacement = await this.featuredPlacements.findOneBy({
      commercialOrderId: order.id,
    });
    if (existingPlacement) return null;
    try {
      await this.jobsService.createFeaturedPlacement(
        {
          jobId: job.id,
          placementType: order.placementType,
          fundingType: "paid_reference",
          startsAt: order.startsAt.toISOString(),
          endsAt: order.endsAt.toISOString(),
          paymentReference: order.razorpayPaymentId,
        },
        {
          id: actor.id,
          email: actor.email,
          displayName: actor.displayName,
          role: actor.role,
          employerApprovalStatus: actor.employerApprovalStatus,
          mustChangePassword: actor.mustChangePassword,
          username: actor.username ?? "",
          phoneVerified: actor.phoneVerified,
        },
        order.id,
      );
      return null;
    } catch (error) {
      const createdPlacement = await this.featuredPlacements.findOneBy({
        commercialOrderId: order.id,
      });
      if (createdPlacement) return null;
      if (
        error instanceof ConflictException ||
        error instanceof BadRequestException ||
        error instanceof NotFoundException
      )
        return `Payment was received, but the placement could not be activated: ${error.message}`;
      throw error;
    }
  }

  private async context(
    userId: number,
    organizationId?: number,
  ): Promise<CommercialContext> {
    const memberships = await this.members.find({
      where: {
        userId,
        status: "active",
        ...(organizationId === undefined ? {} : { organizationId }),
      },
      order: { organizationId: "ASC" },
    });
    if (!memberships.length)
      throw new ForbiddenException(
        "An active company membership is required.",
      );
    if (organizationId === undefined && memberships.length > 1)
      throw new BadRequestException(
        "Select a company workspace before using commercial services.",
      );
    const membership = memberships[0];
    const organization = await this.organizations.findOneBy({
      id: membership.organizationId,
    });
    if (!organization)
      throw new NotFoundException("Company workspace was not found.");
    return { organization, membership };
  }

  private requireBillingRole(membership: EmployerOrganizationMember) {
    if (
      ![
        OrganizationMemberRole.OWNER,
        OrganizationMemberRole.ADMIN,
        OrganizationMemberRole.BILLING,
      ].includes(membership.role)
    )
      throw new ForbiddenException(
        "Only the company owner, admin or billing role can purchase commercial services.",
      );
  }

  private checkoutPayload(keyId: string, order: EmployerCommercialOrder) {
    return {
      keyId,
      orderId: order.razorpayOrderId,
      amount: order.amountPaise,
      currency: order.currency,
      name: "esllp",
      description: order.productName,
      expiresAt: order.expiresAt,
    };
  }

  private publicOrder(
    order: EmployerCommercialOrder,
    refundState: "none" | "partially_refunded" | "fully_refunded" = "none",
    refundedPaise = 0,
  ) {
    return {
      id: order.id,
      productKey: order.productKey,
      productName: order.productName,
      amountInr: order.amountPaise / 100,
      currency: order.currency,
      paymentStatus: order.paymentStatus,
      refundState,
      refundedInr: refundedPaise / 100,
      status: order.status,
      fulfillmentNote: order.fulfillmentNote,
      jobId: order.jobId,
      placementType: order.placementType,
      startsAt: order.startsAt,
      endsAt: order.endsAt,
      invoiceAvailable: Boolean(order.invoiceId),
      paidAt: order.paidAt,
      createdAt: order.createdAt,
    };
  }

  private publicRequest(request: EmployerCommercialRequest) {
    return {
      id: request.id,
      requestType: request.requestType,
      title: request.title,
      details: request.details,
      status: request.status,
      quotedAmountInr:
        request.quotedAmountPaise === null
          ? null
          : request.quotedAmountPaise / 100,
      quoteExpiresAt: request.quoteExpiresAt,
      customerNote: request.customerNote,
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
    };
  }

  private async providerRequest(
    path: string,
    options: { method: "GET" | "POST"; body?: string },
  ): Promise<Record<string, unknown>> {
    const credentials = await this.razorpayConfiguration.credentials();
    if (!credentials.enabled || !credentials.keyId || !credentials.apiSecret)
      throw new ServiceUnavailableException(
        "Razorpay is disabled or not configured.",
      );
    const authorization = Buffer.from(
      `${credentials.keyId}:${credentials.apiSecret}`,
    ).toString("base64");
    let response: Response;
    try {
      response = await fetch(`https://api.razorpay.com/v1${path}`, {
        method: options.method,
        headers: {
          Authorization: `Basic ${authorization}`,
          ...(options.body ? { "Content-Type": "application/json" } : {}),
        },
        ...(options.body ? { body: options.body } : {}),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new ServiceUnavailableException(
        "Razorpay could not be reached. Please retry the commercial payment action.",
        { cause: error },
      );
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      throw new ServiceUnavailableException(
        "Razorpay returned an unreadable commercial payment response.",
        { cause: error },
      );
    }
    if (!response.ok || !payload)
      throw new ServiceUnavailableException(
        "Razorpay could not complete the commercial payment request. Please retry or contact support.",
      );
    if (
      typeof payload !== "object" ||
      payload === null ||
      Array.isArray(payload)
    )
      throw new ServiceUnavailableException(
        "Razorpay returned an invalid commercial payment response.",
      );
    return payload as Record<string, unknown>;
  }

  private invoiceId(value: unknown): string | null {
    return typeof value === "string" && value.length <= 100 ? value : null;
  }
}

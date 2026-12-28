import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { backgroundWorkersEnabled } from "../infrastructure/process-role";

@Injectable()
export class CandidatePremiumOrderExpiryProcessor
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(
    CandidatePremiumOrderExpiryProcessor.name,
  );
  private worker: NodeJS.Timeout | null = null;
  private processing = false;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  onModuleInit(): void {
    if (!backgroundWorkersEnabled()) return;
    this.worker = setInterval(() => this.runCycle(), 5 * 60_000);
    this.worker.unref();
    this.runCycle();
  }

  onModuleDestroy(): void {
    if (this.worker) clearInterval(this.worker);
  }

  private runCycle(): void {
    if (this.processing) return;
    this.processing = true;
    void this.expireStaleOrders()
      .catch((error: unknown) => {
        this.logger.error(
          `Candidate premium order expiry failed: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
        );
      })
      .finally(() => {
        this.processing = false;
      });
  }

  private async expireStaleOrders(): Promise<void> {
    const expiredIds = await this.dataSource.transaction(async (manager) => {
      const expired = (await manager.query(
        `
        UPDATE candidate_premium_orders
        SET payment_status = 'expired', updated_at = now()
        WHERE payment_status = 'pending'
          AND updated_at <= now() - interval '40 minutes'
        RETURNING id
      `,
      )) as Array<{ id: number }>;
      if (expired.length) {
        await manager.query(
          `
          UPDATE payment_coupon_redemptions
          SET status = 'released', updated_at = now()
          WHERE order_id = ANY($1::integer[]) AND status = 'reserved'
        `,
          [expired.map(({ id }) => id)],
        );
      }
      return expired.map(({ id }) => id);
    });

    if (expiredIds.length)
      this.logger.log(
        `Expired ${expiredIds.length} stale candidate premium checkout(s).`,
      );
  }
}

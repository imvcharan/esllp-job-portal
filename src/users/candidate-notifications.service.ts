import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { IsNull, Repository } from "typeorm";
import { AuthenticatedUser } from "../auth/auth.types";
import { UserNotification } from "../employers/user-notification.entity";

@Injectable()
export class CandidateNotificationsService {
  constructor(
    @InjectRepository(UserNotification)
    private readonly notificationsRepository: Repository<UserNotification>,
  ) {}

  async list(
    user: AuthenticatedUser,
    requestedPage = 1,
    requestedLimit = 25,
  ) {
    const limit = Math.min(25, Math.max(1, requestedLimit));
    const page = Math.min(
      Math.floor(10_000 / limit) + 1,
      Math.max(1, requestedPage),
    );
    const [result, total, unreadCount] = await Promise.all([
      this.notificationsRepository.findAndCount({
        where: { userId: user.id },
        order: { createdAt: "DESC", id: "DESC" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.notificationsRepository.countBy({ userId: user.id }),
      this.notificationsRepository.countBy({
        userId: user.id,
        readAt: IsNull(),
      }),
    ]);
    const maxPage = Math.min(
      Math.max(1, Math.ceil(total / limit)),
      Math.floor(10_000 / limit) + 1,
    );
    return { items: result[0], total, unreadCount, page, limit, maxPage };
  }

  async markRead(user: AuthenticatedUser, notificationId: number) {
    const notification = await this.notificationsRepository.findOneBy({
      id: notificationId,
      userId: user.id,
    });
    if (!notification) {
      throw new NotFoundException("Notification was not found.");
    }
    notification.readAt ??= new Date();
    await this.notificationsRepository.save(notification);
    return { success: true };
  }

  async markAllRead(user: AuthenticatedUser) {
    await this.notificationsRepository.update(
      { userId: user.id, readAt: IsNull() },
      { readAt: new Date() },
    );
    return { success: true };
  }
}

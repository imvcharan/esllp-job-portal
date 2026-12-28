import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { AuthenticatedUser } from "../auth/auth.types";
import { EmployerInterview } from "../employers/employer-interview.entity";
import { EmployerInterviewParticipant } from "../employers/employer-interview-participant.entity";
import { UserNotification } from "../employers/user-notification.entity";
import { CandidateInterviewResponseDto } from "./dto/candidate-interview-response.dto";

@Injectable()
export class CandidateInterviewsService {
  constructor(
    @InjectRepository(EmployerInterview)
    private readonly interviews: Repository<EmployerInterview>,
    @InjectRepository(UserNotification)
    private readonly notifications: Repository<UserNotification>,
  ) {}

  async listForCandidate(
    user: AuthenticatedUser,
    requestedPage = 1,
    requestedLimit = 20,
  ) {
    const limit = Math.min(50, Math.max(1, requestedLimit));
    const page = Math.min(
      Math.floor(10_000 / limit) + 1,
      Math.max(1, requestedPage),
    );
    const [items, total] = await this.interviews
      .createQueryBuilder("interview")
      .innerJoinAndSelect("interview.application", "application")
      .innerJoinAndSelect("application.job", "job")
      .where("application.userId = :userId", { userId: user.id })
      .orderBy(
        "CASE WHEN interview.status = 'scheduled' AND interview.startsAt >= CURRENT_TIMESTAMP THEN 0 ELSE 1 END",
        "ASC",
      )
      .addOrderBy(
        "CASE WHEN interview.status = 'scheduled' AND interview.startsAt >= CURRENT_TIMESTAMP THEN interview.startsAt END",
        "ASC",
      )
      .addOrderBy("interview.startsAt", "DESC")
      .addOrderBy("interview.id", "DESC")
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    const maxPage = Math.min(
      Math.max(1, Math.ceil(total / limit)),
      Math.floor(10_000 / limit) + 1,
    );
    return {
      items: items.map((interview) => ({
        id: interview.id,
        startsAt: interview.startsAt,
        durationMinutes: interview.durationMinutes,
        roundName: interview.roundName,
        roundNumber: interview.roundNumber,
        location: interview.location,
        meetingUrl: interview.meetingUrl,
        status: interview.status,
        candidateResponse: interview.candidateResponse,
        candidateResponseNote: interview.candidateResponseNote,
        createdAt: interview.createdAt,
        job: {
          id: interview.application.job.id,
          title: interview.application.job.title,
          company: interview.application.job.company,
        },
      })),
      total,
      page,
      limit,
      maxPage,
      hasMore: page < maxPage && page * limit < total,
    };
  }

  async respond(
    user: AuthenticatedUser,
    interviewId: number,
    dto: CandidateInterviewResponseDto,
  ) {
    return this.interviews.manager.transaction(async (manager) => {
      const interview = await manager
        .getRepository(EmployerInterview)
        .createQueryBuilder("interview")
        .innerJoinAndSelect("interview.application", "application")
        .innerJoinAndSelect("application.job", "job")
        .where("interview.id = :interviewId", { interviewId })
        .andWhere("application.userId = :userId", { userId: user.id })
        .setLock("pessimistic_write", undefined, ["interview"])
        .getOne();
      if (!interview) throw new NotFoundException("Interview was not found.");
      if (interview.status !== "scheduled")
        throw new ConflictException("This interview is no longer scheduled.");
      if (interview.startsAt <= new Date())
        throw new BadRequestException(
          "This interview time has already passed.",
        );
      if (interview.candidateResponse !== "pending") {
        if (interview.candidateResponse === dto.response)
          return { success: true, response: interview.candidateResponse };
        throw new ConflictException(
          "You have already responded to this interview invitation.",
        );
      }

      interview.candidateResponse = dto.response;
      interview.candidateResponseNote = dto.note?.trim() || null;
      interview.candidateResponseAt = new Date();
      await manager.getRepository(EmployerInterview).save(interview);
      const participantRows = await manager
        .getRepository(EmployerInterviewParticipant)
        .find({ where: { interviewId } });
      const recipients = [
        ...new Set([
          interview.scheduledByUserId,
          ...participantRows.map((participant) => participant.userId),
        ]),
      ].filter((userId) => userId !== user.id);
      const notifications = manager.getRepository(UserNotification);
      if (recipients.length) await notifications.save(
        recipients.map((userId) => notifications.create({
          userId,
          type: "interview_candidate_response",
          title: "Candidate responded to interview",
          message: `${user.displayName || user.email} ${dto.response.replace(/_/g, " ")} the interview for ${interview.application.job.title}.${interview.candidateResponseNote ? ` Note: ${interview.candidateResponseNote}` : ""}`,
          link: "/#dashboard/interviews",
          readAt: null,
        })),
      );
      return { success: true, response: interview.candidateResponse };
    });
  }
}

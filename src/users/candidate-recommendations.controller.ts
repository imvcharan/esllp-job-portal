import {
  Body,
  Controller,
  Get,
  Header,
  Post,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "./user.entity";
import { CandidateRecommendationsService } from "./candidate-recommendations.service";
import { CandidateRecommendationFeedbackDto } from "./dto/candidate-recommendation-feedback.dto";

@Controller("candidate/recommendations")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CANDIDATE)
export class CandidateRecommendationsController {
  constructor(
    private readonly recommendations: CandidateRecommendationsService,
  ) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.recommendations.getForCandidate(user);
  }

  @Post("feedback")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  feedback(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CandidateRecommendationFeedbackDto,
  ) {
    return this.recommendations.recordFeedback(
      user,
      dto.jobId,
      dto.helpful,
    );
  }
}

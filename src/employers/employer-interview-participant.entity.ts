import {
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";
import { User } from "../users/user.entity";
import { EmployerInterview } from "./employer-interview.entity";

@Entity({ name: "employer_interview_participants" })
export class EmployerInterviewParticipant {
  @PrimaryColumn({ name: "interview_id", type: "integer" })
  interviewId!: number;

  @ManyToOne(() => EmployerInterview, { onDelete: "CASCADE" })
  @JoinColumn({ name: "interview_id" })
  interview!: EmployerInterview;

  @PrimaryColumn({ name: "user_id", type: "integer" })
  userId!: number;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user!: User;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}

import { BadRequestException } from "@nestjs/common";

export interface ApplicationQuestion {
  id: string;
  question: string;
  required: boolean;
  type?: "text" | "yes_no" | "single_choice";
  options?: string[];
  eligibilityCheck?: boolean;
  ineligibleAnswer?: string;
}

export interface ApplicationAnswer {
  id: string;
  question: string;
  answer: string;
  eligibilityReview?: boolean;
}

export function collectApplicationAnswers(
  questions: ApplicationQuestion[] | null | undefined,
  answers: Record<string, string> | undefined,
): ApplicationAnswer[] {
  const configuredQuestions = questions ?? [];
  const questionIds = new Set<string>();
  for (const question of configuredQuestions) {
    const type = question.type ?? "text";
    const options = type === "yes_no" ? ["yes", "no"] : question.options ?? [];
    if (
      !question.id ||
      !question.question ||
      typeof question.required !== "boolean" ||
      questionIds.has(question.id) ||
      !["text", "yes_no", "single_choice"].includes(type) ||
      (type === "single_choice" &&
        (options.length < 2 ||
          options.length > 10 ||
          options.some((option) => !option.trim()) ||
          new Set(options.map((option) => option.trim().toLowerCase())).size !==
            options.length)) ||
      (question.eligibilityCheck === true &&
        (!["yes_no", "single_choice"].includes(type) ||
          !question.ineligibleAnswer ||
          !options.includes(question.ineligibleAnswer)))
    )
      throw new Error("Stored job application questions are invalid.");
    questionIds.add(question.id);
  }

  for (const [id, answer] of Object.entries(answers ?? {})) {
    if (!questionIds.has(id))
      throw new BadRequestException(
        "An answer was supplied for an unknown question.",
      );
    if (typeof answer !== "string" || answer.length > 2000)
      throw new BadRequestException(
        "Application answers must be text no longer than 2,000 characters.",
      );
  }

  const collected = configuredQuestions.flatMap((question) => {
    const type = question.type ?? "text";
    const answer = answers?.[question.id]?.trim() ?? "";
    if (question.required && !answer)
      throw new BadRequestException(
        `Answer the required question: ${question.question}`,
      );
    if (
      answer &&
      type !== "text" &&
      !(type === "yes_no" ? ["yes", "no"] : question.options ?? []).includes(
        answer,
      )
    ) {
      throw new BadRequestException(
        `Choose one of the listed answers for: ${question.question}`,
      );
    }
    return answer
      ? [
          {
            ...question,
            type,
            answer,
            ...(question.eligibilityCheck &&
            answer === question.ineligibleAnswer
              ? { eligibilityReview: true }
              : {}),
          },
        ]
      : [];
  });
  return collected;
}

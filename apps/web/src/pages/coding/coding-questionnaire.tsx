import { HelpCircle } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "../../components/ui/badge.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "../../components/ui/questionnaire.tsx";
import type { CodingQuestion } from "../../lib/coding/question.ts";

export function CodingQuestionnaire({
  questions,
  onSubmit,
  disabled,
}: {
  questions: readonly CodingQuestion[];
  onSubmit: (answers: Record<string, string[]>) => boolean | Promise<boolean>;
  disabled?: boolean;
}) {
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);

  if (submitted) {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        答案已提交
      </p>
    );
  }

  return (
    <Card size="sm" aria-label="交互提问">
      <CardContent>
        <Questionnaire
          shortcuts="numbers"
          onSubmit={async (event) => {
            event.preventDefault();
            if (lock.current || disabled) return;
            const data = new FormData(event.currentTarget);
            const answers = Object.fromEntries(
              questions.map(({ id }) => [
                id,
                data
                  .getAll(id)
                  .filter(
                    (value): value is string => typeof value === "string" && Boolean(value.trim()),
                  )
                  .map((value) => value.trim()),
              ]),
            );
            lock.current = true;
            setSubmitting(true);
            try {
              if (await onSubmit(answers)) setSubmitted(true);
            } finally {
              lock.current = false;
              setSubmitting(false);
            }
          }}
        >
          {questions.length > 1 && (
            <QuestionnaireProgress
              render={(props, state) => (
                <div {...props}>{`第 ${state.current} / ${state.total} 题`}</div>
              )}
            />
          )}
          {questions.map((question) => {
            const description = question.header
              ? question.multiple
                ? `${question.question}（可多选）`
                : question.question
              : question.multiple
                ? "可多选"
                : undefined;
            return (
              <QuestionnaireItem
                key={question.id}
                name={question.id}
                multiple={question.multiple}
                required
              >
                <QuestionnaireTitle>{question.header || question.question}</QuestionnaireTitle>
                {description && <QuestionnaireDescription>{description}</QuestionnaireDescription>}
                {question.options.length > 0 && (
                  <QuestionnaireChoices>
                    {question.options.map((option) => (
                      <QuestionnaireChoice
                        key={option.label}
                        value={option.label}
                        disabled={disabled || submitting}
                      >
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <span>{option.label}</span>
                          {option.recommended && (
                            <Badge variant="secondary" className="h-4 px-1.5 text-[11px]">
                              推荐
                            </Badge>
                          )}
                        </span>
                        {option.description && (
                          <QuestionnaireChoiceDescription>
                            {option.description}
                          </QuestionnaireChoiceDescription>
                        )}
                      </QuestionnaireChoice>
                    ))}
                  </QuestionnaireChoices>
                )}
                {(question.isOther || !question.options.length) && (
                  <QuestionnaireInput
                    type={question.isSecret ? "password" : "text"}
                    disabled={disabled || submitting}
                    placeholder={question.options.length ? "其他答案（可选）" : "输入你的答案"}
                    aria-label={question.options.length ? "其他答案" : "答案"}
                  />
                )}
                <QuestionnaireError>请选择或输入答案后再继续。</QuestionnaireError>
              </QuestionnaireItem>
            );
          })}
          <QuestionnaireActions>
            <QuestionnairePrevious disabled={disabled || submitting}>上一题</QuestionnairePrevious>
            <QuestionnaireNext disabled={disabled || submitting}>下一题</QuestionnaireNext>
            <QuestionnaireSubmit disabled={disabled || submitting}>提交答案</QuestionnaireSubmit>
          </QuestionnaireActions>
        </Questionnaire>
      </CardContent>
    </Card>
  );
}

/** 历史轮次中已提问的只读摘要，避免旧消息仍展示可提交表单。 */
export function CodingQuestionSummary({ questions }: { questions: readonly CodingQuestion[] }) {
  return (
    <div
      data-selectable
      className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-sm"
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <HelpCircle className="size-3.5 shrink-0" aria-hidden="true" />
        <span>已向你提问（{questions.length} 题）</span>
      </div>
      <ol className="flex flex-col gap-1 text-muted-foreground">
        {questions.map((question, index) => (
          <li key={question.id} className="leading-snug">
            {questions.length > 1 ? `${index + 1}. ` : ""}
            {question.header ? `${question.header}：${question.question}` : question.question}
          </li>
        ))}
      </ol>
    </div>
  );
}

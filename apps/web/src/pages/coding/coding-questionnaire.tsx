import type { QuestionnaireItemStatus } from "@shadcn/react/questionnaire";
import { ChevronLeft, ChevronRight, HelpCircle } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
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
  const [activeItemId, setActiveItemId] = useState(() => questions[0]?.id ?? "");
  const [statuses, setStatuses] = useState<Record<string, QuestionnaireItemStatus>>({});
  const lock = useRef(false);

  if (submitted) return null;

  const foundIndex = questions.findIndex((question) => question.id === activeItemId);
  const activeIndex = Math.max(foundIndex, 0);
  const currentItemId = questions[activeIndex]?.id ?? "";
  const canGoPrevious = activeIndex > 0;
  const canGoNext = activeIndex < questions.length - 1;
  const answeredCount = questions.filter((question) => statuses[question.id] === "answered").length;

  function goToIndex(index: number) {
    const target = questions[index];
    if (target) setActiveItemId(target.id);
  }

  return (
    <Card size="sm" aria-label="交互提问">
      <CardContent>
        <Questionnaire
          item={currentItemId}
          onItemChange={setActiveItemId}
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
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <QuestionnaireProgress
                  className="min-w-0"
                  render={(props, state) => (
                    <div {...props}>
                      {`第 ${state.total ? state.current : activeIndex + 1} / ${state.total || questions.length} 题`}
                    </div>
                  )}
                />
                {answeredCount > 0 && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    · 已选 {answeredCount} 题
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label="上一题预览"
                  title="上一题"
                  disabled={!canGoPrevious || submitting}
                  onClick={() => goToIndex(activeIndex - 1)}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label="下一题预览"
                  title="下一题"
                  disabled={!canGoNext || submitting}
                  onClick={() => goToIndex(activeIndex + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            </div>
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
                onStatusChange={(status) =>
                  setStatuses((current) =>
                    current[question.id] === status
                      ? current
                      : { ...current, [question.id]: status },
                  )
                }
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
            <QuestionnairePrevious disabled={submitting}>上一题</QuestionnairePrevious>
            <QuestionnaireNext
              disabled={submitting}
              onClick={(event) => {
                event.preventDefault();
                goToIndex(activeIndex + 1);
              }}
            >
              下一题
            </QuestionnaireNext>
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

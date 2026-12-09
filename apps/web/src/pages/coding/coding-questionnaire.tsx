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
import { useT } from "../../lib/i18n/index.ts";

export function CodingQuestionnaire({
  questions,
  onSubmit,
  disabled,
}: {
  questions: readonly CodingQuestion[];
  onSubmit: (answers: Record<string, string[]>) => boolean | Promise<boolean>;
  disabled?: boolean;
}) {
  const { t } = useT();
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
    <Card size="sm" aria-label={t("coding.question.cardAria")}>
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
                      {t("coding.question.progress", {
                        current: state.total ? state.current : activeIndex + 1,
                        total: state.total || questions.length,
                      })}
                    </div>
                  )}
                />
                {answeredCount > 0 && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {t("coding.question.answeredCount", { count: answeredCount })}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label={t("coding.question.prevPreview")}
                  title={t("coding.question.prev")}
                  disabled={!canGoPrevious || submitting}
                  onClick={() => goToIndex(activeIndex - 1)}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label={t("coding.question.nextPreview")}
                  title={t("coding.question.next")}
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
                ? t("coding.question.multiWithText", { question: question.question })
                : question.question
              : question.multiple
                ? t("coding.question.multiOnly")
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
                            <Badge variant="success" className="h-4 px-1.5 text-[11px]">
                              {t("coding.question.recommended")}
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
                    placeholder={
                      question.options.length
                        ? t("coding.question.otherPlaceholder")
                        : t("coding.question.answerPlaceholder")
                    }
                    aria-label={
                      question.options.length
                        ? t("coding.question.otherAria")
                        : t("coding.question.answerAria")
                    }
                  />
                )}
                <QuestionnaireError>{t("coding.question.errorRequired")}</QuestionnaireError>
              </QuestionnaireItem>
            );
          })}
          <QuestionnaireActions>
            <QuestionnairePrevious disabled={submitting}>
              {t("coding.question.prev")}
            </QuestionnairePrevious>
            <QuestionnaireNext
              disabled={submitting}
              onClick={(event) => {
                event.preventDefault();
                goToIndex(activeIndex + 1);
              }}
            >
              {t("coding.question.next")}
            </QuestionnaireNext>
            <QuestionnaireSubmit disabled={disabled || submitting}>
              {t("coding.question.submit")}
            </QuestionnaireSubmit>
          </QuestionnaireActions>
        </Questionnaire>
      </CardContent>
    </Card>
  );
}

/** 历史轮次或已提交问卷的只读摘要卡片：展示「[?] N question(s)」头部 + 加粗问题 + 灰字已选答案。 */
export function CodingQuestionSummary({
  questions,
  answers,
}: {
  questions: readonly CodingQuestion[];
  answers?: Readonly<Record<string, readonly string[]>>;
}) {
  const { t } = useT();
  const headerLabel =
    questions.length === 1
      ? t("coding.question.summaryCountOne")
      : t("coding.question.summaryCount", { count: questions.length });
  return (
    <div
      data-slot="coding-question-summary"
      data-selectable
      className="overflow-hidden rounded-xl border border-border bg-background text-sm"
    >
      <div className="flex items-center gap-1.5 border-b border-border/60 px-3.5 py-2 text-xs font-medium text-muted-foreground">
        <HelpCircle className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{headerLabel}</span>
      </div>
      <div className="flex flex-col divide-y divide-border/60">
        {questions.map((question, index) => {
          const selected = (answers?.[question.id] ?? []).map((v) => v.trim()).filter(Boolean);
          const promptText = question.header
            ? t("coding.notify.pair", { title: question.header, detail: question.question })
            : question.question;
          return (
            <div key={question.id} className="px-3.5 py-3">
              <p className="m-0 font-semibold leading-snug text-foreground">
                {questions.length > 1 ? `${index + 1}. ` : ""}
                {promptText}
              </p>
              {selected.length > 0 && (
                <p className="mt-1.5 mb-0 whitespace-pre-wrap text-[13.5px] leading-relaxed text-muted-foreground">
                  {selected.join("、")}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

import type { v2 } from "@sololab/codex-protocol";
import { useRef, useState } from "react";
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "../../components/ui/questionnaire.tsx";

export function CodingQuestionnaire({
  questions,
  onSubmit,
  disabled,
}: {
  questions: v2.ToolRequestUserInputQuestion[];
  onSubmit: (response: v2.ToolRequestUserInputResponse) => boolean | Promise<boolean>;
  disabled?: boolean;
}) {
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  if (submitted) return <p role="status">答案已提交</p>;

  return (
    <Questionnaire
      onSubmit={async (event) => {
        event.preventDefault();
        if (lock.current || disabled) return;
        const data = new FormData(event.currentTarget);
        const answers = Object.fromEntries(
          questions.map(({ id }) => [
            id,
            {
              answers: data
                .getAll(id)
                .filter(
                  (value): value is string => typeof value === "string" && Boolean(value.trim()),
                ),
            },
          ]),
        );
        lock.current = true;
        setSubmitting(true);
        try {
          if (await onSubmit({ answers })) setSubmitted(true);
        } finally {
          lock.current = false;
          setSubmitting(false);
        }
      }}
    >
      {questions.map((question) => (
        <QuestionnaireItem key={question.id} name={question.id} required>
          <QuestionnaireTitle>{question.header || question.question}</QuestionnaireTitle>
          {question.header && (
            <QuestionnaireDescription>{question.question}</QuestionnaireDescription>
          )}
          {!!question.options?.length && (
            <QuestionnaireChoices>
              {question.options.map(({ label, description }) => (
                <QuestionnaireChoice key={label} value={label}>
                  {label}
                  {description && (
                    <QuestionnaireChoiceDescription>{description}</QuestionnaireChoiceDescription>
                  )}
                </QuestionnaireChoice>
              ))}
            </QuestionnaireChoices>
          )}
          {(question.isOther || !question.options?.length) && (
            <QuestionnaireInput
              type={question.isSecret ? "password" : "text"}
              aria-label={question.options?.length ? "其他答案" : "答案"}
            />
          )}
        </QuestionnaireItem>
      ))}
      <QuestionnaireActions>
        <QuestionnairePrevious>上一题</QuestionnairePrevious>
        <QuestionnaireNext disabled={disabled || submitting}>下一题</QuestionnaireNext>
        <QuestionnaireSubmit disabled={disabled || submitting}>提交答案</QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  );
}

import { type TextareaHTMLAttributes, useId } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field.tsx";
import { Textarea } from "./ui/textarea.tsx";

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  helper?: string;
  error?: string;
}

/**
 * 多行输入框。默认高 96，内容多了往下长，最多 240 后滚动。标签、说明跟 TextField 一致。
 * 在 shadcn 的 Field + Textarea 上搭。
 */
export function TextArea({ label, helper, error, className, id, ...rest }: TextAreaProps) {
  const autoId = useId();
  const areaId = id ?? autoId;
  const noteId = `${areaId}-note`;
  const note = error ?? helper;
  return (
    <Field data-invalid={error ? true : undefined} className={className}>
      <FieldLabel htmlFor={areaId}>{label}</FieldLabel>
      <Textarea
        id={areaId}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        className="max-h-60 min-h-24 resize-none"
        {...rest}
      />
      {error ? (
        <FieldError id={noteId}>{error}</FieldError>
      ) : (
        helper && <FieldDescription id={noteId}>{helper}</FieldDescription>
      )}
    </Field>
  );
}

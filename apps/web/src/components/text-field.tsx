import { type InputHTMLAttributes, useId } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field.tsx";
import { Input } from "./ui/input.tsx";

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** 输入框下面的说明。有 error 时被 error 替换。 */
  helper?: string;
  /** 出错时的提示，输入框变红框。 */
  error?: string;
}

/**
 * 单行输入框：上面标签，下面说明或错误提示。
 * 在 shadcn 的 Field + Input 上搭，省得每个表单都自己连 label、id、aria-describedby。
 */
export function TextField({ label, helper, error, className, id, ...rest }: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const noteId = `${inputId}-note`;
  const note = error ?? helper;

  return (
    <Field data-invalid={error ? true : undefined} className={className}>
      <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
      <Input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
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

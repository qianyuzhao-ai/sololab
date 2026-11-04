import { type InputHTMLAttributes, useId } from "react";

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** 输入框下面的说明。有 error 时被 error 替换。 */
  helper?: string;
  /** 出错时的提示，输入框变红框。 */
  error?: string;
}

/** 单行输入框：上面标签，下面说明或错误提示。 */
export function TextField({ label, helper, error, className = "", id, ...rest }: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const noteId = `${inputId}-note`;
  const note = error ?? helper;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={inputId} className="text-footnote text-fg">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        className={`rounded-md border bg-surface px-3 py-2 text-body text-fg outline-none transition-colors duration-150 placeholder:text-fg-muted disabled:bg-surface-2 disabled:opacity-60 ${
          error
            ? "border-status-failed ring-1 ring-status-failed"
            : "border-border focus:border-accent focus:ring-1 focus:ring-accent"
        }`}
        {...rest}
      />
      {note && (
        <p
          id={noteId}
          className={`m-0 text-caption ${error ? "text-status-failed" : "text-fg-muted"}`}
        >
          {note}
        </p>
      )}
    </div>
  );
}

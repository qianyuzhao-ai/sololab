import { type TextareaHTMLAttributes, useId } from "react";

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  helper?: string;
  error?: string;
}

/** 多行输入框。默认高 96，内容多了往下长，最多 240 后滚动。标签、说明跟 TextField 一致。 */
export function TextArea({ label, helper, error, className = "", id, ...rest }: TextAreaProps) {
  const autoId = useId();
  const areaId = id ?? autoId;
  const noteId = `${areaId}-note`;
  const note = error ?? helper;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={areaId} className="text-footnote text-fg">
        {label}
      </label>
      <textarea
        id={areaId}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        className={`field-sizing-content min-h-24 max-h-60 resize-none rounded-md border bg-surface px-3 py-2.5 text-body text-fg outline-none placeholder:text-fg-muted ${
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

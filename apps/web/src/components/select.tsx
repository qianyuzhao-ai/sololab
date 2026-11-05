import { type SelectHTMLAttributes, useId } from "react";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: { value: string; label: string }[];
  helper?: string;
  /** 没有选项时显示的占位文字。 */
  emptyText?: string;
}

/**
 * 下拉选择。用浏览器原生的 select：手机上会弹系统自带的选择器，键盘和读屏也都现成。
 * 外观跟 TextField 一致。
 */
export function Select({
  label,
  options,
  helper,
  emptyText = "没有可选的",
  className = "",
  id,
  ...rest
}: SelectProps) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const empty = options.length === 0;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={selectId} className="text-sm text-foreground">
        {label}
      </label>
      <div className="relative">
        <select
          id={selectId}
          disabled={empty || rest.disabled}
          className="w-full appearance-none rounded-md border border-border bg-muted py-2 pr-9 pl-3 text-base text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:bg-accent disabled:text-muted-foreground"
          {...rest}
        >
          {empty ? (
            <option value="">{emptyText}</option>
          ) : (
            options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))
          )}
        </select>
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 8L10 13L15 8" />
        </svg>
      </div>
      {helper && <p className="m-0 text-xs text-muted-foreground">{helper}</p>}
    </div>
  );
}

import { type SelectHTMLAttributes, useId } from "react";
import { Field, FieldDescription, FieldLabel } from "./ui/field.tsx";
import { NativeSelect, NativeSelectOption } from "./ui/native-select.tsx";

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  label: string;
  options: { value: string; label: string }[];
  helper?: string;
  /** 没有选项时显示的占位文字。 */
  emptyText?: string;
}

/**
 * 下拉选择。用 shadcn 的 NativeSelect，底下还是浏览器原生的 select：
 * Mac 上弹的是系统自带的菜单，跟「Mac 原生感」一致；键盘、读屏也都现成。
 * 外观跟 TextField 一致，在 Field 上搭。
 */
export function Select({
  label,
  options,
  helper,
  emptyText = "没有可选的",
  className,
  id,
  ...rest
}: SelectProps) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const empty = options.length === 0;
  return (
    <Field className={className}>
      <FieldLabel htmlFor={selectId}>{label}</FieldLabel>
      <NativeSelect
        id={selectId}
        className="w-full"
        aria-describedby={helper ? `${selectId}-note` : undefined}
        {...rest}
        disabled={empty || rest.disabled}
      >
        {empty ? (
          <NativeSelectOption value="">{emptyText}</NativeSelectOption>
        ) : (
          options.map((o) => (
            <NativeSelectOption key={o.value} value={o.value}>
              {o.label}
            </NativeSelectOption>
          ))
        )}
      </NativeSelect>
      {helper && <FieldDescription id={`${selectId}-note`}>{helper}</FieldDescription>}
    </Field>
  );
}

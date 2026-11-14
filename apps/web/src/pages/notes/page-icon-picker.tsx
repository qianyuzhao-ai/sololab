import { isPageIcon } from "@sololab/desktop/api";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import { PageIcon } from "./page-icon.tsx";

const icons = [
  ["📄", "文档"],
  ["📝", "笔记"],
  ["📚", "书籍"],
  ["📖", "阅读"],
  ["📌", "图钉"],
  ["📁", "文件夹"],
  ["💡", "想法"],
  ["🎯", "目标"],
  ["✅", "完成"],
  ["📅", "日历"],
  ["📊", "统计"],
  ["🔍", "搜索"],
  ["💻", "电脑"],
  ["🛠️", "工具"],
  ["⚙️", "设置"],
  ["🧪", "实验"],
  ["🧠", "思考"],
  ["🤖", "机器人"],
  ["🎨", "设计"],
  ["📷", "摄影"],
  ["🎬", "视频"],
  ["🎵", "音乐"],
  ["🎮", "游戏"],
  ["✏️", "写作"],
  ["🌱", "成长"],
  ["🌍", "世界"],
  ["🏠", "家"],
  ["✈️", "旅行"],
  ["☕", "咖啡"],
  ["🍽️", "美食"],
  ["⭐", "星星"],
  ["❤️", "喜欢"],
  ["🔥", "火焰"],
  ["🌈", "彩虹"],
  ["🐱", "猫"],
  ["😊", "笑脸"],
] as const;

export function PageIconPicker({
  icon,
  onChange,
}: {
  icon?: string | null;
  onChange: (icon: string | null) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  async function choose(next: string | null) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await onChange(next);
      setOpen(false);
      setCustom("");
    } catch (error) {
      toast.error(`图标未保存：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const valid = isPageIcon(custom);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setOpen(next);
          setCustom("");
        }
      }}
    >
      <PopoverTrigger asChild>
        {icon ? (
          <Button
            type="button"
            variant="ghost"
            className="size-18 p-2"
            disabled={busy}
            aria-label="更换页面图标"
            title="更换或移除图标"
          >
            <PageIcon icon={icon} className="size-14 text-5xl" />
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            className="text-muted-foreground"
            aria-label="添加页面图标"
          >
            <PageIcon /> 添加图标
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-3" aria-label="选择页面图标">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-medium">页面图标</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy || !icon}
            onClick={() => void choose(null)}
          >
            移除图标
          </Button>
        </div>
        <fieldset className="grid grid-cols-6 gap-1" aria-label="常用图标">
          {icons.map(([emoji, label]) => (
            <Button
              key={emoji}
              type="button"
              variant="ghost"
              size="icon"
              disabled={busy}
              aria-label={label}
              aria-pressed={icon === emoji}
              title={label}
              onClick={() => void choose(emoji)}
            >
              <PageIcon icon={emoji} className="size-6 text-2xl" />
            </Button>
          ))}
        </fieldset>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) void choose(custom);
          }}
        >
          <Input
            aria-label="输入其他 Emoji"
            placeholder="输入或粘贴其他 Emoji"
            value={custom}
            disabled={busy}
            maxLength={64}
            onChange={(event) => setCustom(event.target.value)}
          />
          <Button type="submit" variant="secondary" disabled={busy || !valid}>
            使用
          </Button>
        </form>
        {custom && !valid && (
          <p className="mt-2 text-xs text-muted-foreground" role="status">
            请输入一个 Emoji。
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

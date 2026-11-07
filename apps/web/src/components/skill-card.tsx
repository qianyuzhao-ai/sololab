import type { SkillView } from "@sololab/protocol";
import { Button } from "./ui/button.tsx";
import { Switch } from "./ui/switch.tsx";

export function SkillCard({
  skill,
  busy,
  onEdit,
  onToggle,
  onRemove,
}: {
  skill: SkillView;
  busy?: boolean;
  onEdit: () => void;
  onToggle: (enabled: boolean) => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex flex-col gap-3 rounded-md border border-border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="m-0 break-words font-semibold text-base">{skill.name}</h3>
          <p className="m-0 whitespace-pre-wrap break-words text-sm">{skill.description}</p>
          <p className="m-0 text-muted-foreground text-xs">
            {skill.enabled ? "已启用" : "已停用"} · {skill.agentCount} 个 agent 已授权
          </p>
        </div>
        <Switch
          aria-label={`启用 ${skill.name}`}
          checked={skill.enabled}
          disabled={busy}
          onCheckedChange={onToggle}
        />
      </div>
      {skill.hasScripts && (
        <p className="m-0 rounded-md bg-muted px-3 py-2 text-muted-foreground text-sm">
          这份 Skill 引用了脚本。脚本暂不支持执行，agent 只会按说明完成可做的步骤。
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onEdit}>
          编辑
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onRemove}>
          删除
        </Button>
      </div>
    </li>
  );
}

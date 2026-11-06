import type { AgentColor } from "@sololab/protocol";
import { Star } from "lucide-react";
import { Avatar, AvatarFallback } from "./ui/avatar.tsx";

const fillClass: Record<AgentColor, string> = {
  purple: "fill-agent-purple",
  blue: "fill-agent-blue",
  red: "fill-agent-red",
  orange: "fill-agent-orange",
  green: "fill-agent-green",
  pink: "fill-agent-pink",
};

/** 头像本身和星标的尺寸：s = 24，m = 32，l = 40，xl = 72。 */
const sizeClass = {
  s: { box: "size-6", badge: "size-2.5" },
  m: { box: "size-8", badge: "size-3" },
  l: { box: "size-10", badge: "size-3.5" },
  xl: { box: "size-18", badge: "size-6" },
} as const;

export interface AgentAvatarProps {
  color: AgentColor;
  /** xl 用在侧栏顶部的主 agent 卡片、引导完成页。 */
  size?: keyof typeof sizeClass;
  /** 主 agent：右下角加一颗橙色星标。 */
  primary?: boolean;
  /** 读屏软件念的名字，一般是 agent 的名字。不传就当装饰。 */
  label?: string;
}

/** agent 头像：一个软软的色块加两只眼睛，跟 Figma 里的 Agent Avatar 一致。 */
export function AgentAvatar({ color, size = "m", primary = false, label }: AgentAvatarProps) {
  const s = sizeClass[size];
  return (
    <Avatar
      className={`inline-block rounded-none after:hidden ${s.box}`}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <AvatarFallback className="rounded-none bg-transparent">
        <svg viewBox="0 0 100 100" className="size-full" aria-hidden="true">
          <path
            className={fillClass[color]}
            d="M50 8 C70 6 92 18 93 42 C94 58 86 66 88 78 C90 92 74 96 60 92 C48 89 40 95 28 92 C12 88 6 74 9 60 C11 50 6 42 9 32 C13 16 32 9 50 8 Z"
          />
          <ellipse
            className="fill-on-agent"
            cx="40"
            cy="44"
            rx="5.5"
            ry="9"
            transform="rotate(-12 40 44)"
          />
          <ellipse
            className="fill-on-agent"
            cx="62"
            cy="42"
            rx="5.5"
            ry="9"
            transform="rotate(-12 62 42)"
          />
        </svg>
      </AvatarFallback>
      {primary && (
        <span
          className={`absolute -right-0.5 -bottom-0.5 flex items-center justify-center rounded-full bg-agent-orange ring-2 ring-background ${s.badge}`}
        >
          <Star className="size-3/5 fill-current text-primary-foreground" aria-hidden="true" />
        </span>
      )}
    </Avatar>
  );
}

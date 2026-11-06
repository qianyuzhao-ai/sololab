/**
 * 置顶 / 取消置顶一个 agent。侧栏的右键菜单和对话区顶部的信息面板都用它。
 * 改完先直接改本地的 agent 列表，界面马上跟上；再让列表重新拉一次，以服务端为准。
 */
import type { AgentView } from "@sololab/protocol";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { accountApi } from "./api.ts";

export function usePinAgent(agent: AgentView) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (pinned: boolean) => accountApi.pinAgent(agent.id, pinned),
    onSuccess: (updated) => {
      queryClient.setQueryData<AgentView[]>(["agents"], (list) =>
        list?.map((a) => (a.id === updated.id ? updated : a)),
      );
      void queryClient.invalidateQueries({ queryKey: ["agents"] });
    },
  });
  const isPinned = agent.pinnedAt !== null;
  return {
    isPinned,
    pending: mutation.isPending,
    toggle: () => mutation.mutate(!isPinned),
  };
}

/**
 * Provider 的数据：列表查询和增删改测。用 TanStack Query 管加载中、出错、缓存。
 * 改完自动重新拉列表，页面不用自己刷新。
 */
import type { CreateProviderRequest, UpdateProviderRequest } from "@sololab/protocol";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { providersApi } from "./api.ts";

export const providersKey = ["providers"] as const;

export function useProviders() {
  return useQuery({ queryKey: providersKey, queryFn: providersApi.list });
}

export function useProviderActions() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: providersKey });

  return {
    create: useMutation({
      mutationFn: (body: CreateProviderRequest) => providersApi.create(body),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: string; body: UpdateProviderRequest }) =>
        providersApi.update(id, body),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) => providersApi.remove(id),
      onSuccess: refresh,
    }),
    test: useMutation({
      mutationFn: (id: string) => providersApi.test(id),
      onSuccess: refresh,
    }),
  };
}

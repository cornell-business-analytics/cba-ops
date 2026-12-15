"use client";

import { useAppSession } from "@/hooks/session-context";
import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/hooks/use-api";
import type { User } from "@cba/types";

export function useCurrentUser() {
  const session = useAppSession();
  const api = useApi();
  return useQuery<User>({
    queryKey: ["users", "me"],
    queryFn: () => api.get("/ops/v1/users/me"),
    enabled: !!session?.accessToken,
  });
}

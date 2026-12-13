import { MutationCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: {
      /** Toast shown when the mutation succeeds, e.g. "Changes saved". */
      successMessage?: string;
      /** Set when the component already shows the error inline (no toast). */
      inlineError?: boolean;
    };
  }
}

export function makeQueryClient() {
  return new QueryClient({
    // App-wide feedback for every save/submit: success toasts are opt-in via
    // `meta.successMessage`; errors toast unless the mutation handles them itself.
    mutationCache: new MutationCache({
      onSuccess: (_data, _vars, _ctx, mutation) => {
        const msg = mutation.meta?.successMessage;
        if (msg) toast.success(msg);
      },
      onError: (error, _vars, _ctx, mutation) => {
        if (mutation.options.onError || mutation.meta?.inlineError) return;
        toast.error(error instanceof Error ? error.message : "Something went wrong");
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000, // 1 minute
        retry: 1,
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

export function getQueryClient() {
  if (typeof window === "undefined") {
    return makeQueryClient();
  }
  if (!browserQueryClient) {
    browserQueryClient = makeQueryClient();
  }
  return browserQueryClient;
}

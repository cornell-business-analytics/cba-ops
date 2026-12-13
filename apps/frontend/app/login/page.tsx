import Image from "next/image";
import { signIn } from "@/auth";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const isExpired = error === "SessionExpired";

  return (
    <div className="flex min-h-screen bg-background">
      {/* Left panel: brand */}
      <div className="relative hidden overflow-hidden bg-[#0d2416] text-white lg:flex lg:w-[46%] lg:flex-col lg:justify-between lg:p-12">
        {/* Dot grid + glow, drawn in CSS so nothing extra loads. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage: "radial-gradient(rgba(255,255,255,0.16) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
            maskImage: "radial-gradient(ellipse at 30% 40%, black 20%, transparent 75%)",
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -left-32 top-1/3 h-[420px] w-[420px] rounded-full bg-[#2f9e57]/25 blur-3xl"
        />

        <div className="relative flex items-center gap-3">
          <Image src="/logo.png" alt="CBA logo" width={32} height={32} className="shrink-0" priority />
          <span className="font-display text-sm font-semibold tracking-wide">Cornell Business Analytics</span>
        </div>

        <div className="relative max-w-md space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7cc898]">CBA Ops</p>
          <h2 className="font-display text-4xl font-semibold leading-[1.1] tracking-tight">
            Run the club from one place.
          </h2>
          <p className="text-[15px] leading-relaxed text-white/60">
            Members, events, recruitment, coffee chats and alumni, all in one internal tool.
          </p>
        </div>

        <p className="relative text-xs text-white/35">For CBA members only. Sign in with your Cornell account.</p>
      </div>

      {/* Right panel: sign-in */}
      <div className="flex flex-1 items-center justify-center px-6">
        <div className="w-full max-w-sm space-y-8">
          {/* Mobile-only logo */}
          <div className="flex items-center justify-center gap-2 lg:hidden">
            <Image src="/logo.png" alt="CBA logo" width={28} height={28} priority />
            <span className="font-display text-sm font-semibold">Cornell Business Analytics</span>
          </div>

          <div className="space-y-1.5">
            <h1 className="font-display text-2xl font-semibold tracking-tight">Welcome back</h1>
            <p className="text-sm text-muted-foreground">Sign in with your @cornell.edu Google account.</p>
          </div>

          {isExpired && (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              Your session expired. Please sign in again.
            </p>
          )}

          <form
            action={async () => {
              "use server";
              await signIn("google", { redirectTo: "/dashboard" });
            }}
          >
            <button
              type="submit"
              className="flex h-11 w-full items-center justify-center gap-3 rounded-lg border border-input bg-card px-4 text-sm font-medium shadow-surface transition-[background-color,border-color,box-shadow] hover:border-foreground/20 hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/20 active:scale-[0.99]"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24">
                <path
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  fill="#4285F4"
                />
                <path
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  fill="#34A853"
                />
                <path
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  fill="#FBBC05"
                />
                <path
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  fill="#EA4335"
                />
              </svg>
              Sign in with Cornell Google
            </button>
          </form>

          <p className="text-center text-xs text-muted-foreground">
            Can&apos;t sign in? Ask an e-board member to add your email.
          </p>
        </div>
      </div>
    </div>
  );
}

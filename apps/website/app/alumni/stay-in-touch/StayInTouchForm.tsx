"use client";

import { useEffect, useState } from "react";

const API_URL = process.env["NEXT_PUBLIC_API_URL"] ?? "http://localhost:8000";

type Info = {
  first_name: string;
  personal_email: string | null;
  current_company: string | null;
  current_title: string | null;
  current_industry: string | null;
  location: string | null;
  linkedin_url: string | null;
};

const inputClass =
  "mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-cba-green focus:outline-none focus:ring-1 focus:ring-cba-green";

export function StayInTouchForm({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "invalid" | "saving" | "done">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setState("invalid");
      return;
    }
    fetch(`${API_URL}/web/v1/alumni/stay-in-touch?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error();
        setInfo((await res.json()) as Info);
        setState("ready");
      })
      .catch(() => setState("invalid"));
  }, [token]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setState("saving");
    const form = new FormData(e.currentTarget);
    const value = (k: string) => ((form.get(k) as string | null) ?? "").trim() || null;
    try {
      const res = await fetch(`${API_URL}/web/v1/alumni/stay-in-touch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          personal_email: value("personal_email"),
          current_title: value("current_title"),
          current_company: value("current_company"),
          current_industry: value("current_industry"),
          location: value("location"),
          linkedin_url: value("linkedin_url"),
        }),
      });
      if (res.ok) {
        setState("done");
        return;
      }
      const data = await res.json().catch(() => ({}));
      const detail = Array.isArray(data.detail)
        ? String(data.detail[0]?.msg ?? "").replace(/^Value error, /, "")
        : data.detail;
      setError(
        res.status === 429
          ? "Too many tries. Please wait a bit, or just reply to our email."
          : detail || "Something went wrong. Please try again, or just reply to our email.",
      );
      setState(res.status === 404 ? "invalid" : "ready");
    } catch {
      setError("Something went wrong. Please try again, or just reply to our email.");
      setState("ready");
    }
  }

  if (state === "loading") {
    return <div className="h-64 animate-pulse rounded-lg bg-gray-100" />;
  }

  if (state === "invalid") {
    return (
      <div className="rounded-lg bg-gray-50 p-8 text-center">
        <h1 className="text-2xl font-bold text-cba-dark">This link isn&apos;t working</h1>
        <p className="mt-3 text-sm text-gray-600">
          It may have expired or been replaced by a newer email. You can still reach us at{" "}
          <a href="mailto:cornellbusinessanalytics@gmail.com" className="font-medium text-cba-green hover:underline">
            cornellbusinessanalytics@gmail.com
          </a>
          .
        </p>
      </div>
    );
  }

  if (state === "done") {
    return (
      <div className="rounded-lg bg-green-50 p-8 text-center text-green-800">
        <h1 className="text-2xl font-bold">Thanks{info?.first_name ? `, ${info.first_name}` : ""}!</h1>
        <p className="mt-2 text-sm">We&apos;ll keep you posted. Congrats again, and welcome to the CBA alumni network.</p>
      </div>
    );
  }

  return (
    <>
      <h1 className="text-3xl font-bold text-cba-dark">
        Congrats{info?.first_name ? `, ${info.first_name}` : ""}! 🎓
      </h1>
      <p className="mt-3 text-gray-600">
        Leave us a personal email so CBA can stay in touch after Cornell. Everything else is optional.
        This stays inside the club and is never shown on the website.
      </p>

      <form onSubmit={handleSubmit} className="mt-8 space-y-5">
        <div>
          <label htmlFor="personal_email" className="block text-sm font-medium text-cba-dark">
            Personal email
          </label>
          <input
            id="personal_email"
            name="personal_email"
            type="email"
            required
            placeholder="you@gmail.com"
            defaultValue={info?.personal_email ?? ""}
            className={inputClass}
          />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="current_title" className="block text-sm font-medium text-cba-dark">
              Role <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <input id="current_title" name="current_title" defaultValue={info?.current_title ?? ""} className={inputClass} />
          </div>
          <div>
            <label htmlFor="current_company" className="block text-sm font-medium text-cba-dark">
              Company <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <input id="current_company" name="current_company" defaultValue={info?.current_company ?? ""} className={inputClass} />
          </div>
          <div>
            <label htmlFor="current_industry" className="block text-sm font-medium text-cba-dark">
              Industry <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <input
              id="current_industry"
              name="current_industry"
              list="industries"
              placeholder="e.g. Consulting, Finance, Tech"
              defaultValue={info?.current_industry ?? ""}
              className={inputClass}
            />
            <datalist id="industries">
              {["Consulting", "Finance", "Quant trading", "Tech", "Data science", "Product", "Healthcare", "Consumer", "Government", "Startup", "Grad school"].map((i) => (
                <option key={i} value={i} />
              ))}
            </datalist>
          </div>
          <div>
            <label htmlFor="location" className="block text-sm font-medium text-cba-dark">
              City <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <input id="location" name="location" placeholder="City, State (e.g. New York, NY)" defaultValue={info?.location ?? ""} className={inputClass} />
          </div>
          <div>
            <label htmlFor="linkedin_url" className="block text-sm font-medium text-cba-dark">
              LinkedIn <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <input id="linkedin_url" name="linkedin_url" defaultValue={info?.linkedin_url ?? ""} className={inputClass} />
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={state === "saving"}
          className="rounded-md bg-cba-green px-6 py-2.5 text-sm font-semibold text-white shadow transition-colors hover:bg-cba-green-dark disabled:opacity-60"
        >
          {state === "saving" ? "Saving…" : "Stay in touch"}
        </button>
      </form>
    </>
  );
}

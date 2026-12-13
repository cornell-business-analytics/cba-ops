import type { Metadata } from "next";
import { StayInTouchForm } from "./StayInTouchForm";

// Private page reached only from the link emailed to a graduating member.
// Not linked anywhere and kept out of search engines.
export const metadata: Metadata = {
  title: "Stay in touch",
  robots: { index: false, follow: false },
};

export default async function StayInTouchPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <section className="container-section py-16">
      <div className="mx-auto max-w-lg">
        <StayInTouchForm token={token ?? ""} />
      </div>
    </section>
  );
}

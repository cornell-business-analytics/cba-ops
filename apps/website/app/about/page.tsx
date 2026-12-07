import type { Metadata } from "next";
import Image from "next/image";
import { Hero } from "@/components/sections/Hero";
import { BlockRenderer } from "@/components/blocks/BlockRenderer";
import { getPage } from "@/lib/api";
import { buildMetadata } from "@/lib/metadata";
import {
  BusinessIcon, OperationsResearchIcon, EconomicsIcon, ComputerScienceIcon,
  FinanceAccountingIcon, DataScienceIcon, GovernmentPolicyIcon, MathStatisticsIcon,
  FinanceIcon, AerospaceIcon, MediaIcon, DefenseIcon,
  ECommerceIcon, EnergyIcon, ConsumerGoodsIcon, SoftwareIcon,
} from "@/components/icons/AboutIcons";

export async function generateMetadata(): Promise<Metadata> {
  const page = await getPage("about");
  return buildMetadata(page, {
    title: "About",
    description:
      "Learn about Cornell Business Analytics — our history, mission, and approach to analytics consulting.",
  });
}

const majors = [
  { label: "Business", Icon: BusinessIcon },
  { label: "Operations Research", Icon: OperationsResearchIcon },
  { label: "Economics", Icon: EconomicsIcon },
  { label: "Computer Science", Icon: ComputerScienceIcon },
  { label: "Finance & Accounting", Icon: FinanceAccountingIcon },
  { label: "Data Science", Icon: DataScienceIcon },
  { label: "Government & Policy", Icon: GovernmentPolicyIcon },
  { label: "Math & Statistics", Icon: MathStatisticsIcon },
];

const placements = [
  { name: "Goldman Sachs", logo: "/logos/goldman-sachs.png" },
  { name: "Jane Street", logo: "/logos/jane-street.png" },
  { name: "Stripe", logo: "/logos/stripe.png" },
  { name: "McKinsey & Company", logo: "/logos/mckinsey.png" },
  { name: "BCG", logo: "/logos/bcg.png" },
  { name: "Bain & Company", logo: "/logos/bain.jpg" },
  { name: "J.P. Morgan", logo: "/logos/jpmorgan.png" },
  { name: "BlackRock", logo: "/logos/blackrock.png" },
  { name: "Citadel", logo: "/logos/citadel.png" },
  { name: "Millennium", logo: "/logos/millennium.png" },
  { name: "Amazon", logo: "/logos/amazon.png" },
  { name: "Meta", logo: "/logos/meta.png" },
  { name: "Microsoft", logo: "/logos/microsoft.png" },
  { name: "Google", logo: "/logos/google.png" },
  { name: "Apple", logo: "/logos/apple.png" },
  { name: "Netflix", logo: "/logos/netflix.png" },
  { name: "Datadog", logo: "/logos/datadog.png" },
  { name: "Deloitte", logo: "/logos/deloitte.png" },
  { name: "Accenture", logo: "/logos/accenture.png" },
  { name: "EY Parthenon", logo: "/logos/ey-parthenon.png" },
  { name: "Capital One", logo: "/logos/capital-one.png" },
  { name: "Citi", logo: "/logos/citi.png" },
  { name: "UBS", logo: "/logos/ubs.png" },
  { name: "Susquehanna", logo: "/logos/susquehanna.png" },
  { name: "Stanford GSB", logo: "/logos/stanford-gsb.png" },
  { name: "MIT", logo: "/logos/mit.png" },
];

const industries = [
  { label: "Finance", Icon: FinanceIcon },
  { label: "Aerospace", Icon: AerospaceIcon },
  { label: "Media", Icon: MediaIcon },
  { label: "Defense", Icon: DefenseIcon },
  { label: "eCommerce", Icon: ECommerceIcon },
  { label: "Energy", Icon: EnergyIcon },
  { label: "Consumer Goods", Icon: ConsumerGoodsIcon },
  { label: "Software", Icon: SoftwareIcon },
];

export default async function AboutPage() {
  const page = await getPage("about");

  if (page?.blocks.length) {
    return (
      <>
        {page.blocks.map((block, i) => (
          <BlockRenderer key={i} block={block} />
        ))}
      </>
    );
  }

  return (
    <>
      <Hero
        heading="About CBA"
        image="/about.webp"
      />

      <section className="container-section py-16">
        <div className="grid gap-12 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-bold text-cba-dark">Who we are</h2>
            <p className="mt-4 leading-relaxed text-gray-600">
              Founded in 2016, Cornell Business Analytics is Cornell&apos;s first technical
              consulting club. We partner with on-campus and off-campus clients to deliver
              data-driven insights that drive real decisions while giving our members the
              hands-on experience that classrooms can&apos;t. 
            </p>
          </div>

          <div>
            <h2 className="text-2xl font-bold text-cba-dark">What we do</h2>
            <ul className="mt-4 space-y-3">
              {[
                { title: "Client consulting", desc: "We partner with companies and organizations to deliver data-driven insights and recommendations." },
                { title: "Professional development", desc: "Regular workshops, speaker events, and industry panels to help members explore careers across tech, finance, consulting, and beyond." },
                { title: "Peer learning", desc: "Members learn from each other through project teams, mentorship, and collaborative problem solving." },
              ].map(({ title, desc }) => (
                <li key={title} className="flex gap-3">
                  <span className="mt-1 h-2 w-2 flex-shrink-0 rounded-full bg-cba-green" />
                  <div>
                    <p className="font-semibold text-cba-dark">{title}</p>
                    <p className="text-sm text-gray-600">{desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-16 rounded-lg bg-cba-gray p-8 sm:p-12">
          <h2 className="text-center text-3xl font-bold text-cba-dark">Our Members Are...</h2>
          <div className="mt-10 grid gap-12 lg:grid-cols-2">
            <div>
              <p className="text-lg font-semibold text-cba-green">
                A passionate group of students studying
              </p>
              <div className="mt-6 grid grid-cols-2 gap-4">
                {majors.map(({ label, Icon }) => (
                  <div key={label} className="flex items-center gap-3">
                    <Icon className="h-6 w-6 flex-shrink-0 text-cba-green" />
                    <span className="text-sm text-gray-700">{label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:border-l lg:border-gray-200 lg:pl-12">
              <p className="text-lg font-semibold text-cba-teal">
                Who have worked on projects in
              </p>
              <div className="mt-6 grid grid-cols-2 gap-4">
                {industries.map(({ label, Icon }) => (
                  <div key={label} className="flex items-center gap-3">
                    <Icon className="h-6 w-6 flex-shrink-0 text-cba-teal" />
                    <span className="text-sm text-gray-700">{label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-10 border-t border-gray-200 pt-10">
            <p className="text-lg font-semibold text-cba-dark">
              Who go on to work at
            </p>
            {/* Flex-wrap (not grid) so an incomplete last row is centered at every breakpoint */}
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {placements.map(({ name, logo }) => (
                <div
                  key={name}
                  className="flex w-[calc((100%-1.5rem)/3)] items-center justify-center rounded-lg bg-white px-3 py-5 shadow-sm sm:w-[calc((100%-2.25rem)/4)] md:w-[calc((100%-3rem)/5)] lg:w-[calc((100%-3.75rem)/6)]"
                >
                  <Image
                    src={logo}
                    alt={name}
                    width={160}
                    height={64}
                    className="w-4/5 h-auto object-contain"
                    unoptimized
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

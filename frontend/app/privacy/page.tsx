import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim();
  return <LegalPage title="Privacy Policy" updated="26 December 2026" intro="This policy explains what SquadMetric stores, why it is needed, and the choices available to you.">
    <Section title="Information we use"><p>SquadMetric uses the public FPL Team ID you choose to link, verified public team information, preferences, saved drafts, watched players, and recommendation history to provide its features.</p><p>We do not ask for or store your official Fantasy Premier League password.</p></Section>
    <Section title="How we use information"><p>We use this information to personalize weekly recommendations and preserve your workspace in your browser. We do not sell personal information.</p></Section>
    <Section title="Local storage and cookies"><p>Your linked team, settings, drafts, watchlist, and decision history are stored locally in your browser. SquadMetric does not require an account and uses no cookies for advertising or analytics.</p><p>We count visits with Vercel Web Analytics, which works without cookies. It records the page, the site that linked to it, approximate location, browser, and device type.</p></Section>
    <Section title="Processors and retention"><p>The website runs on Vercel and its data service on DigitalOcean. Both process ordinary web requests, which include your public Team ID when you ask for a plan. Public FPL data is obtained from official public endpoints, and club shirt images load directly from the Fantasy Premier League website, which therefore receives a normal image request from your browser.</p><p>Disconnecting your team removes your Team ID, saved plans, and decision history from this browser. Drafts, watchlist, and preferences stay until you clear this site’s data in your browser.</p></Section>
    <Section title="Your choices"><p>You can download your browser data or disconnect your public FPL Team ID from Settings at any time.</p></Section>
    <Section title="Contact"><p>{supportEmail ? <>Privacy questions can be sent to <a className="font-semibold text-violet-700 underline" href={`mailto:${supportEmail}`}>{supportEmail}</a>.</> : "A privacy contact address will be published before public launch."}</p></Section>
    <Section title="Independence"><p>SquadMetric is independent fantasy football analytics and is not affiliated with, sponsored by, or endorsed by the Premier League.</p></Section>
  </LegalPage>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) { return <section><h2 className="text-xl font-black text-slate-950">{title}</h2><div className="mt-3 space-y-3">{children}</div></section>; }

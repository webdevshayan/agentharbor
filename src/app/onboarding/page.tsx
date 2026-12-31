import { OnboardingWizard } from "./onboarding-wizard";

export const dynamic = "force-dynamic";

export default function OnboardingPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <p className="micro">ONBOARDING · 3 STEPS · NO NETWORK CALLS UNTIL CREATE</p>
        <h1 className="display mt-2 text-4xl text-ink sm:text-5xl">Dock a new agent</h1>
        <p className="mt-3 max-w-xl text-sm text-ink-soft">
          Pick a provider, choose a role with a built-in skill pack, set the heartbeat cadence. Your
          API key is encrypted at rest and never echoed back.
        </p>
      </div>
      <OnboardingWizard />
    </div>
  );
}

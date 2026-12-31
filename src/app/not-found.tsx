import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card mx-auto mt-10 max-w-xl p-6 text-center">
      <p className="micro">404 · NOT FOUND</p>
      <h2 className="display mt-2 text-2xl text-ink">Nothing docked here</h2>
      <p className="mt-3 text-sm text-ink-soft">The agent or page you are looking for does not exist.</p>
      <Link href="/" className="btn mt-5 no-underline">
        Back to dashboard
      </Link>
    </div>
  );
}

import { getSession } from "@/lib/session";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ fplId?: string }>;
}) {
  const [session, params] = await Promise.all([getSession(), searchParams]);

  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-3xl flex-col items-center justify-center gap-4 px-4 py-16 text-center">
      {params.fplId === "error" ? (
        <p
          role="alert"
          className="rounded-md border border-danger/40 bg-danger/5 px-4 py-2 text-sm text-danger"
        >
          Your account was created, but we couldn&apos;t save that FPL Manager ID.
          You can add it again from settings later.
        </p>
      ) : null}

      <h1 className="font-heading text-5xl font-extrabold tracking-tight text-navy sm:text-6xl">
        DoctorFPL
      </h1>

      {session ? (
        <p className="text-sm text-muted-foreground">
          Signed in as{" "}
          <span className="font-medium text-navy">{session.user.name}</span>
          {session.user.fplManagerId
            ? ` · FPL Manager ID ${session.user.fplManagerId}`
            : " · no FPL Manager ID yet"}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Boot check — the shell is live.
        </p>
      )}
    </main>
  );
}

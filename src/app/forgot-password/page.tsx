import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const metadata = {
  title: "Reset your password — DoctorFPL",
};

export default function ForgotPasswordPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <div>
        <h1 className="font-heading text-3xl font-extrabold tracking-tight text-navy">
          Reset your password
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Enter the email you signed up with and we&apos;ll send you a link to
          choose a new password.
        </p>
      </div>

      <form className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="reset-email">Email</Label>
          <Input
            id="reset-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
          />
        </div>

        <Button type="submit" disabled className="w-full">
          Send reset link
        </Button>

        <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
          Password reset emails go live in our next release. Until then, if you
          are locked out, contact us and we&apos;ll help you back in.
        </p>
      </form>

      <p className="text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link href="/signin" className="text-sky underline underline-offset-2">
          Back to sign in
        </Link>
      </p>
    </main>
  );
}

import { Resend } from "resend";
import { after } from "next/server";

const DEFAULT_FROM = "onboarding@resend.dev";

export type SendResult = { ok: true; id: string } | { ok: false; error: string };

let client: Resend | null | undefined;

function getResend(): Resend | null {
  if (client !== undefined) return client;
  const key = process.env.RESEND_API_KEY;
  client = key ? new Resend(key) : null;
  return client;
}

export function fromAddress(): string {
  return process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM;
}

/**
 * Sends a transactional email.
 *
 * Deliberately never throws and never rejects: email delivery is a side effect
 * of authentication, not part of it. A Resend outage must not turn a successful
 * password reset into a 500, and it must not roll back a signup.
 */
export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}): Promise<SendResult> {
  const resend = getResend();

  if (!resend) {
    console.error(`[email] RESEND_API_KEY is not set - skipped: ${input.subject}`);
    return { ok: false, error: "email_not_configured" };
  }

  try {
    const { data, error } = await resend.emails.send({
      from: fromAddress(),
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    });

    if (error) {
      console.error(`[email] send failed (${input.subject}): ${error.message}`);
      return { ok: false, error: error.message };
    }

    return { ok: true, id: data?.id ?? "unknown" };
  } catch (error) {
    console.error(
      `[email] send threw: ${error instanceof Error ? error.message : String(error)}`
    );
    return { ok: false, error: "send_failed" };
  }
}

/**
 * Sends without blocking the auth response.
 *
 * Awaiting would make the response measurably slower when an email is actually
 * sent, which distinguishes a registered address from an unknown one - a timing
 * oracle on the password-reset endpoint. Next's `after()` keeps the serverless
 * invocation alive until the send settles, so the email is not dropped when the
 * response finishes first. Outside a request scope (scripts, tests) `after` is
 * unavailable, so the send simply proceeds on its own.
 */
export function sendEmailDeferred(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): void {
  const run = sendEmail(input);

  try {
    after(async () => {
      await run;
    });
  } catch {
    void run;
  }
}

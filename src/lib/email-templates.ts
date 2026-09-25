export type EmailLocale = "EN" | "AR";

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
};

/**
 * Every interpolated value passes through here. A display name is user input,
 * so a name like `<img src=x onerror=...>` must reach the email as text, never
 * as markup.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function resolveLocale(value: unknown): EmailLocale {
  return value === "AR" ? "AR" : "EN";
}

const NAVY = "#0B1E42";
const SKY = "#0369A1"; // sky-strong: plain #0EA5E9 fails AA on white (2.77:1)
const MUTED = "#5A6478";
const BORDER = "#E2E5EB";
const PAGE_BG = "#F5F6F8";

function layout({
  locale,
  heading,
  body,
  ctaLabel,
  url,
  fallbackLabel,
  footer,
}: {
  locale: EmailLocale;
  heading: string;
  body: string;
  ctaLabel: string;
  url: string;
  fallbackLabel: string;
  footer: string;
}): string {
  const rtl = locale === "AR";
  const dir = rtl ? "rtl" : "ltr";
  const align = rtl ? "right" : "left";
  const safeUrl = escapeHtml(url);

  return `<!doctype html>
<html dir="${dir}" lang="${rtl ? "ar" : "en"}">
  <body style="margin:0;padding:0;background-color:${PAGE_BG};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${PAGE_BG};padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background-color:#FFFFFF;border:1px solid ${BORDER};border-radius:12px;overflow:hidden;">
            <tr>
              <td dir="${dir}" style="background-color:${NAVY};padding:18px 24px;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;letter-spacing:-0.02em;color:#FFFFFF;">
                DoctorFPL
              </td>
            </tr>
            <tr>
              <td dir="${dir}" style="padding:28px 24px 8px 24px;font-family:Arial,Helvetica,sans-serif;text-align:${align};">
                <h1 style="margin:0 0 14px 0;font-size:22px;line-height:1.3;color:${NAVY};">${heading}</h1>
                <div style="font-size:15px;line-height:1.6;color:${MUTED};">${body}</div>
              </td>
            </tr>
            <tr>
              <td dir="${dir}" align="${rtl ? "right" : "left"}" style="padding:20px 24px 8px 24px;">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td align="center" style="background-color:${SKY};border-radius:8px;">
                      <a href="${safeUrl}" style="display:inline-block;padding:12px 22px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#FFFFFF;text-decoration:none;">${ctaLabel}</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td dir="${dir}" style="padding:16px 24px 28px 24px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;color:${MUTED};text-align:${align};">
                ${fallbackLabel}<br />
                <a href="${safeUrl}" style="color:${SKY};word-break:break-all;">${safeUrl}</a>
              </td>
            </tr>
            <tr>
              <td dir="${dir}" style="border-top:1px solid ${BORDER};padding:16px 24px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:${MUTED};text-align:${align};">
                ${footer}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function passwordResetEmail({
  name,
  url,
  locale,
}: {
  name: string;
  url: string;
  locale: EmailLocale;
}): RenderedEmail {
  const safeName = escapeHtml(name);

  if (locale === "AR") {
    return {
      subject: "إعادة تعيين كلمة المرور — DoctorFPL",
      html: layout({
        locale,
        heading: "إعادة تعيين كلمة المرور",
        body: `<p style="margin:0 0 10px 0;">مرحبًا ${safeName}،</p><p style="margin:0;">وصلنا طلب لإعادة تعيين كلمة المرور لحسابك في DoctorFPL. اضغط على الزر أدناه لاختيار كلمة مرور جديدة. الرابط صالح لمدة ساعة واحدة.</p>`,
        ctaLabel: "تعيين كلمة مرور جديدة",
        url,
        fallbackLabel: "إذا لم يعمل الزر، انسخ هذا الرابط والصقه في المتصفح:",
        footer:
          "إذا لم تطلب إعادة التعيين، يمكنك تجاهل هذه الرسالة — لن يتغير شيء في حسابك.",
      }),
      text: `مرحبًا ${name},\n\nلإعادة تعيين كلمة المرور، افتح هذا الرابط:\n${url}\n\nإذا لم تطلب ذلك، تجاهل هذه الرسالة.\n\nDoctorFPL`,
    };
  }

  return {
    subject: "Reset your DoctorFPL password",
    html: layout({
      locale,
      heading: "Reset your password",
      body: `<p style="margin:0 0 10px 0;">Hi ${safeName},</p><p style="margin:0;">We received a request to reset the password for your DoctorFPL account. Use the button below to choose a new one. The link is valid for one hour.</p>`,
      ctaLabel: "Choose a new password",
      url,
      fallbackLabel: "If the button doesn't work, copy and paste this link into your browser:",
      footer:
        "If you didn't request this, you can ignore this email — nothing will change on your account.",
    }),
    text: `Hi ${name},\n\nReset your password by opening this link:\n${url}\n\nIf you didn't request this, ignore this email.\n\nDoctorFPL`,
  };
}

export function verifyEmailAddress({
  name,
  url,
  locale,
}: {
  name: string;
  url: string;
  locale: EmailLocale;
}): RenderedEmail {
  const safeName = escapeHtml(name);

  if (locale === "AR") {
    return {
      subject: "تأكيد بريدك الإلكتروني — DoctorFPL",
      html: layout({
        locale,
        heading: "تأكيد بريدك الإلكتروني",
        body: `<p style="margin:0 0 10px 0;">مرحبًا ${safeName}،</p><p style="margin:0;">اضغط على الزر أدناه لتأكيد بريدك الإلكتروني. تأكيد البريد يحمي حسابك ويسهّل استعادته إذا نسيت كلمة المرور.</p>`,
        ctaLabel: "تأكيد البريد الإلكتروني",
        url,
        fallbackLabel: "إذا لم يعمل الزر، انسخ هذا الرابط والصقه في المتصفح:",
        footer: "لم تقم بإنشاء حساب؟ تجاهل هذه الرسالة.",
      }),
      text: `مرحبًا ${name},\n\nلتأكيد بريدك الإلكتروني، افتح هذا الرابط:\n${url}\n\nDoctorFPL`,
    };
  }

  return {
    subject: "Confirm your email address — DoctorFPL",
    html: layout({
      locale,
      heading: "Confirm your email address",
      body: `<p style="margin:0 0 10px 0;">Hi ${safeName},</p><p style="margin:0;">Click the button below to confirm your email address. Confirming it protects your account and makes it recoverable if you ever forget your password.</p>`,
      ctaLabel: "Confirm my email",
      url,
      fallbackLabel: "If the button doesn't work, copy and paste this link into your browser:",
      footer: "Didn't create an account? You can ignore this email.",
    }),
    text: `Hi ${name},\n\nConfirm your email address by opening this link:\n${url}\n\nDoctorFPL`,
  };
}

export type EmailLocale = "EN" | "AR";

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
};

/**
 * Every interpolated value passes through here so user input always lands as
 * text rather than markup.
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

const NAVY = "#07132B";
const SKY = "#0077B6";
const MUTED = "#5A6478";
const BORDER = "#E2E5EB";
const PAGE_BG = "#F4F7FB";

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
      subject: "استعادة كلمة مرورك — DoctorFPL",
      html: layout({
        locale,
        heading: "اختر كلمة مرور جديدة",
        body: `<p style="margin:0 0 10px 0;">أهلًا ${safeName}،</p><p style="margin:0;">وصلنا طلب لتغيير كلمة المرور الخاصة بحسابك في DoctorFPL. اضغط على الزر بالأسفل لاختيار كلمة مرور جديدة (الرابط صالح لمدة ساعة واحدة).</p>`,
        ctaLabel: "تعيين كلمة مرور جديدة",
        url,
        fallbackLabel: "إذا لم يعمل الزر، انسخ الرابط التالي وافتحه في المتصفح:",
        footer:
          "إذا لم تطلب تغيير كلمة المرور، تجاهل هذه الرسالة وسيبقى حسابك آمنًا كما هو.",
      }),
      text: `أهلًا ${name},\n\nلتعيين كلمة مرور جديدة لحسابك في DoctorFPL، افتح هذا الرابط:\n${url}\n\nإذا لم تطلب ذلك، تجاهل هذه الرسالة.\n\nDoctorFPL`,
    };
  }

  return {
    subject: "Reset your DoctorFPL password",
    html: layout({
      locale,
      heading: "Reset your password",
      body: `<p style="margin:0 0 10px 0;">Hi ${safeName},</p><p style="margin:0;">We received a request to reset the password for your DoctorFPL account. Click below to pick a new one — this link stays active for one hour.</p>`,
      ctaLabel: "Pick a new password",
      url,
      fallbackLabel: "If the button doesn't work, copy and paste this link into your browser:",
      footer:
        "Didn't ask for this? You can safely ignore this email — your account hasn't changed.",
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
      subject: "أكّد بريدك الإلكتروني — DoctorFPL",
      html: layout({
        locale,
        heading: "تأكيد بريدك الإلكتروني",
        body: `<p style="margin:0 0 10px 0;">أهلًا بك يا ${safeName} في DoctorFPL!</p><p style="margin:0;">اضغط على الزر بالأسفل لتأكيد بريدك الإلكتروني وحماية حسابك وتسهيل استعادته في أي وقت.</p>`,
        ctaLabel: "تأكيد البريد الإلكتروني",
        url,
        fallbackLabel: "إذا لم يعمل الزر، انسخ الرابط التالي وافتحه في المتصفح:",
        footer: "لم تنشئ حسابًا؟ يمكنك تجاهل هذه الرسالة بكل بساطة.",
      }),
      text: `أهلًا ${name},\n\nلتأكيد بريدك الإلكتروني في DoctorFPL، افتح هذا الرابط:\n${url}\n\nDoctorFPL`,
    };
  }

  return {
    subject: "Confirm your DoctorFPL email",
    html: layout({
      locale,
      heading: "Confirm your email address",
      body: `<p style="margin:0 0 10px 0;">Welcome to DoctorFPL, ${safeName}!</p><p style="margin:0;">Tap below to confirm your email so your account stays protected and easy to recover anytime.</p>`,
      ctaLabel: "Confirm email",
      url,
      fallbackLabel: "If the button doesn't work, copy and paste this link into your browser:",
      footer: "Didn't sign up? You can safely ignore this email.",
    }),
    text: `Welcome ${name},\n\nConfirm your email by opening this link:\n${url}\n\nDoctorFPL`,
  };
}

export function contactSubmissionEmail({
  name,
  email,
  topic,
  locale,
  message,
}: {
  name: string;
  email: string;
  topic: string;
  locale: string;
  message: string;
}): RenderedEmail {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeTopic = escapeHtml(topic);
  const safeLocale = escapeHtml(locale);
  const safeMsg = escapeHtml(message).replace(/\n/g, "<br />");

  return {
    subject: `[DoctorFPL Contact · ${topic}] ${name}`,
    html: `<!doctype html>
<html dir="ltr" lang="en">
  <body style="margin:0;padding:24px;background-color:${PAGE_BG};font-family:Arial,Helvetica,sans-serif;color:${NAVY};">
    <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid ${BORDER};border-radius:12px;overflow:hidden;">
      <div style="background:${NAVY};color:#FFFFFF;padding:16px 24px;font-size:18px;font-weight:bold;">
        DoctorFPL · Contact Message (${safeTopic})
      </div>
      <div style="padding:24px;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 12px 0;">
          <strong>Name:</strong> ${safeName}<br />
          <strong>Email:</strong> <a href="mailto:${safeEmail}" style="color:${SKY};">${safeEmail}</a><br />
          <strong>Topic:</strong> ${safeTopic}<br />
          <strong>Locale:</strong> ${safeLocale}
        </p>
        <hr style="border:none;border-top:1px solid ${BORDER};margin:16px 0;" />
        <div style="color:#1E293B;white-space:normal;">${safeMsg}</div>
      </div>
    </div>
  </body>
</html>`,
    text: `DoctorFPL Contact Message\nName: ${name}\nEmail: ${email}\nTopic: ${topic}\nLocale: ${locale}\n\n${message}`,
  };
}

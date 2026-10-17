/**
 * Email Dispatch Service
 * Sends transactional emails via Resend API (production)
 * or logs cleanly to the worker console (development / test).
 */

export async function sendPasswordResetEmail({ toEmail, userName, resetUrl, env }) {
  // If EMAIL_FROM is not explicitly set, use onboarding@resend.dev in dev (works without domain verification on Resend)
  const isProduction = env.ENVIRONMENT === 'production';
  const fromEmail = env.EMAIL_FROM || (isProduction ? "KumoFumi <noreply@ceal.in>" : "KumoFumi <onboarding@resend.dev>");
  const subject = "Reset your KumoFumi password";

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset your password</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; margin: 0; padding: 30px 15px;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e5e7eb; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
    <tr>
      <td style="padding: 32px 32px 24px; text-align: center; background: #2563eb;">
        <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 700; letter-spacing: -0.5px;">KumoFumi</h1>
        <p style="color: rgba(255,255,255,0.85); margin: 6px 0 0; font-size: 14px;">Secure Form Platform</p>
      </td>
    </tr>
    <tr>
      <td style="padding: 32px;">
        <h2 style="color: #111827; font-size: 19px; margin-top: 0; font-weight: 600;">Password Reset Request</h2>
        <p style="color: #4b5563; font-size: 15px; line-height: 1.5; margin: 12px 0 20px;">
          Hello ${userName ? escapeHtml(userName) : "there"},
        </p>
        <p style="color: #4b5563; font-size: 15px; line-height: 1.5; margin: 0 0 24px;">
          We received a request to reset the password for your KumoFumi account. Click the button below to choose a new password:
        </p>
        <div style="text-align: center; margin: 28px 0;">
          <a href="${resetUrl}" style="background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 13px 28px; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block; box-shadow: 0 2px 4px rgba(37,99,235,0.2);">
            Reset Password
          </a>
        </div>
        <p style="color: #6b7280; font-size: 13px; line-height: 1.5; margin: 24px 0 8px;">
          Or copy and paste this link into your browser:
        </p>
        <p style="word-break: break-all; font-size: 13px; color: #2563eb; margin: 0 0 24px;">
          <a href="${resetUrl}" style="color: #2563eb;">${resetUrl}</a>
        </p>
        <p style="color: #9ca3af; font-size: 13px; line-height: 1.4; border-top: 1px solid #f3f4f6; padding-top: 18px; margin: 0;">
          This link will expire in <strong>1 hour</strong>. If you did not request a password reset, you can safely ignore this email.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>
`;

  // 1. Resend API if RESEND_API_KEY is configured
  if (env.RESEND_API_KEY) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [toEmail],
          subject,
          html: htmlContent,
        }),
      });

      if (!res.ok) {
        const errorText = await res.text();
        console.error("[RESEND_EMAIL_ERROR]", res.status, errorText);
        if (!isProduction) {
          console.warn(`⚠️ [RESEND SANDBOX NOTICE] If sending failed due to domain verification, note that Resend test keys can only send to your Resend account email (${toEmail} requires a verified domain).`);
          console.log(`[FALLBACK RESET URL]: ${resetUrl}`);
        }
        return { success: false, error: errorText };
      }

      const resData = await res.json().catch(() => ({}));
      console.log(`✅ [RESEND_DISPATCH_SUCCESS] Email sent to ${toEmail}. ID:`, resData.id);
      return { success: true, messageId: resData.id };
    } catch (err) {
      console.error("[RESEND_FETCH_ERROR]", err);
      return { success: false, error: err.message };
    }
  }

  // 2. Development / Fallback mode: Log clearly to console
  console.log("=================================================");
  console.log("📧 [SIMULATED EMAIL DISPATCH]");
  console.log(`To: ${toEmail}`);
  console.log(`Subject: ${subject}`);
  console.log(`Reset URL: ${resetUrl}`);
  console.log("=================================================");

  return { success: true, simulated: true, resetUrl };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

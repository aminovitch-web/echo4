const DEFAULT_FROM_EMAIL = "billing@echo4.ai";
const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type SubscriptionEmailPayload = {
  toEmail: string;
  planName: string;
  amountCents: number | null;
  currency: string | null;
  periodStart: string | null;
  renewalDate: string | null;
  manageUrl: string;
};

type CreditPackEmailPayload = {
  toEmail: string;
  packName: string;
  creditsGranted: number;
  totalCredits: number;
  amountCents: number | null;
  currency: string | null;
  expiresAt: string | null;
  manageUrl: string;
};

type BillingEmailDetailRow = {
  label: string;
  value: string;
};

type BillingEmailTemplateInput = {
  eyebrow: string;
  title: string;
  subtitle: string;
  rows: BillingEmailDetailRow[];
  ctaLabel: string;
  ctaUrl: string;
};

const formatCurrencyAmount = (amountCents: number | null, currency: string | null) => {
  if (typeof amountCents !== "number" || !Number.isFinite(amountCents)) {
    return "-";
  }

  const normalizedCurrency = (currency || "eur").toLowerCase();
  const amount = (amountCents / 100).toFixed(2);

  if (normalizedCurrency === "eur") {
    return `EUR ${amount}`;
  }

  return `${normalizedCurrency.toUpperCase()} ${amount}`;
};

const formatDate = (isoDate: string | null) => {
  if (!isoDate) {
    return "-";
  }

  const parsedDate = new Date(isoDate);
  if (Number.isNaN(parsedDate.getTime())) {
    return "-";
  }

  return parsedDate.toISOString().slice(0, 10);
};

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const isHttpUrl = (value: string) =>
  value.startsWith("https://") || value.startsWith("http://");

const renderBillingEmailHtml = ({
  eyebrow,
  title,
  subtitle,
  rows,
  ctaLabel,
  ctaUrl,
}: BillingEmailTemplateInput) => {
  const configuredLogoUrl = (process.env.BILLING_LOGO_URL ?? "").trim();
  const logoHtml = isHttpUrl(configuredLogoUrl)
    ? `<img src="${escapeHtml(configuredLogoUrl)}" alt="Echo4" width="64" height="64" style="display:block;width:64px;height:64px;border-radius:16px;object-fit:cover;border:1px solid rgba(138,255,191,0.4);outline:none;text-decoration:none;" />`
    : `<div style="width:64px;height:64px;border-radius:16px;border:1px solid rgba(138,255,191,0.4);background:linear-gradient(135deg, rgba(138,255,191,0.35) 0%, rgba(119,86,59,0.3) 100%);color:#133022;font-size:34px;font-weight:800;line-height:64px;text-align:center;">E4</div>`;

  const detailsRowsHtml = rows
    .map(
      (row) => `
        <tr>
          <td style="padding:12px 14px;border-bottom:1px solid #e7eee8;color:#5f6b62;font-size:13px;font-weight:600;white-space:nowrap;">
            ${escapeHtml(row.label)}
          </td>
          <td style="padding:12px 14px;border-bottom:1px solid #e7eee8;color:#1d2c23;font-size:14px;font-weight:700;text-align:right;">
            ${escapeHtml(row.value)}
          </td>
        </tr>
      `
    )
    .join("");

  return `
    <div style="margin:0;padding:0;background:#d8e4ee;">
      <span style="display:none;opacity:0;max-height:0;max-width:0;overflow:hidden;line-height:1px;font-size:1px;color:transparent;">
        ${escapeHtml(title)} - ${escapeHtml(subtitle)}
      </span>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#d8e4ee;padding:28px 0;">
        <tr>
          <td align="center">
            <table role="presentation" width="640" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:0;width:640px;max-width:640px;border-radius:22px;overflow:hidden;border:1px solid rgba(142,173,192,0.35);box-shadow:0 18px 40px rgba(22, 37, 50, 0.18);">
              <tr>
                <td style="padding:34px 28px 24px;background:radial-gradient(circle at 15% 8%, rgba(138,255,191,0.16) 0%, rgba(138,255,191,0) 46%), radial-gradient(circle at 86% 8%, rgba(199,170,131,0.22) 0%, rgba(199,170,131,0) 42%), #d7e4ee;text-align:center;">
                  <div style="display:inline-block;">
                    ${logoHtml}
                  </div>
                  <div style="padding-top:10px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:0.14em;font-weight:700;color:#244336;text-transform:uppercase;">
                    Echo 4
                  </div>
                  <p style="margin:16px 0 0 0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:21px;line-height:1.45;color:#1d2c23;font-weight:500;">
                    Ask Anything. Build Fast. Stay in Flow.
                  </p>
                </td>
              </tr>
              <tr>
                <td style="padding:28px;background:#fffdf7;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#1d2c23;">
                  <div style="font-size:12px;font-weight:700;letter-spacing:0.16em;color:#77563b;text-transform:uppercase;">
                    ${escapeHtml(eyebrow)}
                  </div>
                  <h2 style="margin:10px 0 6px 0;font-size:30px;line-height:1.2;color:#1f382b;">
                    ${escapeHtml(title)}
                  </h2>
                  <p style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#5f6b62;">
                    ${escapeHtml(subtitle)}
                  </p>
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:0;border:1px solid #d8c8ac;border-radius:14px;overflow:hidden;background:#fffdf7;">
                    ${detailsRowsHtml}
                  </table>
                  <div style="padding-top:18px;">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 18px;border-radius:10px;background:#1f382b;border:1px solid #162a20;color:#f9f4e6;font-size:14px;font-weight:700;text-decoration:none;">
                      ${escapeHtml(ctaLabel)}
                    </a>
                  </div>
                  <p style="margin:20px 0 0 0;font-size:12px;line-height:1.6;color:#6a7770;">
                    If you did not perform this action, contact support immediately.
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </div>
  `;
};

const isValidEmailAddress = (value: string) => SIMPLE_EMAIL_REGEX.test(value.trim());

const extractEmailAddress = (value: string) => {
  const trimmed = value.trim();
  const bracketMatch = trimmed.match(/<([^>]+)>/);
  const candidate = bracketMatch ? bracketMatch[1].trim() : trimmed;
  return candidate;
};

const assertValidSenderEmail = (senderEmail: string) => {
  const extracted = extractEmailAddress(senderEmail);
  if (!isValidEmailAddress(extracted)) {
    throw new Error(
      "Invalid BILLING_FROM_EMAIL. Use a verified sender address like billing@yourdomain.com or Name <billing@yourdomain.com>."
    );
  }
};

const assertValidRecipientEmail = (toEmail: string, context: string) => {
  if (!isValidEmailAddress(toEmail)) {
    throw new Error(`Invalid recipient email for ${context}.`);
  }
};

export const sendSubscriptionReceiptEmail = async ({
  toEmail,
  planName,
  amountCents,
  currency,
  periodStart,
  renewalDate,
  manageUrl,
}: SubscriptionEmailPayload) => {
  const resendApiKey = process.env.RESEND_API_KEY ?? null;
  const senderEmail = process.env.BILLING_FROM_EMAIL ?? DEFAULT_FROM_EMAIL;

  if (!toEmail) {
    throw new Error("Missing recipient email for subscription receipt.");
  }

  if (!resendApiKey) {
    throw new Error("Missing RESEND_API_KEY for subscription receipt email.");
  }

  assertValidSenderEmail(senderEmail);
  assertValidRecipientEmail(toEmail, "subscription receipt");

  const paidAmount = formatCurrencyAmount(amountCents, currency);
  const startDateLabel = formatDate(periodStart);
  const renewalDateLabel = formatDate(renewalDate);
  const safePlanName = planName.trim().length > 0 ? planName : "Subscription";

  const textBody = [
    `Hello,`,
    ``,
    `Your subscription is now active.`,
    ``,
    `Plan: ${safePlanName}`,
    `Amount paid: ${paidAmount}`,
    `Start date: ${startDateLabel}`,
    `Next renewal: ${renewalDateLabel}`,
    ``,
    `Manage subscription: ${manageUrl}`,
    ``,
    `Thank you,`,
    `Echo4 Billing`,
  ].join("\n");

  const htmlBody = renderBillingEmailHtml({
    eyebrow: "Subscription",
    title: "Subscription Confirmed",
    subtitle: "Your subscription is active. You can manage renewal anytime.",
    rows: [
      { label: "Plan", value: safePlanName },
      { label: "Amount paid", value: paidAmount },
      { label: "Start date", value: startDateLabel },
      { label: "Next renewal", value: renewalDateLabel },
    ],
    ctaLabel: "Manage subscription",
    ctaUrl: manageUrl,
  });

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: senderEmail,
      to: [toEmail],
      subject: `Subscription confirmed - ${safePlanName}`,
      html: htmlBody,
      text: textBody,
    }),
  });

  if (!response.ok) {
    const responseText = await response.text();
    throw new Error(
      `Failed to send subscription email (${response.status}): ${responseText}`
    );
  }
};

export const sendCreditPackReceiptEmail = async ({
  toEmail,
  packName,
  creditsGranted,
  totalCredits,
  amountCents,
  currency,
  expiresAt,
  manageUrl,
}: CreditPackEmailPayload) => {
  const resendApiKey = process.env.RESEND_API_KEY ?? null;
  const senderEmail = process.env.BILLING_FROM_EMAIL ?? DEFAULT_FROM_EMAIL;

  if (!toEmail) {
    throw new Error("Missing recipient email for credit pack receipt.");
  }

  if (!resendApiKey) {
    throw new Error("Missing RESEND_API_KEY for credit pack receipt email.");
  }

  assertValidSenderEmail(senderEmail);
  assertValidRecipientEmail(toEmail, "credit pack receipt");

  const paidAmount = formatCurrencyAmount(amountCents, currency);
  const expirationDateLabel = formatDate(expiresAt);
  const safePackName = packName.trim().length > 0 ? packName : "Credit Pack";
  const safeGranted = Number.isFinite(creditsGranted) ? Math.max(0, creditsGranted) : 0;
  const safeTotal = Number.isFinite(totalCredits) ? Math.max(0, totalCredits) : 0;

  const textBody = [
    `Hello,`,
    ``,
    `Your credit purchase has been confirmed.`,
    ``,
    `Pack: ${safePackName}`,
    `Amount paid: ${paidAmount}`,
    `Credits added: ${safeGranted}`,
    `Total available credits: ${safeTotal}`,
    `Credits expiration date: ${expirationDateLabel}`,
    ``,
    `Manage account: ${manageUrl}`,
    ``,
    `Thank you,`,
    `Echo4 Billing`,
  ].join("\n");

  const htmlBody = renderBillingEmailHtml({
    eyebrow: "AI Credits",
    title: "Credits Purchase Confirmed",
    subtitle: "Your credits are now available and ready for use.",
    rows: [
      { label: "Pack", value: safePackName },
      { label: "Amount paid", value: paidAmount },
      { label: "Credits added", value: String(safeGranted) },
      { label: "Total available credits", value: String(safeTotal) },
      { label: "Credits expiration date", value: expirationDateLabel },
    ],
    ctaLabel: "Manage account",
    ctaUrl: manageUrl,
  });

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: senderEmail,
      to: [toEmail],
      subject: `Credits purchase confirmed - ${safePackName}`,
      html: htmlBody,
      text: textBody,
    }),
  });

  if (!response.ok) {
    const responseText = await response.text();
    throw new Error(
      `Failed to send credit pack email (${response.status}): ${responseText}`
    );
  }
};

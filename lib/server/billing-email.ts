const DEFAULT_FROM_EMAIL = "billing@echo4.ai";

type SubscriptionEmailPayload = {
  toEmail: string;
  planName: string;
  amountCents: number | null;
  currency: string | null;
  periodStart: string | null;
  renewalDate: string | null;
  manageUrl: string;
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

  if (!toEmail || !resendApiKey) {
    return;
  }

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

  const htmlBody = `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;line-height:1.5">
      <h2 style="margin:0 0 12px 0">Subscription Confirmed</h2>
      <p style="margin:0 0 14px 0">Your subscription is now active.</p>
      <table style="border-collapse:collapse">
        <tr><td style="padding:4px 12px 4px 0"><strong>Plan</strong></td><td style="padding:4px 0">${safePlanName}</td></tr>
        <tr><td style="padding:4px 12px 4px 0"><strong>Amount paid</strong></td><td style="padding:4px 0">${paidAmount}</td></tr>
        <tr><td style="padding:4px 12px 4px 0"><strong>Start date</strong></td><td style="padding:4px 0">${startDateLabel}</td></tr>
        <tr><td style="padding:4px 12px 4px 0"><strong>Next renewal</strong></td><td style="padding:4px 0">${renewalDateLabel}</td></tr>
      </table>
      <p style="margin:16px 0 0 0">
        <a href="${manageUrl}" style="color:#0ea5e9;text-decoration:none">Manage your subscription</a>
      </p>
    </div>
  `;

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


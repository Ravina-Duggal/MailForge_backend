export function buildCampaignResultsCsv(campaign, statusFilter = null) {
  const headers = [
    "Name",
    "Email",
    "Title",
    "Company",
    "Status",
    "Error",
    "Sent At",
    "Opened At",
    "Replied At",
    "Bounced At"
  ];

  let recipients = campaign.recipients;
  
  if (statusFilter) {
    recipients = recipients.filter(r => r.status === statusFilter);
  }

  const rows = recipients.map((recipient) => {
    return [
      recipient.name,
      recipient.email,
      recipient.title,
      recipient.company,
      recipient.status,
      recipient.error || "",
      recipient.sentAt || "",
      recipient.openedAt || "",
      recipient.repliedAt || "",
      recipient.bouncedAt || ""
    ]
      .map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`)
      .join(",");
  });

  return [headers.join(","), ...rows].join("\n");
}

export function buildDuplicatesCsv(duplicateEmails) {
  const headers = ["Email", "Status"];
  const rows = duplicateEmails.map(email => `"${email}","Duplicate"`);
  return [headers.join(","), ...rows].join("\n");
}


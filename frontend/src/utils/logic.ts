export function formatDateTimeFr(iso: string | undefined | null): string {
  if (!iso) return "—";
  const normalized = iso.includes(" ") && !iso.includes("T") ? iso.replace(" ", "T") : iso;
  const d = new Date(normalized);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("fr-FR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTimeFr(iso: string | undefined | null): string {
  if (!iso) return "—";
  const normalized = iso.includes(" ") && !iso.includes("T") ? iso.replace(" ", "T") : iso;
  const d = new Date(normalized);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function statusLabelFr(status: string): string {
  switch (status) {
    case "present":
      return "Présent";
    case "late":
      return "En retard";
    case "absent":
      return "Absent";
    case "planned":
      return "Planifiée";
    case "open":
      return "Ouverte";
    case "closed":
      return "Clôturée";
    case "pending":
      return "En attente";
    case "accepted":
      return "Acceptée";
    case "rejected":
      return "Refusée";
    default:
      return status;
  }
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (val: string | number) => {
    const s = String(val ?? "");
    if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes(";")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csvContent =
    "\uFEFF" +
    [headers.map(escape).join(";"), ...rows.map((r) => r.map(escape).join(";"))].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

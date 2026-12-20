import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { SessionRosterResponse } from "@/types/models";
import { formatDateTimeFr, formatTimeFr, statusLabelFr } from "./logic";

// Client-side offline PDF export for a session attendance sheet (P1-F19, P1-B03, P1-B04)
export function exportSessionAttendancePdf(data: SessionRosterResponse) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const s = data.session;

  doc.setFontSize(16);
  doc.text("ENSA Safi — Feuille de présence", 14, 18);

  doc.setFontSize(10);
  doc.text(`Module : ${s.module.code} — ${s.module.label}`, 14, 27);
  doc.text(`Séance : ${s.title}`, 14, 33);
  doc.text(`Groupe : ${s.group.code} (${s.group.label})`, 14, 39);
  doc.text(`Horaires : ${formatDateTimeFr(s.startTime)} -> ${formatDateTimeFr(s.endTime)}`, 14, 45);
  doc.text(
    `Totaux : ${data.counts.checkedInCount} présent(s) (${data.counts.presentCount} à l'heure, ${data.counts.lateCount} en retard) / ${data.counts.totalStudents} inscrits — ${data.counts.absentCount} absent(s)`,
    14,
    51
  );

  const rows = data.roster.map((r, idx) => [
    String(idx + 1),
    r.name,
    r.email,
    r.attendance ? statusLabelFr(r.attendance.status) : "Absent",
    r.attendance ? formatTimeFr(r.attendance.checkedAt) : "—",
    r.attendance ? r.attendance.method.toUpperCase() : "—",
  ]);

  autoTable(doc, {
    startY: 57,
    head: [["#", "Nom complet", "E-mail", "Statut", "Heure serveur", "Méthode"]],
    body: rows,
    styles: { fontSize: 9, cellPadding: 2.5 },
    headStyles: { fillColor: [24, 68, 128] },
  });

  const safeTitle = s.title.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 32);
  doc.save(`presence_${s.group.code}_${safeTitle}.pdf`);
}

// Bonus P1-F35: Export PDF of complete module summary
export function exportModuleReportPdf(summary: {
  module: { code: string; label: string; semester?: string };
  denominatorRule: string;
  sessionsCount: number;
  students: {
    name: string;
    email: string;
    groupCode: string;
    attendedCount: number;
    totalSessions: number;
    lateCount: number;
    rate: number;
  }[];
}) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  doc.setFontSize(16);
  doc.text("ENSA Safi — Bilan d'assiduité du module", 14, 18);

  doc.setFontSize(10);
  doc.text(`Module : ${summary.module.code} — ${summary.module.label}`, 14, 27);
  doc.text(`Séances comptabilisées : ${summary.sessionsCount}`, 14, 33);
  doc.text(`Règle : ${summary.denominatorRule}`, 14, 39);

  const rows = summary.students.map((st, idx) => [
    String(idx + 1),
    st.name,
    st.groupCode,
    `${st.attendedCount} / ${st.totalSessions}`,
    String(st.lateCount),
    `${st.rate} %`,
  ]);

  autoTable(doc, {
    startY: 46,
    head: [["#", "Étudiant", "Groupe", "Présences", "Retards", "Taux"]],
    body: rows,
    styles: { fontSize: 9, cellPadding: 2.5 },
    headStyles: { fillColor: [24, 68, 128] },
  });

  doc.save(`bilan_${summary.module.code}.pdf`);
}

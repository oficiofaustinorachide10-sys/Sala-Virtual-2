import type { jsPDF as JsPdfType } from 'jspdf';
import type { AttendanceRecord } from '../shared/types';
import { formatDateOnly, formatTimeOnly } from './timeUtils';

export interface AttendancePdfSession {
  discipline: string;
  lessonNumber: number;
  scheduledAtMs: number;
  teacherName: string;
  roomId: string;
  records: AttendanceRecord[];
}

function generateOwnerPassword(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function drawCheckIcon(doc: JsPdfType, cx: number, cy: number, r: number) {
  doc.setDrawColor(5, 150, 105);
  doc.setLineWidth(0.7);
  doc.line(cx - r * 0.65, cy + r * 0.05, cx - r * 0.12, cy + r * 0.62);
  doc.line(cx - r * 0.12, cy + r * 0.62, cx + r * 0.78, cy - r * 0.52);
}

function drawCrossIcon(doc: JsPdfType, cx: number, cy: number, r: number) {
  doc.setDrawColor(220, 38, 38);
  doc.setLineWidth(0.7);
  doc.line(cx - r * 0.55, cy - r * 0.55, cx + r * 0.55, cy + r * 0.55);
  doc.line(cx + r * 0.55, cy - r * 0.55, cx - r * 0.55, cy + r * 0.55);
}

export async function downloadProtectedAttendancePdf(session: AttendancePdfSession): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const ownerPassword = generateOwnerPassword();

  // Protected PDF: opens without password to view/print, blocks editing, modifying, and copying
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    encryption: {
      userPassword: '',
      ownerPassword,
      userPermissions: ['print'],
    },
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;

  const sortedRecords = [...session.records].sort((a, b) => {
    if (a.present !== b.present) return a.present ? -1 : 1;
    return a.studentName.localeCompare(b.studentName, 'pt-BR');
  });

  const presentCount = sortedRecords.filter((r) => r.present).length;
  const absentCount = sortedRecords.length - presentCount;

  const drawHeader = (pageNum: number) => {
    // Top navy accent band
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 32, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.text('AulaViva', marginX, 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(186, 230, 253);
    doc.text('LISTA OFICIAL DE PRESENÇA · DOCUMENTO PROTEGIDO', marginX, 20);

    doc.setTextColor(226, 232, 240);
    doc.setFontSize(8.5);
    doc.text(`Página ${pageNum}`, pageWidth - marginX, 13, { align: 'right' });
    doc.text(`Sala: ${session.roomId}`, pageWidth - marginX, 20, { align: 'right' });

    // Metadata box
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, 38, contentWidth, 28, 2, 2, 'FD');

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.text(`${session.discipline} — Aula ${session.lessonNumber}`, marginX + 5, 47);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Professor(a): ${session.teacherName}`, marginX + 5, 55);
    doc.text(
      `Data: ${formatDateOnly(session.scheduledAtMs)} às ${formatTimeOnly(session.scheduledAtMs)}`,
      marginX + 5,
      61.5
    );

    // Summary stats on right
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(5, 150, 105);
    doc.text(`Presentes (>= 10 min): ${presentCount}`, pageWidth - marginX - 5, 50, {
      align: 'right',
    });
    doc.setTextColor(220, 38, 38);
    doc.text(`Ausentes (< 10 min): ${absentCount}`, pageWidth - marginX - 5, 56, {
      align: 'right',
    });
    doc.setTextColor(71, 85, 105);
    doc.text(`Total de registros: ${sortedRecords.length}`, pageWidth - marginX - 5, 62, {
      align: 'right',
    });
  };

  const drawTableHeader = (y: number) => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, y, contentWidth, 9, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text('#', marginX + 3, y + 6);
    doc.text('NOME DO ALUNO', marginX + 12, y + 6);
    doc.text('SITUAÇÃO', marginX + 112, y + 6);
    doc.text('TEMPO NA AULA', pageWidth - marginX - 4, y + 6, { align: 'right' });
  };

  const drawFooter = () => {
    const generatedAt = new Date().toLocaleString('pt-BR');
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(marginX, pageHeight - 16, pageWidth - marginX, pageHeight - 16);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Critério automático: presença confirmada após 10 minutos de permanência na aula. Gerado em ${generatedAt}.`,
      marginX,
      pageHeight - 10
    );
    doc.text('Edição bloqueada (PDF protegido)', pageWidth - marginX, pageHeight - 10, {
      align: 'right',
    });
  };

  let currentPage = 1;
  drawHeader(currentPage);

  let y = 73;
  drawTableHeader(y);
  y += 9;

  if (sortedRecords.length === 0) {
    doc.setDrawColor(226, 232, 240);
    doc.rect(marginX, y, contentWidth, 16, 'S');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Nenhum aluno registrou interação nesta aula até o momento.',
      pageWidth / 2,
      y + 10,
      { align: 'center' }
    );
  } else {
    sortedRecords.forEach((record, index) => {
      if (y + 10 > pageHeight - 22) {
        drawFooter();
        doc.addPage();
        currentPage += 1;
        drawHeader(currentPage);
        y = 73;
        drawTableHeader(y);
        y += 9;
      }

      if (index % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, contentWidth, 9.5, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(marginX, y + 9.5, pageWidth - marginX, y + 9.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(String(index + 1), marginX + 3, y + 6.2);

      // Student name: dark slate when present, RED when < 10 min
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      if (record.present) {
        doc.setTextColor(15, 23, 42);
      } else {
        doc.setTextColor(220, 38, 38);
      }
      const cleanName = record.studentName.slice(0, 48);
      doc.text(cleanName, marginX + 12, y + 6.2);

      // Status icon + text
      if (record.present) {
        drawCheckIcon(doc, marginX + 114.5, y + 4.8, 2.3);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(5, 150, 105);
        doc.text('Presente', marginX + 119, y + 6.2);
      } else {
        drawCrossIcon(doc, marginX + 114.5, y + 4.8, 2);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(220, 38, 38);
        doc.text('Ausente (< 10 min)', marginX + 119, y + 6.2);
      }

      // Minutes
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(record.present ? 5 : 220, record.present ? 150 : 38, record.present ? 105 : 38);
      doc.text(`${record.totalMinutes} min`, pageWidth - marginX - 4, y + 6.2, {
        align: 'right',
      });

      y += 9.5;
    });
  }

  drawFooter();

  const safeDiscipline = session.discipline
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'disciplina';

  doc.save(`presenca-${safeDiscipline}-aula-${session.lessonNumber}.pdf`);
}

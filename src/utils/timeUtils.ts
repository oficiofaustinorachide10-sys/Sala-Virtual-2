export function normalizeDisciplineKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'disciplina';
}

export function formatScheduledDate(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateOnly(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatTimeOnly(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export interface CountdownInfo {
  label: string;
  state: 'upcoming' | 'soon' | 'live' | 'past';
  shortUnit: string;
}

export function formatCountdown(scheduledAtMs: number, nowMs: number = Date.now()): CountdownInfo {
  const diffMs = scheduledAtMs - nowMs;

  if (diffMs <= 0) {
    const elapsedMin = Math.floor(Math.abs(diffMs) / 60000);
    if (elapsedMin <= 180) {
      return {
        label: elapsedMin < 1 ? 'Começa agora' : `Iniciada há ${elapsedMin} min`,
        state: 'live',
        shortUnit: 'Ao vivo',
      };
    }
    return {
      label: `Realizada em ${formatDateOnly(scheduledAtMs)}`,
      state: 'past',
      shortUnit: 'Encerrada',
    };
  }

  const totalMinutes = Math.ceil(diffMs / 60000);
  if (totalMinutes < 60) {
    return {
      label: totalMinutes === 1 ? 'Falta 1 minuto' : `Faltam ${totalMinutes} minutos`,
      state: totalMinutes <= 15 ? 'soon' : 'upcoming',
      shortUnit: `${totalMinutes} min`,
    };
  }

  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    const hLabel = totalHours === 1 ? '1 hora' : `${totalHours} horas`;
    const mLabel = remMinutes > 0 ? ` e ${remMinutes} min` : '';
    return {
      label: `Faltam ${hLabel}${mLabel}`,
      state: totalHours <= 2 ? 'soon' : 'upcoming',
      shortUnit: `${totalHours}h${remMinutes > 0 ? ` ${remMinutes}m` : ''}`,
    };
  }

  const totalDays = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (totalDays < 30) {
    const dLabel = totalDays === 1 ? '1 dia' : `${totalDays} dias`;
    const hPart = totalDays < 7 && remHours > 0 ? ` e ${remHours}h` : '';
    return {
      label: totalDays === 1 ? `Falta ${dLabel}${hPart}` : `Faltam ${dLabel}${hPart}`,
      state: 'upcoming',
      shortUnit: totalDays === 1 ? '1 dia' : `${totalDays} dias`,
    };
  }

  const months = Math.floor(totalDays / 30);
  const remDays = totalDays % 30;
  const mText = months === 1 ? '1 mês' : `${months} meses`;
  const dText = remDays > 0 ? (remDays === 1 ? ' e 1 dia' : ` e ${remDays} dias`) : '';
  return {
    label: months === 1 ? `Falta ${mText}${dText}` : `Faltam ${mText}${dText}`,
    state: 'upcoming',
    shortUnit: mText,
  };
}

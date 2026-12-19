import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

export const calendarMonthSchema = z.object({
  name: z.string().trim().min(1).max(60),
  days: z.number().int().min(1).max(1000),
});

export const calendarConfigSchema = z.object({
  yearZeroLabel: z.string().trim().min(1).max(100).default('Ano Zero'),
  beforeZeroSuffix: z.string().trim().min(1).max(20).default('A.C.'),
  afterZeroSuffix: z.string().trim().min(1).max(20).default('D.C.'),
  months: z
    .array(calendarMonthSchema)
    .min(1, 'O calendário deve ter ao menos 1 mês.')
    .max(36, 'O calendário suporta no máximo 36 meses.'),
});

export type CalendarConfig = z.infer<typeof calendarConfigSchema>;

export const DEFAULT_WORLD_CALENDAR: CalendarConfig = {
  yearZeroLabel: 'Ano da Convergência',
  beforeZeroSuffix: 'A.C.',
  afterZeroSuffix: 'D.C.',
  months: [
    { name: 'Alvorada', days: 30 },
    { name: 'Geada', days: 30 },
    { name: 'Despertar', days: 30 },
    { name: 'Floração', days: 30 },
    { name: 'Solstício', days: 30 },
    { name: 'Brasa', days: 30 },
    { name: 'Colheita', days: 30 },
    { name: 'Crepúsculo', days: 30 },
    { name: 'Névoa', days: 30 },
    { name: 'Cinzas', days: 30 },
    { name: 'Sombra', days: 30 },
    { name: 'Véspera', days: 35 },
  ],
};

export function parseCalendarConfig(raw: unknown): CalendarConfig {
  const parsed = calendarConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new BadRequestException(`Configuração de calendário inválida: ${details}`);
  }
  return parsed.data;
}

export function validateDateAgainstCalendar(
  calendar: CalendarConfig,
  month?: number | null,
  day?: number | null,
): void {
  if (day !== undefined && day !== null && (month === undefined || month === null)) {
    throw new BadRequestException('Informe o mês ao especificar o dia.');
  }

  if (month !== undefined && month !== null) {
    if (month < 1 || month > calendar.months.length) {
      throw new BadRequestException(
        `Mês ${month} inválido para o calendário do mundo (1..${calendar.months.length}).`,
      );
    }

    if (day !== undefined && day !== null) {
      const monthDef = calendar.months[month - 1];
      if (day < 1 || day > monthDef.days) {
        throw new BadRequestException(
          `Dia ${day} inválido para o mês "${monthDef.name}" (1..${monthDef.days}).`,
        );
      }
    }
  }
}

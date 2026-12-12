/** Zeiträume, in denen eine Saison-Kachel sichtbar ist (Datum des Handys). */
export type Season = 'weihnachten' | 'silvester' | 'karneval' | 'sommer' | 'halloween';

/** Ostersonntag (Gaußsche Osterformel in der Fassung von Meeus/Butcher). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return new Date(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

export function isInSeason(season: Season, date: Date): boolean {
  const [month, day] = [date.getMonth() + 1, date.getDate()];
  switch (season) {
    case 'weihnachten':
      return month === 12 && day <= 26;
    case 'silvester':
      return (month === 12 && day >= 27) || (month === 1 && day === 1);
    case 'karneval': {
      // 1. Januar bis einschließlich Aschermittwoch (46 Tage vor Ostersonntag).
      const end = easterSunday(date.getFullYear());
      end.setDate(end.getDate() - 45);
      return date < end;
    }
    case 'sommer':
      return month >= 6 && month <= 8;
    case 'halloween':
      return month === 10;
  }
}

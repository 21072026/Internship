// Draft content for internship completion certificates & reference letters
// (#813). Client-safe (no Prisma) — mirrors the localized, code-owned catalog
// pattern already used for document templates (src/lib/templates.ts): a
// starter markdown-lite body (the same constrained subset renderTemplate.ts
// understands) that the admin/mentor previews and edits before generating a
// PDF. Not persisted anywhere until the server renders and stores it.

/** The list filter: completed, and the mentee has no certificate yet. */
export const CERTIFICATE_MISSING_FILTER = 'certificate-missing';

/** One PDF each, so a longer selection goes in several calls. */
export const CERTIFICATES_PER_CALL = 10;

export type CertificateVariant = 'CERTIFICATE' | 'REFERENCE_LETTER';
export type CertLocale = 'en' | 'tr' | 'de';

export interface CertificateVars {
  menteeName: string;
  mentorName: string;
  companyName: string | null;
  startDate: string;
  endDate: string;
  duration: string;
  skills: string[];
}

const CERT_TITLE: Record<CertLocale, string> = {
  en: 'Internship Completion Certificate',
  tr: 'Staj Tamamlama Belgesi',
  de: 'Praktikumsbescheinigung',
};

const REF_TITLE: Record<CertLocale, string> = {
  en: 'Reference Letter',
  tr: 'Referans Mektubu',
  de: 'Referenzschreiben',
};

export function certificateTitle(variant: CertificateVariant, locale: CertLocale): string {
  return variant === 'CERTIFICATE' ? CERT_TITLE[locale] : REF_TITLE[locale];
}

// A date field holds a calendar day, so it is read and printed in UTC: west of it
// the local reading would put the day before into a signed document.
function fmt(iso: string, locale: CertLocale): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(locale === 'en' ? 'en-GB' : locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

const DAY_MS = 86_400_000;

/** `months` after the day, held to the last day of a shorter month. */
function monthsAfter(day: Date, months: number): number {
  const first = Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + months, 1);
  const last = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + months + 1, 0)).getUTCDate();
  return first + (Math.min(day.getUTCDate(), last) - 1) * DAY_MS;
}

const UNITS: Record<CertLocale, { month: [string, string]; day: [string, string]; and: string }> = {
  en: { month: ['month', 'months'], day: ['day', 'days'], and: ' and ' },
  tr: { month: ['ay', 'ay'], day: ['gün', 'gün'], and: ' ' },
  de: { month: ['Monat', 'Monate'], day: ['Tag', 'Tage'], and: ' und ' },
};

// "3 months", "1 ay 14 gün", "26 Tage": the last day counts, so 1 March to 31 May
// is three months, and an internship shorter than a month is given in days.
// Empty when a date is missing or the end lies before the start.
export function formatDuration(startIso: string, endIso: string, locale: CertLocale): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';
  const after = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() + 1);
  if (after <= monthsAfter(start, 0)) return '';
  let months = 0;
  while (monthsAfter(start, months + 1) <= after) months += 1;
  const days = Math.round((after - monthsAfter(start, months)) / DAY_MS);
  const u = UNITS[locale];
  const say = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;
  return [months ? say(months, u.month) : '', days ? say(days, u.day) : ''].filter(Boolean).join(u.and);
}

export function buildCertificateBody(v: CertificateVars, locale: CertLocale): string {
  const company = v.companyName;
  const skillsBlock = v.skills.length
    ? {
        en: `\n## Skills demonstrated\n${v.skills.join(', ')}\n`,
        tr: `\n## Gösterilen beceriler\n${v.skills.join(', ')}\n`,
        de: `\n## Gezeigte Fähigkeiten\n${v.skills.join(', ')}\n`,
      }[locale]
    : '';

  if (locale === 'tr') {
    return `**${v.menteeName}**, ${fmt(v.startDate, locale)} – ${fmt(v.endDate, locale)} tarihleri arasında${company ? ` **${company}** bünyesinde` : ''} staj programını başarıyla tamamlamıştır.

Staj süresi: **${v.duration}**${skillsBlock}
Bu belge, yukarıda belirtilen stajın tamamlandığını onaylamak amacıyla düzenlenmiştir.`;
  }
  if (locale === 'de') {
    return `Wir bestätigen, dass **${v.menteeName}** vom ${fmt(v.startDate, locale)} bis zum ${fmt(v.endDate, locale)}${company ? ` ein Praktikum bei **${company}**` : ' ein Praktikum'} erfolgreich abgeschlossen hat.

Praktikumsdauer: **${v.duration}**${skillsBlock}
Diese Bescheinigung wird zur Bestätigung des oben genannten Praktikums ausgestellt.`;
  }
  return `This is to certify that **${v.menteeName}** has successfully completed an internship${company ? ` at **${company}**` : ''} from ${fmt(v.startDate, locale)} to ${fmt(v.endDate, locale)}.

Duration: **${v.duration}**${skillsBlock}
This certificate is issued to confirm the completion of the internship described above.`;
}

// What only the author knows. A letter still holding one of these must not be signed.
const GAPS = {
  en: ['[two or three tasks]', '[a project and what came of it]', '[how: e.g. carefully, independently and on time]', '[how: e.g. friendly, reliable and open to feedback]'],
  tr: ['[iki üç iş]', '[bir proje ve sonucu]', '[nasıl: örneğin özenle, bağımsız ve zamanında]', '[nasıl: örneğin güler yüzlü, güvenilir ve geri bildirime açık]'],
  de: ['[zwei, drei Aufgaben]', '[ein Projekt und sein Ergebnis]', '[wie: z. B. sorgfältig, selbstständig und termingerecht]', '[wie: z. B. freundlich, zuverlässig und offen für Rückmeldungen]'],
} satisfies Record<CertLocale, string[]>;

/** The draft still holds a gap its author has to fill; it must not reach the signed letter. */
export function hasAuthorNote(body: string): boolean {
  return Object.values(GAPS).flat().some((gap) => body.includes(gap));
}

// The five parts of a reference letter (who and when, tasks, performance,
// conduct, closing), as on the public sample /templates/internship-reference-letter.
// What we know is filled in; the judgement is a gap, never a compliment of ours.
// The signature comes from the PDF, so the body does not repeat the name.
export function buildReferenceLetterBody(v: CertificateVars, locale: CertLocale): string {
  const [tasks, project, work, conduct] = GAPS[locale];
  const from = fmt(v.startDate, locale);
  const to = fmt(v.endDate, locale);
  const skills = v.skills.join(', ');
  if (locale === 'tr') {
    return `**${v.menteeName}** ile ${from} – ${to} tarihleri arasında${v.companyName ? ` ${v.companyName} bünyesinde` : ''} birlikte çalıştım.

Bu sürede başlıca şu işlerde görev aldı: ${tasks}. Özellikle öne çıkan çalışması: ${project}.${skills ? ` Kullandığı beceriler: ${skills}.` : ''}

Çalışma biçimi: ${work}.

Ekip ve iş ortaklarıyla ilişkisi: ${conduct}.

Kendisini sonraki adımları için tavsiye eder, emeği için teşekkür eder ve başarılar dilerim.`;
  }
  if (locale === 'de') {
    return `**${v.menteeName}** hat vom ${from} bis zum ${to}${v.companyName ? ` bei ${v.companyName}` : ''} mit mir zusammengearbeitet.

Zu den Aufgaben gehörten vor allem ${tasks}. Besonders hervorzuheben ist ${project}.${skills ? ` Eingesetzte Fähigkeiten: ${skills}.` : ''}

Die Arbeitsweise war ${work}.

Im Umgang mit dem Team und mit Kundinnen und Kunden war ${v.menteeName} ${conduct}.

Ich danke ${v.menteeName} für die gute Zusammenarbeit, empfehle ${v.menteeName} für die nächsten Schritte und wünsche weiterhin viel Erfolg.`;
  }
  return `**${v.menteeName}** worked with me from ${from} to ${to}${v.companyName ? ` at ${v.companyName}` : ''}.

The main tasks were ${tasks}. One piece of work stands out: ${project}.${skills ? ` Skills used: ${skills}.` : ''}

${v.menteeName} worked ${work}.

With the team and with clients, ${v.menteeName} was ${conduct}.

I thank ${v.menteeName} for the good work, recommend them for their next steps and wish them every success.`;
}

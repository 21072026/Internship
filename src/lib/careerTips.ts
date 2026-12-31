import type { Locale } from '@/i18n/config';
import { NEWSLETTER_TEMPLATES, type NewsletterTemplate, type NewsletterTopic } from '@/lib/newsletterContent';

/**
 * /career-tips — the curated career issues of the newsletter library, readable
 * without an account. The text has ONE source, `newsletterContent.ts`; this
 * module adds only what a web page needs and a mail does not: the words
 * somebody types into a search engine, and the frame around the issue.
 *
 * Only the library we ship is public. An issue an organisation wrote or
 * changed lives in its own `Newsletter` row and never comes here.
 *
 * Read on the server only: it carries every issue in every language.
 */

/** The page title of each issue. A new issue in the library needs one: the unit test names it. */
export const TIP_TITLES: Readonly<Record<string, Record<Locale, string>>> = {
  'cv-first-six-seconds': { en: 'CV tips: what the first third must show', tr: 'CV ipuçları: ilk üçte birde ne olmalı', de: 'Lebenslauf-Tipps: Das obere Drittel zählt' },
  'cv-impact-bullets': { en: 'CV bullet points: results, not duties', tr: 'CV maddeleri: görev değil, sonuç yazmak', de: 'Lebenslauf: Ergebnisse statt Aufgaben schreiben' },
  'interview-star': { en: 'STAR method: an interview answer in 90 seconds', tr: 'STAR tekniği: 90 saniyelik mülakat yanıtı', de: 'STAR-Methode: Antwort im Vorstellungsgespräch' },
  'interview-tell-me-about-yourself': { en: '“Tell me about yourself”: a 45-second answer', tr: '“Kendinden bahset”: 45 saniyelik yanıt', de: '„Erzähl von dir“: die Antwort in 45 Sekunden' },
  'interview-your-questions': { en: 'Questions to ask in a job interview', tr: 'Mülakatta senin soracağın sorular', de: 'Eigene Fragen im Vorstellungsgespräch' },
  'linkedin-tune-up': { en: 'LinkedIn profile for students in 20 minutes', tr: 'Öğrenciler için LinkedIn profili: 20 dakika', de: 'LinkedIn-Profil für Studierende in 20 Minuten' },
  'portfolio-three-projects': { en: 'Developer portfolio: three projects are enough', tr: 'Yazılımcı portfolyosu: üç proje yeter', de: 'Entwickler-Portfolio: Drei Projekte genügen' },
  'follow-up-24-hours': { en: 'Follow-up message after an interview', tr: 'Mülakat sonrası teşekkür mesajı', de: 'Nachricht nach dem Vorstellungsgespräch' },
  'first-week-internship': { en: 'The first week of an internship: what to do', tr: 'Stajın ilk haftası: ne yapmalı', de: 'Erste Woche im Praktikum: Darauf kommt es an' },
  'cold-outreach': { en: 'A cold message for an internship that gets answered', tr: 'Staj için yanıt alan ilk mesaj nasıl yazılır', de: 'Kaltnachricht fürs Praktikum richtig schreiben' },
};

export const CAREER_TIPS: readonly NewsletterTemplate[] = NEWSLETTER_TEMPLATES;

export const TIP_TOPICS: readonly NewsletterTopic[] = ['cv', 'profile', 'search', 'interview', 'internship'];

export const tipPath = (key: string) => `/career-tips/${key}`;

export const findTip = (key: string) => CAREER_TIPS.find((tip) => tip.key === key) ?? null;

/** The tips to read next: the same topic first, then the rest of the library after this one. */
export function tipsAfter(tip: NewsletterTemplate, count = 3): NewsletterTemplate[] {
  const at = CAREER_TIPS.indexOf(tip);
  const rest = [...CAREER_TIPS.slice(at + 1), ...CAREER_TIPS.slice(0, at)];
  return [...rest.filter((o) => o.topic === tip.topic), ...rest.filter((o) => o.topic !== tip.topic)].slice(0, count);
}

interface TipLabels {
  nav: string;
  indexTitle: string;
  indexLead: string;
  topics: Record<NewsletterTopic, string>;
  action: string;
  mentor: string;
  next: string;
  all: string;
  programme: string;
  programmeBody: string;
  programmeLink: string;
}

export const TIP_LABELS: Record<Locale, TipLabels> = {
  en: {
    nav: 'Career tips',
    indexTitle: 'Career tips for internships and first jobs',
    indexLead: 'One idea per page: a CV, a profile, an interview, a first week. Each takes two minutes to read and ends with one thing to do tonight.',
    topics: { cv: 'Your CV', profile: 'Profile and portfolio', search: 'Finding a place', interview: 'The interview', internship: 'During the internship' },
    action: 'Do this today',
    mentor: 'If you are the mentor',
    next: 'Read next',
    all: 'All career tips',
    programme: 'You run an internship or mentoring programme?',
    programmeBody: 'These tips are part of the product: ready-made newsletter issues in English, Turkish and German that you send to your mentees and mentors, by hand or on a schedule, each in the reader’s own language.',
    programmeLink: 'See the mentoring software',
  },
  tr: {
    nav: 'Kariyer ipuçları',
    indexTitle: 'Staj ve ilk iş için kariyer ipuçları',
    indexLead: 'Her sayfada tek bir fikir: CV, profil, mülakat, ilk hafta. Okuması iki dakika sürer ve bu akşam yapacağın tek bir işle biter.',
    topics: { cv: 'CV’n', profile: 'Profil ve portfolyo', search: 'Yer bulmak', interview: 'Mülakat', internship: 'Staj sırasında' },
    action: 'Bugün bunu yap',
    mentor: 'Mentor sensen',
    next: 'Sırada ne var',
    all: 'Bütün kariyer ipuçları',
    programme: 'Bir staj ya da mentorluk programı mı yürütüyorsunuz?',
    programmeBody: 'Bu ipuçları ürünün bir parçası: mentee ve mentorlarınıza elle ya da takvimle gönderebileceğiniz İngilizce, Türkçe ve Almanca hazır bülten sayıları. Herkes kendi dilinde alır.',
    programmeLink: 'Mentorluk yazılımına bakın',
  },
  de: {
    nav: 'Karriere-Tipps',
    indexTitle: 'Karriere-Tipps für Praktikum und ersten Job',
    indexLead: 'Eine Idee pro Seite: Lebenslauf, Profil, Vorstellungsgespräch, erste Woche. Zwei Minuten Lesezeit, und am Ende steht eine Sache, die du heute Abend tun kannst.',
    topics: { cv: 'Dein Lebenslauf', profile: 'Profil und Portfolio', search: 'Einen Platz finden', interview: 'Das Vorstellungsgespräch', internship: 'Im Praktikum' },
    action: 'Das machst du heute',
    mentor: 'Wenn du Mentorin oder Mentor bist',
    next: 'Lies als Nächstes',
    all: 'Alle Karriere-Tipps',
    programme: 'Sie leiten ein Praktikums- oder Mentoring-Programm?',
    programmeBody: 'Diese Tipps gehören zum Produkt: fertige Newsletter-Ausgaben auf Englisch, Türkisch und Deutsch, die Sie von Hand oder nach Zeitplan an Mentees und Mentoren schicken. Alle lesen sie in ihrer eigenen Sprache.',
    programmeLink: 'Zur Mentoring-Software',
  },
};

import type { Locale } from '@/i18n/config';
import type { LeadField, LeadRate } from '@/lib/leadCalculator';

/** The words of /lead-calculator. Read by the server page, which hands them to the calculator. */
export interface LeadCalculatorCopy {
  nav: string;
  title: string;
  /** Where nav and title together are too long for a search result. */
  metaTitle?: string;
  lead: string;
  description: string;
  inputs: string;
  example: string;
  fields: Record<LeadField, string>;
  hints: Record<LeadField, string>;
  result: string;
  leads: string;
  perDay: string;
  meetings: string;
  offers: string;
  customers: string;
  incomplete: string;
  leversTitle: string;
  levers: Record<LeadRate, string>;
  share: string;
  tipsTitle: string;
  tips: { t: string; d: string }[];
  product: string;
  productBody: string;
  productLink: string;
}

export const LEAD_CALCULATOR: Record<Locale, LeadCalculatorCopy> = {
  en: {
    nav: 'Lead calculator',
    title: 'How many leads do you need?',
    lead: 'Type your monthly revenue target and how many leads reach each step. You see how many new leads that takes, and which step is worth improving first.',
    description: 'Free lead calculator: from your revenue target and conversion rates to the number of new leads, meetings and offers a month. No sign-up.',
    inputs: 'Your figures',
    example: 'The figures are an example, not a benchmark. Replace them with your own.',
    fields: { target: 'Revenue target from new customers, per month (€)', value: 'Revenue per new customer (€)', meeting: 'Leads that agree to a meeting (%)', offer: 'Meetings that lead to an offer (%)', won: 'Offers that are accepted (%)' },
    hints: { target: 'Only what new customers should bring in.', value: 'The average of your last customers.', meeting: 'Of 100 new leads, how many take a call or a demo?', offer: 'Of 100 meetings, how many get an offer?', won: 'Of 100 offers, how many become customers?' },
    result: 'What it takes each month',
    leads: 'new leads',
    perDay: 'About {n} per working day ({days} a month)',
    meetings: 'Meetings',
    offers: 'Offers',
    customers: 'New customers',
    incomplete: 'Fill in every field with a number above zero. A rate is at most 100.',
    leversTitle: 'If one step gets {points} percentage points better',
    levers: { meeting: 'Leads to meetings, {to}', offer: 'Meetings to offers, {to}', won: 'Offers to customers, {to}' },
    share: 'The address of this page carries your figures: bookmark it, or send it to a colleague. Nothing is stored on our side.',
    tipsTitle: 'Before you plan with the number',
    tips: [
      { t: 'Count from your own list', d: 'Take the leads of the last three months and count how many reached each step. Ten real leads say more than an industry average.' },
      { t: 'Allow for the time between', d: 'A lead of this month is often a customer in two or three. Leads for a target in June are needed in spring.' },
      { t: 'Look at the leads that wait', d: 'Before buying more leads, call the ones without a next step. They cost nothing and count in the same calculation.' },
    ],
    product: 'See the real rates instead of guessing',
    productBody: 'The sales report shows how far new leads get, what was won and lost and why, and how long winning takes. The monthly target stands on the dashboard of each rep.',
    productLink: 'See the sales pipeline',
  },
  tr: {
    nav: 'Müşteri adayı hesaplayıcı',
    title: 'Kaç yeni müşteri adayına ihtiyacınız var?',
    metaTitle: 'Müşteri adayı hesaplayıcı: kaç aday gerekir?',
    lead: 'Aylık ciro hedefinizi ve adayların ne kadarının sonraki adıma geçtiğini yazın. Kaç yeni aday gerektiğini ve önce hangi adımı iyileştirmeye değdiğini görün.',
    description: 'Ücretsiz hesaplayıcı: ciro hedefinizden ve dönüşüm oranlarınızdan aylık yeni müşteri adayı, görüşme ve teklif sayısı. Kayıt gerekmez.',
    inputs: 'Rakamlarınız',
    example: 'Buradaki rakamlar örnektir, sektör ortalaması değildir. Kendi rakamlarınızı yazın.',
    fields: { target: 'Yeni müşterilerden aylık ciro hedefi (€)', value: 'Yeni müşteri başına ciro (€)', meeting: 'Görüşmeyi kabul eden adaylar (%)', offer: 'Teklife dönüşen görüşmeler (%)', won: 'Kabul edilen teklifler (%)' },
    hints: { target: 'Yalnızca yeni müşterilerden beklediğiniz tutar.', value: 'Son müşterilerinizin ortalaması.', meeting: '100 yeni adaydan kaçı telefon görüşmesi ya da demo yapıyor?', offer: '100 görüşmeden kaçına teklif gidiyor?', won: '100 tekliften kaçı müşteriye dönüşüyor?' },
    result: 'Her ay gereken',
    leads: 'yeni müşteri adayı',
    perDay: 'İş günü başına yaklaşık {n} (ayda {days} gün)',
    meetings: 'Görüşme',
    offers: 'Teklif',
    customers: 'Yeni müşteri',
    incomplete: 'Her alana sıfırdan büyük bir sayı yazın. Bir oran en çok 100 olabilir.',
    leversTitle: 'Tek bir adım {points} yüzde puanı iyileşirse',
    levers: { meeting: 'Adaydan görüşmeye, {to}', offer: 'Görüşmeden teklife, {to}', won: 'Tekliften müşteriye, {to}' },
    share: 'Bu sayfanın adresi rakamlarınızı taşır: yer imlerine ekleyin ya da bir iş arkadaşınıza gönderin. Bizde hiçbir şey saklanmaz.',
    tipsTitle: 'Bu sayıyla plan yapmadan önce',
    tips: [
      { t: 'Kendi listenizden sayın', d: 'Son üç ayın adaylarını alın ve kaçının hangi adıma ulaştığını sayın. On gerçek aday, bir sektör ortalamasından fazlasını söyler.' },
      { t: 'Aradaki süreyi hesaba katın', d: 'Bu ayın adayı çoğu zaman iki üç ay sonra müşteri olur. Haziran hedefinin adayları ilkbaharda gerekir.' },
      { t: 'Bekleyen adaylara bakın', d: 'Yeni aday satın almadan önce sıradaki adımı olmayanları arayın. Size bir maliyeti yoktur ve aynı hesaba girerler.' },
    ],
    product: 'Oranları tahmin etmek yerine görün',
    productBody: 'Satış raporu yeni adayların ne kadar ilerlediğini, neyin kazanılıp neyin neden kaybedildiğini ve kazanmanın ne kadar sürdüğünü gösterir. Aylık hedef her temsilcinin panosunda durur.',
    productLink: 'Satış hunisine bakın',
  },
  de: {
    nav: 'Lead-Rechner',
    title: 'Wie viele Leads brauchen Sie?',
    lead: 'Tragen Sie Ihr monatliches Umsatzziel ein und wie viele Leads den nächsten Schritt erreichen. Sie sehen, wie viele neue Leads das braucht und welcher Schritt sich zuerst zu verbessern lohnt.',
    description: 'Kostenloser Lead-Rechner: vom Umsatzziel und Ihren Abschlussquoten zur Zahl der neuen Leads, Termine und Angebote pro Monat. Ohne Anmeldung.',
    inputs: 'Ihre Zahlen',
    example: 'Die Zahlen sind ein Beispiel, kein Branchenwert. Ersetzen Sie sie durch Ihre eigenen.',
    fields: { target: 'Umsatzziel mit Neukunden pro Monat (€)', value: 'Umsatz pro Neukunde (€)', meeting: 'Leads, die einen Termin zusagen (%)', offer: 'Termine, die zu einem Angebot führen (%)', won: 'Angebote, die angenommen werden (%)' },
    hints: { target: 'Nur das, was neue Kunden bringen sollen.', value: 'Der Durchschnitt Ihrer letzten Kunden.', meeting: 'Wie viele von 100 neuen Leads nehmen ein Telefonat oder eine Demo an?', offer: 'Wie viele von 100 Terminen bekommen ein Angebot?', won: 'Wie viele von 100 Angeboten werden zu Kunden?' },
    result: 'Das braucht es jeden Monat',
    leads: 'neue Leads',
    perDay: 'Etwa {n} pro Arbeitstag ({days} im Monat)',
    meetings: 'Termine',
    offers: 'Angebote',
    customers: 'Neukunden',
    incomplete: 'Tragen Sie überall eine Zahl über null ein. Eine Quote ist höchstens 100.',
    leversTitle: 'Wenn ein einzelner Schritt um {points} Prozentpunkte besser wird',
    levers: { meeting: 'Vom Lead zum Termin, {to}', offer: 'Vom Termin zum Angebot, {to}', won: 'Vom Angebot zum Kunden, {to}' },
    share: 'Die Adresse dieser Seite enthält Ihre Zahlen: Speichern Sie sie als Lesezeichen oder schicken Sie sie weiter. Bei uns wird nichts gespeichert.',
    tipsTitle: 'Bevor Sie mit der Zahl planen',
    tips: [
      { t: 'Zählen Sie in Ihrer eigenen Liste', d: 'Nehmen Sie die Leads der letzten drei Monate und zählen Sie, wie viele welchen Schritt erreicht haben. Zehn echte Leads sagen mehr als ein Branchenschnitt.' },
      { t: 'Rechnen Sie die Zeit dazwischen ein', d: 'Ein Lead aus diesem Monat wird oft erst in zwei oder drei Monaten Kunde. Die Leads für das Juni-Ziel brauchen Sie im Frühjahr.' },
      { t: 'Sehen Sie nach, welche Leads warten', d: 'Rufen Sie zuerst die Leads ohne nächsten Schritt an, bevor Sie neue kaufen. Sie kosten nichts und zählen in derselben Rechnung.' },
    ],
    product: 'Die echten Quoten sehen statt schätzen',
    productBody: 'Der Vertriebsbericht zeigt, wie weit neue Leads kommen, was gewonnen und verloren wurde und warum, und wie lange ein Abschluss dauert. Das Monatsziel steht im Dashboard jeder Vertriebsperson.',
    productLink: 'Zur Vertriebspipeline',
  },
};

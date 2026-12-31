import type { Locale } from '@/i18n/config';
import { DEFAULT_AGREEMENT_BODY } from './mentoringAgreementDefault';

// The free templates (/templates/<slug>): a form somebody searches for before
// they know there is software for it. Printed, copied into a word processor, no
// account and no address asked for.
//
// Same rules as the solution pages (src/lib/solutions.ts): the copy lives here
// because it is long-form text of one server-rendered page, the reader is
// "Sie" / "siz", and nothing is claimed that is not so. A template says what it
// is not (an official form, legal advice). A slug is also a line in
// PUBLIC_ROUTES; scripts/test/public-templates.test.mjs keeps the two in step.
//
// The sheet is data, not markup, so the page, its print and the copied HTML
// cannot differ.

export type SheetBlock =
  /** Labels with a line to write on, two in a row. */
  | { kind: 'fields'; labels: readonly string[] }
  /** A table: `rows` is the first column, the other cells stay empty. */
  | { kind: 'table'; head: readonly string[]; rows: readonly string[] }
  /** A heading with room to write. */
  | { kind: 'space'; label: string; lines: number }
  | { kind: 'text'; label: string; body: string }
  | { kind: 'sign'; labels: readonly string[] };

export interface TemplateCopy {
  /** List, breadcrumb and share-card label. */
  nav: string;
  /** Tab title: at most 60 characters. */
  metaTitle: string;
  /** Search snippet: at most 160 characters. */
  metaDescription: string;
  title: string;
  lead: string;
  /** The heading on the sheet itself. */
  sheetTitle: string;
  sheet: readonly SheetBlock[];
  tips: readonly { t: string; d: string }[];
  /** What the template is not. */
  limit: string;
  /** One sentence on the same thing inside the product. */
  online: string;
}

export interface Template {
  slug: string;
  /** The solution page that shows the online version. */
  solution: string;
  copy: Record<Locale, TemplateCopy>;
}

export const TEMPLATE_LABELS: Record<Locale, { column: string; indexTitle: string; indexLead: string; print: string; copy: string; copied: string; copyFailed: string; tips: string; limit: string; online: string; onlineLink: string; more: string; all: string }> = {
  en: { column: 'Templates', indexTitle: 'Free templates for internships and mentoring', indexLead: 'Print them, save them as PDF or copy them into your own document. No account and no e-mail address needed.', print: 'Print or save as PDF', copy: 'Copy for Word or Docs', copied: 'Copied. Paste it into your document.', copyFailed: 'Copying did not work. Select the sheet and copy it by hand.', tips: 'How to use it', limit: 'What it is not', online: 'If paper is not enough', onlineLink: 'See how it works online', more: 'More templates', all: 'All templates' },
  tr: { column: 'Şablonlar', indexTitle: 'Staj ve mentorluk için ücretsiz şablonlar', indexLead: 'Yazdırın, PDF olarak kaydedin ya da kendi belgenize kopyalayın. Hesap da e-posta adresi de gerekmez.', print: 'Yazdır ya da PDF kaydet', copy: 'Word veya Docs için kopyala', copied: 'Kopyalandı. Belgenize yapıştırın.', copyFailed: 'Kopyalanamadı. Sayfayı elle seçip kopyalayın.', tips: 'Nasıl kullanılır', limit: 'Ne değildir', online: 'Kâğıt yetmediğinde', onlineLink: 'Çevrimiçi nasıl çalıştığına bakın', more: 'Diğer şablonlar', all: 'Tüm şablonlar' },
  de: { column: 'Vorlagen', indexTitle: 'Kostenlose Vorlagen für Praktikum und Mentoring', indexLead: 'Drucken, als PDF speichern oder in Ihr eigenes Dokument kopieren. Ohne Konto und ohne E-Mail-Adresse.', print: 'Drucken oder als PDF speichern', copy: 'Für Word oder Docs kopieren', copied: 'Kopiert. Fügen Sie es in Ihr Dokument ein.', copyFailed: 'Das Kopieren hat nicht geklappt. Markieren und kopieren Sie das Blatt von Hand.', tips: 'So nutzen Sie die Vorlage', limit: 'Was sie nicht ist', online: 'Wenn Papier nicht reicht', onlineLink: 'So funktioniert es online', more: 'Weitere Vorlagen', all: 'Alle Vorlagen' },
};

/**
 * The product's starter agreement as sheet blocks: every `**Heading.** text`
 * paragraph is one. The first line ("adapt this") is the page's `limit`.
 */
export function agreementBlocks(locale: Locale): SheetBlock[] {
  return [...DEFAULT_AGREEMENT_BODY[locale].matchAll(/^\*\*(.+?)\.\*\* (.+)$/gm)].map(([, label, body]) => ({ kind: 'text', label, body }));
}

export const TEMPLATES: readonly Template[] = [
  {
    slug: 'weekly-internship-report',
    solution: 'internship-reports',
    copy: {
      en: {
        nav: 'Weekly internship report',
        metaTitle: 'Weekly internship report template, free to print',
        metaDescription: 'A one-page weekly internship report: days, tasks, hours, what was learned, signatures. Print it, save it as PDF or copy it into Word. No sign-up.',
        title: 'Weekly internship report',
        lead: 'One page per week: what was done on which day, how long it took and what came out of it.',
        sheetTitle: 'Internship report: week',
        sheet: [
          { kind: 'fields', labels: ['Intern', 'Company', 'Supervisor', 'Department', 'Week from', 'to'] },
          { kind: 'table', head: ['Day', 'Tasks', 'Hours'], rows: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Total'] },
          { kind: 'space', label: 'What I learned this week', lines: 3 },
          { kind: 'space', label: 'What was difficult or is still open', lines: 2 },
          { kind: 'space', label: 'Supervisor’s comment', lines: 2 },
          { kind: 'sign', labels: ['Date, signature intern', 'Date, signature supervisor'] },
        ],
        tips: [
          { t: 'Write it on Friday', d: 'Fifteen minutes in the same week beat an evening of guessing at the end of the internship.' },
          { t: 'Name the result', d: '“Tested the order form, found two errors” says more than “worked on the website”.' },
          { t: 'Get it read', d: 'A comment by the supervisor on Monday helps the intern more than a signature in the last week.' },
        ],
        limit: 'It is not an official form. If your school hands out its own, use that one, and ask before the internship starts what has to be in it.',
        online: 'With more than a handful of interns, collecting the sheets becomes the real work. Here interns write the same report online, the mentor approves it, and you see who is missing.',
      },
      tr: {
        nav: 'Haftalık staj raporu',
        metaTitle: 'Haftalık staj raporu örneği ve şablonu, ücretsiz',
        metaDescription: 'Tek sayfalık haftalık staj raporu şablonu: günler, yapılan işler, saat, öğrenilenler, imza. Yazdırın, PDF kaydedin ya da Word’e kopyalayın. Üyelik yok.',
        title: 'Haftalık staj raporu',
        lead: 'Her hafta için bir sayfa: hangi gün ne yapıldı, ne kadar sürdü, sonunda ne çıktı.',
        sheetTitle: 'Staj raporu: hafta',
        sheet: [
          { kind: 'fields', labels: ['Stajyer', 'Firma', 'Staj sorumlusu', 'Bölüm', 'Hafta başlangıcı', 'Hafta sonu'] },
          { kind: 'table', head: ['Gün', 'Yapılan işler', 'Saat'], rows: ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Toplam'] },
          { kind: 'space', label: 'Bu hafta öğrendiklerim', lines: 3 },
          { kind: 'space', label: 'Zorlandığım ya da açık kalan konular', lines: 2 },
          { kind: 'space', label: 'Staj sorumlusunun yorumu', lines: 2 },
          { kind: 'sign', labels: ['Tarih, stajyerin imzası', 'Tarih, staj sorumlusunun imzası'] },
        ],
        tips: [
          { t: 'Cuma günü yazın', d: 'Aynı hafta içinde on beş dakika, stajın sonunda bütün akşam hatırlamaya çalışmaktan iyidir.' },
          { t: 'Sonucu yazın', d: '“Sipariş formunu test ettim, iki hata buldum” cümlesi “web sitesinde çalıştım”dan çok daha fazlasını anlatır.' },
          { t: 'Okunmasını sağlayın', d: 'Staj sorumlusunun pazartesi yazdığı bir yorum, son hafta atılan imzadan daha çok işe yarar.' },
        ],
        limit: 'Resmî bir form değildir. Okulunuzun kendi staj defteri varsa onu kullanın ve içinde nelerin istendiğini staj başlamadan sorun.',
        online: 'Stajyer sayısı artınca asıl iş kâğıtları toplamak olur. Burada stajyer aynı raporu çevrimiçi yazar, mentor onaylar, kimin eksiği olduğunu siz görürsünüz.',
      },
      de: {
        nav: 'Wochenbericht Praktikum',
        metaTitle: 'Wochenbericht Praktikum: kostenlose Vorlage zum Drucken',
        metaDescription: 'Praktikumsbericht für eine Woche auf einer Seite: Tage, Aufgaben, Stunden, Gelerntes, Unterschriften. Drucken, als PDF speichern oder in Word kopieren.',
        title: 'Wochenbericht für das Praktikum',
        lead: 'Eine Seite pro Woche: was an welchem Tag gemacht wurde, wie lange es gedauert hat und was dabei herauskam.',
        sheetTitle: 'Praktikumsbericht: Woche',
        sheet: [
          { kind: 'fields', labels: ['Praktikant/in', 'Unternehmen', 'Betreuung', 'Abteilung', 'Woche vom', 'bis'] },
          { kind: 'table', head: ['Tag', 'Aufgaben', 'Stunden'], rows: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Summe'] },
          { kind: 'space', label: 'Was ich diese Woche gelernt habe', lines: 3 },
          { kind: 'space', label: 'Was schwierig war oder noch offen ist', lines: 2 },
          { kind: 'space', label: 'Kommentar der Betreuung', lines: 2 },
          { kind: 'sign', labels: ['Datum, Unterschrift Praktikant/in', 'Datum, Unterschrift Betreuung'] },
        ],
        tips: [
          { t: 'Am Freitag schreiben', d: 'Fünfzehn Minuten in derselben Woche sind besser als ein Abend Rätselraten am Ende des Praktikums.' },
          { t: 'Das Ergebnis nennen', d: '„Bestellformular getestet, zwei Fehler gefunden“ sagt mehr als „an der Website gearbeitet“.' },
          { t: 'Lesen lassen', d: 'Ein Kommentar der Betreuung am Montag hilft mehr als eine Unterschrift in der letzten Woche.' },
        ],
        limit: 'Sie ist kein amtliches Formular und kein Ausbildungsnachweis. Gibt Ihre Schule oder Hochschule ein eigenes Formular aus, nehmen Sie dieses und fragen Sie vor Beginn, was darin stehen muss.',
        online: 'Ab einer Handvoll Praktikanten wird das Einsammeln zur eigentlichen Arbeit. Hier schreiben sie denselben Bericht online, der Mentor gibt ihn frei, und Sie sehen, was fehlt.',
      },
    },
  },
  {
    slug: 'internship-evaluation',
    solution: 'internship-management',
    copy: {
      en: {
        nav: 'Internship evaluation',
        metaTitle: 'Internship evaluation form, free template',
        metaDescription: 'A one-page evaluation form for interns: four areas scored from 1 to 5 with an example for each, strengths, next steps and signatures. Free, no sign-up.',
        title: 'Internship evaluation form',
        lead: 'Four areas, five steps, one page. Short enough to be filled in at half-time and again at the end, so you can see what changed.',
        sheetTitle: 'Internship evaluation',
        sheet: [
          { kind: 'fields', labels: ['Intern', 'Evaluated by', 'Interim or final evaluation', 'Date'] },
          { kind: 'table', head: ['1 = needs a lot of help, 5 = works independently', '1', '2', '3', '4', '5'], rows: ['Technical: understands the task and uses the right tools', 'Communication: asks in time and explains clearly', 'Reliability: keeps dates and says so when one slips', 'Growth: takes feedback and does it differently next time'] },
          { kind: 'space', label: 'What went well (with an example)', lines: 3 },
          { kind: 'space', label: 'What to work on next', lines: 3 },
          { kind: 'space', label: 'The intern’s own view', lines: 3 },
          { kind: 'sign', labels: ['Signature evaluator', 'Signature intern'] },
        ],
        tips: [
          { t: 'Do it twice', d: 'An evaluation at half-time can still change something. One at the end can only state it.' },
          { t: 'An example for every number', d: 'A 2 without a reason is an insult, a 2 with an example is advice.' },
          { t: 'Let the intern go first', d: 'Ask for their own scores before you show yours. The gaps are the conversation.' },
        ],
        limit: 'It does not replace a reference letter, and it is not meant for a decision that a machine makes from the numbers.',
        online: 'In the product the mentor and the intern each fill in their evaluation, interim and final, and you see which ones are still open.',
      },
      tr: {
        nav: 'Staj değerlendirme formu',
        metaTitle: 'Staj değerlendirme formu örneği, ücretsiz şablon',
        metaDescription: 'Tek sayfalık stajyer değerlendirme formu: 1’den 5’e puanlanan dört alan, güçlü yanlar, sonraki adımlar ve imza. Yazdırın ya da kopyalayın, üyelik yok.',
        title: 'Staj değerlendirme formu',
        lead: 'Dört alan, beş basamak, tek sayfa. Stajın ortasında ve sonunda doldurulacak kadar kısa; böylece neyin değiştiğini görürsünüz.',
        sheetTitle: 'Staj değerlendirmesi',
        sheet: [
          { kind: 'fields', labels: ['Stajyer', 'Değerlendiren', 'Ara ya da son değerlendirme', 'Tarih'] },
          { kind: 'table', head: ['1 = çok desteğe ihtiyaç duyuyor, 5 = bağımsız çalışıyor', '1', '2', '3', '4', '5'], rows: ['Teknik: görevi anlıyor, doğru araçları kullanıyor', 'İletişim: zamanında soruyor, açık anlatıyor', 'Güvenilirlik: sürelere uyuyor, gecikirse haber veriyor', 'Gelişim: geri bildirimi alıyor, sonrakinde farklı yapıyor'] },
          { kind: 'space', label: 'İyi giden (bir örnekle)', lines: 3 },
          { kind: 'space', label: 'Sırada üzerinde çalışılacak konu', lines: 3 },
          { kind: 'space', label: 'Stajyerin kendi görüşü', lines: 3 },
          { kind: 'sign', labels: ['Değerlendirenin imzası', 'Stajyerin imzası'] },
        ],
        tips: [
          { t: 'İki kez yapın', d: 'Stajın ortasındaki değerlendirme hâlâ bir şeyi değiştirebilir, sonundaki yalnızca tespit eder.' },
          { t: 'Her puana bir örnek', d: 'Gerekçesiz bir 2 kırar, örnekle verilen bir 2 yol gösterir.' },
          { t: 'Önce stajyer söylesin', d: 'Kendi puanlarınızı göstermeden onunkileri sorun. Asıl konuşma aradaki farktadır.' },
        ],
        limit: 'Referans mektubunun yerini tutmaz, kararı sayılara göre makinenin vermesi için de hazırlanmamıştır.',
        online: 'Üründe mentor ve stajyer ara ve son değerlendirmeyi ayrı ayrı doldurur, hangilerinin açık kaldığını siz görürsünüz.',
      },
      de: {
        nav: 'Beurteilungsbogen Praktikum',
        metaTitle: 'Beurteilungsbogen Praktikum: kostenlose Vorlage',
        metaDescription: 'Beurteilungsbogen für Praktikanten auf einer Seite: vier Bereiche von 1 bis 5, Stärken, nächste Schritte, Unterschriften. Drucken oder in Word kopieren.',
        title: 'Beurteilungsbogen für das Praktikum',
        lead: 'Vier Bereiche, fünf Stufen, eine Seite. Kurz genug für die Halbzeit und noch einmal für das Ende, damit Sie sehen, was sich geändert hat.',
        sheetTitle: 'Beurteilung Praktikum',
        sheet: [
          { kind: 'fields', labels: ['Praktikant/in', 'Beurteilt durch', 'Zwischen- oder Endbeurteilung', 'Datum'] },
          { kind: 'table', head: ['1 = braucht viel Hilfe, 5 = arbeitet selbstständig', '1', '2', '3', '4', '5'], rows: ['Fachlich: versteht die Aufgabe und nutzt die richtigen Werkzeuge', 'Kommunikation: fragt rechtzeitig und erklärt verständlich', 'Zuverlässigkeit: hält Termine und meldet sich, wenn einer wackelt', 'Entwicklung: nimmt Feedback an und macht es beim nächsten Mal anders'] },
          { kind: 'space', label: 'Was gut lief (mit einem Beispiel)', lines: 3 },
          { kind: 'space', label: 'Woran als Nächstes gearbeitet wird', lines: 3 },
          { kind: 'space', label: 'Die eigene Sicht der Praktikantin oder des Praktikanten', lines: 3 },
          { kind: 'sign', labels: ['Unterschrift Beurteilung', 'Unterschrift Praktikant/in'] },
        ],
        tips: [
          { t: 'Zweimal ausfüllen', d: 'Eine Beurteilung zur Halbzeit kann noch etwas ändern. Am Ende stellt sie nur noch fest.' },
          { t: 'Ein Beispiel für jede Zahl', d: 'Eine 2 ohne Begründung kränkt, eine 2 mit Beispiel hilft weiter.' },
          { t: 'Zuerst die andere Seite', d: 'Fragen Sie nach der Selbsteinschätzung, bevor Sie Ihre Zahlen zeigen. Die Unterschiede sind das Gespräch.' },
        ],
        limit: 'Der Bogen ersetzt kein Praktikumszeugnis, und er ist nicht dafür gedacht, dass eine Maschine aus den Zahlen entscheidet.',
        online: 'Im Produkt füllen Mentor und Praktikant ihre Beurteilung jeweils selbst aus, zur Halbzeit und am Ende, und Sie sehen, welche noch offen ist.',
      },
    },
  },
  {
    slug: 'mentoring-agreement',
    solution: 'mentoring-software',
    copy: {
      en: {
        nav: 'Mentoring agreement',
        metaTitle: 'Mentoring agreement template, free to use',
        metaDescription: 'A short mentoring agreement for mentor and mentee: purpose, cadence, duration, confidentiality, ending it and raising a concern. Print it or copy it.',
        title: 'Mentoring agreement',
        lead: 'One page both sides read at the first meeting. It settles what is awkward to bring up later: how often, how long, what stays between you and how to stop.',
        sheetTitle: 'Mentoring agreement',
        sheet: [{ kind: 'fields', labels: ['Mentor', 'Mentee', 'Programme', 'Start'] }, ...agreementBlocks('en'), { kind: 'sign', labels: ['Date, signature mentor', 'Date, signature mentee'] }],
        tips: [
          { t: 'Read it together', d: 'Ten minutes at the first meeting. A paragraph neither of you needs can go.' },
          { t: 'Put a person behind the last paragraph', d: 'Write down the name and the number of whoever a mentor or a mentee can turn to.' },
          { t: 'Look at it again at half-time', d: 'If every two weeks became every six, change the text or change the rhythm.' },
        ],
        limit: 'It is a starting point, not legal advice. Adapt it to your programme before you rely on it, above all when minors take part.',
        online: 'In the product each pair sees your agreement at the start, both sides accept it with a click, and you see who has not done so yet.',
      },
      tr: {
        nav: 'Mentorluk sözleşmesi',
        metaTitle: 'Mentorluk sözleşmesi örneği, ücretsiz şablon',
        metaDescription: 'Mentor ve mentee için kısa bir mentorluk sözleşmesi: amaç, görüşme sıklığı, süre, gizlilik, sonlandırma, endişe bildirme. Yazdırın ya da kopyalayın.',
        title: 'Mentorluk sözleşmesi',
        lead: 'İki tarafın ilk görüşmede birlikte okuduğu tek sayfa. Sonradan açması zor konuları baştan netleştirir: ne sıklıkta, ne kadar süre, neler aranızda kalır, nasıl bitirilir.',
        sheetTitle: 'Mentorluk sözleşmesi',
        sheet: [{ kind: 'fields', labels: ['Mentor', 'Mentee', 'Program', 'Başlangıç'] }, ...agreementBlocks('tr'), { kind: 'sign', labels: ['Tarih, mentorun imzası', 'Tarih, mentee’nin imzası'] }],
        tips: [
          { t: 'Birlikte okuyun', d: 'İlk görüşmede on dakika yeter. İkinizin de ihtiyaç duymadığı bir madde çıkarılabilir.' },
          { t: 'Son maddeye bir isim yazın', d: 'Mentorun ya da mentee’nin başvurabileceği kişinin adını ve telefonunu ekleyin.' },
          { t: 'Yarı yolda yeniden bakın', d: 'İki haftada bir görüşme altı haftada bire döndüyse ya metni ya da sıklığı değiştirin.' },
        ],
        limit: 'Bir başlangıç metnidir, hukuki danışmanlık değildir. Özellikle reşit olmayanlar katılıyorsa kullanmadan önce programınıza uyarlayın.',
        online: 'Üründe her çift sözleşmenizi başlangıçta görür, iki taraf da tek tıkla kabul eder, kimin henüz kabul etmediğini siz görürsünüz.',
      },
      de: {
        nav: 'Mentoring-Vereinbarung',
        metaTitle: 'Mentoring-Vereinbarung: kostenlose Vorlage',
        metaDescription: 'Kurze Mentoring-Vereinbarung für beide Seiten: Zweck, Rhythmus, Dauer, Vertraulichkeit, Beenden, Bedenken melden. Drucken oder in Word kopieren.',
        title: 'Mentoring-Vereinbarung',
        lead: 'Eine Seite, die beide beim ersten Treffen lesen. Sie klärt, was sich später schwer ansprechen lässt: wie oft, wie lange, was unter Ihnen bleibt und wie man aufhört.',
        sheetTitle: 'Mentoring-Vereinbarung',
        sheet: [{ kind: 'fields', labels: ['Mentor/in', 'Mentee', 'Programm', 'Beginn'] }, ...agreementBlocks('de'), { kind: 'sign', labels: ['Datum, Unterschrift Mentor/in', 'Datum, Unterschrift Mentee'] }],
        tips: [
          { t: 'Gemeinsam lesen', d: 'Zehn Minuten beim ersten Treffen genügen. Ein Absatz, den niemand braucht, kann weg.' },
          { t: 'Beim letzten Absatz einen Namen nennen', d: 'Schreiben Sie dazu, an wen sich beide Seiten wenden können, mit Telefonnummer.' },
          { t: 'Zur Halbzeit noch einmal ansehen', d: 'Sind aus zwei Wochen sechs geworden, ändern Sie den Text oder den Rhythmus.' },
        ],
        limit: 'Sie ist ein Ausgangspunkt und keine Rechtsberatung. Passen Sie sie an Ihr Programm an, bevor Sie sich darauf stützen, vor allem wenn Minderjährige teilnehmen.',
        online: 'Im Produkt sieht jedes Paar Ihre Vereinbarung zu Beginn, beide Seiten stimmen mit einem Klick zu, und Sie sehen, wer das noch nicht getan hat.',
      },
    },
  },
];

export function findTemplate(slug: string): Template | null {
  return TEMPLATES.find((t) => t.slug === slug) ?? null;
}

export function templatePath(slug: string): string {
  return `/templates/${slug}`;
}

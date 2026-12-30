import type { Locale } from '@/i18n/config';
import type { TourShotName } from '@/components/landing/productTourShots';

// The solution pages (/solutions/<slug>): one page per job a buyer searches
// for, where the landing answers "what is this product" and /features lists
// everything at once.
//
// The copy lives here and not in dictionaries.ts for the same reason as the
// newsletter issues (src/lib/newsletterContent.ts): it is long-form content of
// a single server-rendered page, and no client component reads it.
//
// Rules for the text:
//  - Only what the product does today. No customer counts, no "trusted by", no
//    certificates, no integration that does not exist (docs/marketing/go-to-market.md § 3.3).
//  - Free pairs, seats and the education discount come from the price list, so they
//    are written as {pairs} / {admins} / {discount} and filled in by the page.
//  - Every page says what it does NOT do. That is what a buyer asks on the
//    first call anyway.
//  - The reader runs the programme or the sales team: "Sie" / "siz".
//
// A slug is also a line in PUBLIC_ROUTES (src/lib/publicRoutes.ts) — sitemap,
// llms.txt and the /tr and /de addresses read it there, because the edge
// middleware must not load this file. scripts/test keeps the two in step.

export type SolutionProduct = 'internship' | 'marketing';

export interface SolutionCopy {
  /** Footer and "see also" label; also the breadcrumb. */
  nav: string;
  /** Tab title and share card: at most 60 characters. */
  metaTitle: string;
  /** Search snippet: at most 160 characters. */
  metaDescription: string;
  title: string;
  lead: string;
  points: readonly { t: string; d: string }[];
  steps: readonly { t: string; d: string }[];
  /** What the product does not do. */
  limit: string;
  faq: readonly { q: string; a: string }[];
}

export interface Solution {
  slug: string;
  product: SolutionProduct;
  /** The screen shown on the page, from the landing's product tour. */
  shot: TourShotName;
  copy: Record<Locale, SolutionCopy>;
}

/** The headings every solution page shares. */
export const SOLUTION_LABELS: Record<Locale, { column: string; steps: string; limit: string; faq: string; more: string; pricing: string; features: string }> = {
  en: { column: 'Solutions', steps: 'How you start', limit: 'What it does not do', faq: 'Questions we get', more: 'Also useful', pricing: 'See the prices', features: 'All features' },
  tr: { column: 'Çözümler', steps: 'Nasıl başlarsınız', limit: 'Ne yapmaz', faq: 'Bize sorulanlar', more: 'Bunlar da işinize yarayabilir', pricing: 'Fiyatlara bakın', features: 'Tüm özellikler' },
  de: { column: 'Lösungen', steps: 'So starten Sie', limit: 'Was es nicht kann', faq: 'Häufige Fragen', more: 'Auch interessant', pricing: 'Preise ansehen', features: 'Alle Funktionen' },
};

export const SOLUTIONS: readonly Solution[] = [
  {
    slug: 'internship-management',
    product: 'internship',
    shot: 'mentor',
    copy: {
      en: {
        nav: 'Internship management',
        metaTitle: 'Internship management software',
        metaDescription: 'Follow every intern from application to offer in one place: stages with deadlines, weekly reports with approval, evaluations. Free to start.',
        title: 'Know where every intern stands',
        lead: 'Applications in one mailbox, reports in another, the status in a spreadsheet nobody updates. Here every intern has one record, from the first contact to the job offer.',
        points: [
          { t: 'One board, 13 stages', d: 'Drag an intern from application to interview, internship and offer. Each stage can carry a deadline, and whoever is overdue is marked.' },
          { t: 'Weekly reports that get read', d: 'Interns write their report online. The mentor approves it or asks for changes, and you see who is missing this week.' },
          { t: 'Evaluations in both directions', d: 'Interim and final evaluations follow a fixed form, from the mentor and from the intern.' },
          { t: 'Offers with an answer', d: 'Send the offer from the intern’s record. They accept or decline in their portal, and an open offer expires on its date.' },
          { t: 'A diary to print', d: 'The weekly reports of an internship print as one diary, for the file or for the school.' },
          { t: 'Silence handled for you', d: 'An applicant who never replies is asked at most twice, then leaves your list.' },
        ],
        steps: [
          { t: 'Open your organization', d: 'You become its administrator. No card, no trial clock.' },
          { t: 'Bring your people', d: 'Invite mentors and interns by e-mail or link, or import your list from Excel or CSV.' },
          { t: 'Work from the board', d: 'Put each intern on the stage they are at today. From then on the board tells you what is due.' },
        ],
        limit: 'It is not payroll and not time recording, and the diary is not an officially recognised training record (Berichtsheft).',
        faq: [
          { q: 'What does it cost?', a: 'The Community plan is free for up to {pairs} active mentor–intern pairs and {admins} administrators. Mentors and interns never count as paid seats. Larger plans are on the pricing page.' },
          { q: 'Can we move our spreadsheet over?', a: 'Yes. Import the Excel or CSV file as it is; usual column names are recognized. You see what will be created before anything is written.' },
          { q: 'Can we run it on our own server?', a: 'Yes. The code is open source under AGPL-3.0 and runs with Docker and MySQL.' },
          { q: 'Which languages does it speak?', a: 'English, Turkish and German. Each person picks their own.' },
        ],
      },
      tr: {
        nav: 'Staj yönetimi',
        metaTitle: 'Şirketler ve kurumlar için staj yönetimi',
        metaDescription: 'Her stajyeri başvurudan teklife kadar tek yerden izleyin: süreli aşamalar, onaylı haftalık raporlar, değerlendirmeler. Ücretsiz başlayın.',
        title: 'Her stajyerin nerede olduğunu bilin',
        lead: 'Başvurular bir posta kutusunda, raporlar başka yerde, durum ise kimsenin güncellemediği bir tabloda. Burada her stajyerin ilk temastan iş teklifine kadar tek bir kaydı var.',
        points: [
          { t: 'Tek pano, 13 aşama', d: 'Stajyeri başvurudan görüşmeye, staja ve teklife sürükleyin. Her aşamaya süre koyabilirsiniz; geciken işaretlenir.' },
          { t: 'Okunan haftalık raporlar', d: 'Stajyer raporunu çevrimiçi yazar. Mentor onaylar ya da düzeltme ister; bu hafta kimin raporunun eksik olduğunu görürsünüz.' },
          { t: 'İki yönlü değerlendirme', d: 'Ara ve final değerlendirmeleri sabit bir formla yapılır; hem mentordan hem stajyerden.' },
          { t: 'Cevabı olan teklifler', d: 'Teklifi stajyerin kaydından gönderin. Stajyer portalından kabul eder ya da reddeder; açık kalan teklif tarihinde kapanır.' },
          { t: 'Yazdırılabilir staj defteri', d: 'Bir stajın haftalık raporları dosyanız ya da okul için tek bir defter olarak yazdırılır.' },
          { t: 'Cevap gelmeyenler', d: 'Hiç yanıt vermeyen adaya en fazla iki kez sorulur, sonra listenizden düşer.' },
        ],
        steps: [
          { t: 'Kurumunuzu açın', d: 'Yöneticisi siz olursunuz. Kart istenmez, deneme süresi yoktur.' },
          { t: 'Kişileri getirin', d: 'Mentorları ve stajyerleri e-postayla ya da bağlantıyla davet edin veya listenizi Excel ya da CSV dosyasından içe aktarın.' },
          { t: 'Panodan çalışın', d: 'Her stajyeri bugünkü aşamasına koyun. Sonrasında sırada ne olduğunu pano söyler.' },
        ],
        limit: 'Bordro ya da mesai takibi yapmaz. Öğrenciyseniz ve okulunuzun staj sistemini arıyorsanız burası değil; okulunuzun kendi sayfasına bakın.',
        faq: [
          { q: 'Ücreti nedir?', a: 'Community paketi {pairs} aktif mentor–stajyer eşleşmesine ve {admins} yöneticiye kadar ücretsizdir. Mentorlar ve stajyerler hiçbir zaman ücretli koltuk sayılmaz. Daha büyük paketler fiyatlandırma sayfasında.' },
          { q: 'Mevcut tablomuzu taşıyabilir miyiz?', a: 'Evet. Excel ya da CSV dosyasını olduğu gibi içe aktarın, yaygın sütun adları tanınır. Hiçbir şey yazılmadan önce nelerin oluşacağını görürsünüz.' },
          { q: 'Kendi sunucumuzda çalıştırabilir miyiz?', a: 'Evet. Kod AGPL-3.0 ile açık kaynaktır; Docker ve MySQL ile çalışır.' },
          { q: 'Hangi dilleri destekliyor?', a: 'Türkçe, İngilizce ve Almanca. Herkes kendi dilini seçer.' },
        ],
      },
      de: {
        nav: 'Praktikumsverwaltung',
        metaTitle: 'Praktikumsverwaltung: Software für Unternehmen',
        metaDescription: 'Alle Praktikanten von der Bewerbung bis zum Angebot an einem Ort: Phasen mit Fristen, Wochenberichte mit Freigabe, Beurteilungen. Kostenlos starten.',
        title: 'Wissen, wo jeder Praktikant steht',
        lead: 'Bewerbungen im Postfach, Berichte im Ordner, der Stand in einer Tabelle, die niemand pflegt. Hier hat jeder Praktikant eine Akte, vom ersten Kontakt bis zum Jobangebot.',
        points: [
          { t: 'Ein Board, 13 Phasen', d: 'Ziehen Sie Praktikanten von der Bewerbung zum Gespräch, ins Praktikum und zum Angebot. Jede Phase kann eine Frist haben, Überfälliges wird markiert.' },
          { t: 'Wochenberichte, die gelesen werden', d: 'Praktikanten schreiben online. Der Mentor gibt den Bericht frei oder bittet um Änderungen, und Sie sehen, wessen Bericht diese Woche fehlt.' },
          { t: 'Beurteilung in beide Richtungen', d: 'Zwischen- und Abschlussbeurteilung folgen einem festen Bogen, vom Mentor und vom Praktikanten.' },
          { t: 'Angebote mit Antwort', d: 'Sie senden das Angebot aus der Akte. Der Praktikant nimmt im Portal an oder lehnt ab, ein offenes Angebot läuft zum Stichtag aus.' },
          { t: 'Praktikumstagebuch zum Drucken', d: 'Alle Wochenberichte eines Praktikums lassen sich als ein Tagebuch drucken, für die Akte oder die Hochschule.' },
          { t: 'Keine Karteileichen', d: 'Wer sich nie meldet, wird höchstens zweimal gefragt und verschwindet dann aus Ihrer Liste.' },
        ],
        steps: [
          { t: 'Organisation anlegen', d: 'Sie werden Administrator. Keine Kreditkarte, keine Testfrist.' },
          { t: 'Menschen dazuholen', d: 'Laden Sie Mentoren und Praktikanten per E-Mail oder Link ein oder importieren Sie Ihre Liste aus Excel oder CSV.' },
          { t: 'Mit dem Board arbeiten', d: 'Setzen Sie jeden Praktikanten auf seine heutige Phase. Ab dann zeigt das Board, was ansteht.' },
        ],
        limit: 'Es ist keine Lohnabrechnung und keine Zeiterfassung, und das Tagebuch ersetzt kein amtlich anerkanntes Berichtsheft.',
        faq: [
          { q: 'Was kostet es?', a: 'Der Community-Plan ist kostenlos für bis zu {pairs} aktive Paare aus Mentor und Praktikant und {admins} Administratoren. Mentoren und Praktikanten zählen nie als bezahlte Plätze. Größere Pläne stehen auf der Preisseite.' },
          { q: 'Können wir unsere Excel-Liste übernehmen?', a: 'Ja. Importieren Sie die Excel- oder CSV-Datei, wie sie ist; übliche Spaltennamen werden erkannt. Sie sehen vorher, was angelegt wird, bevor etwas geschrieben wird.' },
          { q: 'Können wir es selbst hosten?', a: 'Ja. Der Code ist Open Source unter AGPL-3.0 und läuft mit Docker und MySQL auf Ihrem eigenen Server.' },
          { q: 'Welche Sprachen gibt es?', a: 'Deutsch, Englisch und Türkisch. Jede Person wählt ihre eigene.' },
        ],
      },
    },
  },
  {
    slug: 'mentoring-software',
    product: 'internship',
    shot: 'mentee',
    copy: {
      en: {
        nav: 'Mentoring software',
        metaTitle: 'Mentoring software for your programme',
        metaDescription: 'Match mentors and mentees by your own rules, follow each pair and see who needs attention. Open source, free for small programmes.',
        title: 'Run a mentoring programme that does not fade out',
        lead: 'Most programmes start with a good kickoff and go quiet by week six. Here you see which pairs are talking, which are not, and what each mentee is working towards.',
        points: [
          { t: 'Matching by your rules', d: 'Decide how much skills, language, city, time zone and capacity count. A dry run shows who would match whom before you commit.' },
          { t: 'A list of pairs that need you', d: 'A pair with no recent contact, a question without an answer or a missed step appears on the mentor’s dashboard.' },
          { t: 'Goals both sides see', d: 'Mentor and mentee keep goals and to-dos on one page. A mentee can also keep a goal private.' },
          { t: 'Meetings without the back and forth', d: 'Schedule, invite and call from the same page. Everyone sees the time on their own clock.' },
          { t: 'A programme plan, day by day', d: 'A note on day 3, a first goal on day 7, reading for week 6. Each pair gets it counted from its own start.' },
          { t: 'A way out', d: 'A mentee can ask for a different mentor. The current pairing stays until you decide.' },
        ],
        steps: [
          { t: 'Open your organization', d: 'You become its administrator. No card, no trial clock.' },
          { t: 'Collect mentors and mentees', d: 'Invite them, import an Excel or CSV file, or let mentors apply through a public form that you review.' },
          { t: 'Match and start', d: 'Take the suggestions or pair people by hand. Both sides get their page at once.' },
        ],
        limit: 'It is not a course platform: there are no video lessons or exams. It looks after the people and what they agreed on.',
        faq: [
          { q: 'What does it cost?', a: 'Up to {pairs} active pairs and {admins} administrators are free, for as long as you like. Mentors and mentees never count as paid seats.' },
          { q: 'Can a mentor look after several mentees?', a: 'Yes. You set how many each mentor can take. A mentee has one active mentor at a time, so it is always clear who is responsible.' },
          { q: 'Can we run it on our own server?', a: 'Yes. The code is open source under AGPL-3.0 and runs with Docker and MySQL.' },
          { q: 'Can we use our own words?', a: 'Yes. Call people “coaches” and “students” if that is what you say. Menus and e-mails follow.' },
        ],
      },
      tr: {
        nav: 'Mentorluk yazılımı',
        metaTitle: 'Programınız için mentorluk yazılımı',
        metaDescription: 'Mentorları ve menteeleri kendi kurallarınızla eşleştirin, her eşleşmeyi izleyin, ilgi bekleyeni görün. Açık kaynak; küçük programlara ücretsiz.',
        title: 'Altıncı haftada sönmeyen bir mentorluk programı',
        lead: 'Programların çoğu iyi bir açılışla başlar, altıncı haftada sessizleşir. Burada hangi eşleşmenin konuştuğunu, hangisinin konuşmadığını ve her menteenin neyin peşinde olduğunu görürsünüz.',
        points: [
          { t: 'Sizin kurallarınızla eşleştirme', d: 'Beceri, dil, şehir, saat dilimi ve kapasitenin ne kadar sayılacağına siz karar verin. Deneme çalıştırması, karar vermeden önce kimin kiminle eşleşeceğini gösterir.' },
          { t: 'İlgi bekleyen eşleşmeler', d: 'Yakın zamanda teması olmayan, sorusu cevapsız kalan ya da bir adımı kaçıran eşleşme mentorun panosuna düşer.' },
          { t: 'İki tarafın da gördüğü hedefler', d: 'Mentor ve mentee hedefleri ve yapılacakları tek sayfada tutar. Mentee isterse bir hedefi kendine saklar.' },
          { t: 'Yazışma turu olmadan toplantı', d: 'Aynı sayfadan planlayın, davet edin ve görüşün. Herkes saati kendi saat diliminde görür.' },
          { t: 'Gün gün program planı', d: '3. gün bir not, 7. gün ilk hedef, 6. hafta bir okuma. Her eşleşme bunu kendi başlangıcından sayılarak alır.' },
          { t: 'Çıkış yolu', d: 'Mentee başka bir mentor isteyebilir. Siz karar verene kadar mevcut eşleşme sürer.' },
        ],
        steps: [
          { t: 'Kurumunuzu açın', d: 'Yöneticisi siz olursunuz. Kart istenmez, deneme süresi yoktur.' },
          { t: 'Mentorları ve menteeleri toplayın', d: 'Davet edin, Excel ya da CSV dosyası içe aktarın veya mentorlar sizin incelediğiniz herkese açık formdan başvursun.' },
          { t: 'Eşleştirin ve başlayın', d: 'Önerileri kullanın ya da kişileri elle eşleştirin. İki taraf da sayfasını hemen görür.' },
        ],
        limit: 'Bir kurs platformu değildir: video ders ya da sınav yoktur. İnsanlarla ve aralarında ne konuşulduğuyla ilgilenir.',
        faq: [
          { q: 'Ücreti nedir?', a: '{pairs} aktif eşleşmeye ve {admins} yöneticiye kadar süresiz ücretsizdir. Mentorlar ve menteeler hiçbir zaman ücretli koltuk sayılmaz.' },
          { q: 'Bir mentor birden fazla menteeyle ilgilenebilir mi?', a: 'Evet. Her mentorun kaç kişi alabileceğini siz belirlersiniz. Bir menteenin aynı anda tek aktif mentoru olur; böylece kimin sorumlu olduğu hep bellidir.' },
          { q: 'Kendi sunucumuzda çalıştırabilir miyiz?', a: 'Evet. Kod AGPL-3.0 ile açık kaynaktır; Docker ve MySQL ile çalışır.' },
          { q: 'Kendi kelimelerimizi kullanabilir miyiz?', a: 'Evet. Siz “koç” ve “öğrenci” diyorsanız öyle yazın. Menüler ve e-postalar buna uyar.' },
        ],
      },
      de: {
        nav: 'Mentoring-Software',
        metaTitle: 'Mentoring-Software für Ihr Programm',
        metaDescription: 'Mentoren und Mentees nach eigenen Regeln zusammenbringen, jedes Paar begleiten, Handlungsbedarf sehen. Open Source, für kleine Programme kostenlos.',
        title: 'Ein Mentoring-Programm, das nicht einschläft',
        lead: 'Viele Programme beginnen mit einem guten Kickoff und sind in Woche sechs still. Hier sehen Sie, welche Paare im Gespräch sind, welche nicht und woran jeder Mentee arbeitet.',
        points: [
          { t: 'Matching nach Ihren Regeln', d: 'Sie entscheiden, wie stark Fähigkeiten, Sprache, Stadt, Zeitzone und Kapazität zählen. Ein Probelauf zeigt vorab, wer zu wem käme.' },
          { t: 'Paare, die Sie brauchen', d: 'Kein Kontakt in letzter Zeit, eine Frage ohne Antwort, ein verpasster Schritt: Das Paar erscheint auf der Übersicht des Mentors.' },
          { t: 'Ziele, die beide sehen', d: 'Mentor und Mentee führen Ziele und Aufgaben auf einer Seite. Ein Mentee kann ein Ziel auch für sich behalten.' },
          { t: 'Termine ohne Hin und Her', d: 'Planen, einladen und anrufen von derselben Seite. Jeder sieht die Uhrzeit in seiner Zeitzone.' },
          { t: 'Programmplan Tag für Tag', d: 'Ein Hinweis an Tag 3, ein erstes Ziel an Tag 7, eine Lektüre in Woche 6. Gezählt wird ab dem Start des jeweiligen Paares.' },
          { t: 'Ein Ausweg', d: 'Ein Mentee kann um einen anderen Mentor bitten. Bis Sie entscheiden, bleibt das Paar bestehen.' },
        ],
        steps: [
          { t: 'Organisation anlegen', d: 'Sie werden Administrator. Keine Kreditkarte, keine Testfrist.' },
          { t: 'Mentoren und Mentees sammeln', d: 'Laden Sie ein, importieren Sie eine Excel- oder CSV-Datei oder lassen Sie Mentoren sich über ein öffentliches Formular bewerben, das Sie prüfen.' },
          { t: 'Zusammenbringen und starten', d: 'Übernehmen Sie die Vorschläge oder bilden Sie Paare von Hand. Beide Seiten sehen ihre Seite sofort.' },
        ],
        limit: 'Es ist keine Lernplattform: Videokurse und Prüfungen gibt es nicht. Es kümmert sich um die Menschen und das, was sie vereinbart haben.',
        faq: [
          { q: 'Was kostet es?', a: 'Bis zu {pairs} aktive Paare und {admins} Administratoren sind dauerhaft kostenlos. Mentoren und Mentees zählen nie als bezahlte Plätze.' },
          { q: 'Kann ein Mentor mehrere Mentees betreuen?', a: 'Ja. Sie legen fest, wie viele jeder Mentor übernehmen kann. Ein Mentee hat immer nur einen aktiven Mentor, damit klar ist, wer zuständig ist.' },
          { q: 'Können wir es selbst hosten?', a: 'Ja. Der Code ist Open Source unter AGPL-3.0 und läuft mit Docker und MySQL auf Ihrem eigenen Server.' },
          { q: 'Können wir unsere eigenen Begriffe verwenden?', a: 'Ja. Wenn es bei Ihnen „Coaches“ und „Studierende“ heißt, stellen Sie das ein. Menüs und E-Mails folgen.' },
        ],
      },
    },
  },
  {
    slug: 'universities',
    product: 'internship',
    shot: 'company',
    copy: {
      en: {
        nav: 'For universities',
        metaTitle: 'Internships and mentoring for universities',
        metaDescription: 'For career services and faculties: place students, collect weekly reports and work with partner companies in one place. Host it yourself.',
        title: 'Student internships, without the paper chase',
        lead: 'For career services and faculties that place students with companies: students, mentors and employers work on the same record instead of sending forms around.',
        points: [
          { t: 'The whole term on one page', d: 'A matrix shows which student handed in which weekly report. One click reminds everyone who is missing, and the list exports to Excel.' },
          { t: 'Companies have their own door', d: 'Partner companies publish their openings, see the candidates who agreed to be shown and ask for an interview. You approve it first.' },
          { t: 'Students keep the proof', d: 'Reports, evaluations and a completion certificate are in the student’s portal.' },
          { t: 'Consent is part of the process', d: 'A student decides whether companies can see the profile. Consent is recorded and can be taken back.' },
          { t: 'Three languages', d: 'English, Turkish and German, chosen per person. That helps with international students and companies abroad.' },
          { t: 'On your own server', d: 'The code is open source under AGPL-3.0. Your IT can run it in-house, with the database on the university’s own servers.' },
        ],
        steps: [
          { t: 'Start with one cohort', d: 'Open an organization and import one class list from Excel or CSV. That is enough to judge it.' },
          { t: 'Invite mentors and companies', d: 'Each of them gets a page of their own, with only what concerns them.' },
          { t: 'Decide after a term', d: 'Up to {pairs} active pairs are free. If it works, you grow. If not, export your data and leave.' },
        ],
        limit: 'It does not connect to your student information or credit system (no HISinOne, CampusNet or OBS interface). It exchanges data through Excel and CSV files and a documented API.',
        faq: [
          { q: 'What does it cost for a university?', a: 'Up to {pairs} active pairs and {admins} administrators are free. Above that, education and non-profit organisations pay {discount} less than the list price. Running it yourself costs no licence fee.' },
          { q: 'Who can see a student’s data?', a: 'The programme team, the student’s own mentor, and companies only after the student agreed. The trust page lists every service that can receive data.' },
          { q: 'Is it accessible?', a: 'We publish a conformance report for WCAG 2.2 and EN 301 549 that also names what does not work yet.' },
        ],
      },
      tr: {
        nav: 'Üniversiteler için',
        metaTitle: 'Üniversiteler için staj ve mentorluk',
        metaDescription: 'Kariyer merkezleri ve fakülteler için: öğrenciyi yerleştirin, haftalık raporları toplayın, partner şirketlerle tek yerde çalışın.',
        title: 'Evrak peşinde koşmadan öğrenci stajları',
        lead: 'Öğrencilerini şirketlere yerleştiren kariyer merkezleri ve fakülteler için: öğrenci, mentor ve işveren form dolaştırmak yerine aynı kayıt üzerinde çalışır.',
        points: [
          { t: 'Bütün dönem tek sayfada', d: 'Hangi öğrencinin hangi haftalık raporu verdiğini bir tabloda görürsünüz. Eksiklere tek tıkla hatırlatma gider, liste Excel’e aktarılır.' },
          { t: 'Şirketlerin kendi girişi var', d: 'Partner şirketler ilanlarını açar, görünmeyi kabul eden adayları görür ve görüşme ister. Önce siz onaylarsınız.' },
          { t: 'Belgeler öğrencide kalır', d: 'Raporlar, değerlendirmeler ve tamamlama sertifikası öğrencinin portalındadır.' },
          { t: 'Onay sürecin parçası', d: 'Profilini şirketlerin görüp görmeyeceğine öğrenci karar verir. Onay kayda geçer ve geri alınabilir.' },
          { t: 'Üç dil', d: 'Türkçe, İngilizce ve Almanca; herkes kendi dilini seçer. Uluslararası öğrenciler ve yurt dışındaki şirketler için kolaylık.' },
          { t: 'Kendi sunucunuzda', d: 'Kod AGPL-3.0 ile açık kaynaktır. Bilgi işlem biriminiz kurum içinde çalıştırabilir; veritabanı üniversitenin sunucusunda durur.' },
        ],
        steps: [
          { t: 'Tek bir grupla başlayın', d: 'Bir kurum açın ve bir sınıf listesini Excel ya da CSV dosyasından içe aktarın. Karar vermek için bu yeter.' },
          { t: 'Mentorları ve şirketleri davet edin', d: 'Her birinin yalnızca kendini ilgilendirenleri gördüğü ayrı bir sayfası olur.' },
          { t: 'Bir dönem sonra karar verin', d: '{pairs} aktif eşleşmeye kadar ücretsizdir. Memnunsanız büyütürsünüz, değilseniz verinizi dışa aktarıp ayrılırsınız.' },
        ],
        limit: 'Öğrenci bilgi sisteminize (OBS) bağlanmaz ve akreditasyon raporu üretmez. Veri alışverişi Excel ve CSV dosyaları ve belgelenmiş bir API ile yapılır.',
        faq: [
          { q: 'Bir üniversite için ücreti nedir?', a: '{pairs} aktif eşleşmeye ve {admins} yöneticiye kadar ücretsizdir. Üstünde eğitim kurumları ve kâr amacı gütmeyen kuruluşlar liste fiyatından {discount} indirim alır. Kendi sunucunuzda çalıştırmanın lisans ücreti yoktur.' },
          { q: 'Öğrencinin verisini kim görür?', a: 'Program ekibi, öğrencinin kendi mentoru ve yalnızca öğrenci onay verdiyse şirketler. Veri alabilecek her hizmet güven sayfasında listelenir.' },
          { q: 'Erişilebilir mi?', a: 'WCAG 2.2 ve EN 301 549 için, henüz çalışmayanları da adıyla yazan bir uygunluk raporu yayımlıyoruz.' },
        ],
      },
      de: {
        nav: 'Für Hochschulen',
        metaTitle: 'Praktika und Mentoring an Hochschulen',
        metaDescription: 'Für Career Services und Fakultäten: Studierende vermitteln, Wochenberichte einsammeln und mit Partnerunternehmen arbeiten. Selbst hostbar.',
        title: 'Praktika von Studierenden, ohne Zettelwirtschaft',
        lead: 'Für Career Services und Fakultäten, die Studierende an Unternehmen vermitteln: Studierende, Mentoren und Arbeitgeber arbeiten an derselben Akte, statt Formulare zu verschicken.',
        points: [
          { t: 'Das ganze Semester auf einer Seite', d: 'Eine Matrix zeigt, wer welchen Wochenbericht abgegeben hat. Ein Klick erinnert alle, bei denen etwas fehlt, und die Liste geht nach Excel.' },
          { t: 'Unternehmen haben einen eigenen Zugang', d: 'Partnerunternehmen stellen ihre Stellen ein, sehen Studierende, die zugestimmt haben, und bitten um ein Gespräch. Sie geben es vorher frei.' },
          { t: 'Der Nachweis bleibt bei den Studierenden', d: 'Berichte, Beurteilungen und das Abschlusszertifikat liegen in ihrem Portal.' },
          { t: 'Einwilligung gehört zum Ablauf', d: 'Studierende entscheiden, ob Unternehmen ihr Profil sehen. Die Einwilligung wird protokolliert und ist widerrufbar.' },
          { t: 'Drei Sprachen', d: 'Deutsch, Englisch und Türkisch, pro Person wählbar. Das hilft bei internationalen Studierenden und Unternehmen im Ausland.' },
          { t: 'Auf Ihrem eigenen Server', d: 'Der Code ist Open Source unter AGPL-3.0. Ihr Rechenzentrum kann ihn selbst betreiben, mit der Datenbank auf Servern der Hochschule.' },
        ],
        steps: [
          { t: 'Mit einem Jahrgang beginnen', d: 'Legen Sie eine Organisation an und importieren Sie eine Kursliste aus Excel oder CSV. Das reicht für ein Urteil.' },
          { t: 'Mentoren und Unternehmen einladen', d: 'Alle bekommen eine eigene Seite mit genau dem, was sie betrifft.' },
          { t: 'Nach einem Semester entscheiden', d: 'Bis zu {pairs} aktive Paare sind kostenlos. Passt es, wachsen Sie weiter. Wenn nicht, exportieren Sie Ihre Daten und gehen.' },
        ],
        limit: 'Es gibt keine Schnittstelle zu Ihrem Campus-Management (HISinOne, CampusNet, OBS) und keine Verbuchung von ECTS. Daten tauschen Sie über Excel- und CSV-Dateien und eine dokumentierte API aus.',
        faq: [
          { q: 'Was kostet es für eine Hochschule?', a: 'Bis zu {pairs} aktive Paare und {admins} Administratoren sind kostenlos. Darüber zahlen Bildungseinrichtungen und gemeinnützige Organisationen {discount} weniger als den Listenpreis. Der Eigenbetrieb kostet keine Lizenzgebühr.' },
          { q: 'Wer sieht die Daten der Studierenden?', a: 'Das Programmteam, der eigene Mentor und Unternehmen nur nach Zustimmung. Die Trust-Seite nennt jeden Dienst, der Daten erhalten kann.' },
          { q: 'Ist es barrierefrei?', a: 'Wir veröffentlichen einen Konformitätsbericht zu WCAG 2.2 und EN 301 549, der auch nennt, was noch nicht funktioniert.' },
        ],
      },
    },
  },
  {
    slug: 'sales-pipeline',
    product: 'marketing',
    shot: 'mkt-pipeline',
    copy: {
      en: {
        nav: 'Sales pipeline',
        metaTitle: 'Sales pipeline software for small teams',
        metaDescription: 'Every lead on one board, with a next step, a due date and an owner. See which deals are stuck and why you lose. Request a demo.',
        title: 'See which deals move and which are stuck',
        lead: 'A pipeline is only useful when every open deal has a next step. This one shows you the deals that have none.',
        points: [
          { t: 'One board for the whole team', d: 'Drag a lead from new to won or lost. Who moved what and when stays on the record.' },
          { t: 'A next step with a date', d: 'Write “call Thursday about pricing” and the owner is reminded on Thursday. If nothing happens, the lead moves to the list that needs attention.' },
          { t: 'Deadlines per stage', d: 'Say how long a lead may wait in each stage. When the time is up the rep is told, and later you are too.' },
          { t: 'Each rep has their own book', d: 'Reps sign in to their own leads, accounts and follow-ups, and log a call in a few seconds.' },
          { t: 'Numbers you can act on', d: 'Where leads drop out, how long each stage takes, what was won this month and why deals were lost.' },
          { t: 'Value per account', d: 'Give an account an estimated monthly value and see, month by month, what was won and what was lost.' },
        ],
        steps: [
          { t: 'See it with your own stages', d: 'On a short call we go through your process and set the board to match.' },
          { t: 'Import your leads', d: 'Bring an Excel or CSV file. You see what will be created before anything is written.' },
          { t: 'Invite the team', d: 'By e-mail or link. From the first day every lead has an owner.' },
        ],
        limit: 'It does not send cold e-mail campaigns and it does not write invoices.',
        faq: [
          { q: 'Can we change the stages?', a: 'Yes. You can rename them, put them in your order and set a deadline for each. We set them up with you.' },
          { q: 'Does a rep see the leads of the others?', a: 'No. A rep sees their own leads. Administrators see everything.' },
          { q: 'Does it work on a phone?', a: 'Yes, in the browser, and it can be installed to the home screen.' },
          { q: 'How do we start?', a: 'Ask for a demo. There is no open sign-up: we open your workspace and you invite your team.' },
        ],
      },
      tr: {
        nav: 'Satış hunisi',
        metaTitle: 'Küçük ekipler için satış hunisi yazılımı',
        metaDescription: 'Her potansiyel müşteri tek panoda; sıradaki adımı, tarihi ve sorumlusu belli. Takılan anlaşmaları ve kaybetme nedenlerini görün. Demo isteyin.',
        title: 'Hangi anlaşma ilerliyor, hangisi takıldı, görün',
        lead: 'Bir satış hunisi ancak açık her anlaşmanın sıradaki adımı belliyse işe yarar. Bu pano, sıradaki adımı olmayanları size gösterir.',
        points: [
          { t: 'Bütün ekip için tek pano', d: 'Potansiyel müşteriyi yeniden kazanıldı ya da kaybedildiye sürükleyin. Kimin neyi ne zaman taşıdığı kayıtta kalır.' },
          { t: 'Tarihi olan sıradaki adım', d: '“Perşembe fiyat için ara” yazın, sorumlusuna perşembe günü hatırlatılsın. Bir şey yapılmazsa kayıt ilgi bekleyenler listesine düşer.' },
          { t: 'Aşama başına süre', d: 'Bir kaydın her aşamada ne kadar bekleyebileceğini belirleyin. Süre dolunca önce temsilciye, sonra size haber verilir.' },
          { t: 'Her temsilcinin kendi defteri', d: 'Temsilciler kendi kayıtlarına, firmalarına ve takiplerine girer; yaptıkları aramayı birkaç saniyede yazar.' },
          { t: 'İşe yarayan rakamlar', d: 'Müşteri adaylarının nerede düştüğü, her aşamanın ne kadar sürdüğü, bu ay ne kazanıldığı ve neden kaybedildiği.' },
          { t: 'Firma başına değer', d: 'Firmaya tahmini aylık bir değer verin; ay ay ne kazanıldığını ve ne kaybedildiğini görün.' },
        ],
        steps: [
          { t: 'Kendi aşamalarınızla görün', d: 'Kısa bir görüşmede sürecinizi konuşur, panoyu ona göre ayarlarız.' },
          { t: 'Kayıtlarınızı içe aktarın', d: 'Excel ya da CSV dosyanızı getirin. Hiçbir şey yazılmadan önce nelerin oluşacağını görürsünüz.' },
          { t: 'Ekibi davet edin', d: 'E-postayla ya da bağlantıyla. İlk günden her kaydın bir sorumlusu olur.' },
        ],
        limit: 'Soğuk e-posta kampanyası göndermez ve fatura kesmez.',
        faq: [
          { q: 'Aşamaları değiştirebilir miyiz?', a: 'Evet. Adlarını ve sırasını değiştirebilir, her birine süre koyabilirsiniz. Kurulumu birlikte yaparız.' },
          { q: 'Bir temsilci diğerlerinin kayıtlarını görür mü?', a: 'Hayır. Temsilci yalnızca kendi kayıtlarını görür. Yöneticiler her şeyi görür.' },
          { q: 'Telefonda çalışıyor mu?', a: 'Evet, tarayıcıda çalışır ve ana ekrana eklenebilir.' },
          { q: 'Nasıl başlarız?', a: 'Demo isteyin. Açık kayıt yoktur: çalışma alanınızı biz açarız, ekibinizi siz davet edersiniz.' },
        ],
      },
      de: {
        nav: 'Vertriebspipeline',
        metaTitle: 'Vertriebspipeline für kleine Teams',
        metaDescription: 'Jeder Lead auf einem Board, mit nächstem Schritt, Termin und Zuständigem. Sehen Sie, wo Deals hängen und warum Sie verlieren. Demo anfragen.',
        title: 'Sehen, welche Deals laufen und welche hängen',
        lead: 'Eine Pipeline hilft nur, wenn jeder offene Deal einen nächsten Schritt hat. Diese hier zeigt Ihnen die Deals, bei denen er fehlt.',
        points: [
          { t: 'Ein Board für das ganze Team', d: 'Ziehen Sie einen Lead von neu bis gewonnen oder verloren. Wer wann was verschoben hat, bleibt nachlesbar.' },
          { t: 'Ein nächster Schritt mit Datum', d: 'Notieren Sie „Donnerstag wegen Preis anrufen“, und der Zuständige wird am Donnerstag erinnert. Passiert nichts, steht der Lead auf der Liste mit Handlungsbedarf.' },
          { t: 'Fristen je Phase', d: 'Legen Sie fest, wie lange ein Lead in jeder Phase warten darf. Ist die Zeit um, erfährt es erst der Vertriebler, später Sie.' },
          { t: 'Jeder hat sein eigenes Buch', d: 'Vertriebler sehen ihre Leads, Accounts und Wiedervorlagen und halten einen Anruf in Sekunden fest.' },
          { t: 'Zahlen, mit denen Sie etwas anfangen', d: 'Wo Leads aussteigen, wie lange jede Phase dauert, was diesen Monat gewonnen wurde und warum Deals verloren gingen.' },
          { t: 'Wert je Account', d: 'Geben Sie einem Account einen geschätzten Monatswert und sehen Sie Monat für Monat, was gewonnen und was verloren wurde.' },
        ],
        steps: [
          { t: 'Mit Ihren Phasen ansehen', d: 'In einem kurzen Gespräch gehen wir Ihren Ablauf durch und stellen das Board passend ein.' },
          { t: 'Leads importieren', d: 'Bringen Sie eine Excel- oder CSV-Datei mit. Sie sehen, was angelegt wird, bevor etwas geschrieben wird.' },
          { t: 'Team einladen', d: 'Per E-Mail oder Link. Ab dem ersten Tag hat jeder Lead einen Zuständigen.' },
        ],
        limit: 'Es verschickt keine Kaltakquise-Mails und schreibt keine Rechnungen.',
        faq: [
          { q: 'Können wir die Phasen ändern?', a: 'Ja. Sie können sie umbenennen, neu ordnen und jeder eine Frist geben. Wir richten sie mit Ihnen ein.' },
          { q: 'Sieht ein Vertriebler die Leads der anderen?', a: 'Nein. Er sieht seine eigenen Leads. Administratoren sehen alles.' },
          { q: 'Läuft es auf dem Handy?', a: 'Ja, im Browser, und es lässt sich auf dem Startbildschirm ablegen.' },
          { q: 'Wie fangen wir an?', a: 'Fragen Sie eine Demo an. Eine offene Registrierung gibt es nicht: Wir legen Ihren Arbeitsbereich an, Sie laden Ihr Team ein.' },
        ],
      },
    },
  },
  {
    slug: 'spreadsheet-to-crm',
    product: 'marketing',
    shot: 'mkt-rep',
    copy: {
      en: {
        nav: 'From spreadsheet to CRM',
        metaTitle: 'From Excel to a CRM in an afternoon',
        metaDescription: 'Move your lead list out of Excel: import with a preview, find duplicates, give every lead an owner and a next step. Export any time.',
        title: 'Your lead list has outgrown the spreadsheet',
        lead: 'Two people edit the same row, a follow-up is forgotten, and nobody knows who called last. If that sounds familiar, the list is ready to move.',
        points: [
          { t: 'Import with a preview', d: 'Upload an Excel or CSV file and see row by row what will be created. Nothing is written until you say so.' },
          { t: 'Duplicates are found', d: 'A company you already have is recognised by its VAT ID, by name and country, or by e-mail. Two records of the same customer merge into one.' },
          { t: 'Reminders a cell cannot send', d: 'A follow-up date in a spreadsheet waits until someone looks. Here the owner gets a reminder that day.' },
          { t: 'The history stays with the lead', d: 'Calls, mails, meetings and notes sit on the record, in order. A colleague can take over without asking.' },
          { t: 'Everyone sees what they should', d: 'Reps see their own leads, administrators see all of them. No more file sent around by mail.' },
          { t: 'No lock-in', d: 'Export to Excel whenever you like. The code is open source under AGPL-3.0.' },
        ],
        steps: [
          { t: 'Tidy up the header row', d: 'Company, contact, e-mail, phone. Only the company name is required.' },
          { t: 'Import and check the preview', d: 'Fix what is marked in your file and upload it again, as often as you need.' },
          { t: 'Give every lead an owner', d: 'And a next step. After that the spreadsheet can go to the archive.' },
        ],
        limit: 'It is not a spreadsheet: there are no formulas and no free-form cells.',
        faq: [
          { q: 'How long does the move take?', a: 'For a clean list the import itself takes minutes. Most of the time goes into tidying up the columns first.' },
          { q: 'What if the import goes wrong?', a: 'The preview shows every row before anything is written. Rows with a problem are listed with the reason.' },
          { q: 'Can we get our data out again?', a: 'Yes, as an Excel file, at any time and without asking us.' },
          { q: 'Is a CRM worth it for three people?', a: 'If you have more open leads than you can keep in your head, yes. Below that, a spreadsheet is fine.' },
        ],
      },
      tr: {
        nav: 'Excel’den CRM’e',
        metaTitle: 'Bir öğleden sonrada Excel’den CRM’e',
        metaDescription: 'Müşteri listenizi Excel’den taşıyın: önizlemeli içe aktarma, mükerrer bulma, her kayda bir sorumlu ve sıradaki adım. İstediğiniz an dışa aktarın.',
        title: 'Müşteri listeniz artık tabloya sığmıyor',
        lead: 'Aynı satırı iki kişi değiştiriyor, bir takip unutuluyor, en son kimin aradığını kimse bilmiyor. Tanıdık geliyorsa liste taşınmaya hazır demektir.',
        points: [
          { t: 'Önizlemeli içe aktarma', d: 'Excel ya da CSV dosyasını yükleyin, satır satır nelerin oluşacağını görün. Siz onaylamadan hiçbir şey yazılmaz.' },
          { t: 'Mükerrerler bulunur', d: 'Zaten kayıtlı bir firma vergi numarasından, adından ve ülkesinden ya da e-postasından tanınır. Aynı müşterinin iki kaydı tek kayıtta birleşir.' },
          { t: 'Hücrenin gönderemediği hatırlatma', d: 'Tablodaki takip tarihi biri bakana kadar bekler. Burada sorumlusuna o gün hatırlatılır.' },
          { t: 'Geçmiş kayıtta kalır', d: 'Aramalar, e-postalar, toplantılar ve notlar sırayla kaydın üzerindedir. Bir iş arkadaşınız sormadan devralabilir.' },
          { t: 'Herkes görmesi gerekeni görür', d: 'Temsilciler kendi kayıtlarını, yöneticiler hepsini görür. Dosyayı e-postayla dolaştırmak biter.' },
          { t: 'Bağımlılık yok', d: 'İstediğiniz an Excel’e aktarın. Kod AGPL-3.0 ile açık kaynaktır.' },
        ],
        steps: [
          { t: 'Başlık satırını toparlayın', d: 'Firma, kişi, e-posta, telefon. Yalnızca firma adı zorunludur.' },
          { t: 'İçe aktarın, önizlemeye bakın', d: 'İşaretlenenleri dosyanızda düzeltip yeniden yükleyin; istediğiniz kadar deneyin.' },
          { t: 'Her kayda bir sorumlu verin', d: 'Bir de sıradaki adım. Sonrasında tablo arşive gidebilir.' },
        ],
        limit: 'Bir hesap tablosu değildir: formül ve serbest hücre yoktur.',
        faq: [
          { q: 'Taşınma ne kadar sürer?', a: 'Düzenli bir listede içe aktarmanın kendisi dakikalar sürer. Zamanın çoğu önce sütunları toparlamaya gider.' },
          { q: 'İçe aktarma yanlış giderse?', a: 'Önizleme, bir şey yazılmadan önce her satırı gösterir. Sorunlu satırlar nedeniyle birlikte listelenir.' },
          { q: 'Verimizi geri alabilir miyiz?', a: 'Evet; Excel dosyası olarak, istediğiniz an ve bize sormadan.' },
          { q: 'Üç kişilik ekip için CRM’e değer mi?', a: 'Aklınızda tutabileceğinizden fazla açık kaydınız varsa evet. Daha azsa tablo da yeter.' },
        ],
      },
      de: {
        nav: 'Von Excel zum CRM',
        metaTitle: 'Von Excel zum CRM an einem Nachmittag',
        metaDescription: 'Holen Sie Ihre Leadliste aus Excel: Import mit Vorschau, Dubletten finden, jedem Lead Zuständige und nächsten Schritt geben. Export jederzeit.',
        title: 'Ihre Leadliste ist der Tabelle entwachsen',
        lead: 'Zwei Leute ändern dieselbe Zeile, eine Wiedervorlage geht unter, und niemand weiß, wer zuletzt angerufen hat. Wenn Ihnen das bekannt vorkommt, ist die Liste reif für den Umzug.',
        points: [
          { t: 'Import mit Vorschau', d: 'Laden Sie eine Excel- oder CSV-Datei hoch und sehen Sie Zeile für Zeile, was angelegt wird. Geschrieben wird erst, wenn Sie zustimmen.' },
          { t: 'Dubletten werden gefunden', d: 'Eine Firma, die Sie schon haben, wird an USt-IdNr., an Name und Land oder an der E-Mail erkannt. Zwei Einträge desselben Kunden werden zu einem.' },
          { t: 'Erinnerungen, die eine Zelle nicht kann', d: 'Ein Datum in der Tabelle wartet, bis jemand hinsieht. Hier wird der Zuständige am selben Tag erinnert.' },
          { t: 'Der Verlauf bleibt beim Lead', d: 'Anrufe, E-Mails, Termine und Notizen stehen der Reihe nach am Eintrag. Kollegen können übernehmen, ohne nachzufragen.' },
          { t: 'Jeder sieht, was er sehen soll', d: 'Vertriebler sehen ihre Leads, Administratoren alle. Keine Datei mehr, die per Mail herumgeht.' },
          { t: 'Keine Abhängigkeit', d: 'Exportieren Sie jederzeit nach Excel. Der Code ist Open Source unter AGPL-3.0.' },
        ],
        steps: [
          { t: 'Kopfzeile aufräumen', d: 'Firma, Kontakt, E-Mail, Telefon. Pflicht ist nur der Firmenname.' },
          { t: 'Importieren und Vorschau prüfen', d: 'Korrigieren Sie Markiertes in Ihrer Datei und laden Sie sie erneut hoch, so oft Sie möchten.' },
          { t: 'Jedem Lead Zuständige geben', d: 'Und einen nächsten Schritt. Danach kann die Tabelle ins Archiv.' },
        ],
        limit: 'Es ist keine Tabellenkalkulation: Formeln und freie Zellen gibt es nicht.',
        faq: [
          { q: 'Wie lange dauert der Umzug?', a: 'Bei einer sauberen Liste dauert der Import selbst Minuten. Die meiste Zeit fließt vorher ins Aufräumen der Spalten.' },
          { q: 'Was, wenn beim Import etwas schiefgeht?', a: 'Die Vorschau zeigt jede Zeile, bevor etwas geschrieben wird. Zeilen mit einem Problem stehen mit Grund in der Liste.' },
          { q: 'Bekommen wir unsere Daten wieder heraus?', a: 'Ja, als Excel-Datei, jederzeit und ohne uns zu fragen.' },
          { q: 'Lohnt sich ein CRM für drei Leute?', a: 'Wenn Sie mehr offene Leads haben, als Sie im Kopf behalten, ja. Darunter reicht eine Tabelle.' },
        ],
      },
    },
  },
];

export function solutionPath(slug: string): string {
  return `/solutions/${slug}`;
}

export function solutionsFor(product: SolutionProduct): Solution[] {
  return SOLUTIONS.filter((s) => s.product === product);
}

/** The page for a slug in this product — another product's page does not exist here. */
export function findSolution(slug: string, product: SolutionProduct): Solution | null {
  return SOLUTIONS.find((s) => s.slug === slug && s.product === product) ?? null;
}

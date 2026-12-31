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
export const SOLUTION_LABELS: Record<Locale, { column: string; steps: string; limit: string; faq: string; more: string; pricing: string; features: string; all: string; indexTitle: string; indexLead: string }> = {
  en: { column: 'Solutions', steps: 'How you start', limit: 'What it does not do', faq: 'Questions we get', more: 'Also useful', pricing: 'See the prices', features: 'All features', all: 'All solutions', indexTitle: 'What would you like to manage?', indexLead: 'Each page shows one job: what you see on the screen, how you start and what the product does not do.' },
  tr: { column: 'Çözümler', steps: 'Nasıl başlarsınız', limit: 'Ne yapmaz', faq: 'Bize sorulanlar', more: 'Bunlar da işinize yarayabilir', pricing: 'Fiyatlara bakın', features: 'Tüm özellikler', all: 'Tüm çözümler', indexTitle: 'Neyi yönetmek istiyorsunuz?', indexLead: 'Her sayfa tek bir işi anlatır: ekranda ne gördüğünüzü, nasıl başladığınızı ve ürünün ne yapmadığını.' },
  de: { column: 'Lösungen', steps: 'So starten Sie', limit: 'Was es nicht kann', faq: 'Häufige Fragen', more: 'Auch interessant', pricing: 'Preise ansehen', features: 'Alle Funktionen', all: 'Alle Lösungen', indexTitle: 'Was möchten Sie verwalten?', indexLead: 'Jede Seite zeigt eine Aufgabe: was Sie auf dem Bildschirm sehen, wie Sie starten und was das Produkt nicht kann.' },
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
    slug: 'internship-reports',
    product: 'internship',
    shot: 'reports',
    copy: {
      en: {
        nav: 'Internship reports',
        metaTitle: 'Weekly internship reports, online and ready to print',
        metaDescription: 'Interns write their weekly report online, the mentor approves it, and you see who is missing. Print the whole internship as one booklet. Free to start.',
        title: 'Every week written, read and on file',
        lead: 'At the end of an internship somebody collects twelve reports from three mailboxes, and four of them were never written. Here the report is written in the week it belongs to, and the booklet is ready when the internship ends.',
        points: [
          { t: 'One report per week', d: 'What was done, how many hours, what got in the way. Interns save a draft and hand it in when it is ready.' },
          { t: 'A mentor who answers', d: 'The mentor approves the report or asks for changes with a comment. A corrected report comes back to the same place.' },
          { t: 'Who is missing, at a glance', d: 'A matrix shows every intern and every week: approved, waiting, late or missing. The weeks are counted from the internship itself, so nobody keeps a list.' },
          { t: 'Reminders without chasing', d: 'Interns are reminded once a week. You can remind everyone who is behind with one click, and nobody gets it twice in the same week.' },
          { t: 'A booklet to print', d: 'Cover page with company, mentor, period and total hours, every week with the mentor’s comment, and two lines to sign. Print it or save it as PDF.' },
          { t: 'Your figures in Excel', d: 'The matrix and the weekly detail export as one Excel file, for the coordinator or the school.' },
        ],
        steps: [
          { t: 'Open your organization', d: 'You become its administrator. No card, no trial clock.' },
          { t: 'Pair interns and mentors', d: 'Invite both sides or import your list from Excel or CSV, then give each intern a mentor.' },
          { t: 'Start the internship', d: 'Move the intern to the internship stage. From that week on a report is due, and the overview fills itself.' },
        ],
        limit: 'The booklet is not an officially recognised training record, and it does not fill in your school’s own form. It is signed on paper: there is no electronic signature on reports. Hours are what the intern enters, not time recording.',
        faq: [
          { q: 'What does it cost?', a: 'The Community plan is free for up to {pairs} active mentor–intern pairs and {admins} administrators. Mentors and interns never count as paid seats.' },
          { q: 'Will our school accept the booklet?', a: 'Ask the school before the internship starts. Many want a list of weeks with hours and a signature, and the booklet has those. If yours insists on its own form, the texts can be copied from here.' },
          { q: 'Can a company use it without a school?', a: 'Yes. A company can also use it only to know what its interns are working on and where they are stuck.' },
          { q: 'What happens to a week that was forgotten?', a: 'It stays visible as missing. The intern can still write it, and it is then marked as late.' },
        ],
      },
      tr: {
        nav: 'Staj raporları',
        metaTitle: 'Dijital staj defteri ve haftalık staj raporları',
        metaDescription: 'Stajyer haftalık raporunu çevrimiçi yazar, mentor onaylar, eksikleri siz görürsünüz. Bütün stajı tek defter olarak yazdırın. Ücretsiz başlayın.',
        title: 'Her hafta yazılmış, okunmuş, dosyasında',
        lead: 'Staj bittiğinde birisi üç ayrı posta kutusundan on iki rapor toplar, dördü hiç yazılmamıştır. Burada rapor ait olduğu hafta yazılır, staj bittiğinde defter hazırdır.',
        points: [
          { t: 'Haftada bir rapor', d: 'Ne yapıldı, kaç saat sürdü, nerede takıldı. Stajyer taslak kaydeder, hazır olunca teslim eder.' },
          { t: 'Cevap veren mentor', d: 'Mentor raporu onaylar ya da yorum yazıp düzeltme ister. Düzeltilen rapor aynı yere geri gelir.' },
          { t: 'Kimin eksiği var, tek bakışta', d: 'Bir tablo her stajyeri ve her haftayı gösterir: onaylı, bekliyor, geç ya da eksik. Haftalar stajın kendisinden sayılır, kimse ayrıca liste tutmaz.' },
          { t: 'Peşinden koşmadan hatırlatma', d: 'Stajyere haftada bir hatırlatılır. Geride kalan herkese tek tıkla hatırlatma gönderebilirsiniz; aynı hafta kimseye iki kez gitmez.' },
          { t: 'Yazdırılabilir staj defteri', d: 'Firma, mentor, dönem ve toplam saatin yer aldığı kapak, mentor yorumuyla birlikte her hafta ve iki imza satırı. Yazdırın ya da PDF olarak kaydedin.' },
          { t: 'Rakamlar Excel’de', d: 'Tablo ve haftalık ayrıntı tek bir Excel dosyası olarak dışa aktarılır; koordinatör ya da okul için.' },
        ],
        steps: [
          { t: 'Kurumunuzu açın', d: 'Yöneticisi siz olursunuz. Kart istenmez, deneme süresi yoktur.' },
          { t: 'Stajyerle mentoru eşleştirin', d: 'İki tarafı davet edin ya da listenizi Excel veya CSV dosyasından içe aktarın, sonra her stajyere bir mentor verin.' },
          { t: 'Stajı başlatın', d: 'Stajyeri staj aşamasına alın. O haftadan itibaren rapor beklenir ve tablo kendiliğinden dolar.' },
        ],
        limit: 'Defter resmî bir belge değildir ve okulunuzun kendi formunu doldurmaz. Kâğıt üzerinde imzalanır, raporlarda elektronik imza yoktur. Saatler stajyerin yazdığı saatlerdir, mesai takibi değildir. Öğrenciyseniz ve okulunuzun staj sistemini arıyorsanız okulunuzun sayfasına bakın.',
        faq: [
          { q: 'Ücreti nedir?', a: 'Community paketi {pairs} aktif mentor–stajyer eşleşmesine ve {admins} yöneticiye kadar ücretsizdir. Mentorlar ve stajyerler hiçbir zaman ücretli koltuk sayılmaz.' },
          { q: 'Okulumuz bu defteri kabul eder mi?', a: 'Staj başlamadan okula sorun. Çoğu okul haftaları, saatleri ve imzayı ister; defterde bunlar var. Okul kendi formunda ısrar ediyorsa metinler buradan kopyalanabilir.' },
          { q: 'Okul olmadan bir firma da kullanabilir mi?', a: 'Evet. Bir firma bunu yalnızca stajyerlerinin ne üzerinde çalıştığını ve nerede takıldığını bilmek için de kullanabilir.' },
          { q: 'Unutulan haftaya ne olur?', a: 'Eksik olarak görünmeye devam eder. Stajyer sonradan yazabilir, o zaman geç teslim olarak işaretlenir.' },
        ],
      },
      de: {
        nav: 'Praktikumsberichte',
        metaTitle: 'Praktikumsberichte online: Wochenberichte mit Freigabe',
        metaDescription: 'Praktikanten schreiben den Wochenbericht online, der Mentor gibt ihn frei, Sie sehen, was fehlt. Das ganze Praktikum als Heft drucken. Kostenlos starten.',
        title: 'Jede Woche geschrieben, gelesen, abgelegt',
        lead: 'Am Ende des Praktikums sammelt jemand zwölf Berichte aus drei Postfächern ein, und vier wurden nie geschrieben. Hier entsteht der Bericht in der Woche, in die er gehört, und das Heft ist fertig, wenn das Praktikum endet.',
        points: [
          { t: 'Ein Bericht pro Woche', d: 'Was wurde gemacht, wie viele Stunden, wo hakt es. Praktikanten speichern einen Entwurf und reichen ihn ein, wenn er fertig ist.' },
          { t: 'Ein Mentor, der antwortet', d: 'Der Mentor gibt den Bericht frei oder bittet mit einem Kommentar um Änderungen. Der korrigierte Bericht kommt an dieselbe Stelle zurück.' },
          { t: 'Auf einen Blick, wer fehlt', d: 'Eine Übersicht zeigt jeden Praktikanten und jede Woche: freigegeben, wartend, verspätet oder fehlend. Die Wochen zählt das Praktikum selbst, niemand führt eine Liste.' },
          { t: 'Erinnern, ohne nachzulaufen', d: 'Praktikanten werden einmal pro Woche erinnert. Alle, die im Rückstand sind, erinnern Sie mit einem Klick, und niemand bekommt die Nachricht zweimal in derselben Woche.' },
          { t: 'Ein Heft zum Drucken', d: 'Deckblatt mit Unternehmen, Mentor, Zeitraum und Gesamtstunden, jede Woche mit dem Kommentar des Mentors und zwei Zeilen für die Unterschriften. Drucken oder als PDF speichern.' },
          { t: 'Ihre Zahlen in Excel', d: 'Übersicht und Wochendetails lassen sich als eine Excel-Datei exportieren, für die Koordination oder die Hochschule.' },
        ],
        steps: [
          { t: 'Organisation anlegen', d: 'Sie werden Administrator. Keine Kreditkarte, keine Testfrist.' },
          { t: 'Praktikanten und Mentoren verbinden', d: 'Laden Sie beide Seiten ein oder importieren Sie Ihre Liste aus Excel oder CSV, und geben Sie jedem Praktikanten einen Mentor.' },
          { t: 'Praktikum starten', d: 'Setzen Sie den Praktikanten auf die Praktikumsphase. Ab dieser Woche wird ein Bericht erwartet, und die Übersicht füllt sich von selbst.' },
        ],
        limit: 'Das Heft ist kein amtlich anerkanntes Berichtsheft und ersetzt keinen Ausbildungsnachweis; es füllt auch kein eigenes Formular Ihrer Hochschule aus. Unterschrieben wird auf Papier, eine elektronische Signatur für Berichte gibt es nicht. Die Stunden trägt der Praktikant ein, es ist keine Zeiterfassung.',
        faq: [
          { q: 'Was kostet es?', a: 'Der Community-Plan ist kostenlos für bis zu {pairs} aktive Paare aus Mentor und Praktikant und {admins} Administratoren. Mentoren und Praktikanten zählen nie als bezahlte Plätze.' },
          { q: 'Erkennt unsere Hochschule das Heft an?', a: 'Fragen Sie vor Beginn des Praktikums nach. Oft werden Wochen, Stunden und eine Unterschrift verlangt, und die stehen im Heft. Besteht die Hochschule auf ihrem eigenen Formular, lassen sich die Texte von hier übernehmen.' },
          { q: 'Geht das auch ohne Hochschule?', a: 'Ja. Ein Unternehmen kann es auch nur nutzen, um zu wissen, woran die Praktikanten arbeiten und wo sie feststecken.' },
          { q: 'Was passiert mit einer vergessenen Woche?', a: 'Sie bleibt als fehlend sichtbar. Der Praktikant kann sie nachreichen, sie wird dann als verspätet markiert.' },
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
    slug: 'job-placement',
    product: 'internship',
    shot: 'company',
    copy: {
      en: {
        nav: 'From course to job',
        metaTitle: 'Job placement software for course providers',
        metaDescription: 'For bootcamps and training providers: bring graduates and employers together, follow interviews and offers, and record every hire. Free to start.',
        title: 'After the course, the job',
        lead: 'For bootcamps, training providers and integration programmes that promise a job, not just a certificate. Graduates, mentors and employers meet in one place, and you see who is still looking.',
        points: [
          { t: 'Everyone who is still looking', d: 'Each graduate stands on a stage of the board: looking, interview, offer, hired. A stage can carry a deadline, and whoever is overdue is marked.' },
          { t: 'Employers have their own door', d: 'A company describes the role, how many people it needs and which skills matter. It sees the graduates who agreed to be shown.' },
          { t: 'Who fits, and why', d: 'For each role the suitable graduates are listed with the reason: skills, target position, location. People decide, nobody is rejected automatically.' },
          { t: 'Interviews go through you', d: 'A company asks for an interview, you or the mentor approve it, and the meeting is set from the same page.' },
          { t: 'Offers with an answer', d: 'The graduate accepts or declines in their portal. An offer nobody answers expires on its date.' },
          { t: 'A record of every hire', d: 'Company, date, mentor and where the graduate came from, kept apart from those who found a job on their own. That is an honest placement figure.' },
        ],
        steps: [
          { t: 'Open your organization', d: 'You become its administrator. No card, no trial clock.' },
          { t: 'Import one course', d: 'An Excel or CSV list is enough. Put each graduate on the stage they are at today.' },
          { t: 'Invite the first employers', d: 'Each company gets its own access and sees only what concerns it.' },
        ],
        limit: 'It is not a public job board that brings applicants by itself, and it does not write the reports of a funding body or employment agency. From the Program plan on, your figures export to Excel and CSV.',
        faq: [
          { q: 'What does it cost?', a: 'The Community plan is free for up to {pairs} active mentor–participant pairs and {admins} administrators. Education and non-profit organisations pay {discount} less than the list price on larger plans.' },
          { q: 'Which employers see our graduates?', a: 'Only companies you have given access, and only graduates who agreed to be shown. The consent is recorded and can be taken back.' },
          { q: 'Can a role be shared publicly?', a: 'Yes. If the company switches it on, each open role gets its own page to share, prepared for job search engines.' },
          { q: 'Do we need mentors for this?', a: 'A pair needs a person who is responsible for the graduate. That can be a mentor, a coach or someone from your team.' },
        ],
      },
      tr: {
        nav: 'Kurstan işe',
        metaTitle: 'Eğitim kurumları için işe yerleştirme yazılımı',
        metaDescription: 'Bootcamp ve eğitim kurumları için: mezunları işverenlerle buluşturun, görüşme ve teklifleri izleyin, her işe alımı kaydedin. Ücretsiz başlayın.',
        title: 'Kurs bitti, sıra işte',
        lead: 'Yalnızca sertifika değil iş de vaat eden bootcamp’ler, eğitim kurumları ve uyum programları için. Mezunlar, mentorlar ve işverenler tek yerde buluşur; kimin hâlâ iş aradığını görürsünüz.',
        points: [
          { t: 'Hâlâ iş arayan herkes', d: 'Her mezun panoda bir aşamadadır: arıyor, görüşmede, teklif aldı, işe girdi. Aşamaya süre koyabilirsiniz; geciken işaretlenir.' },
          { t: 'İşverenin kendi girişi var', d: 'Şirket pozisyonu, kaç kişi aradığını ve hangi becerilerin önemli olduğunu yazar. Görünmeyi kabul eden mezunları görür.' },
          { t: 'Kim uygun, neden uygun', d: 'Her pozisyon için uygun mezunlar gerekçesiyle listelenir: beceri, hedef pozisyon, konum. Kararı insanlar verir, kimse otomatik elenmez.' },
          { t: 'Görüşmeler sizden geçer', d: 'Şirket görüşme ister, siz ya da mentor onaylarsınız, toplantı aynı sayfadan ayarlanır.' },
          { t: 'Cevabı olan teklifler', d: 'Mezun teklifi portalından kabul eder ya da reddeder. Cevapsız kalan teklif tarihinde kapanır.' },
          { t: 'Her işe alımın kaydı', d: 'Şirket, tarih, mentor ve mezunun nereden geldiği. İşini kendi bulanlar ayrı tutulur; yerleştirme rakamınız dürüst kalır.' },
        ],
        steps: [
          { t: 'Kurumunuzu açın', d: 'Yöneticisi siz olursunuz. Kart istenmez, deneme süresi yoktur.' },
          { t: 'Tek bir kursu içe aktarın', d: 'Excel ya da CSV listesi yeter. Her mezunu bugünkü aşamasına koyun.' },
          { t: 'İlk işverenleri davet edin', d: 'Her şirketin kendi girişi olur ve yalnızca kendini ilgilendireni görür.' },
        ],
        limit: 'Kendiliğinden başvuru getiren bir iş ilanı sitesi değildir; fon veren kurumun ya da iş kurumunun raporlarını da hazırlamaz. Program planından itibaren rakamlarınızı Excel ve CSV olarak dışa aktarırsınız.',
        faq: [
          { q: 'Ücreti nedir?', a: 'Community paketi {pairs} aktif mentor–katılımcı eşleşmesine ve {admins} yöneticiye kadar ücretsizdir. Daha büyük paketlerde eğitim kurumları ve kâr amacı gütmeyen kuruluşlar liste fiyatından {discount} indirim alır.' },
          { q: 'Mezunlarımızı hangi işverenler görür?', a: 'Yalnızca erişim verdiğiniz şirketler, onlar da yalnızca görünmeyi kabul eden mezunları. Onay kayda geçer ve geri alınabilir.' },
          { q: 'Bir ilan herkese açık paylaşılabilir mi?', a: 'Evet. Şirket bunu açarsa her açık pozisyonun paylaşılabilir, iş arama motorlarına hazır bir sayfası olur.' },
          { q: 'Bunun için mentor gerekiyor mu?', a: 'Her mezunun bir sorumlusu olmalıdır. Bu bir mentor, bir koç ya da ekibinizden biri olabilir.' },
        ],
      },
      de: {
        nav: 'Vom Kurs in den Job',
        metaTitle: 'Software für die Jobvermittlung nach dem Kurs',
        metaDescription: 'Für Bootcamps und Bildungsträger: Absolventen und Arbeitgeber zusammenbringen, Gespräche und Angebote verfolgen, jede Einstellung festhalten.',
        title: 'Nach dem Kurs kommt der Job',
        lead: 'Für Bootcamps, Bildungsträger und Integrationsprogramme, die einen Arbeitsplatz versprechen und nicht nur ein Zertifikat. Absolventen, Mentoren und Arbeitgeber treffen sich an einem Ort, und Sie sehen, wer noch sucht.',
        points: [
          { t: 'Alle, die noch suchen', d: 'Jeder Absolvent steht auf einer Phase im Board: auf Suche, im Gespräch, Angebot, eingestellt. Eine Phase kann eine Frist haben, Überfälliges wird markiert.' },
          { t: 'Arbeitgeber haben einen eigenen Zugang', d: 'Ein Unternehmen beschreibt die Stelle, die Zahl der Plätze und die wichtigen Fähigkeiten. Es sieht die Absolventen, die zugestimmt haben.' },
          { t: 'Wer passt, und warum', d: 'Zu jeder Stelle stehen passende Absolventen mit Begründung: Fähigkeiten, Zielposition, Ort. Entscheiden tun Menschen, automatisch abgelehnt wird niemand.' },
          { t: 'Gespräche laufen über Sie', d: 'Das Unternehmen bittet um ein Gespräch, Sie oder der Mentor geben es frei, und der Termin entsteht auf derselben Seite.' },
          { t: 'Angebote mit Antwort', d: 'Der Absolvent nimmt im Portal an oder lehnt ab. Ein Angebot ohne Antwort läuft zum Stichtag aus.' },
          { t: 'Jede Einstellung ist festgehalten', d: 'Unternehmen, Datum, Mentor und Herkunft des Absolventen, getrennt von denen, die selbst etwas gefunden haben. So bleibt die Vermittlungsquote ehrlich.' },
        ],
        steps: [
          { t: 'Organisation anlegen', d: 'Sie werden Administrator. Keine Kreditkarte, keine Testfrist.' },
          { t: 'Einen Kurs importieren', d: 'Eine Liste aus Excel oder CSV genügt. Setzen Sie jeden Absolventen auf seine heutige Phase.' },
          { t: 'Erste Arbeitgeber einladen', d: 'Jedes Unternehmen bekommt einen eigenen Zugang und sieht nur, was es betrifft.' },
        ],
        limit: 'Es ist keine öffentliche Jobbörse, die von selbst Bewerber bringt, und es schreibt keine Berichte für Kostenträger oder die Agentur für Arbeit. Ab dem Tarif Program exportieren Sie Ihre Zahlen nach Excel und CSV.',
        faq: [
          { q: 'Was kostet es?', a: 'Der Community-Plan ist kostenlos für bis zu {pairs} aktive Paare aus Mentor und Teilnehmer und {admins} Administratoren. In größeren Plänen zahlen Bildungseinrichtungen und gemeinnützige Organisationen {discount} weniger als den Listenpreis.' },
          { q: 'Welche Arbeitgeber sehen unsere Absolventen?', a: 'Nur Unternehmen, denen Sie Zugang geben, und nur Absolventen, die zugestimmt haben. Die Einwilligung wird protokolliert und ist widerrufbar.' },
          { q: 'Lässt sich eine Stelle öffentlich teilen?', a: 'Ja. Wenn das Unternehmen es einschaltet, bekommt jede offene Stelle eine eigene Seite zum Teilen, vorbereitet für Jobsuchmaschinen.' },
          { q: 'Brauchen wir dafür Mentoren?', a: 'Jeder Absolvent braucht eine zuständige Person. Das kann ein Mentor, ein Coach oder jemand aus Ihrem Team sein.' },
        ],
      },
    },
  },
  {
    slug: 'move-your-programme',
    product: 'internship',
    shot: 'mentor',
    copy: {
      en: {
        nav: 'Moving from Excel or another tool',
        metaTitle: 'Move your internship programme from Excel',
        metaDescription: 'Switch mid-programme without losing the history: people, pairs, stages and session notes move over with their original dates, after a full preview.',
        title: 'Switch while the programme is running',
        lead: 'Nobody changes tools between two cohorts. The pairs are active, the notes are months old, and starting from zero is not an option. So the history comes along.',
        points: [
          { t: 'Four lists, one move', d: 'People, pairs, stage history and session notes. One Excel file with a sheet for each is enough, or separate CSV files. A plain list of interns that names each one’s mentor is enough to start.' },
          { t: 'The original dates stay', d: 'A meeting from March stays a meeting from March. The time in each stage counts from when it really began.' },
          { t: 'Your columns, your words', d: 'Common column names in English, German and Turkish are recognized. You match the rest once, stages included. A stage nobody matched is an error, never a guess.' },
          { t: 'Rehearse as often as you like', d: 'The preview says for every row what will happen and why. Nothing is written before you confirm.' },
          { t: 'Nobody gets an e-mail by surprise', d: 'Moving the data tells no one. When everything looks right, you send the sign-in links to mentors and interns with one button.' },
          { t: 'Running it twice does no harm', d: 'People are recognized by e-mail address, pairs by both. A second run adds what is missing and never overwrites what someone typed.' },
        ],
        steps: [
          { t: 'Export your lists', d: 'From your spreadsheet or your current tool, or fill in the empty Excel file that waits on the import page. An e-mail address per person is what holds the lists together.' },
          { t: 'Match and preview', d: 'Upload the files, check the proposed columns and stages, and correct your file until the preview reads right.' },
          { t: 'Confirm, then invite', d: 'The data is there with its history. Now send the sign-in links.' },
        ],
        limit: 'Messages, documents, evaluations, goals, calendar events and companies do not move over; there is no list for them. A file may have up to 5,000 rows. There is no automatic connection to another tool: you bring its export.',
        faq: [
          { q: 'How long does it take?', a: 'The run itself takes minutes. Plan the time for tidying up your lists; the preview shows you what is still missing.' },
          { q: 'Can we see it before we decide?', a: 'Yes. The preview needs no commitment, and in the Community plan {pairs} active pairs and {admins} administrators are free.' },
          { q: 'What happens to an intern who already has another mentor?', a: 'A pair that would give someone a second active mentor is skipped, and the preview says so.' },
          { q: 'Can you do it for us?', a: 'It is built so that you can do it yourself, without a developer. If a column or a stage in your export does not fit, write to us through the contact form.' },
        ],
      },
      tr: {
        nav: 'Excel’den ya da başka araçtan geçiş',
        metaTitle: 'Staj programınızı Excel’den taşıyın',
        metaDescription: 'Program sürerken geçiş yapın: kişiler, eşleşmeler, aşamalar ve görüşme notları özgün tarihleriyle ve tam bir önizlemeden sonra taşınır.',
        title: 'Program sürerken geçiş yapın',
        lead: 'Kimse iki dönem arasında araç değiştirmez. Eşleşmeler sürüyor, notlar aylar öncesine uzanıyor, sıfırdan başlamak seçenek değil. Bu yüzden geçmiş de sizinle gelir.',
        points: [
          { t: 'Dört liste, tek taşıma', d: 'Kişiler, eşleşmeler, aşama geçmişi ve görüşme notları. Her birinin ayrı sayfada durduğu tek bir Excel dosyası ya da ayrı CSV dosyaları yeter. Başlamak için her birinin mentorunun yazdığı sıradan bir stajyer listesi de yeterlidir.' },
          { t: 'Özgün tarihler korunur', d: 'Marttaki görüşme martta kalır. Bir aşamada geçen süre, gerçekten başladığı günden sayılır.' },
          { t: 'Sizin sütunlarınız, sizin sözcükleriniz', d: 'Türkçe, Almanca ve İngilizce yaygın sütun adları tanınır. Kalanı, aşamalar dahil, bir kez eşlersiniz. Eşlenmeyen aşama hata olarak gösterilir, tahmin edilmez.' },
          { t: 'İstediğiniz kadar prova edin', d: 'Önizleme her satır için ne olacağını ve nedenini söyler. Siz onaylamadan hiçbir şey yazılmaz.' },
          { t: 'Kimseye habersiz e-posta gitmez', d: 'Verinin taşınması kimseye bildirilmez. Her şey doğru göründüğünde mentorlara ve stajyerlere giriş bağlantılarını tek tuşla gönderirsiniz.' },
          { t: 'İki kez çalıştırmak zarar vermez', d: 'Kişiler e-postalarından, eşleşmeler iki e-postadan tanınır. İkinci çalıştırma eksikleri ekler, birinin yazdığının üzerine yazmaz.' },
        ],
        steps: [
          { t: 'Listelerinizi dışa aktarın', d: 'Tablonuzdan ya da şu an kullandığınız araçtan; isterseniz taşıma sayfasındaki boş Excel dosyasını doldurun. Listeleri birbirine bağlayan, kişinin e-posta adresidir.' },
          { t: 'Eşleyin ve önizleyin', d: 'Dosyaları yükleyin, önerilen sütunlara ve aşamalara bakın, önizleme doğru görünene kadar dosyanızı düzeltin.' },
          { t: 'Onaylayın, sonra çağırın', d: 'Veriler geçmişiyle birlikte yerinde. Şimdi giriş bağlantılarını gönderin.' },
        ],
        limit: 'Mesajlar, belgeler, değerlendirmeler, hedefler, takvim kayıtları ve firmalar taşınmaz; bunlar için bir liste yoktur. Bir dosya en fazla 5.000 satır olabilir. Başka bir araca otomatik bağlantı yoktur, dışa aktardığınız dosyayı siz getirirsiniz.',
        faq: [
          { q: 'Ne kadar sürer?', a: 'Taşımanın kendisi dakikalar sürer. Zamanı listeleri toparlamaya ayırın; önizleme neyin eksik olduğunu gösterir.' },
          { q: 'Karar vermeden önce görebilir miyiz?', a: 'Evet. Önizleme sizi hiçbir şeye bağlamaz; Community planında {pairs} etkin eşleşme ve {admins} yönetici ücretsizdir.' },
          { q: 'Zaten başka mentoru olan stajyer ne olur?', a: 'Birine ikinci bir etkin mentor verecek eşleşme atlanır ve önizleme bunu söyler.' },
          { q: 'Bizim için siz yapar mısınız?', a: 'Taşımayı yazılımcı olmadan kendiniz yapabilirsiniz. Dosyanızdaki bir sütun ya da aşama uymuyorsa iletişim formundan bize yazın.' },
        ],
      },
      de: {
        nav: 'Umstieg von Excel oder einem anderen Tool',
        metaTitle: 'Praktikumsprogramm aus Excel übernehmen',
        metaDescription: 'Umsteigen im laufenden Programm: Personen, Paare, Phasen und Gesprächsnotizen kommen mit ihren ursprünglichen Daten mit, nach voller Vorschau.',
        title: 'Umsteigen, während das Programm läuft',
        lead: 'Niemand wechselt das Werkzeug zwischen zwei Jahrgängen. Die Paare sind aktiv, die Notizen reichen Monate zurück, und bei null anfangen kommt nicht infrage. Deshalb kommt der Verlauf mit.',
        points: [
          { t: 'Vier Listen, ein Umzug', d: 'Personen, Paare, Phasenverlauf und Gesprächsnotizen. Eine Excel-Datei mit je einem Blatt genügt, oder einzelne CSV-Dateien. Für den Anfang reicht auch eine einfache Praktikantenliste, in der steht, wer wen betreut.' },
          { t: 'Die ursprünglichen Daten bleiben', d: 'Ein Gespräch vom März bleibt ein Gespräch vom März. Die Zeit in einer Phase zählt ab dem Tag, an dem sie wirklich begann.' },
          { t: 'Ihre Spalten, Ihre Begriffe', d: 'Übliche Spaltennamen auf Deutsch, Englisch und Türkisch werden erkannt. Den Rest ordnen Sie einmal zu, auch die Phasen. Eine nicht zugeordnete Phase ist ein Fehler und wird nie geraten.' },
          { t: 'Proben, so oft Sie möchten', d: 'Die Vorschau sagt zu jeder Zeile, was passiert und warum. Geschrieben wird erst, wenn Sie bestätigen.' },
          { t: 'Niemand bekommt überraschend Post', d: 'Vom Umzug der Daten erfährt niemand. Wenn alles stimmt, senden Sie Mentoren und Praktikanten die Anmeldelinks mit einem Klick.' },
          { t: 'Zweimal ausführen schadet nicht', d: 'Personen werden an der E-Mail-Adresse erkannt, Paare an beiden. Ein zweiter Lauf ergänzt, was fehlt, und überschreibt nichts, was jemand eingetragen hat.' },
        ],
        steps: [
          { t: 'Listen exportieren', d: 'Aus Ihrer Tabelle oder Ihrem heutigen Werkzeug, oder Sie füllen die leere Excel-Datei von der Importseite aus. Die E-Mail-Adresse jeder Person hält die Listen zusammen.' },
          { t: 'Zuordnen und prüfen', d: 'Laden Sie die Dateien hoch, prüfen Sie die vorgeschlagenen Spalten und Phasen und korrigieren Sie Ihre Datei, bis die Vorschau stimmt.' },
          { t: 'Bestätigen, dann einladen', d: 'Die Daten sind samt Verlauf da. Jetzt senden Sie die Anmeldelinks.' },
        ],
        limit: 'Nachrichten, Dokumente, Beurteilungen, Ziele, Kalendereinträge und Firmen ziehen nicht mit um; dafür gibt es keine Liste. Eine Datei darf bis zu 5.000 Zeilen haben. Eine automatische Verbindung zu einem anderen Werkzeug gibt es nicht: Sie bringen dessen Export mit.',
        faq: [
          { q: 'Wie lange dauert das?', a: 'Der Lauf selbst dauert Minuten. Planen Sie die Zeit für das Aufräumen Ihrer Listen ein; die Vorschau zeigt, was noch fehlt.' },
          { q: 'Können wir es vor der Entscheidung ansehen?', a: 'Ja. Die Vorschau verpflichtet Sie zu nichts, und im Community-Tarif sind {pairs} aktive Paare und {admins} Administratoren kostenlos.' },
          { q: 'Was ist mit Praktikanten, die schon einen anderen Mentor haben?', a: 'Ein Paar, das jemandem einen zweiten aktiven Mentor geben würde, wird übersprungen, und die Vorschau sagt es.' },
          { q: 'Übernehmen Sie das für uns?', a: 'Der Umzug ist so gebaut, dass Sie ihn ohne Entwickler selbst machen. Passt eine Spalte oder Phase aus Ihrem Export nicht, schreiben Sie uns über das Kontaktformular.' },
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
          { t: 'Tidy up the header row', d: 'Company, contact, e-mail, stage, follow-up date, next step. Only the company name is required; a lead also needs an e-mail address or a phone number. Without a stage column you choose one stage for the whole list.' },
          { t: 'Import and check the preview', d: 'Fix what is marked in your file and upload it again, as often as you need.' },
          { t: 'Give every lead an owner', d: 'And a next step. After that the spreadsheet can go to the archive.' },
        ],
        limit: 'It is not a spreadsheet: there are no formulas and no free-form cells.',
        faq: [
          { q: 'How long does the move take?', a: 'For a clean list the import itself takes minutes. Most of the time goes into tidying up the columns first.' },
          { q: 'What if the import goes wrong?', a: 'The preview shows every row before anything is written. Rows with a problem are listed with the reason.' },
          { q: 'We are coming from another CRM. Does that work too?', a: 'Yes. Export your contacts there as Excel or CSV. The column names of HubSpot, Pipedrive, Zoho, Salesforce, Google Contacts and Outlook are recognised. A file with one row per person is read as it is: the company is created once, and its other people become its contacts. Stage names of your own are matched to ours before anything is written.' },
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
          { t: 'Başlık satırını toparlayın', d: 'Firma, kişi, e-posta, aşama, takip tarihi, sıradaki adım. Yalnızca firma adı zorunludur; satış kaydı için e-posta ya da telefon da gerekir. Aşama sütunu yoksa bütün liste için tek bir aşama seçersiniz.' },
          { t: 'İçe aktarın, önizlemeye bakın', d: 'İşaretlenenleri dosyanızda düzeltip yeniden yükleyin; istediğiniz kadar deneyin.' },
          { t: 'Her kayda bir sorumlu verin', d: 'Bir de sıradaki adım. Sonrasında tablo arşive gidebilir.' },
        ],
        limit: 'Bir hesap tablosu değildir: formül ve serbest hücre yoktur.',
        faq: [
          { q: 'Taşınma ne kadar sürer?', a: 'Düzenli bir listede içe aktarmanın kendisi dakikalar sürer. Zamanın çoğu önce sütunları toparlamaya gider.' },
          { q: 'İçe aktarma yanlış giderse?', a: 'Önizleme, bir şey yazılmadan önce her satırı gösterir. Sorunlu satırlar nedeniyle birlikte listelenir.' },
          { q: 'Başka bir CRM’den geliyoruz. O da olur mu?', a: 'Evet. Kişilerinizi oradan Excel ya da CSV olarak dışa aktarın. HubSpot, Pipedrive, Zoho, Salesforce, Google Kişiler ve Outlook’un sütun adları tanınır. Her satırda bir kişi olan dosya olduğu gibi okunur: firma bir kez oluşur, diğer kişiler o firmanın kişileri olur. Kendi aşama adlarınız, bir şey yazılmadan önce bizimkilerle eşlenir.' },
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
          { t: 'Kopfzeile aufräumen', d: 'Firma, Kontakt, E-Mail, Phase, Wiedervorlage, nächster Schritt. Pflicht ist nur der Firmenname; ein Lead braucht auch E-Mail oder Telefon. Fehlt die Spalte für die Phase, wählen Sie eine Phase für die ganze Liste.' },
          { t: 'Importieren und Vorschau prüfen', d: 'Korrigieren Sie Markiertes in Ihrer Datei und laden Sie sie erneut hoch, so oft Sie möchten.' },
          { t: 'Jedem Lead Zuständige geben', d: 'Und einen nächsten Schritt. Danach kann die Tabelle ins Archiv.' },
        ],
        limit: 'Es ist keine Tabellenkalkulation: Formeln und freie Zellen gibt es nicht.',
        faq: [
          { q: 'Wie lange dauert der Umzug?', a: 'Bei einer sauberen Liste dauert der Import selbst Minuten. Die meiste Zeit fließt vorher ins Aufräumen der Spalten.' },
          { q: 'Was, wenn beim Import etwas schiefgeht?', a: 'Die Vorschau zeigt jede Zeile, bevor etwas geschrieben wird. Zeilen mit einem Problem stehen mit Grund in der Liste.' },
          { q: 'Wir kommen von einem anderen CRM. Geht das auch?', a: 'Ja. Exportieren Sie Ihre Kontakte dort als Excel oder CSV. Die Spaltennamen von HubSpot, Pipedrive, Zoho, Salesforce, Google Kontakte und Outlook werden erkannt. Eine Datei mit einer Zeile pro Person wird gelesen, wie sie ist: Die Firma wird einmal angelegt, die weiteren Personen werden ihre Kontakte. Eigene Phasennamen ordnen Sie unseren zu, bevor etwas geschrieben wird.' },
          { q: 'Bekommen wir unsere Daten wieder heraus?', a: 'Ja, als Excel-Datei, jederzeit und ohne uns zu fragen.' },
          { q: 'Lohnt sich ein CRM für drei Leute?', a: 'Wenn Sie mehr offene Leads haben, als Sie im Kopf behalten, ja. Darunter reicht eine Tabelle.' },
        ],
      },
    },
  },
  {
    slug: 'partner-programme',
    product: 'marketing',
    shot: 'mkt-partners',
    copy: {
      en: {
        nav: 'Partner programme',
        metaTitle: 'Partner programme software with commissions',
        metaDescription: 'Run your affiliate or referral programme inside the CRM: your own commission plan, a portal for partners, refunds and payouts. Request a demo.',
        title: 'A partner programme that adds up',
        lead: 'Partners bring customers, customers pay, partners want to know what they earned. Here the commission follows from the payment, and both sides see the same figure.',
        points: [
          { t: 'Your own commission plan', d: 'A fixed amount by the size of the first payment, a percentage from a certain customer on, and for how many months. Special terms for one partner have a start date.' },
          { t: 'The commission follows the payment', d: 'Enter a payment by hand, import the monthly invoices or send it through the API. The commission is there at once and waits for your approval.' },
          { t: 'A portal for every partner', d: 'Partners see their link, their customers, their commissions and their payouts, and nobody else’s.' },
          { t: 'Contract first', d: 'A partner accepts your contract before the portal opens. If you change it, they are asked again.' },
          { t: 'Applications you decide on', d: 'Publish a page about your programme with the commission table. Whoever applies gets an account only after you approve.' },
          { t: 'Refunds are part of the sum', d: 'When a customer gets money back, the commission goes down by the same share. If it was already paid out, it is deducted from the next payout.' },
        ],
        steps: [
          { t: 'Write down your terms', d: 'On a short call we enter your commission plan and your contract text with you.' },
          { t: 'Bring your partners', d: 'Invite them by e-mail or import an existing programme. Partners keep the code they already share.' },
          { t: 'Approve and pay out', d: 'Approve the commissions, make the transfer and record it. The partner sees it in the portal.' },
        ],
        limit: 'It does not find partners for you and it does not move money: the bank transfer stays with you. Commissions are in euros.',
        faq: [
          { q: 'How does a customer get linked to a partner?', a: 'Through the code in the partner’s link, which your sign-up reports to the CRM through the API. Without that connection you pick the partner when you enter the first payment.' },
          { q: 'Do you track the people who click?', a: 'No. Clicks are counted per partner and day. No cookie is set and no IP address is stored. To count a visitor only once, a scrambled key is kept until the end of the day.' },
          { q: 'What if we change the commission plan?', a: 'The new plan counts from then on. Commissions you have already approved or paid stay as they are.' },
          { q: 'Is it a separate product?', a: 'No. It is part of the same CRM as your leads and accounts, with the same sign-in for your team.' },
        ],
      },
      tr: {
        nav: 'Partner programı',
        metaTitle: 'Komisyonlu partner programı yazılımı',
        metaDescription: 'Satış ortaklığı programınızı CRM içinde yürütün: kendi komisyon planınız, partnerlere ayrı portal, iadeler ve ödemeler. Demo isteyin.',
        title: 'Hesabı tutan bir partner programı',
        lead: 'Partner müşteri getirir, müşteri öder, partner ne kazandığını bilmek ister. Burada komisyon ödemeden hesaplanır ve iki taraf da aynı rakamı görür.',
        points: [
          { t: 'Kendi komisyon planınız', d: 'İlk ödemenin büyüklüğüne göre sabit tutar, belli bir müşteriden sonra yüzde ve bunun kaç ay süreceği. Tek bir partnere özel koşulun da başlangıç tarihi olur.' },
          { t: 'Komisyon ödemeyi izler', d: 'Ödemeyi elle girin, aylık faturaları içe aktarın ya da API ile gönderin. Komisyon hemen oluşur ve onayınızı bekler.' },
          { t: 'Her partnere bir portal', d: 'Partner kendi linkini, müşterilerini, komisyonlarını ve ödemelerini görür; başkasınınkini görmez.' },
          { t: 'Önce sözleşme', d: 'Partner, portal açılmadan önce sözleşmenizi kabul eder. Sözleşmeyi değiştirirseniz yeniden sorulur.' },
          { t: 'Kararı sizde olan başvurular', d: 'Programınızı komisyon tablosuyla anlatan bir sayfa yayınlayın. Başvuranın hesabı ancak siz onaylayınca açılır.' },
          { t: 'İadeler hesabın içinde', d: 'Müşteriye para iade edilince komisyon da aynı oranda düşer. Zaten ödendiyse sonraki ödemeden kesilir.' },
        ],
        steps: [
          { t: 'Koşullarınızı yazın', d: 'Kısa bir görüşmede komisyon planınızı ve sözleşme metninizi birlikte gireriz.' },
          { t: 'Partnerlerinizi getirin', d: 'E-postayla davet edin ya da mevcut programı içe aktarın. Partnerler paylaştıkları kodu korur.' },
          { t: 'Onaylayın ve ödeyin', d: 'Komisyonları onaylayın, havaleyi yapın ve kaydedin. Partner bunu portalında görür.' },
        ],
        limit: 'Sizin için partner bulmaz ve para göndermez: banka havalesi sizde kalır. Komisyonlar euro cinsindendir.',
        faq: [
          { q: 'Müşteri partnere nasıl bağlanır?', a: 'Partnerin linkindeki kodla; kayıt sayfanız bunu API üzerinden CRM’e bildirir. Bu bağlantı yoksa ilk ödemeyi girerken partneri siz seçersiniz.' },
          { q: 'Linke tıklayanları izliyor musunuz?', a: 'Hayır. Tıklamalar partner ve gün başına sayılır. Çerez konmaz, IP adresi saklanmaz. Aynı ziyaretçiyi bir kez saymak için gün sonuna kadar karıştırılmış bir anahtar tutulur.' },
          { q: 'Komisyon planını değiştirirsek ne olur?', a: 'Yeni plan o andan sonrası için geçerlidir. Onayladığınız ya da ödediğiniz komisyonlar olduğu gibi kalır.' },
          { q: 'Ayrı bir ürün mü?', a: 'Hayır. Müşteri adaylarınız ve hesaplarınızla aynı CRM’in parçasıdır; ekibiniz aynı girişi kullanır.' },
        ],
      },
      de: {
        nav: 'Partnerprogramm',
        metaTitle: 'Software für Partnerprogramme mit Provision',
        metaDescription: 'Ihr Affiliate- oder Empfehlungsprogramm im CRM: eigener Provisionsplan, Portal für Partner, Erstattungen und Auszahlungen. Demo anfragen.',
        title: 'Ein Partnerprogramm, das aufgeht',
        lead: 'Partner bringen Kunden, Kunden zahlen, Partner wollen wissen, was sie verdient haben. Hier ergibt sich die Provision aus der Zahlung, und beide Seiten sehen dieselbe Zahl.',
        points: [
          { t: 'Ihr eigener Provisionsplan', d: 'Ein fester Betrag nach Höhe der ersten Zahlung, ab einem bestimmten Kunden ein Prozentsatz, und für wie viele Monate. Sonderkonditionen für einen Partner haben ein Startdatum.' },
          { t: 'Die Provision folgt der Zahlung', d: 'Zahlung von Hand eintragen, Monatsrechnungen importieren oder per API senden. Die Provision steht sofort da und wartet auf Ihre Freigabe.' },
          { t: 'Ein Portal für jeden Partner', d: 'Partner sehen ihren Link, ihre Kunden, ihre Provisionen und ihre Auszahlungen, und nur ihre eigenen.' },
          { t: 'Erst der Vertrag', d: 'Ein Partner akzeptiert Ihren Vertrag, bevor sich das Portal öffnet. Ändern Sie ihn, wird erneut gefragt.' },
          { t: 'Bewerbungen, über die Sie entscheiden', d: 'Veröffentlichen Sie eine Seite zu Ihrem Programm mit Provisionstabelle. Ein Konto gibt es erst nach Ihrer Freigabe.' },
          { t: 'Erstattungen sind eingerechnet', d: 'Bekommt ein Kunde Geld zurück, sinkt die Provision im selben Verhältnis. War sie schon ausgezahlt, wird sie von der nächsten Auszahlung abgezogen.' },
        ],
        steps: [
          { t: 'Konditionen festhalten', d: 'In einem kurzen Gespräch tragen wir Provisionsplan und Vertragstext mit Ihnen ein.' },
          { t: 'Partner dazuholen', d: 'Laden Sie per E-Mail ein oder importieren Sie ein bestehendes Programm. Partner behalten den Code, den sie schon teilen.' },
          { t: 'Freigeben und auszahlen', d: 'Provisionen freigeben, überweisen und die Auszahlung eintragen. Der Partner sieht sie im Portal.' },
        ],
        limit: 'Es findet keine Partner für Sie und bewegt kein Geld: Die Überweisung bleibt bei Ihnen. Provisionen laufen in Euro.',
        faq: [
          { q: 'Wie wird ein Kunde einem Partner zugeordnet?', a: 'Über den Code im Link des Partners, den Ihre Registrierung per API an das CRM meldet. Ohne diese Anbindung wählen Sie den Partner bei der ersten Zahlung aus.' },
          { q: 'Verfolgen Sie, wer auf den Link klickt?', a: 'Nein. Klicks werden pro Partner und Tag gezählt. Es wird kein Cookie gesetzt und keine IP-Adresse gespeichert. Um einen Besucher nur einmal zu zählen, wird bis zum Tagesende ein verschlüsselter Wert aufbewahrt.' },
          { q: 'Was passiert, wenn wir den Provisionsplan ändern?', a: 'Der neue Plan gilt ab dann. Provisionen, die Sie schon freigegeben oder ausgezahlt haben, bleiben, wie sie sind.' },
          { q: 'Ist das ein eigenes Produkt?', a: 'Nein. Es gehört zum selben CRM wie Ihre Leads und Accounts, mit derselben Anmeldung für Ihr Team.' },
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

/** What a request form needs to name the page its visitor read (`?solution=<slug>`). */
export type SolutionTopic = { slug: string; label: string };

export function solutionTopics(product: SolutionProduct, locale: Locale): SolutionTopic[] {
  return solutionsFor(product).map((s) => ({ slug: s.slug, label: s.copy[locale].nav }));
}

/** The page for a slug in this product — another product's page does not exist here. */
export function findSolution(slug: string, product: SolutionProduct): Solution | null {
  return SOLUTIONS.find((s) => s.slug === slug && s.product === product) ?? null;
}

import type { Template } from './publicTemplates';

// The intern list as an Excel file. Part of TEMPLATES in publicTemplates.ts,
// whose rules for this copy apply here too. The first five columns are the
// fields of the people import (CANDIDATE_IMPORT_COLUMNS) under the import
// page's own names; `own` are the columns a list needs and the import leaves
// in the file, which the page says.
export const INTERN_TRACKER_TEMPLATE: Template = {
  slug: 'intern-tracker',
  solution: 'internship-management',
  copy: {
    en: {
      nav: 'Intern tracker for Excel',
      metaTitle: 'Intern tracker template for Excel, free download',
      metaDescription: 'Keep track of interns in twelve columns: contact, host company, mentor, first and last day, status and next step. Free Excel file, no sign-up.',
      title: 'Intern tracker for Excel',
      lead: 'Twelve columns that show who is where, who looks after them and what has to happen next.',
      sheetTitle: 'What goes into which column',
      sheet: [],
      list: {
        file: 'intern-tracker',
        people: {
          fullName: ['First and last name', 'Alex Miller'],
          email: ['The address they really read. One person, one address', 'alex@university.example'],
          phone: ['With the country code', '+44 20 7946 0000'],
          university: ['School or university, spelled the same way every time', 'Leeds'],
          department: ['What they study', 'Computer science'],
        },
        own: [
          ['Host company', 'Where the internship takes place', 'Northwind Trading'],
          ['Mentor', 'One name, not a department', 'Sam Carter'],
          ['First day', 'A date', '2027-03-01'],
          ['Last day', 'A date, so that you see early what is ending', '2027-05-28'],
          ['Status', 'One of a few fixed steps: Applied, Interview, Starting, In progress, Completed, Dropped out', 'In progress'],
          ['Next step on', 'A date, never “soon”', '2027-03-15'],
          ['Next step', 'One line: what you will do on that day', 'Ask for the first weekly report'],
        ],
      },
      tips: [
        { t: 'Sort by the next step', d: 'Every morning the top of the list is your day. A row without a date is an intern nobody is thinking of.' },
        { t: 'One mentor per intern', d: 'If two people are responsible, each believes the other one called. Write down one name.' },
        { t: 'Note only what you need', d: 'A shared file is read by many. Health, family and marks do not belong in it, and rows of past interns get deleted.' },
      ],
      limit: 'It is a list, not a programme: it reminds nobody, collects no weekly reports, and everyone who can open the file sees every row.',
      online: 'The file can be imported as it is. A preview shows every row first; name, e-mail, phone, university and field of study become a profile. The mentor, the first day and the status come along when the mentors already have an account. You then add the company; weekly reports and reminders follow from the stage.',
    },
    tr: {
      nav: 'Excel stajyer takip listesi',
      metaTitle: 'Stajyer takip çizelgesi, ücretsiz Excel şablonu',
      metaDescription: 'Stajyerleri on iki sütunda takip edin: iletişim, firma, mentor, başlangıç ve bitiş, durum, sıradaki adım. Ücretsiz Excel dosyası, üyelik gerekmez.',
      title: 'Excel stajyer takip listesi',
      lead: 'Kimin nerede olduğunu, onunla kimin ilgilendiğini ve sırada ne olduğunu gösteren on iki sütun.',
      sheetTitle: 'Hangi sütuna ne yazılır',
      sheet: [],
      list: {
        file: 'stajyer-takip-listesi',
        people: {
          fullName: ['Adı ve soyadı', 'Deniz Yılmaz'],
          email: ['Gerçekten okuduğu adres. Bir kişi, bir adres', 'deniz@universite.example'],
          phone: ['Ülke koduyla', '+90 212 000 00 00'],
          university: ['Okul ya da üniversite; her seferinde aynı yazımla', 'Ege Üniversitesi'],
          department: ['Ne okuduğu', 'Bilgisayar mühendisliği'],
        },
        own: [
          ['Staj yeri', 'Stajın yapıldığı firma', 'Örnek Yazılım'],
          ['Mentor', 'Bir bölüm değil, tek bir isim', 'Ece Demir'],
          ['İlk gün', 'Bir tarih', '2027-03-01'],
          ['Son gün', 'Bir tarih; neyin bittiğini erkenden görürsünüz', '2027-05-28'],
          ['Durum', 'Sayılı adımlardan biri: Başvurdu, Mülakat, Başlıyor, Devam ediyor, Tamamladı, Ayrıldı', 'Devam ediyor'],
          ['Sıradaki adımın tarihi', 'Bir tarih; “yakında” olmaz', '2027-03-15'],
          ['Sıradaki adım', 'Tek satır: o gün ne yapacaksınız', 'İlk haftalık raporu iste'],
        ],
      },
      tips: [
        { t: 'Sıradaki adıma göre sıralayın', d: 'Her sabah listenin başı o günün işidir. Tarihi olmayan satır, kimsenin aklında olmayan bir stajyerdir.' },
        { t: 'Her stajyere tek mentor', d: 'İki sorumlu varsa her biri ötekinin aradığını sanır. Tek bir isim yazın.' },
        { t: 'Yalnız gerekeni yazın', d: 'Paylaşılan dosyayı çok kişi okur. Sağlık, aile ve not bilgisi oraya yazılmaz; stajı bitenlerin satırları silinir.' },
      ],
      limit: 'Bir listedir, program değildir: kimseye hatırlatma göndermez, haftalık rapor toplamaz ve dosyayı açabilen herkes bütün satırları görür.',
      online: 'Dosya olduğu gibi içe aktarılır. Önce her satırın önizlemesi görünür; ad, e-posta, telefon, üniversite ve bölüm bir profil olur. Mentorların hesabı varsa mentor, ilk gün ve durum da birlikte gelir. Firmayı sonra eklersiniz; haftalık raporlar ve hatırlatmalar aşamaya göre işler.',
    },
    de: {
      nav: 'Praktikantenliste für Excel',
      metaTitle: 'Praktikantenliste als Excel-Vorlage, kostenlos',
      metaDescription: 'Praktikanten in zwölf Spalten im Blick: Kontakt, Betrieb, Betreuung, erster und letzter Tag, Stand, nächster Schritt. Kostenlos, ohne Anmeldung.',
      title: 'Praktikantenliste für Excel',
      lead: 'Zwölf Spalten, die zeigen, wer wo ist, wer sich kümmert und was als Nächstes passieren muss.',
      sheetTitle: 'Was in welche Spalte gehört',
      sheet: [],
      list: {
        file: 'praktikantenliste',
        people: {
          fullName: ['Vor- und Nachname', 'Kim Berger'],
          email: ['Die Adresse, die wirklich gelesen wird. Eine Person, eine Adresse', 'kim@hochschule.example'],
          phone: ['Mit Landesvorwahl', '+49 30 000000'],
          university: ['Schule oder Hochschule, immer gleich geschrieben', 'Hochschule Leipzig'],
          department: ['Was studiert oder gelernt wird', 'Informatik'],
        },
        own: [
          ['Praktikumsbetrieb', 'Wo das Praktikum stattfindet', 'Muster Software GmbH'],
          ['Betreuung', 'Ein Name, keine Abteilung', 'Toni Krause'],
          ['Erster Tag', 'Ein Datum', '2027-03-01'],
          ['Letzter Tag', 'Ein Datum, damit Sie früh sehen, was endet', '2027-05-28'],
          ['Stand', 'Einer von wenigen festen Schritten: Beworben, Gespräch, Beginnt bald, Läuft, Abgeschlossen, Abgebrochen', 'Läuft'],
          ['Wiedervorlage am', 'Ein Datum, nie „bald“', '2027-03-15'],
          ['Nächster Schritt', 'Eine Zeile: was Sie an dem Tag tun', 'Ersten Wochenbericht anfordern'],
        ],
      },
      tips: [
        { t: 'Nach Wiedervorlage sortieren', d: 'Jeden Morgen steht oben, was heute dran ist. Eine Zeile ohne Datum ist ein Praktikum, an das niemand denkt.' },
        { t: 'Eine Person für die Betreuung', d: 'Sind zwei zuständig, glaubt jede, die andere habe angerufen. Tragen Sie einen Namen ein.' },
        { t: 'Nur notieren, was nötig ist', d: 'Eine geteilte Datei lesen viele. Gesundheit, Familie und Noten gehören nicht hinein, und Zeilen beendeter Praktika werden gelöscht.' },
      ],
      limit: 'Es ist eine Liste, kein Programm: Sie erinnert niemanden, sammelt keine Wochenberichte, und wer die Datei öffnen kann, sieht jede Zeile.',
      online: 'Die Datei lässt sich so importieren, wie sie ist. Eine Vorschau zeigt zuerst jede Zeile; Name, E-Mail, Telefon, Hochschule und Studiengang werden zum Profil. Betreuung, erster Tag und Stand kommen mit, wenn die Betreuenden schon ein Konto haben. Den Betrieb ergänzen Sie danach; Wochenberichte und Erinnerungen richten sich nach der Phase.',
    },
  },
};

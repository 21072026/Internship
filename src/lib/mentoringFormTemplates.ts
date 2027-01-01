import type { Template } from './publicTemplates';

// The sheet for one mentoring conversation. Part of TEMPLATES in
// publicTemplates.ts, whose rules for this copy apply here too.
export const MENTORING_FORM_TEMPLATES: readonly Template[] = [
  {
    slug: 'mentoring-session-guide',
    solution: 'mentoring-software',
    copy: {
      en: {
        nav: 'Mentoring session guide',
        metaTitle: 'Mentoring session template: agenda and notes',
        metaDescription: 'A one-page guide for a mentoring session: five questions with a time for each, room for notes, agreed next steps and the next date. Free, no sign-up.',
        title: 'Mentoring session guide',
        lead: 'One page for an hour together: five questions, room for notes, and at the end who does what by when.',
        sheetTitle: 'Mentoring session',
        sheet: [
          { kind: 'fields', labels: ['Mentor', 'Mentee', 'Date', 'Session no.'] },
          { kind: 'table', head: ['Question', 'Notes'], rows: ['5 min: How are you, what has happened since last time?', '10 min: What became of the steps we agreed?', '25 min: What do you want to talk about today? (the mentee decides)', '10 min: Which options are there, and which one do you choose?', '10 min: What was useful today, what was missing?'] },
          { kind: 'table', wide: 'first', head: ['Next step', 'Who', 'By'], rows: ['1.', '2.', '3.'] },
          { kind: 'fields', labels: ['Next session on', 'Topic for next time'] },
        ],
        tips: [
          { t: 'The mentee brings the topic', d: 'One sentence the day before is enough. A mentor who sets every topic ends up giving lectures.' },
          { t: 'Ask before you advise', d: '“What have you tried?” comes before “I would”. The answer is often already there.' },
          { t: 'Fix the next date before you part', d: 'Most pairs do not end with a decision. They end because nobody suggested a day.' },
        ],
        limit: 'It is a guide, not a protocol to be filed. Agree what stays between the two of you, and keep private matters off the sheet.',
        online: 'In the product each session has its agenda: start from a guide, both sides add lines, and what stays open is carried over to the next conversation.',
      },
      tr: {
        nav: 'Mentorluk görüşme formu',
        metaTitle: 'Mentorluk görüşme formu örneği, ücretsiz şablon',
        metaDescription: 'Mentorluk görüşmesi için tek sayfa: süreleriyle beş soru, not alanı, kararlaştırılan adımlar ve sonraki tarih. Yazdırın ya da kopyalayın, üyelik yok.',
        title: 'Mentorluk görüşme formu',
        lead: 'Birlikte geçen bir saat için tek sayfa: beş soru, not alanı ve sonunda kimin neyi ne zamana kadar yapacağı.',
        sheetTitle: 'Mentorluk görüşmesi',
        sheet: [
          { kind: 'fields', labels: ['Mentor', 'Mentee', 'Tarih', 'Kaçıncı görüşme'] },
          { kind: 'table', head: ['Soru', 'Notlar'], rows: ['5 dk: Nasılsın, son görüşmeden beri neler oldu?', '10 dk: Kararlaştırdığımız adımlar ne durumda?', '25 dk: Bugün ne konuşmak istiyorsun? (konuyu mentee seçer)', '10 dk: Hangi seçenekler var, hangisini seçiyorsun?', '10 dk: Bugün ne işine yaradı, ne eksik kaldı?'] },
          { kind: 'table', wide: 'first', head: ['Sonraki adım', 'Kim', 'Tarih'], rows: ['1.', '2.', '3.'] },
          { kind: 'fields', labels: ['Sonraki görüşme', 'Sonraki konu'] },
        ],
        tips: [
          { t: 'Konuyu mentee getirsin', d: 'Bir gün önce yazılan tek cümle yeter. Her konuyu mentor seçerse görüşme derse döner.' },
          { t: 'Öğütten önce soru', d: '“Neyi denedin?” sorusu “ben olsam”dan önce gelir. Cevap çoğu zaman zaten oradadır.' },
          { t: 'Ayrılmadan tarihi belirleyin', d: 'Çiftlerin çoğu bir kararla bitmez; kimse yeni bir gün önermediği için biter.' },
        ],
        limit: 'Bir yol göstericidir, dosyalanacak bir tutanak değildir. Nelerin aranızda kalacağını konuşun, özel konuları kâğıda yazmayın.',
        online: 'Üründe her görüşmenin gündemi vardır: hazır bir rehberle başlarsınız, iki taraf da madde ekler, açık kalan maddeler sonraki görüşmeye aktarılır.',
      },
      de: {
        nav: 'Gesprächsleitfaden Mentoring',
        metaTitle: 'Mentoring-Gespräch: Leitfaden als kostenlose Vorlage',
        metaDescription: 'Leitfaden für ein Mentoring-Gespräch auf einer Seite: fünf Fragen mit Zeitangabe, Platz für Notizen, vereinbarte Schritte, nächster Termin. Kostenlos.',
        title: 'Gesprächsleitfaden für das Mentoring',
        lead: 'Eine Seite für eine gemeinsame Stunde: fünf Fragen, Platz für Notizen und am Ende, wer was bis wann tut.',
        sheetTitle: 'Mentoring-Gespräch',
        sheet: [
          { kind: 'fields', labels: ['Mentor/in', 'Mentee', 'Datum', 'Gespräch Nr.'] },
          { kind: 'table', head: ['Frage', 'Notizen'], rows: ['5 Min.: Wie geht es dir, was ist seit dem letzten Mal passiert?', '10 Min.: Was ist aus den vereinbarten Schritten geworden?', '25 Min.: Worüber möchtest du heute sprechen? (das Thema bestimmt der oder die Mentee)', '10 Min.: Welche Möglichkeiten gibt es, und welche wählst du?', '10 Min.: Was hat heute geholfen, was hat gefehlt?'] },
          { kind: 'table', wide: 'first', head: ['Nächster Schritt', 'Wer', 'Bis wann'], rows: ['1.', '2.', '3.'] },
          { kind: 'fields', labels: ['Nächstes Gespräch am', 'Thema für das nächste Mal'] },
        ],
        tips: [
          { t: 'Das Thema kommt vom Mentee', d: 'Ein Satz am Tag davor genügt. Wer als Mentor jedes Thema vorgibt, hält am Ende Vorträge.' },
          { t: 'Erst fragen, dann raten', d: '„Was hast du schon versucht?“ kommt vor „Ich würde“. Die Antwort ist oft schon da.' },
          { t: 'Den nächsten Termin gleich festlegen', d: 'Die meisten Paare hören nicht auf, weil sie es beschließen, sondern weil niemand einen Tag vorschlägt.' },
        ],
        limit: 'Er ist ein Leitfaden und kein Protokoll für die Akte. Klären Sie, was unter Ihnen bleibt, und schreiben Sie nichts Privates auf das Blatt.',
        online: 'Im Produkt hat jedes Gespräch seine Agenda: Sie beginnen mit einem Leitfaden, beide Seiten ergänzen Punkte, und was offen bleibt, geht in das nächste Gespräch über.',
      },
    },
  },
];

import type { Template } from './publicTemplates';

// The sheet for a first sales call, on the marketing product's host. Part of
// TEMPLATES in publicTemplates.ts, whose rules for this copy apply here too.
export const SALES_FORM_TEMPLATES: readonly Template[] = [
  {
    slug: 'first-sales-call-guide',
    product: 'marketing',
    solution: 'sales-pipeline',
    copy: {
      en: {
        nav: 'First sales call guide',
        metaTitle: 'First sales call: question guide, free template',
        metaDescription: 'A one-page guide for the first call with a prospect: six questions to ask, room for the answers, the decision and the next step with a date. No sign-up.',
        title: 'Guide for the first sales call',
        lead: 'One page beside the phone: six questions, room for the answers, and at the end a next step with a date.',
        sheetTitle: 'First call',
        sheet: [
          { kind: 'fields', labels: ['Company', 'Spoke to, role', 'Date', 'Called by'] },
          { kind: 'table', head: ['Question', 'Answer'], rows: ['How do you do this today?', 'What takes the most time or goes wrong?', 'What happens if nothing changes?', 'Who else decides, and who will use it?', 'By when should it be solved, and why then?', 'Is there a budget, or how is one decided?'] },
          { kind: 'space', label: 'In one sentence: what this company needs', lines: 2 },
          { kind: 'table', wide: 'first', head: ['Next step', 'Who', 'By'], rows: ['We:', 'They:'] },
        ],
        tips: [
          { t: 'Ask first, show later', d: 'In the first call the other side should talk more than you. What you show next depends on what you heard.' },
          { t: 'Write down their words', d: 'Not “efficiency problem” but “we type every order twice”. The same sentence opens your offer later.' },
          { t: 'Never end without a date', d: '“I will be in touch” is not a next step. Agree a day while you are still on the phone.' },
        ],
        limit: 'It is a guide, not a script to read out. Write down only what you need for the business, and call only people you are allowed to call.',
        online: 'In the product the notes stand in the lead’s own history, the next step has a date and a person, and on that day it is on their list.',
      },
      tr: {
        nav: 'İlk satış görüşmesi formu',
        metaTitle: 'İlk satış görüşmesi soruları, ücretsiz form',
        metaDescription: 'Müşteri adayıyla ilk görüşme için tek sayfa: sorulacak altı soru, yanıt alanı, ihtiyaç özeti ve tarihli sıradaki adım. Yazdırın, üyelik yok.',
        title: 'İlk satış görüşmesi için soru formu',
        lead: 'Telefonun yanında duracak tek sayfa: altı soru, yanıtlar için yer ve sonunda tarihi belli bir adım.',
        sheetTitle: 'İlk görüşme',
        sheet: [
          { kind: 'fields', labels: ['Firma', 'Görüşülen kişi, görevi', 'Tarih', 'Arayan'] },
          { kind: 'table', head: ['Soru', 'Yanıt'], rows: ['Bu işi bugün nasıl yapıyorsunuz?', 'En çok ne zaman alıyor ya da aksıyor?', 'Hiçbir şey değişmezse ne olur?', 'Kararı başka kim veriyor, kim kullanacak?', 'Ne zamana kadar çözülmeli, neden o tarih?', 'Bütçe var mı, yoksa nasıl belirleniyor?'] },
          { kind: 'space', label: 'Tek cümleyle: bu firmanın ihtiyacı', lines: 2 },
          { kind: 'table', wide: 'first', head: ['Sıradaki adım', 'Kim', 'Tarih'], rows: ['Biz:', 'Onlar:'] },
        ],
        tips: [
          { t: 'Önce sorun, sonra gösterin', d: 'İlk görüşmede karşı taraf sizden çok konuşmalı. Ne göstereceğiniz, duyduklarınıza bağlıdır.' },
          { t: 'Onun sözleriyle yazın', d: '“Verimlilik sorunu” değil, “her siparişi iki kez yazıyoruz”. Teklifiniz sonra bu cümleyle başlar.' },
          { t: 'Tarihsiz kapatmayın', d: '“Size dönerim” bir adım değildir. Hâlâ telefondayken bir gün kararlaştırın.' },
        ],
        limit: 'Bir yol göstericidir, okunacak bir metin değildir. Yalnızca iş için gerekeni not edin ve yalnızca aramanıza izin olan kişileri arayın.',
        online: 'Üründe notlar müşteri adayının kendi geçmişinde durur; sıradaki adımın tarihi ve sorumlusu vardır, o gün geldiğinde kişinin listesindedir.',
      },
      de: {
        nav: 'Leitfaden Erstgespräch',
        metaTitle: 'Erstgespräch im Vertrieb: Leitfaden als Vorlage',
        metaDescription: 'Leitfaden für das erste Gespräch mit Interessenten auf einer Seite: sechs Fragen, Platz für Antworten, Bedarf und nächster Schritt mit Datum. Kostenlos.',
        title: 'Leitfaden für das Erstgespräch im Vertrieb',
        lead: 'Eine Seite neben dem Telefon: sechs Fragen, Platz für die Antworten und am Ende ein nächster Schritt mit Datum.',
        sheetTitle: 'Erstgespräch',
        sheet: [
          { kind: 'fields', labels: ['Firma', 'Gesprochen mit, Funktion', 'Datum', 'Angerufen von'] },
          { kind: 'table', head: ['Frage', 'Antwort'], rows: ['Wie machen Sie das heute?', 'Was kostet die meiste Zeit oder geht schief?', 'Was passiert, wenn sich nichts ändert?', 'Wer entscheidet mit, und wer arbeitet damit?', 'Bis wann soll es gelöst sein, und warum bis dahin?', 'Gibt es ein Budget, oder wie wird es festgelegt?'] },
          { kind: 'space', label: 'In einem Satz: was diese Firma braucht', lines: 2 },
          { kind: 'table', wide: 'first', head: ['Nächster Schritt', 'Wer', 'Bis wann'], rows: ['Wir:', 'Die Firma:'] },
        ],
        tips: [
          { t: 'Erst fragen, dann zeigen', d: 'Im ersten Gespräch sollte die andere Seite mehr reden als Sie. Was Sie danach zeigen, hängt davon ab, was Sie gehört haben.' },
          { t: 'In deren Worten notieren', d: 'Nicht „Effizienzproblem“, sondern „wir tippen jede Bestellung zweimal“. Mit diesem Satz beginnt später Ihr Angebot.' },
          { t: 'Nie ohne Datum auflegen', d: '„Ich melde mich“ ist kein nächster Schritt. Vereinbaren Sie den Tag, solange Sie noch sprechen.' },
        ],
        limit: 'Er ist ein Leitfaden, kein Text zum Vorlesen. Notieren Sie nur, was Sie geschäftlich brauchen, und rufen Sie nur an, wen Sie anrufen dürfen.',
        online: 'Im Produkt stehen die Notizen im Verlauf des Leads, der nächste Schritt hat ein Datum und eine Person, und an diesem Tag steht er auf ihrer Liste.',
      },
    },
  },
];

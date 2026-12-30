// User-facing release notes (EN/TR/DE) — friendly, feature-level summaries for
// end users. Distinct from CHANGELOG.md, which is the developer-facing,
// commit-level record. Entries are NOT hand-written: a PR ships its notes as a
// release fragment and the compaction workflow writes the entry here, one per
// shipped change (see releases/README.md).

import type { Locale } from '@/i18n/config';

/**
 * The optional screenshot — or short clip — a release note may carry (#2233).
 *
 * `poster` is never optional and `video` always is: CHANGELOG.md is markdown,
 * an older browser may not decode WebM, and a reader who asked for reduced
 * motion must be shown a still. One poster covers all three. Paths are relative
 * to `public/` (always `release-media/<fragment-slug>.{png,webm}`); the pixel
 * size is read from the PNG at build time so the page reserves the space and
 * does not reflow when the image arrives.
 *
 * `videoWidth`/`videoHeight` are the CLIP's own size, read from the WebM, and
 * are deliberately separate from the poster's: a still is a cropped element and
 * a recording is a whole viewport, so the two have unrelated aspect ratios and
 * sizing the <video> from the poster would letterbox the clip inside it.
 */
export interface ReleaseMedia {
  poster: string;
  video?: string;
  alt: Record<Locale, string>;
  width?: number;
  height?: number;
  videoWidth?: number;
  videoHeight?: number;
}

export interface ReleaseNote {
  version: string;
  date: string; // ISO date (the day the change shipped)
  time?: string; // UTC HH:MM the change was merged (#1457)
  commit?: string; // short sha of the commit that brought it in (#1457)
  highlights: Record<Locale, string[]>;
  media?: ReleaseMedia; // #2233 — optional, and permanently so
}

// Release fragments (#1275, per-change versions in #1457): PRs ship user-facing
// notes as files under releases/unreleased/ instead of editing this array.
// next.config.js turns the pending fragments into one entry PER CHANGE at build
// time — each with its own derived version, merge date/time and commit — and
// inlines them as APP_UNRELEASED_ENTRIES, so /release-notes and the landing
// count are right between a merge and the scheduled compaction PR that folds
// the same entries into this file.
function unreleasedEntries(): ReleaseNote[] {
  const raw = process.env.APP_UNRELEASED_ENTRIES;
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ReleaseNote[]) : [];
  } catch {
    return [];
  }
}

/** Canonical entries plus the pending (not yet compacted) ones, newest first. */
export function getAllReleaseNotes(): ReleaseNote[] {
  return [...unreleasedEntries(), ...RELEASE_NOTES];
}

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '0.770.3-beta',
    date: '2026-12-25',
    time: '02:31',
    commit: 'ae22117',
    highlights: {
      en: [
        "Affiliate admin: the second row of tabs is now a compact switcher, so section and page are easy to tell apart.",
      ],
      tr: [
        "Affiliate yönetimi: ikinci sekme satırı artık kompakt bir seçici; bölüm ile sayfa kolayca ayırt ediliyor.",
      ],
      de: [
        "Affiliate-Verwaltung: Die zweite Reiterzeile ist jetzt ein kompakter Umschalter, Bereich und Seite sind leicht zu unterscheiden.",
      ],
    },
  },
  {
    version: '0.770.1-beta',
    date: '2026-12-24',
    time: '21:23',
    commit: '06be7dd',
    highlights: {
      en: [
        "The affiliate guide and FAQ now explain the counting option “carry on, without the special period”.",
      ],
      tr: [
        "Affiliate kılavuzu ve SSS artık “özel dönem hariç devam eder” sayım seçeneğini de açıklıyor.",
      ],
      de: [
        "Leitfaden und FAQ des Affiliate-Programms erklären jetzt auch die Zählweise „weiter, ohne den Sonderzeitraum“.",
      ],
    },
  },
  {
    version: '0.770.0-beta',
    date: '2026-12-24',
    time: '17:56',
    commit: 'f2b1312',
    highlights: {
      en: [
        "Partners get a short tour of their portal on their first visit, and “?” tips on every page that link to the matching part of the help.",
      ],
      tr: [
        "Partnerler ilk girişlerinde portallarında kısa bir tur görüyor; her sayfadaki “?” ipuçları yardımdaki ilgili bölüme bağlanıyor.",
      ],
      de: [
        "Partner erhalten beim ersten Besuch eine kurze Tour durch ihr Portal und auf jeder Seite „?“-Hinweise, die auf den passenden Teil der Hilfe verweisen.",
      ],
    },
  },
  {
    version: '0.769.0-beta',
    date: '2026-12-24',
    time: '17:39',
    commit: '38f351c',
    highlights: {
      en: [
        "Every affiliate admin screen now has a “?” tip that explains it in two sentences and links to the matching part of the guide — including each field of the commission-terms dialog.",
      ],
      tr: [
        "Affiliate yönetim ekranlarının her birinde artık bir “?” ipucu var: ekranı iki cümlede açıklıyor ve kılavuzdaki ilgili bölüme bağlanıyor — komisyon şartları penceresindeki her alan dahil.",
      ],
      de: [
        "Jede Affiliate-Verwaltungsansicht hat jetzt einen „?“-Hinweis, der sie in zwei Sätzen erklärt und auf den passenden Teil des Leitfadens verweist — auch jedes Feld im Dialog für Provisionskonditionen.",
      ],
    },
  },
  {
    version: '0.768.0-beta',
    date: '2026-12-24',
    time: '17:20',
    commit: '8c6226f',
    highlights: {
      en: [
        "Affiliate: both help pages now end with searchable frequently asked questions.",
      ],
      tr: [
        "Affiliate: her iki yardım sayfasının sonunda artık aranabilir sık sorulan sorular var.",
      ],
      de: [
        "Affiliate: Beide Hilfeseiten enden jetzt mit durchsuchbaren häufigen Fragen.",
      ],
    },
  },
  {
    version: '0.767.0-beta',
    date: '2026-12-24',
    time: '16:58',
    commit: 'ee4984e',
    highlights: {
      en: [
        "Partner portal: a new Help page explains how your commission is calculated, what the statuses mean and when you are paid.",
      ],
      tr: [
        "Partner portalı: yeni Yardım sayfası komisyonunuzun nasıl hesaplandığını, durumların ne anlama geldiğini ve ne zaman ödeme aldığınızı anlatıyor.",
      ],
      de: [
        "Partnerportal: Die neue Hilfeseite erklärt, wie Ihre Provision berechnet wird, was die Status bedeuten und wann Sie ausgezahlt werden.",
      ],
    },
  },
  {
    version: '0.766.0-beta',
    date: '2026-12-24',
    time: '16:35',
    commit: '95b2b7a',
    highlights: {
      en: [
        "Affiliate: a new Guide tab explains how the programme works and how each screen is used, with a link from every section to its screen.",
      ],
      tr: [
        "Affiliate: yeni Kılavuz sekmesi programın nasıl işlediğini ve her ekranın nasıl kullanıldığını anlatıyor; her bölümden ilgili ekrana gidebilirsiniz.",
      ],
      de: [
        "Affiliate: Der neue Reiter Leitfaden erklärt, wie das Programm funktioniert und wie Sie die einzelnen Ansichten nutzen – mit einem Link von jedem Abschnitt zur passenden Ansicht.",
      ],
    },
  },
  {
    version: '0.765.0-beta',
    date: '2026-12-24',
    time: '16:35',
    commit: 'a7dc717',
    highlights: {
      en: [
        "Partner special terms can now end with \"carry on, without the special period\": customers won during the campaign keep their special terms, and the programme count continues from where it stood before.",
      ],
      tr: [
        "Partnere özel şartlar artık \"özel dönem hariç devam eder\" seçeneğiyle bitebiliyor: kampanyada kazanılan müşteriler özel şartlarını korur, program sayımı kampanyadan önceki yerinden devam eder.",
      ],
      de: [
        "Sonderbedingungen eines Partners können jetzt mit „weiter, ohne den Sonderzeitraum“ enden: Im Sonderzeitraum gewonnene Kunden behalten ihre Bedingungen, die Programmzählung läuft dort weiter, wo sie vorher stand.",
      ],
    },
  },
  {
    version: '0.764.7-beta',
    date: '2026-12-23',
    time: '17:28',
    commit: '1dd7851',
    highlights: {
      en: [
        "A shared link to the partner programme now previews with the programme's own title and text.",
      ],
      tr: [
        "Partner programının linki paylaşıldığında önizlemede artık programın kendi başlığı ve metni görünüyor.",
      ],
      de: [
        "Ein geteilter Link zum Partnerprogramm zeigt in der Vorschau jetzt Titel und Text des Programms.",
      ],
    },
  },
  {
    version: '0.764.5-beta',
    date: '2026-12-22',
    time: '19:22',
    commit: '36530ae',
    highlights: {
      en: [
        "Handing over a lead now waits until its current follow-up is loaded, so none is replaced by accident.",
        "Activity and message requests say when they could not be loaded, with a button to try again.",
      ],
      tr: [
        "Lead devri artık mevcut takip yüklenene kadar bekliyor; hiçbir takip yanlışlıkla değişmiyor.",
        "Aktivite ve mesaj talepleri yüklenemediğinde bunu söylüyor ve yeniden deneme düğmesi gösteriyor.",
      ],
      de: [
        "Die Übergabe eines Leads wartet jetzt, bis die aktuelle Wiedervorlage geladen ist; keine wird versehentlich ersetzt.",
        "Aktivität und Nachrichtenanfragen sagen, wenn sie nicht geladen werden konnten, und bieten einen neuen Versuch an.",
      ],
    },
  },
  {
    version: '0.764.4-beta',
    date: '2026-12-22',
    time: '19:12',
    commit: 'd459f6f',
    highlights: {
      en: [
        "Survey, meeting rating and unsubscribe links: if the connection drops, you see it and can try again. Survey answers are kept until they are sent.",
      ],
      tr: [
        "Anket, görüşme değerlendirme ve abonelikten çıkma bağlantıları: bağlantı koparsa bunu görür ve yeniden deneyebilirsin. Anket cevapların gönderilene kadar ekranda kalır.",
      ],
      de: [
        "Links zu Umfragen, Gesprächsbewertungen und Abmeldungen: Bricht die Verbindung ab, siehst du das und kannst es erneut versuchen. Umfrageantworten bleiben stehen, bis sie gesendet sind.",
      ],
    },
  },
  {
    version: '0.764.3-beta',
    date: '2026-12-22',
    time: '18:59',
    commit: '293084e',
    highlights: {
      en: [
        "Screen readers and voice control now name every field in surveys, messages, projects and to-dos.",
      ],
      tr: [
        "Ekran okuyucular ve sesli komut artık anketlerde, mesajlarda, projelerde ve yapılacaklarda her alanı adıyla okuyor.",
      ],
      de: [
        "Screenreader und Sprachsteuerung nennen jetzt jedes Feld in Umfragen, Nachrichten, Projekten und Aufgaben beim Namen.",
      ],
    },
  },
  {
    version: '0.764.2-beta',
    date: '2026-12-22',
    time: '18:46',
    commit: '0427698',
    highlights: {
      en: [
        "When documents, projects, meetings or search results cannot be loaded, the screen now says so and offers a retry instead of looking empty.",
        "A lost connection no longer makes a good password reset link look invalid.",
      ],
      tr: [
        "Belgeler, projeler, görüşmeler veya arama sonuçları yüklenemediğinde ekran artık boş görünmek yerine bunu söylüyor ve yeniden denemeyi sunuyor.",
        "Bağlantı kopması artık geçerli bir şifre sıfırlama bağlantısını geçersiz göstermiyor.",
      ],
      de: [
        "Wenn Dokumente, Projekte, Termine oder Suchergebnisse nicht geladen werden können, steht das jetzt auf dem Bildschirm, mit einer Möglichkeit zum erneuten Versuch, statt einer leeren Ansicht.",
        "Eine unterbrochene Verbindung lässt einen gültigen Link zum Zurücksetzen des Passworts nicht mehr ungültig aussehen.",
      ],
    },
  },
  {
    version: '0.764.1-beta',
    date: '2026-12-22',
    time: '18:37',
    commit: 'ec73f7d',
    highlights: {
      en: [
        "A suggested reply no longer replaces what you have already typed: it is added below it.",
        "A file that is too large or of the wrong type is refused when you pick it, not after the upload.",
        "A reply from support stays unread until you really look at it.",
      ],
      tr: [
        "Önerilen yanıt artık yazdığının yerine geçmiyor, altına ekleniyor.",
        "Çok büyük ya da desteklenmeyen dosya, yüklendikten sonra değil seçildiği anda reddediliyor.",
        "Destekten gelen yanıt, sen gerçekten bakana kadar okunmamış kalıyor.",
      ],
      de: [
        "Ein Antwortvorschlag ersetzt nicht mehr, was du schon geschrieben hast, sondern wird darunter eingefügt.",
        "Eine zu große oder nicht unterstützte Datei wird schon bei der Auswahl abgelehnt, nicht erst nach dem Hochladen.",
        "Eine Antwort vom Support bleibt ungelesen, bis du sie wirklich ansiehst.",
      ],
    },
  },
  {
    version: '0.764.0-beta',
    date: '2026-12-22',
    time: '18:23',
    commit: 'c789eea',
    highlights: {
      en: [
        "Group sessions now remind you the day before and an hour before, and they appear in the calendar you subscribed to.",
        "Giving up your place in a session with limited seats now asks first.",
      ],
      tr: [
        "Grup oturumları artık bir gün ve bir saat önce hatırlatılıyor, abone olduğun takvimde de görünüyor.",
        "Kontenjanlı bir oturumda yerini bırakmadan önce artık onay isteniyor.",
      ],
      de: [
        "Gruppensitzungen erinnern jetzt einen Tag und eine Stunde vorher und erscheinen auch im abonnierten Kalender.",
        "Bevor du deinen Platz in einer Sitzung mit begrenzten Plätzen freigibst, wirst du jetzt gefragt.",
      ],
    },
  },
  {
    version: '0.763.2-beta',
    date: '2026-12-22',
    time: '17:59',
    commit: '45ce698',
    highlights: {
      en: [
        "If an offer, your connected calendars or a selection list cannot be loaded, the page now says so and lets you try again.",
      ],
      tr: [
        "Bir teklif, bağlı takvimleriniz ya da bir seçim listesi yüklenemezse sayfa bunu artık söylüyor ve yeniden denemenizi sağlıyor.",
      ],
      de: [
        "Lassen sich ein Angebot, Ihre verbundenen Kalender oder eine Auswahlliste nicht laden, sagt die Seite das jetzt und bietet einen neuen Versuch an.",
      ],
    },
  },
  {
    version: '0.763.1-beta',
    date: '2026-12-22',
    time: '17:47',
    commit: '8cf8521',
    highlights: {
      en: [
        "On an iPhone the page no longer zooms in when you tap a field.",
        "On a phone the notification table in your account fits the screen, and the numbers on the dashboard take one row.",
      ],
      tr: [
        "iPhone'da bir alana dokunduğunuzda sayfa artık yakınlaşmıyor.",
        "Telefonda hesabınızdaki bildirim tablosu ekrana sığıyor, panodaki sayılar tek satırda duruyor.",
      ],
      de: [
        "Auf dem iPhone zoomt die Seite nicht mehr hinein, wenn Sie ein Feld antippen.",
        "Auf dem Handy passt die Benachrichtigungstabelle im Konto auf den Bildschirm, und die Zahlen der Übersicht stehen in einer Zeile.",
      ],
    },
  },
  {
    version: '0.763.0-beta',
    date: '2026-12-22',
    time: '17:45',
    commit: '63c9c63',
    highlights: {
      en: [
        "Partners can type a channel name to get its own tracked link, and download that link as a QR code.",
      ],
      tr: [
        "Partnerler kanal adını yazıp o kanala özel takipli link alabiliyor ve linki QR kod olarak indirebiliyor.",
      ],
      de: [
        "Partner geben einen Kanalnamen ein und erhalten dafür einen eigenen Tracking-Link, auch als QR-Code zum Herunterladen.",
      ],
    },
  },
  {
    version: '0.762.0-beta',
    date: '2026-12-22',
    time: '17:34',
    commit: '1677bfd',
    highlights: {
      en: [
        "A lead that came in through the website form now shows what the prospect wrote, where they sell and which language they used.",
      ],
      tr: [
        "Web sitesi formundan gelen adayın sayfasında artık ne yazdığı, nerede satış yaptığı ve hangi dili kullandığı görünüyor.",
      ],
      de: [
        "Ein Lead aus dem Website-Formular zeigt jetzt, was in der Anfrage stand, wo verkauft wird und welche Sprache verwendet wurde.",
      ],
    },
  },
  {
    version: '0.761.3-beta',
    date: '2026-12-22',
    time: '17:17',
    commit: '303a912',
    highlights: {
      en: [
        "When your leads or your mentor request cannot be loaded, the page says so and offers a retry, instead of looking as if there were none.",
      ],
      tr: [
        "Müşteri adaylarınız ya da mentör talebiniz yüklenemediğinde sayfa hiç yokmuş gibi görünmüyor, bunu söyleyip yeniden denemenizi öneriyor.",
      ],
      de: [
        "Lassen sich Ihre Leads oder Ihre Mentoring-Anfrage nicht laden, sagt die Seite das und bietet einen neuen Versuch an, statt so auszusehen, als gäbe es keine.",
      ],
    },
  },
  {
    version: '0.761.2-beta',
    date: '2026-12-22',
    time: '16:59',
    commit: '735d889',
    highlights: {
      en: [
        "Questions such as \"Remove this teammate?\" now appear in the app's own window, in your language, with the action on the button.",
      ],
      tr: [
        "\"Bu ekip arkadaşı çıkarılsın mı?\" gibi sorular artık uygulamanın kendi penceresinde, sizin dilinizde ve düğmede yapılacak işin adıyla çıkıyor.",
      ],
      de: [
        "Rückfragen wie „Dieses Teammitglied entfernen?“ erscheinen jetzt im Fenster der App, in Ihrer Sprache und mit der Aktion auf der Schaltfläche.",
      ],
    },
  },
  {
    version: '0.761.1-beta',
    date: '2026-12-22',
    time: '16:48',
    commit: '5b70e81',
    highlights: {
      en: [
        "When a page cannot load your data, it now says so and offers a retry, instead of showing an empty form or an empty list.",
        "Companies see at once when a note or an interest on a candidate could not be saved.",
        "Cancelling \"Login as\" now really cancels.",
      ],
      tr: [
        "Bir sayfa verilerinizi yükleyemediğinde artık boş form ya da boş liste göstermek yerine bunu söylüyor ve yeniden denemenizi öneriyor.",
        "Şirketler, bir adaya yazdıkları not ya da ilgi durumu kaydedilemediğinde bunu hemen görüyor.",
        "\"Bu kullanıcı gibi gir\" penceresinde İptal artık gerçekten iptal ediyor.",
      ],
      de: [
        "Kann eine Seite Ihre Daten nicht laden, sagt sie das jetzt und bietet einen neuen Versuch an, statt ein leeres Formular oder eine leere Liste zu zeigen.",
        "Unternehmen sehen sofort, wenn eine Notiz oder ihr Interesse an einer Person nicht gespeichert werden konnte.",
        "Abbrechen bei „Anmelden als“ bricht jetzt wirklich ab.",
      ],
    },
  },
  {
    version: '0.761.0-beta',
    date: '2026-12-22',
    time: '16:25',
    commit: 'bed35f8',
    highlights: {
      en: [
        "📷 **Two-factor authentication with a QR code**: scan it with your authenticator app instead of typing a long key.",
        "✅ **You see the result of every change on your account page**, wherever you are on it, and why something did not work.",
        "🔔 **\"Mark all read\" tells you** if it did not go through.",
      ],
      tr: [
        "📷 **QR kodla iki faktörlü doğrulama**: uzun anahtarı yazmak yerine kodu doğrulayıcı uygulamanla tara.",
        "✅ **Hesap sayfasında her değişikliğin sonucunu görürsün**: sayfanın neresinde olursan ol, olmadıysa nedeniyle birlikte.",
        "🔔 **\"Tümünü okundu say\"** tamamlanmadıysa bunu söyler.",
      ],
      de: [
        "📷 **Zwei-Faktor-Authentifizierung mit QR-Code**: Scanne ihn mit deiner Authenticator-App, statt einen langen Schlüssel zu tippen.",
        "✅ **Auf deiner Kontoseite siehst du das Ergebnis jeder Änderung**, egal wo du gerade bist, und warum etwas nicht geklappt hat.",
        "🔔 **„Alle als gelesen markieren“** sagt dir, wenn es nicht geklappt hat.",
      ],
    },
  },
  {
    version: '0.760.1-beta',
    date: '2026-12-22',
    time: '15:59',
    commit: 'ee8e089',
    highlights: {
      en: [
        "👀 **A message is marked read only when you see it**: a thread open in a background tab no longer reads it for you.",
        "💬 **Threads stay put on a bad connection**: they no longer look empty, and text you type while a message is being sent is kept.",
        "⬇️ **Read older messages in peace**: a new message shows a button instead of pulling you to the end.",
      ],
      tr: [
        "👀 **Mesaj ancak sen görünce okundu sayılıyor**: arka plandaki sekmede açık duran sohbet artık mesajı okunmuş göstermez.",
        "💬 **Sohbetler bağlantı sorununda yerinde kalıyor**: artık boş görünmüyor; mesaj gönderilirken yazdığın metin de kaybolmuyor.",
        "⬇️ **Eski mesajları rahatça oku**: yeni mesaj gelince seni sona götürmek yerine bir düğme çıkar.",
      ],
      de: [
        "👀 **Eine Nachricht gilt erst als gelesen, wenn du sie siehst**: Ein Chat in einem Hintergrund-Tab liest sie nicht mehr für dich.",
        "💬 **Chats bleiben bei schlechter Verbindung stehen**: Sie wirken nicht mehr leer, und Text, den du während des Sendens tippst, bleibt erhalten.",
        "⬇️ **Ältere Nachrichten in Ruhe lesen**: Eine neue Nachricht zeigt einen Knopf, statt dich ans Ende zu ziehen.",
      ],
    },
  },
  {
    version: '0.760.0-beta',
    date: '2026-12-22',
    time: '15:44',
    commit: 'f10c1ba',
    highlights: {
      en: [
        "✏️ **Edit a group session**: change the title, time, place, link or seats without calling the session off. Registered people are told when the time, place or link changes.",
        "🗓️ **Past sessions leave the Upcoming list as soon as they end**, and a notification link opens the right tab.",
        "🔁 **Clear messages**: if registering, publishing or saving does not work, you see why.",
      ],
      tr: [
        "✏️ **Grup oturumunu düzenle**: oturumu iptal etmeden başlığı, saati, yeri, bağlantıyı veya kontenjanı değiştir. Saat, yer veya bağlantı değişirse kayıtlı kişilere haber verilir.",
        "🗓️ **Biten oturumlar hemen Yaklaşanlar listesinden çıkar**; bildirimdeki bağlantı doğru sekmeyi açar.",
        "🔁 **Açık mesajlar**: kayıt, yayımlama veya kaydetme olmadığında nedenini görürsün.",
      ],
      de: [
        "✏️ **Gruppensitzung bearbeiten**: Titel, Zeit, Ort, Link oder Plätze ändern, ohne die Sitzung abzusagen. Angemeldete werden informiert, wenn sich Zeit, Ort oder Link ändern.",
        "🗓️ **Beendete Sitzungen verschwinden sofort aus den anstehenden**, und der Link in einer Benachrichtigung öffnet den richtigen Tab.",
        "🔁 **Klare Meldungen**: Klappt Anmelden, Veröffentlichen oder Speichern nicht, siehst du den Grund.",
      ],
    },
  },
  {
    version: '0.759.8-beta',
    date: '2026-12-22',
    time: '15:26',
    commit: '84b0f61',
    highlights: {
      en: [
        "🛡️ **Profiles are safe from a bad connection**: if your profile or company profile could not be loaded, the form no longer opens empty, so nothing can be overwritten by accident.",
        "🔐 **Privacy settings show what is really stored**: a change that could not be saved goes back, and you are told.",
        "🔁 **Lists and links say when they could not load** and offer a retry, instead of looking empty or invalid.",
      ],
      tr: [
        "🛡️ **Profiller bağlantı sorununda güvende**: profilin veya şirket profili yüklenemediğinde form artık boş açılmaz, böylece bilgiler yanlışlıkla silinmez.",
        "🔐 **Gizlilik ayarları gerçekten kayıtlı olanı gösteriyor**: kaydedilemeyen değişiklik geri alınır ve sana bildirilir.",
        "🔁 **Listeler ve bağlantılar yüklenemediğinde bunu söylüyor** ve yeniden denemeyi öneriyor; boş ya da geçersiz görünmüyor.",
      ],
      de: [
        "🛡️ **Profile sind bei schlechter Verbindung sicher**: Konnte dein Profil oder das Unternehmensprofil nicht geladen werden, öffnet sich das Formular nicht mehr leer – so wird nichts versehentlich überschrieben.",
        "🔐 **Datenschutz-Einstellungen zeigen den wirklich gespeicherten Stand**: Eine nicht gespeicherte Änderung wird zurückgenommen und dir gemeldet.",
        "🔁 **Listen und Links sagen, wenn sie nicht geladen werden konnten**, und bieten einen neuen Versuch an, statt leer oder ungültig zu wirken.",
      ],
    },
  },
  {
    version: '0.759.7-beta',
    date: '2026-12-22',
    time: '15:08',
    commit: '3687a94',
    highlights: {
      en: [
        "📬 **Notifications open the right place**: a question, a meeting request, an evaluation, a thank-you or a reviewed weekly report now opens the page and section it is about.",
        "📝 **Weekly reports**: mentors get a notification when a report is handed in, and the form says exactly what is missing, right next to the button.",
        "🔁 **Clear when something did not load**: goals, notes, questions and other sections now say so and offer a retry instead of looking empty.",
      ],
      tr: [
        "📬 **Bildirimler doğru yeri açıyor**: soru, görüşme talebi, değerlendirme, teşekkür veya incelenen haftalık rapor bildirimi artık ilgili sayfayı ve bölümü açar.",
        "📝 **Haftalık raporlar**: rapor gönderildiğinde mentöre bildirim gider; form da neyin eksik olduğunu düğmenin hemen yanında söyler.",
        "🔁 **Yüklenemeyen bölüm artık belli**: hedefler, notlar, sorular ve diğer bölümler boş görünmek yerine durumu söyler ve yeniden denemeyi önerir.",
      ],
      de: [
        "📬 **Benachrichtigungen öffnen die richtige Stelle**: Frage, Terminanfrage, Bewertung, Dankeschön oder geprüfter Wochenbericht führen jetzt direkt zur passenden Seite und zum passenden Abschnitt.",
        "📝 **Wochenberichte**: Mentoren werden benachrichtigt, wenn ein Bericht eingereicht wurde, und das Formular sagt direkt neben der Schaltfläche, was noch fehlt.",
        "🔁 **Klar erkennbar, wenn etwas nicht geladen wurde**: Ziele, Notizen, Fragen und andere Abschnitte sagen es jetzt und bieten einen neuen Versuch an, statt leer auszusehen.",
      ],
    },
  },
  {
    version: '0.759.6-beta',
    date: '2026-12-22',
    time: '14:52',
    commit: '8a540be',
    highlights: {
      en: [
        "Companies: the form for a job now says why it could not be saved, and cancelling a job asks before it happens.",
      ],
      tr: [
        "Şirketler: ilan formu artık neden kaydedilemediğini formun içinde söylüyor, ilan iptal edilmeden önce de onay soruluyor.",
      ],
      de: [
        "Unternehmen: Das Stellenformular sagt jetzt, warum es nicht gespeichert werden konnte, und vor dem Stornieren einer Stelle wird nachgefragt.",
      ],
    },
  },
  {
    version: '0.759.5-beta',
    date: '2026-12-22',
    time: '14:42',
    commit: 'e023a13',
    highlights: {
      en: [
        "Interactions can no longer be logged with a future date. A typo in the year used to silence the contact reminders for that person.",
      ],
      tr: [
        "Etkileşimler artık gelecek bir tarihle kaydedilemiyor. Yılda yapılan bir yazım hatası o kişinin temas hatırlatmalarını susturuyordu.",
      ],
      de: [
        "Interaktionen lassen sich nicht mehr mit einem Datum in der Zukunft eintragen. Ein Tippfehler im Jahr hat bisher die Kontakterinnerungen für diese Person stummgeschaltet.",
      ],
    },
  },
  {
    version: '0.759.4-beta',
    date: '2026-12-22',
    time: '14:25',
    commit: 'ca116b4',
    highlights: {
      en: [
        "When something could not be saved, for example because the connection dropped, you now see a message and keep what you typed.",
      ],
      tr: [
        "Bir şey kaydedilemediğinde, örneğin bağlantı koptuğunda, artık bir mesaj görüyorsun ve yazdığın kaybolmuyor.",
      ],
      de: [
        "Wenn etwas nicht gespeichert werden konnte, zum Beispiel weil die Verbindung abbrach, siehst du jetzt eine Meldung und deine Eingabe bleibt erhalten.",
      ],
    },
  },
  {
    version: '0.759.3-beta',
    date: '2026-12-22',
    time: '14:11',
    commit: '3647b55',
    highlights: {
      en: [
        "Switching filters or tabs quickly no longer leaves a list showing the previous result.",
      ],
      tr: [
        "Filtre veya sekme hızlı değiştirildiğinde liste artık önceki sonucu göstermiyor.",
      ],
      de: [
        "Beim schnellen Wechsel von Filtern oder Tabs zeigt eine Liste nicht mehr das vorherige Ergebnis.",
      ],
    },
  },
  {
    version: '0.759.2-beta',
    date: '2026-12-22',
    time: '13:46',
    commit: '7d9d574',
    highlights: {
      en: [
        "Error messages now appear in your language and say what to do, for example when a file is too large or an email is already in use.",
        "Planning a meeting for a time that has already passed now shows a notice before the invitation goes out.",
      ],
      tr: [
        "Hata mesajları artık kendi dilinde ve ne yapman gerektiğini söylüyor; örneğin dosya çok büyükse veya e-posta zaten kullanılıyorsa.",
        "Geçmiş bir saate toplantı planlarsan, davet gitmeden önce uyarı görürsün.",
      ],
      de: [
        "Fehlermeldungen erscheinen jetzt in deiner Sprache und sagen, was zu tun ist, zum Beispiel wenn eine Datei zu groß ist oder eine E-Mail-Adresse schon verwendet wird.",
        "Planst du ein Meeting für einen Zeitpunkt, der schon vorbei ist, siehst du vor dem Versand der Einladung einen Hinweis.",
      ],
    },
  },
  {
    version: '0.759.1-beta',
    date: '2026-12-22',
    time: '13:13',
    commit: '5b68802',
    highlights: {
      en: [
        "An interview slot that has passed can no longer be booked by mistake.",
        "On a phone your meetings now come before the scheduling form.",
      ],
      tr: [
        "Saati geçmiş bir mülakat önerisi artık yanlışlıkla planlanamıyor.",
        "Telefonda toplantıların, planlama formundan önce görünüyor.",
      ],
      de: [
        "Ein bereits vergangener Interviewtermin lässt sich nicht mehr versehentlich buchen.",
        "Auf dem Handy stehen deine Termine jetzt vor dem Planungsformular.",
      ],
    },
  },
  {
    version: '0.759.0-beta',
    date: '2026-12-22',
    time: '12:59',
    commit: 'e04d3ab',
    highlights: {
      en: [
        "An account now opens with its deals and last interactions, and its contact's e-mail and phone can be clicked.",
      ],
      tr: [
        "Bir hesabın sayfası artık anlaşmalar ve son etkileşimlerle başlıyor; ilgili kişinin e-postası ve telefonu tıklanabilir.",
      ],
      de: [
        "Ein Account öffnet jetzt mit seinen Deals und letzten Interaktionen; E-Mail und Telefon des Ansprechpartners sind anklickbar.",
      ],
    },
  },
  {
    version: '0.758.0-beta',
    date: '2026-12-22',
    time: '12:50',
    commit: 'e28eaec',
    highlights: {
      en: [
        "The separate analytics reports are now in one “Detailed reports” menu.",
        "The API documentation link opens the complete developer page.",
      ],
      tr: [
        "Ayrı analitik raporları artık tek bir “Ayrıntılı raporlar” menüsünde.",
        "API dokümantasyonu bağlantısı eksiksiz geliştirici sayfasını açıyor.",
      ],
      de: [
        "Die einzelnen Analyseberichte liegen jetzt in einem Menü „Detailberichte“.",
        "Der Link zur API-Dokumentation öffnet die vollständige Entwicklerseite.",
      ],
    },
  },
  {
    version: '0.757.1-beta',
    date: '2026-12-22',
    time: '12:40',
    commit: 'c4bb972',
    highlights: {
      en: [
        "The side menu opens at the page you are on, and the feedback button no longer covers the last button of a page.",
      ],
      tr: [
        "Yan menü bulunduğun sayfanın satırında açılıyor; geri bildirim düğmesi artık sayfanın son düğmesinin üstüne gelmiyor.",
      ],
      de: [
        "Das Seitenmenü öffnet sich bei der aktuellen Seite, und der Feedback-Knopf verdeckt nicht mehr den letzten Knopf einer Seite.",
      ],
    },
  },
  {
    version: '0.757.0-beta',
    date: '2026-12-22',
    time: '12:22',
    commit: '1504800',
    highlights: {
      en: [
        "A mentee's page is shorter on a computer: the pairing state, meeting requests, questions and thank-yous now sit in the right column. A new row at the top jumps straight to any section.",
      ],
      tr: [
        "Mentee sayfası bilgisayarda kısaldı: eşleşme durumu, toplantı talepleri, sorular ve teşekkürler artık sağ sütunda. Üstteki yeni satır istediğin bölüme doğrudan götürür.",
      ],
      de: [
        "Die Mentee-Seite ist am Computer kürzer: Status der Zuordnung, Terminanfragen, Fragen und Dankesnachrichten stehen jetzt in der rechten Spalte. Eine neue Zeile oben springt direkt zu jedem Abschnitt.",
      ],
    },
  },
  {
    version: '0.756.0-beta',
    date: '2026-12-22',
    time: '12:16',
    commit: '0f670e6',
    highlights: {
      en: [
        "Company cards show the full name; export and delete moved into a menu.",
        "The skills list loads in steps, and notification e-mails can be searched.",
      ],
      tr: [
        "Şirket kartlarında ad tam görünüyor; dışa aktarma ve silme bir menüye taşındı.",
        "Beceri listesi parça parça açılıyor, bildirim e-postalarında arama yapılabiliyor.",
      ],
      de: [
        "Unternehmenskarten zeigen den vollen Namen; Export und Löschen liegen in einem Menü.",
        "Die Fähigkeitenliste lädt schrittweise, und Benachrichtigungs-E-Mails lassen sich durchsuchen.",
      ],
    },
  },
  {
    version: '0.755.2-beta',
    date: '2026-12-22',
    time: '11:52',
    commit: '3599e42',
    highlights: {
      en: [
        "Pages no longer flicker now and then while loading.",
        "On the mentors page the list comes first; the CSV import is below it.",
      ],
      tr: [
        "Sayfalar yüklenirken ara sıra görülen titreme giderildi.",
        "Mentorlar sayfasında önce liste geliyor; CSV içe aktarma listenin altında.",
      ],
      de: [
        "Seiten flackern beim Laden nicht mehr gelegentlich.",
        "Auf der Mentorenseite steht die Liste zuerst, der CSV-Import darunter.",
      ],
    },
  },
  {
    version: '0.755.1-beta',
    date: '2026-12-22',
    time: '11:45',
    commit: '581c507',
    highlights: {
      en: [
        "Company accounts keep their own menu in messages, to-dos and notifications.",
        "Your profile no longer changes your time zone when you save something else.",
      ],
      tr: [
        "Şirket hesapları mesajlar, yapılacaklar ve bildirimlerde kendi menüsünü görüyor.",
        "Profilinde başka bir şeyi kaydettiğinde saat dilimin artık değişmiyor.",
      ],
      de: [
        "Unternehmenskonten behalten in Nachrichten, Aufgaben und Benachrichtigungen ihr eigenes Menü.",
        "Dein Profil ändert deine Zeitzone nicht mehr, wenn du etwas anderes speicherst.",
      ],
    },
  },
  {
    version: '0.755.0-beta',
    date: '2026-12-22',
    time: '11:23',
    commit: 'b157f05',
    highlights: {
      en: [
        "Partner programme settings are sorted into tabs, and there is one menu entry for imports.",
      ],
      tr: [
        "Partner programı ayarları sekmelere ayrıldı; içe aktarma için menüde artık tek giriş var.",
      ],
      de: [
        "Die Einstellungen des Partnerprogramms sind in Reiter aufgeteilt, und für Importe gibt es nur noch einen Menüeintrag.",
      ],
    },
  },
  {
    version: '0.754.0-beta',
    date: '2026-12-22',
    time: '11:21',
    commit: '595ba4b',
    highlights: {
      en: [
        "New page for sales: all your leads as a list. Filter by stage, overdue follow-up or missing next step, and sort by value or next step.",
        "The accounts list is easier to read on a phone.",
      ],
      tr: [
        "Satış için yeni sayfa: bütün lead'lerin liste halinde. Aşamaya, geciken takibe veya eksik sonraki adıma göre filtrele; değere ya da sonraki adıma göre sırala.",
        "Hesaplar listesi telefonda daha rahat okunuyor.",
      ],
      de: [
        "Neue Seite für den Vertrieb: alle Leads als Liste. Nach Phase, überfälligem Follow-up oder fehlendem nächsten Schritt filtern, nach Wert oder nächstem Schritt sortieren.",
        "Die Account-Liste ist am Handy besser lesbar.",
      ],
    },
  },
  {
    version: '0.753.0-beta',
    date: '2026-12-22',
    time: '11:21',
    commit: '595ba4b',
    highlights: {
      en: [
        "On a wide screen your conversation list now stays next to the open chat, so you can switch between people with one click.",
      ],
      tr: [
        "Geniş ekranda sohbet listen artık açık yazışmanın yanında kalıyor; kişiler arasında tek tıkla geçebilirsin.",
      ],
      de: [
        "Auf breiten Bildschirmen bleibt die Liste der Unterhaltungen neben dem offenen Chat; mit einem Klick wechseln Sie zur nächsten Person.",
      ],
    },
  },
  {
    version: '0.752.0-beta',
    date: '2026-12-22',
    time: '11:09',
    commit: 'aa89cb0',
    highlights: {
      en: [
        "The user list is easier to read: rarely used actions moved into a \"more\" menu on each row.",
        "The organizations page now starts with the list; pick an organization once and switch between its settings with tabs.",
      ],
      tr: [
        "Kullanıcı listesi daha okunaklı: seyrek kullanılan işlemler her satırdaki \"diğer işlemler\" menüsüne taşındı.",
        "Organizasyonlar sayfası artık listeyle başlıyor; organizasyonu bir kez seçip ayarları arasında sekmelerle geçiş yapabilirsiniz.",
      ],
      de: [
        "Die Benutzerliste ist übersichtlicher: Selten genutzte Aktionen liegen jetzt im Menü „Weitere Aktionen“ jeder Zeile.",
        "Die Organisationsseite beginnt jetzt mit der Liste. Wählen Sie eine Organisation einmal aus und wechseln Sie per Reiter zwischen ihren Einstellungen.",
      ],
    },
  },
  {
    version: '0.751.0-beta',
    date: '2026-12-22',
    time: '10:55',
    commit: 'c39cacd',
    highlights: {
      en: [
        "System settings are now sorted into tabs such as General, Security, Notifications and E-mail, so you find a setting without scrolling.",
      ],
      tr: [
        "Sistem ayarları artık Genel, Güvenlik, Bildirimler ve E-posta gibi sekmelere ayrıldı; bir ayarı bulmak için uzun uzun kaydırmak gerekmiyor.",
      ],
      de: [
        "Die Systemeinstellungen sind jetzt in Reiter wie Allgemein, Sicherheit, Benachrichtigungen und E-Mail aufgeteilt. So finden Sie eine Einstellung ohne langes Scrollen.",
      ],
    },
  },
  {
    version: '0.750.1-beta',
    date: '2026-12-22',
    time: '10:48',
    commit: '87978e6',
    highlights: {
      en: [
        "Your portal start page is shorter: your current stage and your mentor come first, all stages are one tap away.",
      ],
      tr: [
        "Portal ana sayfası kısaldı: önce bulunduğun aşama ve mentorun görünüyor, tüm aşamalar bir dokunuş uzakta.",
      ],
      de: [
        "Die Portal-Startseite ist kürzer: aktuelle Phase und Mentor stehen vorn, alle Phasen sind einen Klick entfernt.",
      ],
    },
  },
  {
    version: '0.750.0-beta',
    date: '2026-12-22',
    time: '10:48',
    commit: '87978e6',
    highlights: {
      en: [
        "Mentee cards now show which stage each mentee is in.",
        "The mentor menu is sorted into sections, so pages are quicker to find.",
      ],
      tr: [
        "Mentee kartlarında artık her mentee'nin hangi aşamada olduğu görünüyor.",
        "Mentor menüsü bölümlere ayrıldı; sayfaları bulmak daha kolay.",
      ],
      de: [
        "Mentee-Karten zeigen jetzt, in welcher Phase jeder Mentee ist.",
        "Das Mentor-Menü ist in Abschnitte gegliedert, Seiten sind schneller zu finden.",
      ],
    },
  },
  {
    version: '0.749.2-beta',
    date: '2026-12-22',
    time: '10:48',
    commit: '87978e6',
    highlights: {
      en: [
        "The menu now stays visible on the Account and Notifications pages.",
        "Account settings start with shortcuts to each section, so you no longer scroll through the whole page.",
      ],
      tr: [
        "Menü artık Hesap ve Bildirimler sayfalarında da görünür kalıyor.",
        "Hesap ayarlarının başında bölümlere kısayollar var; bütün sayfayı kaydırman gerekmiyor.",
      ],
      de: [
        "Das Menü bleibt jetzt auch auf den Seiten Konto und Benachrichtigungen sichtbar.",
        "Die Kontoeinstellungen beginnen mit Sprungmarken zu jedem Abschnitt, langes Scrollen entfällt.",
      ],
    },
  },
  {
    version: '0.749.0-beta',
    date: '2026-12-22',
    time: '10:29',
    commit: '4aa36ec',
    highlights: {
      en: [
        "The admin menu is much shorter: related pages now sit behind one entry and appear as tabs at the top of the page. All addresses and bookmarks keep working.",
      ],
      tr: [
        "Yönetim menüsü çok daha kısa: birbiriyle ilgili sayfalar tek başlık altında toplandı ve sayfanın üstünde sekme olarak görünüyor. Tüm adresler ve yer imleri çalışmaya devam ediyor.",
      ],
      de: [
        "Das Admin-Menü ist deutlich kürzer: Zusammengehörige Seiten liegen jetzt hinter einem Eintrag und erscheinen als Reiter oben auf der Seite. Alle Adressen und Lesezeichen funktionieren weiter.",
      ],
    },
  },
  {
    version: '0.748.0-beta',
    date: '2026-12-22',
    time: '10:22',
    commit: '71d2493',
    highlights: {
      en: [
        "The Get started list on the admin dashboard now begins with your people and your first record; settings come after.",
      ],
      tr: [
        "Yönetim panosundaki başlangıç listesi artık kişilerle ve ilk kayıtla başlıyor, ayarlar sonra geliyor.",
      ],
      de: [
        "Die Startliste im Admin-Dashboard beginnt jetzt mit den Personen und dem ersten Datensatz; Einstellungen folgen danach.",
      ],
    },
  },
  {
    version: '0.747.1-beta',
    date: '2026-12-22',
    time: '10:19',
    commit: 'cfd5c6a',
    highlights: {
      en: [
        "The company and partner menus now highlight the page you are on.",
        "Pages no longer jump down while they load.",
      ],
      tr: [
        "Şirket ve partner menülerinde artık bulunduğun sayfa vurgulanıyor.",
        "Sayfalar açılırken içerik artık aşağı kaymıyor.",
      ],
      de: [
        "Im Unternehmens- und Partner-Menü ist jetzt die aktuelle Seite hervorgehoben.",
        "Seiten springen beim Laden nicht mehr nach unten.",
      ],
    },
  },
  {
    version: '0.747.0-beta',
    date: '2026-12-22',
    time: '10:19',
    commit: 'cfd5c6a',
    highlights: {
      en: [
        "Search is now on your phone too: tap the magnifier in the top bar.",
        "Sales reps can search their leads and accounts from every page.",
        "Picking a company in the search opens that company directly.",
      ],
      tr: [
        "Arama artık telefonda da var: üst çubuktaki büyütece dokunman yeterli.",
        "Satış temsilcileri lead ve hesaplarını her sayfadan arayabiliyor.",
        "Aramada bir şirkete tıklayınca doğrudan o şirketin sayfası açılıyor.",
      ],
      de: [
        "Die Suche gibt es jetzt auch am Handy: einfach auf die Lupe in der oberen Leiste tippen.",
        "Vertriebsmitarbeiter können ihre Leads und Accounts von jeder Seite aus suchen.",
        "Ein Klick auf ein Unternehmen in der Suche öffnet direkt dieses Unternehmen.",
      ],
    },
  },
  {
    version: '0.746.0-beta',
    date: '2026-12-22',
    time: '10:07',
    commit: '8a65ac9',
    highlights: {
      en: [
        "The admin dashboard now shows requests that still wait for an answer, and you can reply or call straight from the list.",
      ],
      tr: [
        "Yönetim panosu artık cevap bekleyen talepleri gösteriyor; listeden doğrudan yanıtlayabilir veya arayabilirsiniz.",
      ],
      de: [
        "Das Admin-Dashboard zeigt jetzt Anfragen, die noch auf eine Antwort warten; aus der Liste können Sie direkt antworten oder anrufen.",
      ],
    },
  },
  {
    version: '0.745.0-beta',
    date: '2026-12-22',
    time: '09:54',
    commit: 'a286f58',
    highlights: {
      en: [
        "Move a lead to its next stage right on the lead page, also on your phone.",
        "The sales dashboard starts with your key numbers, and won or lost deals no longer count as open.",
        "Board cards show the account, and you can search for it.",
      ],
      tr: [
        "Bir lead'i sonraki aşamaya artık doğrudan lead sayfasından taşıyabilirsin; telefonda da.",
        "Satış paneli önemli sayılarla açılıyor; kazanılan ya da kaybedilen anlaşmalar artık açık sayılmıyor.",
        "Pano kartlarında hesap adı görünüyor ve hesap adıyla arama yapılabiliyor.",
      ],
      de: [
        "Leads lassen sich jetzt direkt auf der Lead-Seite in die nächste Phase verschieben, auch am Handy.",
        "Das Vertriebs-Dashboard beginnt mit den wichtigsten Zahlen; gewonnene oder verlorene Deals zählen nicht mehr als offen.",
        "Board-Karten zeigen den Account, und die Suche findet ihn.",
      ],
    },
  },
  {
    version: '0.744.0-beta',
    date: '2026-12-22',
    time: '09:47',
    commit: 'b97f55d',
    highlights: {
      en: [
        "On the marketing CRM's website, a demo is now one click away on every page, and the price plan you pick travels with your request.",
      ],
      tr: [
        "Pazarlama CRM'inin web sitesinde demo artık her sayfadan bir tık uzakta; seçtiğiniz fiyat planı da talebinizle birlikte iletiliyor.",
      ],
      de: [
        "Auf der Website des Marketing-CRM ist die Demo jetzt auf jeder Seite nur einen Klick entfernt, und der gewählte Preisplan wird mit Ihrer Anfrage übermittelt.",
      ],
    },
  },
  {
    version: '0.743.0-beta',
    date: '2026-12-22',
    time: '09:32',
    commit: '3523178',
    highlights: {
      en: [
        "Running a mentoring programme? You can now ask for your own organization straight from the home page, the price list or the new programme page, and we see which plan you chose.",
      ],
      tr: [
        "Bir mentorluk programı mı yürütüyorsunuz? Artık ana sayfadan, fiyat listesinden veya program sayfasından doğrudan kendi organizasyonunuzu isteyebilirsiniz; hangi planı seçtiğinizi biz de görüyoruz.",
      ],
      de: [
        "Sie führen ein Mentoring-Programm? Ihre eigene Organisation können Sie jetzt direkt über die Startseite, die Preisliste oder die Programmseite anfragen, und wir sehen, welchen Plan Sie gewählt haben.",
      ],
    },
  },
  {
    version: '0.742.4-beta',
    date: '2026-12-17',
    time: '08:43',
    commit: 'a140799',
    highlights: {
      en: [
        "Signed-in pages are lighter again: the mentor, mentee and messages pages send about half as much text data as before.",
      ],
      tr: [
        "Oturum açılmış sayfalar yine hafifledi: mentor, mentee ve mesaj sayfaları öncekinin yaklaşık yarısı kadar metin verisi gönderiyor.",
      ],
      de: [
        "Angemeldete Seiten sind wieder leichter: Mentoren-, Mentee- und Nachrichtenseiten senden etwa halb so viele Textdaten wie zuvor.",
      ],
    },
  },
  {
    version: '0.742.3-beta',
    date: '2026-12-17',
    time: '01:10',
    commit: 'f7017f2',
    highlights: {
      en: [
        "Signed-in pages load a little faster: notification texts are now prepared on the server when you open the bell.",
      ],
      tr: [
        "Oturum açılmış sayfalar biraz daha hızlı açılıyor: bildirim metinleri artık zili açtığınızda sunucuda hazırlanıyor.",
      ],
      de: [
        "Angemeldete Seiten laden etwas schneller: Benachrichtigungstexte werden jetzt beim Öffnen der Glocke auf dem Server erstellt.",
      ],
    },
  },
  {
    version: '0.742.2-beta',
    date: '2026-12-17',
    time: '00:52',
    commit: '8b94af4',
    highlights: {
      en: [
        "The mentor and mentee home pages load faster: they now send only the text they show.",
      ],
      tr: [
        "Mentor ve mentee ana sayfaları daha hızlı açılıyor: artık yalnızca gösterdikleri metni gönderiyorlar.",
      ],
      de: [
        "Die Startseiten für Mentoren und Mentees laden schneller: Sie senden nur noch den Text, den sie anzeigen.",
      ],
    },
  },
  {
    version: '0.742.1-beta',
    date: '2026-12-15',
    time: '15:05',
    commit: '101728a',
    highlights: {
      en: [
        "The sign-in pages load faster: they now send only the text they show.",
      ],
      tr: [
        "Giriş sayfaları daha hızlı açılıyor: artık yalnızca gösterdikleri metni gönderiyorlar.",
      ],
      de: [
        "Die Anmeldeseiten laden schneller: Sie senden nur noch den Text, den sie anzeigen.",
      ],
    },
  },
  {
    version: '0.742.0-beta',
    date: '2026-12-15',
    time: '01:08',
    commit: '180c95f',
    highlights: {
      en: [
        "With the team setting on, reps can read everything on a colleague's lead — contact details, follow-up, history, notes and value — without being able to change anything.",
      ],
      tr: [
        "Ekip ayarı açıkken temsilciler, ekip arkadaşlarının lead'indeki her şeyi (iletişim bilgileri, takip, geçmiş, notlar ve değer) görebiliyor; hiçbir şeyi değiştiremiyor.",
      ],
      de: [
        "Ist die Team-Einstellung aktiv, sehen Vertriebsmitarbeitende alles am Lead einer Kollegin oder eines Kollegen – Kontaktdaten, Wiedervorlage, Verlauf, Notizen und Wert –, ohne etwas ändern zu können.",
      ],
    },
  },
  {
    version: '0.741.1-beta',
    date: '2026-12-15',
    time: '01:08',
    commit: '180c95f',
    highlights: {
      en: [
        "When a lead is handed to you, the notification now shows the follow-up step as it currently stands on the lead (for example e-mail instead of an outdated call).",
      ],
      tr: [
        "Bir lead size devredildiğinde bildirim, takip adımını lead'de şu an nasılsa öyle gösteriyor (örneğin eskimiş \"arama\" yerine e-posta).",
      ],
      de: [
        "Wird Ihnen ein Lead übergeben, zeigt die Benachrichtigung den Folgeschritt so, wie er aktuell am Lead steht (zum Beispiel E-Mail statt eines veralteten Anrufs).",
      ],
    },
  },
  {
    version: '0.741.0-beta',
    date: '2026-12-15',
    time: '01:08',
    commit: '180c95f',
    highlights: {
      en: [
        "Handing a lead on with a new follow-up now asks for a short note, so the new owner can read on the lead why it came to them and what to do.",
      ],
      tr: [
        "Bir lead'i yeni bir takiple devrederken artık kısa bir not yazmak gerekiyor; böylece devralan kişi lead'in neden kendisine geldiğini ve ne yapacağını lead'in sayfasında okuyabiliyor.",
      ],
      de: [
        "Wer einen Lead mit einer neuen Wiedervorlage übergibt, schreibt jetzt eine kurze Notiz – so liest die neue zuständige Person direkt am Lead, warum er bei ihr landet und was zu tun ist.",
      ],
    },
  },
  {
    version: '0.740.0-beta',
    date: '2026-12-15',
    time: '01:08',
    commit: '180c95f',
    highlights: {
      en: [
        "The follow-up card on a lead now stands out in its own colour, and an (i) next to its title explains what you can do with it.",
      ],
      tr: [
        "Lead sayfasındaki Takip kartı artık kendi rengiyle öne çıkıyor; başlığının yanındaki (i), takip ile neler yapabileceğinizi anlatıyor.",
      ],
      de: [
        "Die Wiedervorlage-Karte am Lead hebt sich jetzt farbig ab, und ein (i) neben dem Titel erklärt, was Sie damit tun können.",
      ],
    },
  },
  {
    version: '0.739.0-beta',
    date: '2026-12-15',
    time: '01:08',
    commit: '180c95f',
    highlights: {
      en: [
        "After a phone call you reached, planning the next follow-up is now ticked by default: pick a day, or untick it to save the call alone.",
      ],
      tr: [
        "Görüşülen bir telefon aramasından sonra \"Sıradaki takibi planla\" artık varsayılan olarak seçili geliyor: bir gün seçin ya da yalnızca aramayı kaydetmek için işareti kaldırın.",
      ],
      de: [
        "Nach einem Anruf, bei dem Sie jemanden erreicht haben, ist „Nächste Wiedervorlage planen“ jetzt vorausgewählt: Wählen Sie einen Tag oder entfernen Sie das Häkchen, um nur den Anruf zu speichern.",
      ],
    },
  },
  {
    version: '0.738.0-beta',
    date: '2026-12-09',
    time: '12:09',
    commit: '20e430e',
    highlights: {
      en: [
        "Admins can let reps see the contact's e-mail and phone in a colleague's lead (read-only).",
      ],
      tr: [
        "Yöneticiler, temsilcilerin meslektaşlarının lead'lerinde kişinin e-postasını ve telefonunu (salt-okunur) görmesine izin verebiliyor.",
      ],
      de: [
        "Admins können Vertriebspersonen erlauben, im Lead einer Kollegin oder eines Kollegen E-Mail und Telefon des Kontakts zu sehen (schreibgeschützt).",
      ],
    },
  },
  {
    version: '0.737.0-beta',
    date: '2026-12-09',
    time: '00:14',
    commit: 'f4e98fe',
    highlights: {
      en: [
        "Your billing system can now send paid invoices through the API with their invoice number and transaction count; an invoice that also arrives in an Excel delivery is counted once.",
      ],
      tr: [
        "Faturalama sisteminiz artık ödenen faturaları fatura numarası ve işlem sayısıyla API üzerinden gönderebilir; aynı fatura Excel gönderiminde de gelirse bir kez sayılır.",
      ],
      de: [
        "Ihr Abrechnungssystem kann bezahlte Rechnungen jetzt mit Rechnungsnummer und Transaktionszahl über die API senden; kommt dieselbe Rechnung auch per Excel, wird sie nur einmal gezählt.",
      ],
    },
  },
  {
    version: '0.736.0-beta',
    date: '2026-12-08',
    time: '23:51',
    commit: '280380d',
    highlights: {
      en: [
        "Partner data can now be imported from one Excel workbook — partners, customers, invoices and past commissions — and the same workbook format works for every later delivery without creating duplicates.",
      ],
      tr: [
        "Partner verileri artık tek bir Excel dosyasından aktarılabiliyor — partnerler, müşteriler, faturalar ve geçmiş komisyonlar — ve sonraki her gönderim aynı formatla, mükerrer kayıt oluşturmadan alınıyor.",
      ],
      de: [
        "Partnerdaten lassen sich jetzt aus einer Excel-Arbeitsmappe importieren – Partner, Kunden, Rechnungen und frühere Provisionen –, und jede spätere Lieferung im selben Format wird ohne Dubletten übernommen.",
      ],
    },
  },
  {
    version: '0.735.0-beta',
    date: '2026-12-08',
    time: '23:26',
    commit: 'c532994',
    highlights: {
      en: [
        "Partners and admins now see the customer's company name next to the customer number, as the source system sends it.",
      ],
      tr: [
        "Partnerler ve yöneticiler artık müşteri numarasının yanında, kaynak sistemin gönderdiği firma adını görüyor.",
      ],
      de: [
        "Partner und Admins sehen jetzt neben der Kundennummer den Firmennamen, wie ihn das Quellsystem sendet.",
      ],
    },
  },
  {
    version: '0.734.0-beta',
    date: '2026-12-08',
    time: '23:13',
    commit: '3f5196a',
    highlights: {
      en: [
        "Your own billing or shop system can now fetch the list of partners and their referral codes through the API.",
      ],
      tr: [
        "Kendi faturalama veya mağaza sisteminiz artık partner listesini ve referans kodlarını API üzerinden çekebilir.",
      ],
      de: [
        "Ihr eigenes Abrechnungs- oder Shopsystem kann die Partnerliste mit den Empfehlungscodes jetzt über die API abrufen.",
      ],
    },
  },
  {
    version: '0.733.0-beta',
    date: '2026-12-08',
    time: '23:06',
    commit: '8342b0c',
    highlights: {
      en: [
        "Partner applications can be approved automatically: the applicant becomes a partner at once with a random code and receives the invitation, and can choose its own code when opening the account.",
      ],
      tr: [
        "Partner başvuruları otomatik onaylanabiliyor: başvuran hemen rastgele bir kodla partner olur ve daveti alır; hesabını açarken kendi kodunu seçebilir.",
      ],
      de: [
        "Partnerbewerbungen lassen sich automatisch annehmen: Der Bewerber wird sofort mit einem zufälligen Code Partner, erhält die Einladung und kann beim Anlegen des Kontos einen eigenen Code wählen.",
      ],
    },
  },
  {
    version: '0.732.2-beta',
    date: '2026-12-08',
    time: '18:11',
    commit: '03d4edb',
    highlights: {
      en: [
        "On the partners list, the filter menu of the last column now opens fully on screen.",
      ],
      tr: [
        "Partner listesinde son sütunun filtre menüsü artık ekranın içinde açılıyor.",
      ],
      de: [
        "In der Partnerliste öffnet sich das Filtermenü der letzten Spalte jetzt vollständig im sichtbaren Bereich.",
      ],
    },
  },
  {
    version: '0.732.1-beta',
    date: '2026-12-08',
    time: '18:03',
    commit: '6f0a265',
    highlights: {
      en: [
        "The notification type filter shows a readable name for every type, and a wrong current password is reported in your language.",
      ],
      tr: [
        "Bildirim türü filtresi her tür için okunur bir ad gösteriyor; yanlış girilen mevcut parola uyarısı da artık kendi dilinizde.",
      ],
      de: [
        "Der Filter nach Benachrichtigungsart zeigt für jede Art einen lesbaren Namen, und ein falsches aktuelles Passwort wird in Ihrer Sprache gemeldet.",
      ],
    },
  },
  {
    version: '0.732.0-beta',
    date: '2026-12-08',
    time: '16:23',
    commit: '5b4c866',
    highlights: {
      en: [
        "The partner import can bring a partner's special commission terms along, including when they end and how customers are counted afterwards.",
      ],
      tr: [
        "Partner içe aktarımı, bir partnerin özel komisyon şartlarını da getirebiliyor: ne zaman bittiklerini ve sonrasında müşterilerin nasıl sayılacağını da.",
      ],
      de: [
        "Der Partnerimport kann die Sonderkonditionen eines Partners mitbringen – auch wann sie enden und wie Kunden danach gezählt werden.",
      ],
    },
  },
  {
    version: '0.731.0-beta',
    date: '2026-12-08',
    time: '15:53',
    commit: '9f5316f',
    highlights: {
      en: [
        "A partner can now have special commission terms (own rate, threshold, duration) for a period of time; customers keep the terms of the period in which they first paid.",
      ],
      tr: [
        "Bir partnere belirli bir tarihten itibaren özel komisyon şartları (oran, eşik, süre) tanımlanabiliyor; müşteriler ilk ödemelerini yaptıkları dönemin şartlarıyla devam ediyor.",
      ],
      de: [
        "Für einen Partner lassen sich jetzt Sonderkonditionen (Satz, Schwelle, Laufzeit) ab einem Datum festlegen; Kunden behalten die Konditionen des Zeitraums ihrer ersten Zahlung.",
      ],
    },
  },
  {
    version: '0.730.5-beta',
    date: '2026-12-08',
    time: '15:14',
    commit: 'c792790',
    highlights: {
      en: [
        "The reverse-charge option now explains itself: the invoice carries no VAT and the customer accounts for it in its own country.",
      ],
      tr: [
        "Müşteri ayarındaki \"Ters vergi\" artık \"Reverse charge (KDV yükümlülüğü alıcıda)\" ve kısa bir açıklamayla görünüyor.",
      ],
      de: [
        "Die Reverse-Charge-Option erklärt sich jetzt selbst: Die Rechnung enthält keine MwSt., der Kunde führt sie in seinem eigenen Land ab.",
      ],
    },
  },
  {
    version: '0.730.4-beta',
    date: '2026-12-08',
    time: '14:56',
    commit: 'd9bf142',
    highlights: {
      en: [
        "The commission plan now shows each band as a range (for example 0.00 – 20.00 € → 50 €), with the one-off and the percent phase in separate coloured sections.",
      ],
      tr: [
        "Komisyon planında her kademe artık aralık olarak görünüyor (ör. 0,00 – 20,00 € → 50 €); tek seferlik komisyon ve yüzde aşaması ayrı renkli bölümlerde.",
      ],
      de: [
        "Der Provisionsplan zeigt jede Stufe jetzt als Spanne (z. B. 0,00 – 20,00 € → 50 €); Einmalprovision und Prozentphase stehen in getrennten, farbigen Abschnitten.",
      ],
    },
  },
  {
    version: '0.730.3-beta',
    date: '2026-12-03',
    time: '12:13',
    commit: '2ef6a07',
    highlights: {
      en: [
        "A note a colleague sends you on a lead now appears on that lead: highlighted on top the first time you open it, and in its history afterwards.",
      ],
      tr: [
        "Bir ekip arkadaşının sana gönderdiği lead notu artık o lead'de görünüyor: ilk açışta üstte vurgulu, sonra lead'in geçmişinde.",
      ],
      de: [
        "Eine Notiz, die Ihnen ein Kollege zu einem Lead schickt, erscheint jetzt bei diesem Lead: beim ersten Öffnen hervorgehoben oben, danach im Verlauf.",
      ],
    },
  },
  {
    version: '0.730.2-beta',
    date: '2026-12-03',
    time: '10:23',
    commit: '255a891',
    highlights: {
      en: [
        "The German texts of the partner program are clearer and consistently formal.",
      ],
      tr: [
        "Partner programının Almanca metinleri daha sade ve her yerde aynı hitapla (Sie) yazıldı.",
      ],
      de: [
        "Die deutschen Texte des Partnerprogramms sind klarer und durchgehend in der Sie-Form.",
      ],
    },
  },
  {
    version: '0.730.1-beta',
    date: '2026-12-03',
    time: '08:01',
    commit: '8eb7173',
    highlights: {
      en: [
        "The Turkish texts of the partner program are clearer and consistently formal.",
      ],
      tr: [
        "Partner programının Türkçe metinleri daha sade ve her yerde aynı hitapla (siz) yazıldı.",
      ],
      de: [
        "Die türkischen Texte des Partnerprogramms sind klarer und durchgehend in der Sie-Form.",
      ],
    },
  },
  {
    version: '0.730.0-beta',
    date: '2026-12-02',
    time: '13:18',
    commit: '8d728a4',
    highlights: {
      en: [
        "When you log an interaction, you can set the next follow-up there — or, if one is open, keep it, mark it done and set the next, or change it — and let a colleague know.",
      ],
      tr: [
        "Etkileşim kaydederken sonraki takibi oradan girebiliyorsun; açık bir takip varsa onu koruyabilir, tamamlandı deyip yenisini girebilir ya da düzenleyebilir, bir ekip arkadaşını da haberdar edebilirsin.",
      ],
      de: [
        "Beim Erfassen einer Interaktion legst du die nächste Wiedervorlage gleich an – gibt es schon eine, behältst du sie, schließt sie ab und legst die nächste an oder änderst sie – und kannst jemanden informieren.",
      ],
    },
  },
  {
    version: '0.729.0-beta',
    date: '2026-12-02',
    time: '12:36',
    commit: 'ebb35a7',
    highlights: {
      en: [
        "When you set a follow-up, you can now let a colleague know with a short note; they get it in the app and by e-mail with the follow-up date.",
      ],
      tr: [
        "Takip girerken artık bir ekip arkadaşını kısa bir notla haberdar edebiliyorsun; not, takip tarihiyle birlikte ona uygulamada ve e-postayla gidiyor.",
      ],
      de: [
        "Beim Anlegen einer Wiedervorlage kannst du jetzt eine Kollegin oder einen Kollegen mit einer kurzen Notiz informieren; sie kommt mit dem Datum in der App und per E-Mail an.",
      ],
    },
  },
  {
    version: '0.728.5-beta',
    date: '2026-12-02',
    time: '12:18',
    commit: '9ee54c9',
    highlights: {
      en: [
        "On the lead page, notes now have their own card, and \"Log interaction\" is a clear button at the top of the interactions card.",
      ],
      tr: [
        "Lead sayfasında not artık ayrı bir kartta; \"Etkileşim ekle\" etkileşimler kartının üstünde belirgin bir düğme.",
      ],
      de: [
        "Auf der Lead-Seite haben Notizen jetzt eine eigene Karte, und „Interaktion erfassen“ ist eine deutliche Schaltfläche oben in der Interaktionskarte.",
      ],
    },
  },
  {
    version: '0.728.4-beta',
    date: '2026-12-02',
    time: '12:15',
    commit: '121c196',
    highlights: {
      en: [
        "The board now opens at the top of the page, with \"New lead\" next to the icon explanation.",
        "\"Assigned to you\" is easier to spot, and you can change your name in the account settings.",
      ],
      tr: [
        "Pano artık sayfanın en üstünden açılıyor; \"Yeni lead\" simge açıklamasının yanında.",
        "\"Size atananlar\" daha kolay fark ediliyor; adınızı hesap ayarlarından değiştirebiliyorsunuz.",
      ],
      de: [
        "Das Board öffnet jetzt oben auf der Seite, \"Neuer Lead\" steht neben der Symbol-Erklärung.",
        "\"Dir zugewiesen\" fällt jetzt mehr auf, und deinen Namen änderst du in den Kontoeinstellungen.",
      ],
    },
  },
  {
    version: '0.728.3-beta',
    date: '2026-11-30',
    time: '22:18',
    commit: '383cb10',
    highlights: {
      en: [
        "The admin feedback screens now show the answer given to the person who sent the report.",
      ],
      tr: [
        "Admin geri bildirim ekranlarında artık kişiye verilen cevap görünüyor.",
      ],
      de: [
        "Die Admin-Feedback-Ansichten zeigen jetzt die Antwort an die meldende Person.",
      ],
    },
  },
  {
    version: '0.728.2-beta',
    date: '2026-11-30',
    time: '21:58',
    commit: '07a2a18',
    highlights: {
      en: [
        "Tap an interaction's first line on the lead page to read the whole text and copy from it.",
        "The logo now takes you back to your panel's home page.",
      ],
      tr: [
        "Lead sayfasında bir etkileşimin ilk satırına dokununca metnin tamamı açılıyor ve kopyalanabiliyor.",
        "Logoya tıklayınca artık panelinizin ana sayfasına dönüyorsunuz.",
      ],
      de: [
        "Ein Tipp auf die erste Zeile einer Interaktion zeigt den ganzen Text, der sich nun kopieren lässt.",
        "Das Logo führt jetzt zur Startseite deines Bereichs zurück.",
      ],
    },
  },
  {
    version: '0.728.1-beta',
    date: '2026-11-30',
    time: '20:55',
    commit: '36edb15',
    highlights: {
      en: [
        "The \"…\" menu on the partners table now shows all its options instead of being hidden behind the next row.",
      ],
      tr: [
        "Partnerler tablosundaki \"…\" menüsü artık alttaki satırın arkasında kalmıyor; tüm seçenekler görünüyor.",
      ],
      de: [
        "Das \"…\"-Menü in der Partnertabelle zeigt jetzt alle Optionen und wird nicht mehr von der nächsten Zeile verdeckt.",
      ],
    },
  },
  {
    version: '0.728.0-beta',
    date: '2026-11-30',
    time: '19:24',
    commit: '860ccdc',
    highlights: {
      en: [
        "Customers without payments can now be deleted from the affiliate customer list; customers with payments can be archived and restored.",
      ],
      tr: [
        "Affiliate müşteri listesinde ödemesi olmayan müşteri artık silinebiliyor; ödemesi olan müşteri arşivlenip gerektiğinde geri alınabiliyor.",
      ],
      de: [
        "Kunden ohne Zahlung lassen sich jetzt aus der Affiliate-Kundenliste löschen; Kunden mit Zahlungen können archiviert und wiederhergestellt werden.",
      ],
    },
  },
  {
    version: '0.727.0-beta',
    date: '2026-11-30',
    time: '18:46',
    commit: 'ec33a9d',
    highlights: {
      en: [
        "People who already have an account can now become partners: they sign in with it, accept the invitation and open the partner portal from the same account.",
      ],
      tr: [
        "Zaten hesabı olan kişiler de artık partner olabiliyor: hesabıyla giriş yapıp daveti kabul ediyor ve partner portalını aynı hesaptan açıyor.",
      ],
      de: [
        "Wer bereits ein Konto hat, kann jetzt Partner werden: mit dem Konto anmelden, die Einladung annehmen und das Partnerportal über dasselbe Konto öffnen.",
      ],
    },
  },
  {
    version: '0.726.0-beta',
    date: '2026-11-30',
    time: '15:59',
    commit: '27a6b1e',
    highlights: {
      en: [
        "The partners page is now a table: sort and filter right from the column headers, with each partner's actions at the end of its row. \"Invite a partner\" is at the top.",
      ],
      tr: [
        "Partnerler sayfası artık bir tablo: sıralama ve süzme doğrudan sütun başlıklarından, her partnerin işlemleri satırın sonunda. \"Partner davet et\" en üstte.",
      ],
      de: [
        "Die Partnerseite ist jetzt eine Tabelle: Sortieren und Filtern direkt in den Spaltenköpfen, die Aktionen jedes Partners am Zeilenende. „Partner einladen“ steht oben.",
      ],
    },
  },
  {
    version: '0.725.0-beta',
    date: '2026-11-30',
    time: '14:20',
    commit: 'af9124b',
    highlights: {
      en: [
        "Approved commissions can now be paid out straight from the commission list: select one partner's commissions and choose \"Pay out\".",
      ],
      tr: [
        "Onaylı komisyonlar artık doğrudan komisyon listesinden ödenebiliyor: bir partnerin komisyonlarını seç ve \"Ödeme yap\"a bas.",
      ],
      de: [
        "Freigegebene Provisionen lassen sich jetzt direkt aus der Provisionsliste auszahlen: die Provisionen eines Partners wählen und „Auszahlen“ klicken.",
      ],
    },
  },
  {
    version: '0.724.1-beta',
    date: '2026-11-30',
    time: '14:08',
    commit: 'a5832bb',
    highlights: {
      en: [
        "The affiliate overview now writes \"107 commissions, €1,900.40 in total\" instead of \"107 · €1,900.40\".",
      ],
      tr: [
        "Affiliate genel bakışı artık \"107 · 1.900,40 €\" yerine \"107 komisyon, toplam 1.900,40 €\" yazıyor.",
      ],
      de: [
        "Die Affiliate-Übersicht schreibt jetzt „107 Provisionen, insgesamt 1.900,40 €“ statt „107 · 1.900,40 €“.",
      ],
    },
  },
  {
    version: '0.724.0-beta',
    date: '2026-11-30',
    time: '13:59',
    commit: '025cdfb',
    highlights: {
      en: [
        "Sales reps now see their colleagues' load in detail — overdue follow-ups and calls, e-mails and other follow-ups — on the board and the team page.",
      ],
      tr: [
        "Satış temsilcileri artık ekip arkadaşlarının yükünü ayrıntılı görüyor: gecikmiş takipler ve telefon, e-posta ve diğer takipler — panoda ve ekip sayfasında.",
      ],
      de: [
        "Vertriebsmitarbeiter sehen jetzt die Auslastung ihrer Kolleg:innen im Detail — überfällige Wiedervorlagen sowie Anrufe, E-Mails und sonstige Wiedervorlagen — auf dem Board und der Teamseite.",
      ],
    },
  },
  {
    version: '0.723.5-beta',
    date: '2026-11-30',
    time: '13:23',
    commit: '9d855e4',
    highlights: {
      en: [
        "Recording a customer payment now shows a summary to confirm first, and what was recorded stays on screen.",
      ],
      tr: [
        "Müşteri ödemesi kaydederken önce onaylaman için bir özet gösteriliyor; kaydedilen ödemenin bilgisi de ekranda kalıyor.",
      ],
      de: [
        "Beim Erfassen einer Kundenzahlung erscheint zuerst eine Zusammenfassung zur Bestätigung, und das Erfasste bleibt auf dem Bildschirm.",
      ],
    },
  },
  {
    version: '0.723.4-beta',
    date: '2026-11-30',
    time: '10:05',
    commit: 'bcead88',
    highlights: {
      en: [
        "Invoice import is easier: pick the value that means \"paid\" from your file, get a warning if an amount column is chosen as the transaction count, and see why Import is not available yet.",
      ],
      tr: [
        "Fatura içe aktarma kolaylaştı: \"ödendi\" anlamına gelen değeri dosyandaki değerlerden seç, işlem sayısı olarak tutar sütunu seçilirse uyarı al ve \"İçe aktar\"ın neden henüz açık olmadığını gör.",
      ],
      de: [
        "Der Rechnungsimport ist einfacher: den Wert für „bezahlt“ aus den Werten der Datei wählen, eine Warnung erhalten, wenn als Transaktionsanzahl eine Betragsspalte gewählt ist, und sehen, warum „Importieren“ noch nicht verfügbar ist.",
      ],
    },
  },
  {
    version: '0.723.3-beta',
    date: '2026-11-28',
    time: '22:58',
    commit: '8ad0d72',
    highlights: {
      en: [
        "A lead you handed on no longer stays on your board, and a lead handed back to you shows up once.",
      ],
      tr: [
        "Devrettiğiniz lead artık panonuzda kalmıyor; size geri devredilen lead de tek kez görünüyor.",
      ],
      de: [
        "Ein übergebener Lead bleibt nicht mehr auf Ihrem Board, und ein zurückgegebener Lead erscheint nur einmal.",
      ],
    },
  },
  {
    version: '0.723.2-beta',
    date: '2026-11-28',
    time: '22:27',
    commit: '2dc845f',
    highlights: {
      en: [
        "In Messages, \"New chat\" on the sales screens now says it lists your colleagues.",
      ],
      tr: [
        "Mesajlar'da \"Yeni sohbet\" satış ekranlarında artık ekip arkadaşlarınızı listelediğini söylüyor.",
      ],
      de: [
        "In den Nachrichten sagt „Neuer Chat“ auf den Vertriebsseiten jetzt, dass dort Ihre Kolleg:innen stehen.",
      ],
    },
  },
  {
    version: '0.723.1-beta',
    date: '2026-11-28',
    time: '22:07',
    commit: 'b839cff',
    highlights: {
      en: [
        "The feedback form remembers your last answer to \"May we contact you?\".",
      ],
      tr: [
        "Geri bildirim formu \"İletişime geçebilir miyiz?\" sorusuna verdiğiniz son cevabı hatırlıyor.",
      ],
      de: [
        "Das Feedback-Formular merkt sich Ihre letzte Antwort auf „Dürfen wir Sie kontaktieren?“.",
      ],
    },
  },
  {
    version: '0.723.0-beta',
    date: '2026-11-28',
    time: '21:46',
    commit: 'f66b7c5',
    highlights: {
      en: [
        "When you add a note to a lead, you can now pick a colleague to notify — they get a notification and an e-mail with the note.",
      ],
      tr: [
        "Bir lead'e not eklerken artık bildirilecek bir ekip arkadaşı seçebilirsiniz — o kişiye notla birlikte bildirim ve e-posta gider.",
      ],
      de: [
        "Beim Hinzufügen einer Notiz zu einem Lead lässt sich jetzt eine Kollegin oder ein Kollege auswählen, die bzw. der mit der Notiz per Benachrichtigung und E-Mail informiert wird.",
      ],
    },
  },
  {
    version: '0.722.2-beta',
    date: '2026-11-28',
    time: '21:30',
    commit: 'f57307f',
    highlights: {
      en: [
        "On a lead's history, tap a long line to read it in full — also on a phone.",
      ],
      tr: [
        "Lead geçmişinde uzun bir satıra dokunarak tamamını okuyabilirsiniz — telefonda da.",
      ],
      de: [
        "Im Verlauf eines Leads lässt sich eine lange Zeile per Antippen vollständig lesen — auch auf dem Handy.",
      ],
    },
  },
  {
    version: '0.722.1-beta',
    date: '2026-11-28',
    time: '04:54',
    commit: 'b57d38d',
    highlights: {
      en: [
        "On \"My feedback\", the team's reply now stands out in its own highlighted box.",
      ],
      tr: [
        "\"Gönderdiğim geri bildirimler\" sayfasında ekibin yanıtı artık kendi vurgulu kutusunda, ilk bakışta görünüyor.",
      ],
      de: [
        "Unter „Mein Feedback“ steht die Antwort des Teams jetzt in einem eigenen hervorgehobenen Kasten.",
      ],
    },
  },
  {
    version: '0.722.0-beta',
    date: '2026-11-28',
    time: '04:36',
    commit: 'e33bf1f',
    highlights: {
      en: [
        "On the board's Team view, \"Handed on by me\" shows the leads you passed to a colleague that are still with them.",
      ],
      tr: [
        "Panonun Ekip görünümünde \"Devrettiklerim\", bir ekip arkadaşına devrettiğin ve hâlâ onda olan lead'leri gösteriyor.",
      ],
      de: [
        "In der Team-Ansicht des Boards zeigt „Von mir übergeben“ die Leads, die du übergeben hast und die noch bei der anderen Person liegen.",
      ],
    },
  },
  {
    version: '0.721.0-beta',
    date: '2026-11-28',
    time: '04:05',
    commit: '874c6e9',
    highlights: {
      en: [
        "Admins can now close lead hand-offs to a person on the users page — for someone who only manages or is away. Colleagues can no longer hand them leads; their own leads stay with them.",
      ],
      tr: [
        "Yöneticiler artık kullanıcılar sayfasından bir kişiye lead devrini kapatabiliyor — yalnızca yöneten ya da bir süre müsait olmayan biri için. Ekip arkadaşları o kişiye lead devredemez; kişinin kendi lead'leri kendisinde kalır.",
      ],
      de: [
        "Admins können auf der Benutzerseite Lead-Übergaben an eine Person schließen — etwa für jemanden, der nur leitet oder abwesend ist. Kolleg:innen können dieser Person dann keine Leads mehr übergeben; die eigenen Leads bleiben bei ihr.",
      ],
    },
  },
  {
    version: '0.720.1-beta',
    date: '2026-11-27',
    time: '18:23',
    commit: '81063d1',
    highlights: {
      en: [
        "The rep strip above the board is tidier: next to each name a small badge shows the open leads, with a red dot and number for overdue follow-ups. Hover or tap it for the details.",
      ],
      tr: [
        "Panonun üstündeki temsilci şeridi sadeleşti: her ismin yanında açık lead sayısını gösteren küçük bir rozet, gecikmiş takip varsa kırmızı nokta ve sayısı var. Ayrıntı için üzerine gelin veya dokunun.",
      ],
      de: [
        "Die Teamleiste über dem Board ist aufgeräumter: Neben jedem Namen zeigt ein kleines Abzeichen die offenen Leads, bei überfälligen Wiedervorlagen mit rotem Punkt und Anzahl. Details per Mauszeiger oder Antippen.",
      ],
    },
  },
  {
    version: '0.720.0-beta',
    date: '2026-11-27',
    time: '13:18',
    commit: '8ddb6f6',
    highlights: {
      en: [
        "Add a note to a lead — even one you have handed over: the person who has it now is notified.",
      ],
      tr: [
        "Lead'e not ekleyebilirsin — devrettiğin bir lead'e de: lead'in şimdiki sahibine haber gider.",
      ],
      de: [
        "Fügen Sie einem Lead eine Notiz hinzu – auch einem, den Sie übergeben haben: Der aktuelle Inhaber wird benachrichtigt.",
      ],
    },
  },
  {
    version: '0.719.0-beta',
    date: '2026-11-27',
    time: '10:01',
    commit: '38672ec',
    highlights: {
      en: [
        "The board now explains its badges: open \"What do the badges mean?\" above the columns to see what the day counts, the red warning and the follow-up date stand for.",
      ],
      tr: [
        "Pano artık simgelerini açıklıyor: sütunların üstündeki \"Simgeler ne demek?\" ile gün sayılarının, kırmızı uyarının ve takip tarihinin ne anlama geldiğini görebilirsin.",
      ],
      de: [
        "Das Board erklärt jetzt seine Symbole: Über „Was bedeuten die Symbole?“ oberhalb der Spalten sehen Sie, wofür die Tageszahlen, die rote Warnung und das Wiedervorlagedatum stehen.",
      ],
    },
  },
  {
    version: '0.718.2-beta',
    date: '2026-11-27',
    time: '09:32',
    commit: '8bb0530',
    highlights: {
      en: [
        "Handing a lead over now keeps the current follow-up by default.",
        "\"New lead\" is now on the board too, and the lead page shows the stage in the same color as the board.",
      ],
      tr: [
        "Lead devrederken mevcut takip artık varsayılan olarak korunuyor.",
        "\"Yeni lead\" artık panoda da var; lead sayfası aşamayı panodaki renkle gösteriyor.",
      ],
      de: [
        "Beim Übergeben eines Leads bleibt die aktuelle Wiedervorlage jetzt standardmäßig erhalten.",
        "„Neuer Lead“ gibt es jetzt auch auf dem Board, und die Lead-Seite zeigt die Phase in derselben Farbe wie das Board.",
      ],
    },
  },
  {
    version: '0.718.0-beta',
    date: '2026-11-26',
    time: '14:29',
    commit: 'cc60ee8',
    highlights: {
      en: [
        "Invite a partner with just an e-mail address — the partner chooses its name and referral code when signing up. Creating a partner with a fixed code is now under \"Advanced\".",
      ],
      tr: [
        "Bir partneri yalnızca e-posta adresiyle davet edebilirsin; partner adını ve referans kodunu kayıt olurken kendisi seçer. Sabit kodla partner oluşturma artık \"Gelişmiş\" altında.",
      ],
      de: [
        "Partner lassen sich jetzt allein mit ihrer E-Mail-Adresse einladen – Name und Empfehlungscode wählt der Partner bei der Registrierung. Das Anlegen mit festem Code steht jetzt unter „Erweitert“.",
      ],
    },
  },
  {
    version: '0.717.0-beta',
    date: '2026-11-26',
    time: '14:24',
    commit: '96a0be6',
    highlights: {
      en: [
        "Sales reps get an e-mail when a lead is assigned to them, and a daily e-mail listing the leads that need a step from them.",
      ],
      tr: [
        "Satış temsilcileri kendilerine bir lead atandığında e-posta, ayrıca ilgilenmeleri gereken lead'leri listeleyen günlük bir e-posta alıyor.",
      ],
      de: [
        "Vertriebsmitarbeitende erhalten eine E-Mail, wenn ihnen ein Lead zugewiesen wird, und täglich eine E-Mail mit den Leads, die einen Schritt von ihnen brauchen.",
      ],
    },
  },
  {
    version: '0.716.1-beta',
    date: '2026-11-26',
    time: '14:06',
    commit: 'b182b41',
    highlights: {
      en: [
        "Inviting a colleague to a sales workspace sends the invitation e-mail again.",
      ],
      tr: [
        "Satış çalışma alanına bir iş arkadaşını davet etmek yeniden davet e-postası gönderiyor.",
      ],
      de: [
        "Wer Kolleginnen und Kollegen in einen Vertriebsbereich einlädt, verschickt wieder die Einladungs-E-Mail.",
      ],
    },
  },
  {
    version: '0.716.0-beta',
    date: '2026-11-26',
    time: '14:05',
    commit: '84b12d8',
    highlights: {
      en: [
        "Invited partners can now choose their own referral code when they sign up — with a warning if it is already taken.",
      ],
      tr: [
        "Davet edilen partnerler artık kayıt olurken kendi referans kodlarını seçebiliyor; kod alınmışsa uyarı görüyorlar.",
      ],
      de: [
        "Eingeladene Partner können ihren Empfehlungscode jetzt bei der Registrierung selbst wählen – mit Hinweis, wenn er schon vergeben ist.",
      ],
    },
  },
  {
    version: '0.715.1-beta',
    date: '2026-11-26',
    time: '13:27',
    commit: 'e42d16d',
    highlights: {
      en: [
        "The partner list now shows when an invitation was sent, with a small \"Send again\" — the invite button stays only for partners never invited.",
      ],
      tr: [
        "Partner listesi artık davetin ne zaman gönderildiğini ve küçük bir \"Tekrar gönder\" bağlantısını gösteriyor; davet butonu yalnızca hiç davet edilmemiş partnerlerde kalıyor.",
      ],
      de: [
        "Die Partnerliste zeigt jetzt, wann eine Einladung gesendet wurde, mit einem kleinen „Erneut senden“ – die Einladen-Schaltfläche bleibt nur bei noch nie eingeladenen Partnern.",
      ],
    },
  },
  {
    version: '0.715.0-beta',
    date: '2026-11-26',
    time: '12:15',
    commit: '2a1923e',
    highlights: {
      en: [
        "Admins can now see whether an e-mail to someone in their organization went out — and if not, why — under \"Mail log\".",
      ],
      tr: [
        "Yöneticiler artık org'larındaki birine giden bir e-postanın gidip gitmediğini — gitmediyse nedenini — \"E-posta kaydı\" altında görebiliyor.",
      ],
      de: [
        "Admins sehen jetzt unter „E-Mail-Protokoll“, ob eine E-Mail an jemanden aus ihrer Organisation versendet wurde – und wenn nicht, warum.",
      ],
    },
  },
  {
    version: '0.714.2-beta',
    date: '2026-11-26',
    time: '12:04',
    commit: 'e3d0f93',
    highlights: {
      en: [
        "Fixed: e-mail notifications such as \"a lead was handed to you\" are delivered again.",
      ],
      tr: [
        "Düzeltildi: \"Sana bir lead devredildi\" gibi e-posta bildirimleri yeniden gönderiliyor.",
      ],
      de: [
        "Behoben: E-Mail-Benachrichtigungen wie „Dir wurde ein Lead übergeben“ werden wieder zugestellt.",
      ],
    },
  },
  {
    version: '0.712.0-beta',
    date: '2026-11-26',
    time: '08:51',
    commit: '950d261',
    highlights: {
      en: [
        "Add images to a follow-up or a hand-off: pick a file or paste a screenshot into the note. The new owner sees them on the lead.",
      ],
      tr: [
        "Takibe ve devre resim ekle: dosya seç ya da ekran görüntüsünü nota yapıştır. Yeni sahip resimleri lead'de görür.",
      ],
      de: [
        "Bilder zur Wiedervorlage oder Übergabe hinzufügen: Datei wählen oder Screenshot in die Notiz einfügen. Die neue Person sieht sie am Lead.",
      ],
    },
  },
  {
    version: '0.709.0-beta',
    date: '2026-11-25',
    time: '14:55',
    commit: '2311f7e',
    highlights: {
      en: [
        "\"My feedback\" now shows how many of your reports are completed and how many are waiting, and you can filter by status.",
      ],
      tr: [
        "\"Gönderdiğim geri bildirimler\" artık kaç bildiriminin tamamlandığını ve kaçının beklediğini gösteriyor; duruma göre süzebilirsin.",
      ],
      de: [
        "„Meine Rückmeldungen“ zeigt jetzt, wie viele deiner Meldungen erledigt und wie viele offen sind, und lässt sich nach Status filtern.",
      ],
    },
  },
  {
    version: '0.708.1-beta',
    date: '2026-11-25',
    time: '11:57',
    commit: '7aa78f7',
    highlights: {
      en: [
        "\"My feedback\" is now in the account menu, so the reports you sent are one click away.",
      ],
      tr: [
        "\"Gönderdiğim geri bildirimler\" artık hesap menüsünde; gönderdiğin bildirimler bir tık uzakta.",
      ],
      de: [
        "„Meine Rückmeldungen“ stehen jetzt im Kontomenü – deine Meldungen sind nur einen Klick entfernt.",
      ],
    },
  },
  {
    version: '0.708.0-beta',
    date: '2026-11-25',
    time: '11:23',
    commit: '36b7f2f',
    highlights: {
      en: [
        "Ready-made e-mails for leads: admins write them once (with subject), reps pick one next to the lead's address and their mail program opens with everything filled in.",
      ],
      tr: [
        "Lead'ler için hazır e-postalar: yönetici bir kez (konusuyla) yazar, temsilci lead'in adresinin yanında seçer ve posta programı her şey dolu açılır.",
      ],
      de: [
        "Fertige E-Mails für Leads: Admins schreiben sie einmal (mit Betreff), Vertriebler wählen eine neben der Adresse des Leads und ihr Mailprogramm öffnet sich vollständig ausgefüllt.",
      ],
    },
  },
  {
    version: '0.707.1-beta',
    date: '2026-11-25',
    time: '11:00',
    commit: '86efa9a',
    highlights: {
      en: [
        "German: the sales stage \"Qualifiziert\" is now called \"Bedarf geklärt\".",
      ],
      tr: [
        "Almanca: \"Qualifiziert\" satış aşamasının adı artık \"Bedarf geklärt\".",
      ],
      de: [
        "Die Vertriebsphase „Qualifiziert“ heißt jetzt „Bedarf geklärt“.",
      ],
    },
  },
  {
    version: '0.707.0-beta',
    date: '2026-11-25',
    time: '10:33',
    commit: 'da4eb5c',
    highlights: {
      en: [
        "Click a colleague's name on the board to see only their leads; click again to see everyone.",
      ],
      tr: [
        "Panoda bir ekip arkadaşının adına tıklayınca yalnızca onun lead'lerini görürsün; tekrar tıklayınca herkes geri gelir.",
      ],
      de: [
        "Klicke auf dem Board auf den Namen eines Kollegen, um nur dessen Leads zu sehen; ein weiterer Klick zeigt wieder alle.",
      ],
    },
  },
  {
    version: '0.706.0-beta',
    date: '2026-11-25',
    time: '10:10',
    commit: '3ffff7a',
    highlights: {
      en: [
        "On the board, admins now see how many call and e-mail follow-ups each rep has waiting.",
      ],
      tr: [
        "Panoda yöneticiler artık her temsilcinin bekleyen telefon ve e-posta takip sayısını görüyor.",
      ],
      de: [
        "Auf dem Board sehen Admins jetzt, wie viele Anruf- und E-Mail-Wiedervorlagen bei jedem Vertriebler anstehen.",
      ],
    },
  },
  {
    version: '0.705.0-beta',
    date: '2026-11-25',
    time: '09:24',
    commit: 'a0d117c',
    highlights: {
      en: [
        "After a call: Reached, Not reached or Didn't call. Reached saves one entry with your note and can complete the follow-up; Not reached records the attempt and lets you move the follow-up.",
      ],
      tr: [
        "Aramadan sonra: Görüştüm, Ulaşamadım ya da Aranmadı. Görüştüm notunla tek bir kayıt yazar ve takibi tamamlayabilir; Ulaşamadım denemeyi kaydeder ve takibi ertelemeni sağlar.",
      ],
      de: [
        "Nach einem Anruf: Erreicht, Nicht erreicht oder Nicht angerufen. Erreicht speichert einen Eintrag mit deiner Notiz und kann die Wiedervorlage erledigen; Nicht erreicht protokolliert den Versuch und lässt dich die Wiedervorlage verschieben.",
      ],
    },
  },
  {
    version: '0.704.0-beta',
    date: '2026-11-25',
    time: '08:33',
    commit: 'cd4c0f9',
    highlights: {
      en: [
        "The follow-up on a lead and the hand-off dialog now use the same form: what is next, when (with quick days) and a note.",
      ],
      tr: [
        "Lead'deki takip ve devir penceresi artık aynı formu kullanıyor: ne yapılacak, ne zaman (hızlı gün seçimiyle) ve not.",
      ],
      de: [
        "Wiedervorlage am Lead und Übergabedialog nutzen jetzt dasselbe Formular: was als Nächstes, wann (mit Schnellauswahl) und eine Notiz.",
      ],
    },
  },
  {
    version: '0.703.0-beta',
    date: '2026-11-25',
    time: '08:12',
    commit: '750567e',
    highlights: {
      en: [
        "Log a call nobody answered as \"Not reached\": the lead shows how often it was tried, without counting it as contact.",
      ],
      tr: [
        "Açılmayan bir aramayı \"Ulaşılamadı\" olarak kaydet: lead'e kaç kez ulaşılmaya çalışıldığı görünür, temas sayılmaz.",
      ],
      de: [
        "Einen unbeantworteten Anruf als „Nicht erreicht“ erfassen: Der Lead zeigt, wie oft er versucht wurde, ohne dass es als Kontakt zählt.",
      ],
    },
  },
  {
    version: '0.702.0-beta',
    date: '2026-11-25',
    time: '03:08',
    commit: 'cc46fff',
    highlights: {
      en: [
        "Log interactions with date and time — entries of the same day now appear in the order they happened.",
        "Follow-ups can have an optional time of day.",
      ],
      tr: [
        "Etkileşimler tarih ve saatle kaydediliyor — aynı günün kayıtları artık gerçek sırasıyla listeleniyor.",
        "Takiplere isteğe bağlı saat eklenebiliyor.",
      ],
      de: [
        "Interaktionen werden mit Datum und Uhrzeit erfasst — Einträge desselben Tages erscheinen jetzt in ihrer tatsächlichen Reihenfolge.",
        "Wiedervorlagen können eine optionale Uhrzeit haben.",
      ],
    },
  },
  {
    version: '0.700.0-beta',
    date: '2026-11-24',
    time: '15:41',
    commit: '8c50513',
    highlights: {
      en: [
        "Not ready to register? Request occasional product updates below the main landing call to action. Confirm your email first and unsubscribe in one click.",
      ],
      tr: [
        "Kayıt olmaya hazır değil misin? Ana sayfanın altından ürün haberlerini iste. Önce e-postanı onayla, istediğinde tek tıkla abonelikten çık.",
      ],
      de: [
        "Noch nicht bereit zur Registrierung? Unter dem Hauptaufruf Produktneuigkeiten anfordern, die E-Mail bestätigen und jederzeit mit einem Klick abmelden.",
      ],
    },
  },
  {
    version: '0.699.1-beta',
    date: '2026-11-23',
    time: '10:57',
    commit: '426aff4',
    highlights: {
      en: [
        "\"Assigned to you\" now updates when you go back from a record, and explains why it stays while an admin views as the rep.",
      ],
      tr: [
        "\"Sana atananlar\" kartı bir kayıttan geri dönünce güncelleniyor; yönetici temsilci gibi bakarken neden düşmediğini de söylüyor.",
      ],
      de: [
        "„Dir zugewiesen“ aktualisiert sich jetzt, wenn du von einem Datensatz zurückgehst, und erklärt, warum es in der Vertretungsansicht bleibt.",
      ],
    },
  },
  {
    version: '0.699.0-beta',
    date: '2026-11-22',
    time: '22:13',
    commit: 'f67d41c',
    highlights: {
      en: [
        "Feedback: when the team updates something you reported, you now get a notification in the app.",
      ],
      tr: [
        "Geri bildirim: ekip bildirdiğin bir şeyde değişiklik yaptığında artık uygulama içinde bildirim alıyorsun.",
      ],
      de: [
        "Feedback: Wenn das Team etwas aktualisiert, das du gemeldet hast, bekommst du jetzt eine Benachrichtigung in der App.",
      ],
    },
  },
  {
    version: '0.698.0-beta',
    date: '2026-11-22',
    time: '21:56',
    commit: '1a89d61',
    highlights: {
      en: [
        "Feedback: you can now see the bug reports and feedback you sent, their status and the team's reply, under \"My feedback\".",
      ],
      tr: [
        "Geri bildirim: gönderdiğin hata bildirimlerini ve geri bildirimleri, durumlarını ve ekibin yanıtını artık \"Gönderdiğim geri bildirimler\" altında görebiliyorsun.",
      ],
      de: [
        "Feedback: Unter „Meine Rückmeldungen“ siehst du jetzt deine gesendeten Fehlermeldungen und Rückmeldungen, ihren Stand und die Antwort des Teams.",
      ],
    },
  },
  {
    version: '0.697.0-beta',
    date: '2026-11-22',
    time: '19:33',
    commit: 'f1b3316',
    highlights: {
      en: [
        "Admins can give an API key read-only access to the organization’s bug reports and feedback; every read is recorded in the audit log.",
      ],
      tr: [
        "Yöneticiler bir API anahtarına kurumun hata bildirimlerini ve geri bildirimlerini salt-okunur okuma izni verebilir; her okuma denetim kaydına yazılır.",
      ],
      de: [
        "Admins können einem API-Schlüssel Lesezugriff auf die Fehlerberichte und das Feedback der Organisation geben; jeder Zugriff wird im Audit-Log festgehalten.",
      ],
    },
  },
  {
    version: '0.696.0-beta',
    date: '2026-11-22',
    time: '19:30',
    commit: 'f5a5206',
    highlights: {
      en: [
        "Board: the colleagues strip now shows how many open leads each person has; admins also see their overdue follow-ups.",
      ],
      tr: [
        "Pano: ekip arkadaşları şeridi artık her kişinin kaç açık lead'i olduğunu gösteriyor; yöneticiler gecikmiş takipleri de görüyor.",
      ],
      de: [
        "Board: Die Kollegenleiste zeigt jetzt, wie viele offene Leads jede Person hat; Admins sehen auch überfällige Wiedervorlagen.",
      ],
    },
  },
  {
    version: '0.695.0-beta',
    date: '2026-11-21',
    time: '21:34',
    commit: '194bfc1',
    highlights: {
      en: [
        "Sales: leads assigned or handed over to you now appear in an \"Assigned to you\" card at the top of your dashboard and above the board, until you open them.",
      ],
      tr: [
        "Satış: sana atanan ya da devredilen lead'ler, sen açana kadar panelin en üstündeki \"Sana atananlar\" kartında ve panonun üstünde görünüyor.",
      ],
      de: [
        "Vertrieb: Leads, die dir zugewiesen oder übergeben wurden, erscheinen jetzt oben im Dashboard in der Karte „Dir zugewiesen“ und über dem Board, bis du sie öffnest.",
      ],
    },
  },
  {
    version: '0.694.0-beta',
    date: '2026-11-21',
    time: '21:25',
    commit: '8dbf4e6',
    highlights: {
      en: [
        "Lead hand-off: the dialog shows who has the lead now and its follow-up, and you can hand it over with that follow-up kept.",
      ],
      tr: [
        "Lead devri: pencere lead'in şu an kimde olduğunu ve takibini gösteriyor; mevcut takibi koruyarak devredebiliyorsun.",
      ],
      de: [
        "Lead-Übergabe: Der Dialog zeigt, bei wem der Lead gerade liegt und seine Wiedervorlage, und du kannst ihn mit dieser Wiedervorlage übergeben.",
      ],
    },
  },
  {
    version: '0.693.1-beta',
    date: '2026-11-21',
    time: '21:16',
    commit: 'f296ab0',
    highlights: {
      en: [
        "Sales: when an admin takes a lead from you, the notice now says just that, instead of claiming it was assigned to you by mistake.",
      ],
      tr: [
        "Satış: yönetici bir lead'i senden aldığında bildirim artık bunu söylüyor; \"yanlışlıkla sana atanmıştı\" demiyor.",
      ],
      de: [
        "Vertrieb: Nimmt dir ein Admin einen Lead ab, sagt die Benachrichtigung genau das, statt zu behaupten, er sei dir versehentlich zugewiesen worden.",
      ],
    },
  },
  {
    version: '0.693.0-beta',
    date: '2026-11-21',
    time: '21:09',
    commit: 'bbaf18a',
    highlights: {
      en: [
        "Lead hand-off: the new owner now also gets an e-mail with the next step and a link to the lead.",
      ],
      tr: [
        "Lead devri: yeni sahip artık sıradaki adımı ve lead bağlantısını içeren bir e-posta da alıyor.",
      ],
      de: [
        "Lead-Übergabe: Der neue Besitzer bekommt jetzt auch eine E-Mail mit dem nächsten Schritt und einem Link zum Lead.",
      ],
    },
  },
  {
    version: '0.692.3-beta',
    date: '2026-11-21',
    time: '20:59',
    commit: '9700570',
    highlights: {
      en: [
        "Viewing as another user: \"Return to your account\" works every time, and when the 30-minute limit ends the view, a notice says so.",
      ],
      tr: [
        "Başka kullanıcı olarak görüntüleme: \"Kendi hesabına dön\" her seferinde çalışıyor; 30 dakikalık süre dolunca bir uyarı bunu bildiriyor.",
      ],
      de: [
        "Ansicht als anderer Nutzer: „Zu deinem Konto zurückkehren“ funktioniert jedes Mal, und nach Ablauf der 30 Minuten weist ein Hinweis darauf hin.",
      ],
    },
  },
  {
    version: '0.692.2-beta',
    date: '2026-11-21',
    time: '20:33',
    commit: '8b31d1e',
    highlights: {
      en: [
        "Lead hand-off: the history now shows the follow-up the lead had before it was handed over, and earlier owners' follow-ups appear in their periods.",
      ],
      tr: [
        "Lead devri: geçmişte artık devirden önceki takip de görünüyor; önceki sahiplerin takipleri kendi dönemlerinde listeleniyor.",
      ],
      de: [
        "Lead-Übergabe: Der Verlauf zeigt jetzt auch die Wiedervorlage vor der Übergabe, und frühere Wiedervorlagen erscheinen im Zeitraum ihres Besitzers.",
      ],
    },
  },
  {
    version: '0.692.1-beta',
    date: '2026-11-21',
    time: '20:33',
    commit: '4752744',
    highlights: {
      en: [
        "Lead page: interactions no longer disappear behind a filter chosen on another lead.",
      ],
      tr: [
        "Lead sayfası: etkileşimler artık başka bir lead'de seçilen filtrenin arkasında kaybolmuyor.",
      ],
      de: [
        "Lead-Seite: Interaktionen verschwinden nicht mehr hinter einem Filter, der bei einem anderen Lead gewählt wurde.",
      ],
    },
  },
  {
    version: '0.692.0-beta',
    date: '2026-11-19',
    time: '13:28',
    commit: '16844b5',
    highlights: {
      en: [
        "Affiliate: import last month's invoices from a CSV file. Choose which column holds what once, check the preview, then import; every paid invoice earns its commission.",
      ],
      tr: [
        "Affiliate: geçen ayın faturalarını CSV dosyasından içe aktarın. Hangi sütunda ne olduğunu bir kez seçin, önizlemeyi kontrol edin, sonra içe aktarın; ödenmiş her fatura komisyonunu kazandırır.",
      ],
      de: [
        "Affiliate: Die Rechnungen des Vormonats aus einer CSV-Datei importieren. Einmal festlegen, welche Spalte was enthält, die Vorschau prüfen, dann importieren; jede bezahlte Rechnung bringt ihre Provision.",
      ],
    },
  },
  {
    version: '0.691.1-beta',
    date: '2026-11-19',
    time: '11:53',
    commit: '6de4635',
    highlights: {
      en: [
        "Leads: a meeting planned from the lead page shows up in the history right away.",
      ],
      tr: [
        "Lead'ler: lead sayfasından planlanan toplantı, geçmişte hemen görünüyor.",
      ],
      de: [
        "Leads: Ein auf der Lead-Seite geplantes Meeting erscheint sofort im Verlauf.",
      ],
    },
  },
  {
    version: '0.691.0-beta',
    date: '2026-11-19',
    time: '11:53',
    commit: 'b4816b2',
    highlights: {
      en: [
        "Affiliate plan: commissions can be counted in calendar months — the percentage starts at the beginning of the month the switch customer arrives in, and each customer's period runs from the beginning of its first paying month. The one-off commission follows the price-list price.",
      ],
      tr: [
        "Affiliate planı: komisyon takvim ayına göre sayılabilir — yüzde, geçiş müşterisinin geldiği ayın başından başlar ve her müşterinin süresi ilk ödeme ayının başından sayılır. Tek seferlik komisyon fiyat listesi fiyatına göre belirlenir.",
      ],
      de: [
        "Affiliate-Plan: Provisionen können in Kalendermonaten gezählt werden — der Prozentsatz beginnt am Anfang des Monats, in dem der Wechselkunde hinzukommt, und die Laufzeit jedes Kunden zählt ab Beginn seines ersten Zahlungsmonats. Die Einmalprovision richtet sich nach dem Preislistenpreis.",
      ],
    },
  },
  {
    version: '0.690.0-beta',
    date: '2026-11-17',
    time: '22:57',
    commit: 'c4a45e1',
    highlights: {
      en: [
        "Affiliate payments: enter the month's number of transactions and the amount comes from the price list, shown before saving. Without a reference, the customer number and month are used.",
      ],
      tr: [
        "Affiliate ödemeleri: ayın işlem sayısını girin, tutar fiyat listesinden hesaplanıp kaydetmeden önce gösterilir. Referans boş bırakılırsa müşteri numarası ve ay kullanılır.",
      ],
      de: [
        "Affiliate-Zahlungen: Die Anzahl der Transaktionen des Monats eingeben, der Betrag kommt aus der Preisliste und wird vor dem Speichern angezeigt. Ohne Referenz werden Kundennummer und Monat verwendet.",
      ],
    },
  },
  {
    version: '0.689.0-beta',
    date: '2026-11-17',
    time: '22:15',
    commit: 'a45b728',
    highlights: {
      en: [
        "Affiliate settings: a transaction price list with free limit, base fee, steps and VAT, with a live example of what a month costs. Customers can be marked as reverse charge. The price list is part of the settings export and import.",
      ],
      tr: [
        "Affiliate ayarları: ücretsiz sınır, temel ücret, kademeler ve KDV içeren işlem fiyat listesi; bir ayın ne tuttuğu canlı örnekle görünür. Müşteriler ters vergi olarak işaretlenebilir. Fiyat listesi ayarların dışa ve içe aktarımına dahil.",
      ],
      de: [
        "Affiliate-Einstellungen: eine Transaktions-Preisliste mit Freigrenze, Grundgebühr, Stufen und MwSt., mit Live-Beispiel, was ein Monat kostet. Kunden lassen sich als Reverse Charge markieren. Die Preisliste ist Teil von Export und Import der Einstellungen.",
      ],
    },
  },
  {
    version: '0.688.0-beta',
    date: '2026-11-17',
    time: '13:11',
    commit: '8cd8107',
    highlights: {
      en: [
        "A lead's history now shows when a meeting was scheduled or cancelled.",
      ],
      tr: [
        "Lead geçmişinde artık toplantının ne zaman planlandığı ya da iptal edildiği görünüyor.",
      ],
      de: [
        "Im Verlauf eines Leads steht jetzt, wann ein Termin vereinbart oder abgesagt wurde.",
      ],
    },
  },
  {
    version: '0.687.1-beta',
    date: '2026-11-17',
    time: '13:10',
    commit: '2631ac9',
    highlights: {
      en: [
        "Boards: the Mine/Team switch is readable in dark mode, filters and the search share one row above the colleague strip, and empty stage strips look tidier.",
      ],
      tr: [
        "Panolar: Benim/Ekip seçimi koyu temada okunuyor, filtreler ve arama ekip arkadaşları şeridinin üstünde tek satırda, boş aşama şeritleri daha düzgün görünüyor.",
      ],
      de: [
        "Boards: Der Schalter Meine/Team ist im dunklen Modus lesbar, Filter und Suche stehen in einer Zeile über der Kollegenleiste, leere Phasen-Streifen wirken aufgeräumter.",
      ],
    },
  },
  {
    version: '0.687.0-beta',
    date: '2026-11-17',
    time: '10:22',
    commit: 'e88e7c4',
    highlights: {
      en: [
        "Each board column now has an info icon that explains what the stage means; admins can write their own text in the stage editor.",
      ],
      tr: [
        "Pano sütunlarında artık aşamanın ne anlama geldiğini açıklayan bir bilgi ikonu var; yöneticiler kendi açıklamalarını aşama düzenleyicisinden yazabiliyor.",
      ],
      de: [
        "Jede Board-Spalte hat jetzt ein Info-Symbol, das erklärt, was die Phase bedeutet; Admins können im Phasen-Editor eigene Texte hinterlegen.",
      ],
    },
  },
  {
    version: '0.686.0-beta',
    date: '2026-11-17',
    time: '10:07',
    commit: 'e8b0f36',
    highlights: {
      en: [
        "Board columns now use each stage's own color, so stages are easier to tell apart at a glance.",
      ],
      tr: [
        "Pano sütunları artık her aşamanın kendi rengini kullanıyor; aşamalar bir bakışta ayırt ediliyor.",
      ],
      de: [
        "Die Spalten im Board tragen jetzt die Farbe ihrer Phase, so lassen sich Phasen auf einen Blick unterscheiden.",
      ],
    },
  },
  {
    version: '0.685.0-beta',
    date: '2026-11-17',
    time: '10:07',
    commit: '682b42d',
    highlights: {
      en: [
        "Dragging a card to the edge of a board now scrolls the board, so you can drop it on a stage that was off-screen.",
      ],
      tr: [
        "Bir kartı panonun kenarına sürüklediğinizde pano kendiliğinden kayıyor; ekranda görünmeyen aşamaya tek hamlede bırakabilirsiniz.",
      ],
      de: [
        "Wenn Sie eine Karte an den Rand eines Boards ziehen, scrollt das Board mit – so erreichen Sie auch Phasen außerhalb des sichtbaren Bereichs.",
      ],
    },
  },
  {
    version: '0.684.0-beta',
    date: '2026-11-17',
    time: '08:44',
    commit: '70e85e3',
    highlights: {
      en: [
        "The lead page shows stage changes in the interaction list, and a filter switches between all entries, interactions only and system lines.",
      ],
      tr: [
        "Lead sayfası aşama değişikliklerini etkileşim listesinde gösteriyor; bir filtreyle tüm kayıtlar, yalnızca görüşmeler ve sistem satırları arasında geçilebiliyor.",
      ],
      de: [
        "Die Lead-Seite zeigt Phasenwechsel in der Interaktionsliste, und ein Filter wechselt zwischen allen Einträgen, nur Interaktionen und Systemzeilen.",
      ],
    },
  },
  {
    version: '0.683.1-beta',
    date: '2026-11-17',
    time: '00:03',
    commit: 'd2dc2dd',
    highlights: {
      en: [
        "New lead: a company name or a contact name is enough — with only a contact, the account gets that name.",
        "New lead: missing details are shown right under the field.",
        "A lead entered with only a phone number no longer shows the number as its name.",
        "Completing a handed-off follow-up preselects the right interaction type (call, e-mail or meeting).",
      ],
      tr: [
        "Yeni lead: firma adı ya da muhatap adı yeterli — yalnızca muhatap girilirse hesap onun adıyla açılır.",
        "Yeni lead: eksik bilgiler artık ilgili alanın hemen altında gösteriliyor.",
        "Yalnızca telefon numarasıyla girilen bir lead'in adı artık numara olarak görünmüyor.",
        "Devredilen bir takip tamamlanırken etkileşim türü (arama, e-posta ya da toplantı) önceden seçili geliyor.",
      ],
      de: [
        "Neuer Lead: Ein Firmenname oder ein Ansprechpartner reicht — mit nur einem Ansprechpartner bekommt der Account dessen Namen.",
        "Neuer Lead: Fehlende Angaben stehen jetzt direkt unter dem Feld.",
        "Ein Lead, der nur mit einer Telefonnummer angelegt wurde, zeigt die Nummer nicht mehr als Namen.",
        "Beim Abschließen einer übergebenen Wiedervorlage ist die richtige Art der Interaktion (Anruf, E-Mail oder Termin) vorausgewählt.",
      ],
    },
  },
  {
    version: '0.683.0-beta',
    date: '2026-11-17',
    time: '00:02',
    commit: '0fc001c',
    highlights: {
      en: [
        "The lead page now shows what happened to the follow-up — set, moved, completed, removed or handed over — as system lines in the interaction list.",
      ],
      tr: [
        "Lead sayfası artık takibin ne olduğunu — atandı, değişti, tamamlandı, silindi ya da devredildi — etkileşim listesinde sistem satırı olarak gösteriyor.",
      ],
      de: [
        "Die Lead-Seite zeigt jetzt in der Interaktionsliste als Systemzeilen, was mit der Wiedervorlage passiert ist — gesetzt, verschoben, erledigt, entfernt oder übergeben.",
      ],
    },
  },
  {
    version: '0.682.0-beta',
    date: '2026-11-16',
    time: '20:37',
    commit: '3a41b34',
    highlights: {
      en: [
        "After a hand-off, the lead page shows the earlier owner's interactions in a collapsible section, and the old record points to the current owner.",
      ],
      tr: [
        "Devirden sonra lead sayfası önceki sorumlunun etkileşimlerini katlanır bir bölümde gösteriyor; eski kayıt da güncel sorumluyu gösteriyor.",
      ],
      de: [
        "Nach einer Übergabe zeigt die Lead-Seite die Interaktionen des früheren Zuständigen in einem aufklappbaren Bereich, und der alte Datensatz verweist auf den aktuellen Zuständigen.",
      ],
    },
  },
  {
    version: '0.681.0-beta',
    date: '2026-11-16',
    time: '20:36',
    commit: 'c0ea5cc',
    highlights: {
      en: [
        "A lead marked lost while its trial is still running is now pointed out: a \"Still in trial\" chip on the board and a notice on the lead page, with \"Back to trial\" one click away.",
      ],
      tr: [
        "Kaybedildi işaretlendiği hâlde deneme süresi devam eden lead'ler artık görünüyor: panoda \"Deneme sürüyor\" rozeti, lead sayfasında bir uyarı ve tek tıkla \"Denemeye geri al\".",
      ],
      de: [
        "Ein als verloren markierter Lead, dessen Testphase noch läuft, wird jetzt angezeigt: ein Hinweis „Testphase läuft noch“ auf dem Board und auf der Lead-Seite, mit „Zurück in die Testphase“ per Klick.",
      ],
    },
  },
  {
    version: '0.680.0-beta',
    date: '2026-11-16',
    time: '05:07',
    commit: '9dbbe7c',
    highlights: {
      en: [
        "The estimated monthly value now shows as plain text once set, with Edit and Remove next to it.",
        "Fixed: cancelling the form after \"Complete follow-up\" no longer deletes the follow-up — it is closed only when you save the interaction.",
      ],
      tr: [
        "Tahmini aylık değer girildikten sonra düz metin olarak görünüyor; yanında Düzenle ve Tahmini kaldır var.",
        "Düzeltildi: \"Takibi tamamla\"dan sonra formdan vazgeçince takip artık silinmiyor; yalnızca etkileşimi kaydettiğinde kapanıyor.",
      ],
      de: [
        "Der geschätzte Monatswert wird nach der Eingabe als Text angezeigt, mit Bearbeiten und Entfernen daneben.",
        "Behoben: Wer nach „Wiedervorlage erledigen“ das Formular abbricht, verliert die Wiedervorlage nicht mehr — sie wird erst beim Speichern der Interaktion geschlossen.",
      ],
    },
  },
  {
    version: '0.679.0-beta',
    date: '2026-11-16',
    time: '02:43',
    commit: 'f663ecd',
    highlights: {
      en: [
        "The lead page now has two columns: what to do next and what happened on the left, the trial, the estimated value and the contact on the right. The contact card is more compact, with \"Edit contact\" next to its heading.",
        "Recent interactions are easier to scan: each one takes two lines, separated by a line, with \"today\", \"yesterday\" or \"3 days ago\" on the right. Click a note to read all of it.",
      ],
      tr: [
        "Lead sayfası artık iki sütunlu: solda sıradaki adım ve yapılan etkileşimler, sağda deneme süresi, tahmini değer ve iletişim. İletişim kartı daha derli toplu; \"İletişimi düzenle\" başlığın yanında.",
        "Son etkileşimler daha kolay okunuyor: her biri ince bir çizgiyle ayrılmış iki satır, sağda \"bugün\", \"dün\" ya da \"3 gün önce\". Notun tamamını görmek için üstüne tıkla.",
      ],
      de: [
        "Die Lead-Seite hat jetzt zwei Spalten: links der nächste Schritt und die bisherigen Kontakte, rechts Testphase, geschätzter Wert und Kontakt. Die Kontaktkarte ist kompakter, „Kontakt bearbeiten“ steht neben der Überschrift.",
        "Die letzten Kontakte sind übersichtlicher: jeder Eintrag zwei Zeilen, durch eine Linie getrennt, rechts „heute“, „gestern“ oder „vor 3 Tagen“. Ein Klick auf die Notiz zeigt sie vollständig.",
      ],
    },
  },
  {
    version: '0.678.0-beta',
    date: '2026-11-16',
    time: '00:04',
    commit: '932aa64',
    highlights: {
      en: [
        "Leads that came in through an affiliate link now show which partner brought them, and partners see in their portal how many leads they brought and at which stage.",
      ],
      tr: [
        "Affiliate bağlantısıyla gelen lead'lerde artık hangi partnerin getirdiği görünüyor; partnerler de portallarında kaç lead getirdiklerini ve bu lead'lerin hangi aşamada olduğunu görüyor.",
      ],
      de: [
        "Leads, die über einen Affiliate-Link kamen, zeigen jetzt, welcher Partner sie gebracht hat, und Partner sehen in ihrem Portal, wie viele Leads sie gebracht haben und in welcher Phase diese sind.",
      ],
    },
  },
  {
    version: '0.677.0-beta',
    date: '2026-11-15',
    time: '23:30',
    commit: 'ff3d749',
    highlights: {
      en: [
        "New Team page in sales: how many records the whole team follows, where they stand, what came in, was won and was lost this week and this month — and a leaderboard by deals won.",
      ],
      tr: [
        "Satışta yeni Ekip sayfası: tüm ekibin kaç kaydı takip ettiği, bu kayıtların nerede durduğu, bu hafta ve bu ay ne geldiği, ne kazanıldığı ve ne kaybedildiği — ve kazanılan anlaşmalara göre bir liderlik tablosu.",
      ],
      de: [
        "Neue Team-Seite im Vertrieb: wie viele Datensätze das ganze Team betreut, wo sie stehen, was diese Woche und diesen Monat hinzukam, gewonnen und verloren wurde — und eine Rangliste nach gewonnenen Deals.",
      ],
    },
  },
  {
    version: '0.676.3-beta',
    date: '2026-11-15',
    time: '23:12',
    commit: '23b8a4b',
    highlights: {
      en: [
        "In the calendar's Team view you now also see on which day your colleagues' follow-ups are due — never their notes.",
      ],
      tr: [
        "Takvimin Ekip görünümünde artık ekip arkadaşlarının takiplerinin hangi gün olduğu da görünüyor — notları asla.",
      ],
      de: [
        "In der Team-Ansicht des Kalenders siehst du jetzt auch, an welchem Tag die Wiedervorlagen deiner Kolleg:innen fällig sind – nie ihre Notizen.",
      ],
    },
  },
  {
    version: '0.676.2-beta',
    date: '2026-11-15',
    time: '23:00',
    commit: '6bb6699',
    highlights: {
      en: [
        "Security: administrators can now only start chats with people in their own organisation.",
      ],
      tr: [
        "Güvenlik: yöneticiler artık yalnızca kendi organizasyonlarındaki kişilerle sohbet başlatabiliyor.",
      ],
      de: [
        "Sicherheit: Administratoren können Chats jetzt nur noch mit Personen ihrer eigenen Organisation beginnen.",
      ],
    },
  },
  {
    version: '0.676.1-beta',
    date: '2026-11-15',
    time: '22:59',
    commit: '3c642da',
    highlights: {
      en: [
        "The sales calendar has a Team view: your colleagues' meetings appear read-only, with their initials.",
      ],
      tr: [
        "Satış takviminde artık Ekip görünümü var: ekip arkadaşlarının toplantıları baş harfleriyle, salt okunur görünüyor.",
      ],
      de: [
        "Der Vertriebskalender hat eine Team-Ansicht: Die Termine deiner Kolleg:innen erscheinen schreibgeschützt mit ihren Initialen.",
      ],
    },
  },
  {
    version: '0.676.0-beta',
    date: '2026-11-15',
    time: '22:54',
    commit: '088423b',
    highlights: {
      en: [
        "Sales reps can now enter a lead with only a phone number. If the lead is already a colleague's, the message says whose.",
      ],
      tr: [
        "Satış temsilcileri artık yalnızca telefon numarasıyla lead girebiliyor. Lead zaten bir meslektaşındaysa mesaj kimde olduğunu söylüyor.",
      ],
      de: [
        "Vertriebsmitarbeiter können jetzt einen Lead nur mit Telefonnummer anlegen. Gehört der Lead schon einem Kollegen, nennt die Meldung, wem.",
      ],
    },
  },
  {
    version: '0.675.0-beta',
    date: '2026-11-15',
    time: '22:42',
    commit: 'e7e1725',
    highlights: {
      en: [
        "Team view: see the whole team’s records read-only — switch between Mine and Team on the board, open a colleague’s lead and message its owner.",
      ],
      tr: [
        "Ekip görünümü: tüm ekip kayıtları salt-okunur görülebilir — panoda Benim / Ekip arasında geçin, bir meslektaşın lead’ini açın ve sahibine yazın.",
      ],
      de: [
        "Teamansicht: alle Datensätze des Teams schreibgeschützt einsehen — auf dem Board zwischen Meine und Team wechseln, den Lead einer Kollegin oder eines Kollegen öffnen und der zuständigen Person schreiben.",
      ],
    },
  },
  {
    version: '0.674.1-beta',
    date: '2026-11-15',
    time: '22:14',
    commit: 'ab7b54b',
    highlights: {
      en: [
        "The sales dashboard starts with \"Today\": follow-ups due and overdue, today's meetings and your open to-dos, each one click away.",
      ],
      tr: [
        "Satış panosu artık \"Bugün\" kartıyla açılıyor: bugünkü ve gecikmiş takipler, bugünün toplantıları ve açık yapılacakların — her biri tek tıkla.",
      ],
      de: [
        "Das Vertriebs-Dashboard beginnt mit „Heute“: fällige und überfällige Wiedervorlagen, die heutigen Termine und deine offenen Aufgaben – jeweils einen Klick entfernt.",
      ],
    },
  },
  {
    version: '0.674.0-beta',
    date: '2026-11-15',
    time: '22:05',
    commit: 'a8a4891',
    highlights: {
      en: [
        "Team view groundwork: reps can read the whole team’s sales book, and the leaderboard is on by default. Admins can switch either off in the settings.",
      ],
      tr: [
        "Ekip görünümü altyapısı: temsilciler tüm ekibin satış kayıtlarını okuyabilir, ekip sıralaması varsayılan olarak açık. Yöneticiler ikisini de ayarlardan kapatabilir.",
      ],
      de: [
        "Grundlage der Teamansicht: Vertriebspersonen können alle Vertriebsdatensätze des Teams lesen, die Rangliste ist standardmäßig an. Admins können beides in den Einstellungen ausschalten.",
      ],
    },
  },
  {
    version: '0.673.0-beta',
    date: '2026-11-15',
    time: '21:56',
    commit: '8214d33',
    highlights: {
      en: [
        "Sales reps can now message each other, and every team has a shared Team room. Messages, To-dos and Notifications are in the sales menu.",
      ],
      tr: [
        "Satış temsilcileri artık birbirine mesaj atabiliyor ve her ekibin ortak bir Ekip odası var. Mesajlar, Yapılacaklar ve Bildirimler satış menüsünde.",
      ],
      de: [
        "Vertriebsmitarbeiter können sich jetzt gegenseitig Nachrichten schreiben, und jedes Team hat einen gemeinsamen Team-Raum. Nachrichten, Aufgaben und Benachrichtigungen stehen im Vertriebsmenü.",
      ],
    },
  },
  {
    version: '0.672.2-beta',
    date: '2026-11-15',
    time: '21:41',
    commit: 'ae688eb',
    highlights: {
      en: [
        "Newly invited sales reps now land on their sales dashboard on their first sign-in instead of an error page.",
      ],
      tr: [
        "Yeni davet edilen satış temsilcileri ilk girişte artık hata sayfası yerine kendi satış panolarına iniyor.",
      ],
      de: [
        "Neu eingeladene Vertriebsmitarbeiter landen bei der ersten Anmeldung jetzt auf ihrem Vertriebs-Dashboard statt auf einer Fehlerseite.",
      ],
    },
  },
  {
    version: '0.672.0-beta',
    date: '2026-11-15',
    time: '21:41',
    commit: 'd89071a',
    highlights: {
      en: [
        "Partner portal: changing your bank details now asks you to confirm it is you, with your password or your authenticator code.",
      ],
      tr: [
        "Partner portalı: banka bilgilerini değiştirirken artık parolanla veya doğrulayıcı kodunla sen olduğunu doğruluyorsun.",
      ],
      de: [
        "Partnerportal: Wenn Sie Ihre Bankverbindung ändern, bestätigen Sie jetzt mit Ihrem Passwort oder Ihrem Authenticator-Code, dass Sie es sind.",
      ],
    },
  },
  {
    version: '0.671.5-beta',
    date: '2026-11-15',
    time: '21:41',
    commit: 'e81d209',
    highlights: {
      en: [
        "Partner application page: with a custom theme, the footer links are now readable on the theme's background.",
      ],
      tr: [
        "Partner başvuru sayfası: özel temada alt bilgi bağlantıları artık temanın arka planında okunaklı.",
      ],
      de: [
        "Partnerbewerbung: Mit eigenem Design sind die Links in der Fußzeile auf dem Hintergrund des Designs jetzt gut lesbar.",
      ],
    },
  },
  {
    version: '0.671.4-beta',
    date: '2026-11-15',
    time: '21:41',
    commit: '9d9e8f7',
    highlights: {
      en: [
        "Affiliate settings: larger settings files (up to 32 MB) can be imported, and a busy import says so clearly.",
      ],
      tr: [
        "Affiliate ayarları: daha büyük ayar dosyaları (32 MB'a kadar) içe aktarılabiliyor; devam eden bir yükleme varsa bu açıkça söyleniyor.",
      ],
      de: [
        "Affiliate-Einstellungen: Größere Einstellungsdateien (bis 32 MB) lassen sich einspielen, und ein laufender Import wird klar gemeldet.",
      ],
    },
  },
  {
    version: '0.671.3-beta',
    date: '2026-11-15',
    time: '21:41',
    commit: 'f86c67d',
    highlights: {
      en: [
        "Partner application: after sending, “Send another application” opens an empty form again.",
      ],
      tr: [
        "Partner başvurusu: gönderdikten sonra “Başka bir başvuru gönder” ile boş form yeniden açılıyor.",
      ],
      de: [
        "Partnerbewerbung: Nach dem Senden öffnet „Weitere Bewerbung senden“ wieder ein leeres Formular.",
      ],
    },
  },
  {
    version: '0.671.1-beta',
    date: '2026-11-15',
    time: '21:40',
    commit: 'd34e2a7',
    highlights: {
      en: [
        "Partner portal: a customer's commission end date is shown correctly even when an invalid payment was recorded first.",
      ],
      tr: [
        "Partner portalı: önce geçersiz bir ödeme kaydedilmiş olsa da müşterinin komisyon bitiş tarihi doğru gösteriliyor.",
      ],
      de: [
        "Partnerportal: Das Provisionsende eines Kunden wird richtig angezeigt, auch wenn zuerst eine ungültige Zahlung erfasst wurde.",
      ],
    },
  },
  {
    version: '0.671.0-beta',
    date: '2026-11-15',
    time: '21:36',
    commit: 'f3bd6c9',
    highlights: {
      en: [
        "Sales reps have a calendar: meetings, follow-ups and trial ends in one place, with \"New meeting\" to schedule a meeting with a lead.",
      ],
      tr: [
        "Satış temsilcilerinin artık bir takvimi var: toplantılar, takipler ve deneme bitişleri tek yerde; \"Yeni toplantı\" ile bir lead'le toplantı planlanabiliyor.",
      ],
      de: [
        "Vertriebler haben einen Kalender: Termine, Wiedervorlagen und Testenden an einem Ort, mit „Neuer Termin“ für einen Termin mit einem Lead.",
      ],
    },
  },
  {
    version: '0.670.1-beta',
    date: '2026-11-15',
    time: '21:25',
    commit: '60752f8',
    highlights: {
      en: [
        "Board cards no longer carry a stage picker. Drag a card to change its stage, or open it and change the stage there — on a phone, that is the way.",
      ],
      tr: [
        "Pano kartlarında artık aşama seçici yok. Aşamayı kartı sürükleyerek ya da kartı açıp oradan değiştirebilirsin — telefonda yol bu.",
      ],
      de: [
        "Board-Karten haben keine Phasenauswahl mehr. Zieh eine Karte, um die Phase zu ändern, oder öffne sie und ändere die Phase dort — auf dem Handy ist das der Weg.",
      ],
    },
  },
  {
    version: '0.670.0-beta',
    date: '2026-11-15',
    time: '21:22',
    commit: '758ab71',
    highlights: {
      en: [
        "Marketing CRM: you can now switch off e-mail to leads entirely — nothing reaches leads, customers or contacts and no drafts pile up in the outbox, while your reps and admins keep getting their mail.",
      ],
      tr: [
        "Pazarlama CRM'i: lead'lere giden e-postaları artık tamamen kapatabilirsiniz. Lead'lere, müşterilere ve kişilere hiçbir e-posta gitmez, giden kutusunda taslak da birikmez; temsilci ve adminlere giden e-postalar gitmeye devam eder.",
      ],
      de: [
        "Marketing-CRM: E-Mails an Leads lassen sich jetzt ganz abschalten — nichts erreicht Leads, Kunden oder Kontakte und im Postausgang sammeln sich keine Entwürfe, während Vertrieb und Admins ihre E-Mails weiter bekommen.",
      ],
    },
  },
  {
    version: '0.669.4-beta',
    date: '2026-11-15',
    time: '21:12',
    commit: 'db358b6',
    highlights: {
      en: [
        "Admin menu pages: on a phone, the feedback button no longer covers the last entry.",
      ],
      tr: [
        "Admin menü sayfaları: telefonda geri bildirim düğmesi artık son satırın üstünü kapatmıyor.",
      ],
      de: [
        "Admin-Menüseiten: Auf dem Handy verdeckt die Feedback-Schaltfläche den letzten Eintrag nicht mehr.",
      ],
    },
  },
  {
    version: '0.669.3-beta',
    date: '2026-11-15',
    time: '14:54',
    commit: 'bb4793d',
    highlights: {
      en: [
        "When a lead's trial end can't be changed, the page now says why — closed record, or not in a trial stage (with the current stage) — instead of just hiding the Edit button.",
      ],
      tr: [
        "Lead'in deneme bitişi değiştirilemediğinde sayfa artık nedenini söylüyor: kayıt kapalı ya da kayıt deneme aşamasında değil (şu anki aşamasıyla birlikte). Düzenle butonu artık sessizce kaybolmuyor.",
      ],
      de: [
        "Lässt sich das Testende eines Leads nicht ändern, sagt die Seite jetzt warum – Datensatz geschlossen oder nicht in einer Testphase (mit der aktuellen Phase) – statt die Schaltfläche „Bearbeiten“ nur auszublenden.",
      ],
    },
  },
  {
    version: '0.669.2-beta',
    date: '2026-11-15',
    time: '14:22',
    commit: 'c99fef2',
    highlights: {
      en: [
        "On a lead's page the trial end now reads as a date with an Edit button; editing opens only when you press it, and the remaining-days badge updates as soon as you save.",
      ],
      tr: [
        "Lead sayfasında deneme bitişi artık bir tarih ve Düzenle butonu olarak görünüyor; düzenleme alanı yalnızca butona basınca açılıyor, kalan gün rozeti kaydeder kaydetmez güncelleniyor.",
      ],
      de: [
        "Auf der Lead-Seite erscheint das Testende jetzt als Datum mit einer Schaltfläche „Bearbeiten“; das Feld öffnet sich erst auf Klick, und die Anzeige der verbleibenden Tage aktualisiert sich sofort nach dem Speichern.",
      ],
    },
  },
  {
    version: '0.669.1-beta',
    date: '2026-11-15',
    time: '14:04',
    commit: '33ec967',
    highlights: {
      en: [
        "When a call from a lead's page moves the lead to the next stage, you now see it and can undo it.",
      ],
      tr: [
        "Lead sayfasından yapılan bir arama lead'i bir sonraki aşamaya taşıdığında artık bunu görüyor ve geri alabiliyorsunuz.",
      ],
      de: [
        "Wenn ein Anruf von der Lead-Seite den Lead in die nächste Phase verschiebt, sehen Sie das jetzt und können es rückgängig machen.",
      ],
    },
  },
  {
    version: '0.669.0-beta',
    date: '2026-11-15',
    time: '13:56',
    commit: '08a1798',
    highlights: {
      en: [
        "The admin menu is now grouped like your phone's settings: daily pages on top, everything else in sections you can fold away, and rarely used pages one tap away under \"More\".",
      ],
      tr: [
        "Admin menüsü artık telefonunun ayarları gibi gruplu: günlük sayfalar en üstte, gerisi katlanabilen bölümlerde, seyrek kullanılan sayfalar \"Daha fazla\" altında tek dokunuş uzakta.",
      ],
      de: [
        "Das Admin-Menü ist jetzt gruppiert wie die Einstellungen deines Telefons: tägliche Seiten oben, alles andere in einklappbaren Bereichen und selten genutzte Seiten einen Tipp entfernt unter „Mehr“.",
      ],
    },
  },
  {
    version: '0.668.2-beta',
    date: '2026-11-15',
    time: '13:36',
    commit: 'd4bd394',
    highlights: {
      en: [
        "The sales board now shows only your own leads (a dispatcher still sees the whole team's), so every card you see opens. Admins see everyone's leads on the admin board.",
      ],
      tr: [
        "Satış panosu artık yalnızca sizin müşteri adaylarınızı gösteriyor (dağıtıcı hâlâ tüm ekibinkini görür); gördüğünüz her kart açılıyor. Yöneticiler herkesin adaylarını yönetici panosunda görür.",
      ],
      de: [
        "Das Vertriebsboard zeigt jetzt nur noch Ihre eigenen Leads (die Dispositionsrolle sieht weiterhin die des ganzen Teams), sodass sich jede Karte öffnen lässt. Admins sehen alle Leads auf dem Admin-Board.",
      ],
    },
  },
  {
    version: '0.668.1-beta',
    date: '2026-11-15',
    time: '13:19',
    commit: '13fdeb8',
    highlights: {
      en: [
        "A saved follow-up now reads as a note — the day (with its weekday) and the next step — and opens for editing only when you press Edit.",
      ],
      tr: [
        "Kayıtlı bir takip artık bir not gibi okunuyor: gün (haftanın günüyle) ve sonraki adım. Düzenleme formu yalnızca Düzenle'ye basınca açılıyor.",
      ],
      de: [
        "Eine gespeicherte Wiedervorlage liest sich jetzt wie eine Notiz – der Tag (mit Wochentag) und der nächste Schritt – und öffnet sich erst mit „Bearbeiten“ zum Ändern.",
      ],
    },
  },
  {
    version: '0.668.0-beta',
    date: '2026-11-15',
    time: '13:10',
    commit: '3eca3a1',
    highlights: {
      en: [
        "Marketing CRM: when you log a call, meeting, e-mail or WhatsApp message on a new lead, it can now move to “Contacted” on its own — switch it on in the settings, and undo it from the notice if it was too early.",
      ],
      tr: [
        "Pazarlama CRM'i: yeni bir lead'e telefon, toplantı, e-posta ya da WhatsApp kaydı girdiğinizde lead artık kendiliğinden “İletişime geçildi” aşamasına geçebiliyor. Ayarlardan açın; erken olduysa bildirimdeki “Geri al” ile geri alın.",
      ],
      de: [
        "Marketing-CRM: Erfassen Sie bei einem neuen Lead einen Anruf, Termin, eine E-Mail oder eine WhatsApp-Nachricht, kann er jetzt von selbst nach „Kontaktiert“ wechseln — in den Einstellungen einschalten und, falls zu früh, über die Meldung rückgängig machen.",
      ],
    },
  },
  {
    version: '0.667.0-beta',
    date: '2026-11-15',
    time: '12:53',
    commit: '08e9cd5',
    highlights: {
      en: [
        "Call a lead from its page and say whether you reached them: the call is logged for you, or add a note instead.",
      ],
      tr: [
        "Lead'i sayfasından arayın ve ulaşıp ulaşmadığınızı seçin: görüşme sizin için kaydedilir, isterseniz not ekleyerek kaydedin.",
      ],
      de: [
        "Rufen Sie einen Lead direkt von seiner Seite an und geben Sie an, ob Sie ihn erreicht haben: Der Anruf wird für Sie protokolliert, oder Sie fügen eine Notiz hinzu.",
      ],
    },
  },
  {
    version: '0.666.5-beta',
    date: '2026-11-15',
    time: '12:44',
    commit: '6cf3bf2',
    highlights: {
      en: [
        "Board cards are more compact: the stage picker is now a small icon on the card instead of a full-width field.",
      ],
      tr: [
        "Pano kartları daha derli toplu: aşama seçici artık kartın altındaki geniş alan yerine kart üzerinde küçük bir ikon.",
      ],
      de: [
        "Board-Karten sind kompakter: Die Phasenauswahl ist jetzt ein kleines Symbol auf der Karte statt eines Feldes über die volle Breite.",
      ],
    },
  },
  {
    version: '0.666.4-beta',
    date: '2026-11-15',
    time: '12:41',
    commit: '1f2ab1a',
    highlights: {
      en: [
        "The lead page shows \"Hand over\" only to people who are allowed to hand the lead over.",
      ],
      tr: [
        "Müşteri adayı sayfasındaki \"Devret\" düğmesi artık yalnızca adayı devretmeye yetkisi olanlara görünüyor.",
      ],
      de: [
        "Die Lead-Seite zeigt „Übergeben“ nur noch denen, die den Lead auch übergeben dürfen.",
      ],
    },
  },
  {
    version: '0.666.2-beta',
    date: '2026-11-15',
    time: '12:32',
    commit: '7371104',
    highlights: {
      en: [
        "In dark mode, active filter buttons and blue links are readable again: their text no longer disappears into a light background.",
      ],
      tr: [
        "Dark mode'da aktif filtre butonları ve mavi bağlantılar yeniden okunuyor: yazıları artık açık renkli zeminde kaybolmuyor.",
      ],
      de: [
        "Im dunklen Modus sind aktive Filterschaltflächen und blaue Links wieder lesbar: ihr Text verschwindet nicht mehr auf hellem Hintergrund.",
      ],
    },
  },
  {
    version: '0.666.1-beta',
    date: '2026-11-15',
    time: '12:16',
    commit: '1b59e97',
    highlights: {
      en: [
        "Marketing leads no longer show internship panels such as offers, evaluations, goals, the CV or the certificate generator.",
      ],
      tr: [
        "Pazarlama lead'lerinde artık teklif, değerlendirme, hedef, CV veya sertifika oluşturucu gibi staj panelleri görünmüyor.",
      ],
      de: [
        "Marketing-Leads zeigen keine Praktikums-Bereiche wie Angebote, Bewertungen, Ziele, den Lebenslauf oder den Zertifikatsgenerator mehr.",
      ],
    },
  },
  {
    version: '0.666.0-beta',
    date: '2026-11-15',
    time: '12:05',
    commit: '8a72c15',
    highlights: {
      en: [
        "Lead page: follow-up and interactions now sit side by side at the top. Pick a follow-up date in one click, complete a follow-up straight into the interaction log, call or e-mail the contact with one click, and press N to log an interaction.",
      ],
      tr: [
        "Lead sayfası: takip ve etkileşimler artık en üstte yan yana. Takip tarihini tek tıkla seç, takibi tamamlayıp doğrudan etkileşim olarak kaydet, kişiyi tek tıkla ara ya da e-posta yaz, etkileşim eklemek için N'ye bas.",
      ],
      de: [
        "Lead-Seite: Wiedervorlage und Interaktionen stehen jetzt oben nebeneinander. Termin mit einem Klick wählen, eine Wiedervorlage direkt als Interaktion erfassen, den Kontakt mit einem Klick anrufen oder anschreiben, und mit N eine Interaktion erfassen.",
      ],
    },
  },
  {
    version: '0.665.0-beta',
    date: '2026-11-15',
    time: '04:45',
    commit: '14bbcfb',
    highlights: {
      en: [
        "A payment entered as transactions × price now shows that breakdown under the amount, for admins and for the partner.",
      ],
      tr: [
        "İşlem sayısı × fiyat olarak girilen bir ödemenin dökümü artık tutarın altında görünüyor; hem admin hem partner için.",
      ],
      de: [
        "Eine als Transaktionen × Preis erfasste Zahlung zeigt diese Aufschlüsselung jetzt unter dem Betrag – für Admins und für den Partner.",
      ],
    },
  },
  {
    version: '0.664.0-beta',
    date: '2026-11-14',
    time: '18:38',
    commit: '39290b8',
    highlights: {
      en: [
        "Partner payments can now be entered as number of transactions × price per transaction, with the result shown before saving. The amount is the commission base: undiscounted, gross, VAT included.",
      ],
      tr: [
        "Partner ödemeleri artık işlem sayısı × işlem başına fiyat olarak girilebiliyor; sonuç kaydetmeden önce gösteriliyor. Tutar, komisyon tabanıdır: indirimsiz, brüt, KDV dahil.",
      ],
      de: [
        "Partnerzahlungen lassen sich jetzt als Anzahl der Transaktionen × Preis pro Transaktion erfassen; das Ergebnis wird vor dem Speichern angezeigt. Der Betrag ist die Provisionsbasis: unrabattiert, brutto, inkl. MwSt.",
      ],
    },
  },
  {
    version: '0.663.0-beta',
    date: '2026-11-14',
    time: '17:39',
    commit: '0963b65',
    highlights: {
      en: [
        "Partners can tag their link with ?c= to compare channels, and the partner portal now shows earnings per click and a 12-month trend of clicks, registrations and paying customers.",
      ],
      tr: [
        "Partnerler kanallarını karşılaştırmak için linklerine ?c= ile kampanya etiketi ekleyebiliyor; partner portalı artık tıklama başına kazancı ve tıklama, kayıt ve ödeme yapan müşterilerin 12 aylık trendini gösteriyor.",
      ],
      de: [
        "Partner können ihren Link mit ?c= markieren, um Kanäle zu vergleichen, und das Partnerportal zeigt jetzt den Verdienst pro Klick und einen 12-Monats-Verlauf von Klicks, Registrierungen und zahlenden Kunden.",
      ],
    },
  },
  {
    version: '0.662.0-beta',
    date: '2026-11-14',
    time: '17:19',
    commit: 'b1389e3',
    highlights: {
      en: [
        "Affiliate admin: commissions, payments, payouts and partners can now be filtered by partner, status, date and search, and sorted by column. The view stays in the link, so it can be shared.",
      ],
      tr: [
        "Affiliate yönetimi: komisyonlar, ödemeler, partner ödemeleri ve partnerler artık partnere, duruma, tarihe ve aramaya göre filtrelenip sütunlara göre sıralanabiliyor. Görünüm linkte kalıyor, paylaşılabiliyor.",
      ],
      de: [
        "Affiliate-Verwaltung: Provisionen, Zahlungen, Auszahlungen und Partner lassen sich jetzt nach Partner, Status, Datum und Suche filtern und nach Spalten sortieren. Die Ansicht bleibt im Link und lässt sich teilen.",
      ],
    },
  },
  {
    version: '0.661.0-beta',
    date: '2026-11-14',
    time: '09:32',
    commit: 'a45ee04',
    highlights: {
      en: [
        "Affiliate admin: customer and partner screens are now in two separate groups, and a new customer list shows each referred customer with its partner, payments and commission.",
      ],
      tr: [
        "Affiliate yönetimi: müşteri ve partner ekranları artık iki ayrı grupta; yeni müşteri listesi yönlendirilen her müşteriyi partneri, ödemeleri ve komisyonuyla gösteriyor.",
      ],
      de: [
        "Affiliate-Verwaltung: Kunden- und Partnerseiten sind jetzt in zwei getrennten Gruppen, und eine neue Kundenliste zeigt jeden vermittelten Kunden mit Partner, Zahlungen und Provision.",
      ],
    },
  },
  {
    version: '0.660.1-beta',
    date: '2026-11-13',
    time: '15:53',
    commit: 'd11388a',
    highlights: {
      en: [
        "Partner codes can now contain dots and @, so partners' existing links from the previous system keep working.",
      ],
      tr: [
        "Partner kodları artık nokta ve @ içerebiliyor; partnerlerin önceki sistemden kalan linkleri çalışmaya devam ediyor.",
      ],
      de: [
        "Partnercodes dürfen jetzt Punkte und @ enthalten, damit die bestehenden Links der Partner aus dem bisherigen System weiter funktionieren.",
      ],
    },
  },
  {
    version: '0.660.0-beta',
    date: '2026-11-13',
    time: '15:53',
    commit: '41137ba',
    highlights: {
      en: [
        "Sales: an admin can make a rep the lead dispatcher, who then sees the whole team's leads and can assign and work them without being an admin.",
      ],
      tr: [
        "Satış: admin bir temsilciyi lead dağıtıcısı yapabilir; bu kişi admin olmadan ekibin bütün lead'lerini görür, dağıtır ve üzerinde çalışabilir.",
      ],
      de: [
        "Vertrieb: Eine Administratorin kann einen Vertriebler zum Lead-Verteiler machen, der dann ohne Adminrechte alle Leads des Teams sieht, verteilt und bearbeitet.",
      ],
    },
  },
  {
    version: '0.659.0-beta',
    date: '2026-11-13',
    time: '15:53',
    commit: 'aea31e0',
    highlights: {
      en: [
        "Lead page: hand a lead to a colleague right from its page, with the next step for them.",
      ],
      tr: [
        "Müşteri adayı sayfası: adayı, yapılacak sonraki adımla birlikte doğrudan sayfasından bir iş arkadaşına devredin.",
      ],
      de: [
        "Lead-Seite: Einen Lead direkt von seiner Seite an eine Kollegin oder einen Kollegen übergeben, mit dem nächsten Schritt.",
      ],
    },
  },
  {
    version: '0.658.0-beta',
    date: '2026-11-13',
    time: '15:25',
    commit: '21c5310',
    highlights: {
      en: [
        "Board: filter by owner to see one colleague's records, and see at a glance whose each card is.",
      ],
      tr: [
        "Pano: sorumluya göre filtreleyerek bir iş arkadaşının kayıtlarını görün; her kartın kime ait olduğu bir bakışta belli.",
      ],
      de: [
        "Board: Nach Zuständigen filtern, um die Datensätze einer Kollegin oder eines Kollegen zu sehen; jede Karte zeigt auf einen Blick, wem sie gehört.",
      ],
    },
  },
  {
    version: '0.657.0-beta',
    date: '2026-11-13',
    time: '15:23',
    commit: '2b94185',
    highlights: {
      en: [
        "Lead page: the contact now shows the real person on the account, and you can correct the name, position, e-mail and phone right there.",
      ],
      tr: [
        "Müşteri adayı sayfası: iletişim kartı artık hesaptaki gerçek kişiyi gösteriyor; ad, pozisyon, e-posta ve telefonu doğrudan buradan düzeltebilirsiniz.",
      ],
      de: [
        "Lead-Seite: Der Kontakt zeigt jetzt die echte Person beim Account, und Name, Position, E-Mail und Telefon lassen sich direkt dort korrigieren.",
      ],
    },
  },
  {
    version: '0.656.10-beta',
    date: '2026-11-13',
    time: '14:10',
    commit: '7e3aec8',
    highlights: {
      en: [
        "The executive dashboard in a marketing workspace speaks sales: \"Won deals\" and \"Wins by the horizon\", without the internship-only skills block and cohort filter.",
      ],
      tr: [
        "Marketing çalışma alanındaki yönetici panosu artık satış dilinde: \"Kazanılan anlaşmalar\" ve \"Ufka kadar kazanımlar\"; staja özgü beceri bloğu ve kohort filtresi yok.",
      ],
      de: [
        "Das Executive-Dashboard in einem Marketing-Arbeitsbereich spricht jetzt Vertrieb: „Gewonnene Deals“ und „Abschlüsse bis zum Horizont“, ohne den praktikumsspezifischen Kompetenzblock und den Kohortenfilter.",
      ],
    },
  },
  {
    version: '0.656.8-beta',
    date: '2026-11-13',
    time: '13:29',
    commit: '568028c',
    highlights: {
      en: [
        "On an account page, a channel the contact withdrew themselves is now marked as locked in the contact-permission editor, before you try to change it.",
      ],
      tr: [
        "Hesap sayfasında, kişinin kendisinin geri çektiği bir kanal artık iletişim izni düzenleyicisinde, değiştirmeye çalışmadan önce kilitli olarak gösteriliyor.",
      ],
      de: [
        "Auf der Account-Seite wird ein Kanal, den der Kontakt selbst widerrufen hat, im Editor für die Kontakterlaubnis jetzt als gesperrt angezeigt – bevor Sie ihn ändern wollen.",
      ],
    },
  },
  {
    version: '0.656.3-beta',
    date: '2026-11-13',
    time: '12:34',
    commit: 'dd64aa5',
    highlights: {
      en: [
        "Marketing admin dashboard: every card and checklist step now opens a working page — reps, deals and accounts.",
      ],
      tr: [
        "Pazarlama yönetici panosu: tüm kartlar ve kontrol listesi adımları artık çalışan bir sayfayı açıyor — temsilciler, fırsatlar ve hesaplar.",
      ],
      de: [
        "Marketing-Admin-Dashboard: Jede Karte und jeder Checklisten-Schritt öffnet jetzt eine funktionierende Seite — Vertriebsmitarbeiter, Deals und Accounts.",
      ],
    },
  },
  {
    version: '0.656.1-beta',
    date: '2026-11-13',
    time: '12:27',
    commit: 'bc34c2a',
    highlights: {
      en: [
        "Board: the drop highlight uses your organisation's accent colour, and collapsed empty stages keep their stage colour.",
      ],
      tr: [
        "Pano: bırakma vurgusu kurumunuzun vurgu rengini kullanıyor, daraltılmış boş aşamalar da kendi aşama rengini koruyor.",
      ],
      de: [
        "Board: Die Ablage-Hervorhebung nutzt die Akzentfarbe Ihrer Organisation, eingeklappte leere Phasen behalten ihre Phasenfarbe.",
      ],
    },
  },
  {
    version: '0.656.0-beta',
    date: '2026-11-13',
    time: '12:26',
    commit: '7e37efa',
    highlights: {
      en: [
        "Admins of the sales product now see which prospects are past the 24-month retention period promised in every letter, and can erase their contact data with one click per account.",
      ],
      tr: [
        "Satış ürününün yöneticileri artık her mektupta söz verilen 24 aylık saklama süresini aşan potansiyel müşterileri görüyor ve iletişim verilerini hesap başına tek tıkla silebiliyor.",
      ],
      de: [
        "Admins des Vertriebsprodukts sehen jetzt, welche Interessenten die in jedem Brief zugesagte Speicherfrist von 24 Monaten überschritten haben, und können deren Kontaktdaten pro Account mit einem Klick löschen.",
      ],
    },
  },
  {
    version: '0.655.0-beta',
    date: '2026-11-13',
    time: '12:23',
    commit: '8c52a7b',
    highlights: {
      en: [
        "API keys in a marketing workspace now only offer the scopes your product has — internship hiring scopes are no longer listed or accepted.",
      ],
      tr: [
        "Marketing çalışma alanındaki API anahtarları artık yalnızca ürününüzde bulunan kapsamları sunuyor; staja özgü işe alım kapsamları listelenmiyor ve kabul edilmiyor.",
      ],
      de: [
        "API-Schlüssel in einem Marketing-Arbeitsbereich bieten jetzt nur noch die Berechtigungen Ihres Produkts an – praktikumsspezifische Recruiting-Berechtigungen werden weder angezeigt noch akzeptiert.",
      ],
    },
  },
  {
    version: '0.654.0-beta',
    date: '2026-11-13',
    time: '12:05',
    commit: '4338a00',
    highlights: {
      en: [
        "Hand a lead to a colleague right from the board: drag the card onto their name and say what's next — call, e-mail, appointment or demo.",
      ],
      tr: [
        "Bir müşteri adayını panodan doğrudan bir ekip arkadaşına devredin: kartı adının üzerine sürükleyin ve sıradaki adımı seçin — arama, e-posta, randevu veya demo.",
      ],
      de: [
        "Übergib einen Lead direkt vom Board an eine Kolleg:in: Karte auf den Namen ziehen und den nächsten Schritt wählen — Anruf, E-Mail, Termin oder Demo.",
      ],
    },
  },
  {
    version: '0.653.2-beta',
    date: '2026-11-13',
    time: '12:02',
    commit: '907da9a',
    highlights: {
      en: [
        "Marketing workspaces no longer create company portal logins — customers never see your sales funnel.",
      ],
      tr: [
        "Pazarlama çalışma alanlarında artık şirket portalı girişi oluşturulmuyor — müşteriler satış hunini hiçbir zaman görmez.",
      ],
      de: [
        "Marketing-Arbeitsbereiche legen keine Firmenportal-Zugänge mehr an — Kunden sehen Ihren Vertriebstrichter nie.",
      ],
    },
  },
  {
    version: '0.653.0-beta',
    date: '2026-11-13',
    time: '11:51',
    commit: '3c94969',
    highlights: {
      en: [
        "Marketing analytics: the median time to first contact and the share of live trials with an end date, and demo requests without a campaign tag are attributed to the site that referred them.",
      ],
      tr: [
        "Marketing analitiği: ilk temasa medyan süre ve bitiş tarihi dolu aktif denemelerin oranı eklendi; kampanya etiketi olmayan demo talepleri artık yönlendiren siteye atfediliyor.",
      ],
      de: [
        "Marketing-Analytics: Median bis zum ersten Kontakt und Anteil laufender Tests mit Enddatum; Demo-Anfragen ohne Kampagnen-Tag werden der verweisenden Website zugeordnet.",
      ],
    },
  },
  {
    version: '0.652.2-beta',
    date: '2026-11-13',
    time: '11:45',
    commit: '081cd52',
    highlights: {
      en: [
        "Marketing CRM: interview panels and the mentor/mentee onboarding step are no longer reachable from a marketing workspace.",
      ],
      tr: [
        "Pazarlama CRM'i: mülakat panelleri ve mentor/mentee karşılama adımı artık bir pazarlama çalışma alanından açılamıyor.",
      ],
      de: [
        "Marketing-CRM: Interview-Panels und der Onboarding-Schritt für Mentoren und Mentees sind aus einem Marketing-Arbeitsbereich nicht mehr erreichbar.",
      ],
    },
  },
  {
    version: '0.652.1-beta',
    date: '2026-11-13',
    time: '11:28',
    commit: '403e23a',
    highlights: {
      en: [
        "Postal campaigns can only be printed and posted once your deployment has named its own marketing sender — a letter never goes out under the wrong company's name.",
      ],
      tr: [
        "Posta kampanyaları artık ancak kurulum kendi pazarlama göndericisini tanımladığında basılıp postalanabiliyor; bir mektup asla yanlış şirketin adıyla çıkmıyor.",
      ],
      de: [
        "Briefkampagnen lassen sich erst drucken und versenden, wenn die Installation ihren eigenen Marketing-Absender hinterlegt hat — kein Brief geht unter dem Namen des falschen Unternehmens hinaus.",
      ],
    },
  },
  {
    version: '0.652.0-beta',
    date: '2026-11-13',
    time: '11:19',
    commit: '9269906',
    highlights: {
      en: [
        "Every board column now has its own background color — blue, orange, purple, yellow, red, green, and gray for the last stage — so neighbouring stages are easy to tell apart. Cards stay white.",
      ],
      tr: [
        "Panodaki her sütunun artık kendi zemin rengi var — mavi, turuncu, mor, sarı, kırmızı, yeşil, son aşama gri — böylece yan yana aşamalar karışmıyor. Kartlar beyaz kalıyor.",
      ],
      de: [
        "Jede Spalte des Boards hat jetzt ihre eigene Hintergrundfarbe – Blau, Orange, Lila, Gelb, Rot, Grün und Grau für die letzte Phase –, damit benachbarte Phasen nicht verwechselt werden. Die Karten bleiben weiß.",
      ],
    },
  },
  {
    version: '0.651.0-beta',
    date: '2026-11-13',
    time: '11:19',
    commit: '223093d',
    highlights: {
      en: [
        "Partner programme: download the programme's settings as one file and load them into another environment — page, theme and pictures, contract and more. The commission plan is only loaded if you confirm it.",
      ],
      tr: [
        "Partner programı: programın ayarlarını tek bir dosya olarak indirip başka bir ortama yükleyin — sayfa, tema ve görseller, sözleşme ve diğerleri. Komisyon planı yalnızca onaylarsanız yüklenir.",
      ],
      de: [
        "Partnerprogramm: Laden Sie die Einstellungen des Programms als eine Datei herunter und spielen Sie sie in einer anderen Umgebung ein — Seite, Design und Bilder, Vertrag und mehr. Der Provisionsplan wird nur nach Ihrer Bestätigung übernommen.",
      ],
    },
  },
  {
    version: '0.650.0-beta',
    date: '2026-11-13',
    time: '11:18',
    commit: '0f05fc5',
    highlights: {
      en: [
        "Partner portal: see until when your commission runs for each customer, and get a heads-up on the home page when some are about to end.",
      ],
      tr: [
        "Partner portalı: her müşteri için komisyonunuzun ne zamana kadar sürdüğünü görün; bitmek üzere olanlar için ana sayfada uyarı alın.",
      ],
      de: [
        "Partnerportal: Sehen Sie, bis wann Ihre Provision für jeden Kunden läuft, und erhalten Sie auf der Startseite einen Hinweis, wenn welche bald enden.",
      ],
    },
  },
  {
    version: '0.649.0-beta',
    date: '2026-11-13',
    time: '11:18',
    commit: 'cc853cd',
    highlights: {
      en: [
        "Lead page: the last interaction is shown right under the follow-up, the date and value panels sit side by side, and every section says what it is for.",
      ],
      tr: [
        "Müşteri adayı sayfası: son etkileşim takibin hemen altında, tarih ve değer kutuları yan yana; her bölüm ne için olduğunu söylüyor.",
      ],
      de: [
        "Lead-Seite: Die letzte Interaktion steht direkt unter dem Follow-up, Datums- und Wertfelder stehen nebeneinander, und jeder Bereich sagt, wofür er da ist.",
      ],
    },
  },
  {
    version: '0.648.6-beta',
    date: '2026-11-13',
    time: '11:18',
    commit: '0e5efbe',
    highlights: {
      en: [
        "Downloads whose file name contains an emoji, a fullwidth quote or the letter ı no longer fail.",
      ],
      tr: [
        "Dosya adında emoji, tam genişlikli tırnak ya da ı harfi bulunan indirmeler artık hata vermiyor.",
      ],
      de: [
        "Downloads, deren Dateiname ein Emoji, ein breites Anführungszeichen oder den Buchstaben ı enthält, schlagen nicht mehr fehl.",
      ],
    },
  },
  {
    version: '0.648.5-beta',
    date: '2026-11-13',
    time: '11:18',
    commit: 'b789bdc',
    highlights: {
      en: [
        "A programme's own terms (e.g. \"guide\" instead of \"mentor\") show on that programme's admin pages again.",
      ],
      tr: [
        "Bir programın kendi terimleri (ör. \"mentor\" yerine \"rehber\") o programın yönetim sayfalarında yeniden görünüyor.",
      ],
      de: [
        "Die eigenen Begriffe eines Programms (z. B. „Guide“ statt „Mentor“) erscheinen wieder auf seinen Verwaltungsseiten.",
      ],
    },
  },
  {
    version: '0.648.1-beta',
    date: '2026-11-11',
    time: '11:08',
    commit: 'd5c0ded',
    highlights: {
      en: [
        "Programme comparison: average time to hire now starts when a person entered the placement funnel, matching the other reports.",
      ],
      tr: [
        "Program karşılaştırması: ortalama işe alım süresi artık kişinin yerleştirme hattına girdiği andan ölçülüyor, diğer raporlarla aynı.",
      ],
      de: [
        "Programmvergleich: Die durchschnittliche Zeit bis zur Einstellung zählt jetzt ab dem Eintritt in den Vermittlungstrichter, wie in den anderen Berichten.",
      ],
    },
  },
  {
    version: '0.648.0-beta',
    date: '2026-11-11',
    time: '10:54',
    commit: 'b08bab1',
    highlights: {
      en: [
        "Screen readers now read Turkish, German and English messages, notes and bios in the right voice when the language is clear from the text.",
      ],
      tr: [
        "Ekran okuyucular artık Türkçe, Almanca ve İngilizce mesajları, notları ve biyografileri, dil metinden açıkça anlaşılıyorsa doğru sesle okuyor.",
      ],
      de: [
        "Screenreader lesen türkische, deutsche und englische Nachrichten, Notizen und Profiltexte jetzt mit der richtigen Stimme vor, wenn die Sprache aus dem Text klar hervorgeht.",
      ],
    },
  },
  {
    version: '0.647.0-beta',
    date: '2026-11-11',
    time: '10:49',
    commit: '28c83cf',
    highlights: {
      en: [
        "The pairing timeline now also shows questions to the mentor and submitted evaluations — a mentee sees only that an evaluation was made, never its scores.",
      ],
      tr: [
        "Eşleşme zaman çizelgesi artık mentöre sorulan soruları ve gönderilen değerlendirmeleri de gösteriyor — mentee yalnızca bir değerlendirme yapıldığını görür, puanlarını asla görmez.",
      ],
      de: [
        "Die Zeitleiste einer Zuordnung zeigt jetzt auch Fragen an den Mentor und abgegebene Bewertungen – Mentees sehen nur, dass eine Bewertung erfolgt ist, nie die Punkte.",
      ],
    },
  },
  {
    version: '0.646.4-beta',
    date: '2026-11-11',
    time: '10:37',
    commit: '12a042e',
    highlights: {
      en: [
        "After sending a partner application, switching the language keeps the confirmation instead of showing an empty form.",
      ],
      tr: [
        "Partner başvurusu gönderildikten sonra dil değiştirildiğinde boş form yerine onay mesajı görünmeye devam ediyor.",
      ],
      de: [
        "Nach dem Absenden einer Partnerbewerbung bleibt beim Sprachwechsel die Bestätigung sichtbar statt eines leeren Formulars.",
      ],
    },
  },
  {
    version: '0.646.3-beta',
    date: '2026-11-11',
    time: '10:37',
    commit: 'd6916e0',
    highlights: {
      en: [
        "Files with Turkish or other special characters in their name download again.",
      ],
      tr: [
        "Adında Türkçe ya da başka özel karakter bulunan dosyalar yeniden indirilebiliyor.",
      ],
      de: [
        "Dateien mit türkischen oder anderen Sonderzeichen im Namen lassen sich wieder herunterladen.",
      ],
    },
  },
  {
    version: '0.646.0-beta',
    date: '2026-11-11',
    time: '01:37',
    commit: 'e6f3510',
    highlights: {
      en: [
        "The public partner page can now look like your own website: colours, fonts, logo, a picture or video at the top and gentle scroll effects, with a live preview in the programme settings.",
      ],
      tr: [
        "Herkese açık partner sayfası artık kendi web sitenize benzeyebilir: renkler, yazı tipleri, logo, üstte görsel ya da video ve hafif kaydırma efektleri; program ayarlarında canlı önizlemeyle.",
      ],
      de: [
        "Die öffentliche Partnerseite kann jetzt wie Ihre eigene Website aussehen: Farben, Schriften, Logo, ein Bild oder Video oben und dezente Scroll-Effekte, mit Live-Vorschau in den Programmeinstellungen.",
      ],
    },
  },
  {
    version: '0.645.0-beta',
    date: '2026-11-11',
    time: '01:32',
    commit: '3e7204f',
    highlights: {
      en: [
        "Partners now see their funnel — clicks, registrations, paying and active customers — and how many paying customers are left until the percent commission starts.",
      ],
      tr: [
        "Partnerler artık hunilerini (tıklama, kayıt, ödeme yapan ve aktif müşteri) ve yüzde komisyonun başlamasına kaç ödeme yapan müşteri kaldığını görüyor.",
      ],
      de: [
        "Partner sehen jetzt ihren Funnel – Klicks, Registrierungen, zahlende und aktive Kunden – und wie viele zahlende Kunden bis zur Prozentprovision noch fehlen.",
      ],
    },
  },
  {
    version: '0.644.0-beta',
    date: '2026-11-11',
    time: '01:29',
    commit: '9c1bb7c',
    highlights: {
      en: [
        "The affiliate programme has a new Funnel tab: clicks, registrations, paying, active and passive customers per partner, with warnings for partners that need a look. The overview shows the total for all partners.",
      ],
      tr: [
        "Affiliate programında yeni bir Huni sekmesi var: her partner için tıklama, kayıt, ödeme yapan, aktif ve pasif müşteri sayıları ile dikkat gerektiren partnerler için uyarılar. Genel bakışta tüm partnerlerin toplamı görünüyor.",
      ],
      de: [
        "Das Affiliate-Programm hat einen neuen Tab „Funnel“: Klicks, Registrierungen sowie zahlende, aktive und passive Kunden pro Partner, mit Hinweisen auf Partner, die einen Blick brauchen. Die Übersicht zeigt die Summe aller Partner.",
      ],
    },
  },
  {
    version: '0.643.0-beta',
    date: '2026-11-11',
    time: '01:26',
    commit: '0d6a1dc',
    highlights: {
      en: [
        "Partners now get an e-mail before a customer's commission window ends, so they know when that customer stops earning them commission. Set how many days ahead in the programme settings, or turn it off.",
      ],
      tr: [
        "Partnerler artık bir müşterinin komisyon süresi bitmeden e-posta alıyor; böylece o müşteriden ne zaman komisyon kazanmayı bırakacaklarını biliyorlar. Kaç gün önce gideceğini program ayarlarından belirleyin ya da kapatın.",
      ],
      de: [
        "Partner erhalten jetzt eine E-Mail, bevor die Provisionslaufzeit eines Kunden endet, und wissen so, wann dieser Kunde keine Provision mehr bringt. Wie viele Tage vorher, legen Sie in den Programmeinstellungen fest — oder schalten es ab.",
      ],
    },
  },
  {
    version: '0.642.0-beta',
    date: '2026-11-11',
    time: '01:22',
    commit: '80e8044',
    highlights: {
      en: [
        "Affiliate settings now let admins set the customers' free period and after how many days without a payment a customer counts as passive.",
      ],
      tr: [
        "Affiliate ayarlarında artık müşterilerin ücretsiz dönemi ve kaç gün ödeme yapmayan müşterinin pasif sayılacağı belirlenebiliyor.",
      ],
      de: [
        "In den Affiliate-Einstellungen lassen sich jetzt der kostenlose Zeitraum der Kunden und die Zahl der Tage ohne Zahlung festlegen, nach denen ein Kunde als passiv gilt.",
      ],
    },
  },
  {
    version: '0.641.0-beta',
    date: '2026-11-11',
    time: '01:20',
    commit: 'e30799f',
    highlights: {
      en: [
        "Partners now get a link that counts its clicks — no personal data is stored. Links shared before keep working.",
      ],
      tr: [
        "Partnerler artık tıklamalarını sayan bir link alıyor; kişisel veri saklanmıyor. Daha önce paylaşılan linkler çalışmaya devam ediyor.",
      ],
      de: [
        "Partner erhalten jetzt einen Link, der seine Klicks zählt – ohne personenbezogene Daten zu speichern. Bereits geteilte Links funktionieren weiter.",
      ],
    },
  },
  {
    version: '0.640.0-beta',
    date: '2026-11-11',
    time: '01:20',
    commit: '50479ac',
    highlights: {
      en: [
        "The partner programme page links your own imprint, privacy and terms pages, and applicants can read and accept the partner terms before applying.",
      ],
      tr: [
        "Partner programı sayfası kendi künye, gizlilik ve şartlar sayfalarınıza bağlanıyor; başvuranlar partner sözleşmesini başvurmadan önce okuyup kabul edebiliyor.",
      ],
      de: [
        "Die Partnerprogramm-Seite verlinkt Ihre eigenen Seiten für Impressum, Datenschutz und AGB, und Bewerber können den Partnervertrag vor der Bewerbung lesen und akzeptieren.",
      ],
    },
  },
  {
    version: '0.639.2-beta',
    date: '2026-11-11',
    time: '01:20',
    commit: 'fb23571',
    highlights: {
      en: [
        "Recording a payout for a partner without payout details now asks for confirmation first.",
      ],
      tr: [
        "Ödeme bilgisi olmayan bir partnere payout kaydederken artık önce onay isteniyor.",
      ],
      de: [
        "Eine Auszahlung an einen Partner ohne Auszahlungsdaten muss jetzt zuerst bestätigt werden.",
      ],
    },
  },
  {
    version: '0.639.1-beta',
    date: '2026-11-11',
    time: '01:20',
    commit: '54040a8',
    highlights: {
      en: [
        "Admin pages load faster: each screen now downloads only the texts it shows.",
      ],
      tr: [
        "Yönetici sayfaları daha hızlı açılıyor: her ekran artık yalnızca gösterdiği metinleri indiriyor.",
      ],
      de: [
        "Admin-Seiten laden schneller: Jede Ansicht lädt jetzt nur die Texte, die sie anzeigt.",
      ],
    },
  },
  {
    version: '0.639.0-beta',
    date: '2026-11-11',
    time: '01:20',
    commit: 'dc24868',
    highlights: {
      en: [
        "Your activity page now lets you pick any date range, export the numbers to Excel and print them.",
      ],
      tr: [
        "Aktivite sayfanda artık istediğin tarih aralığını seçebilir, rakamları Excel'e aktarabilir ve yazdırabilirsin.",
      ],
      de: [
        "Auf deiner Aktivitätsseite kannst du jetzt einen beliebigen Zeitraum wählen, die Zahlen nach Excel exportieren und drucken.",
      ],
    },
  },
  {
    version: '0.638.0-beta',
    date: '2026-11-11',
    time: '01:19',
    commit: 'c75f39a',
    highlights: {
      en: [
        "Admins can put a new pairing straight into a programme and filter the pairings list by programme — including the ones that belong to none.",
      ],
      tr: [
        "Yöneticiler yeni bir eşleşmeyi doğrudan bir programa ekleyebilir ve eşleşme listesini programa göre — hiçbir programa ait olmayanlar dahil — süzebilir.",
      ],
      de: [
        "Admins können eine neue Zuordnung direkt einem Programm zuweisen und die Liste nach Programm filtern – auch nach Zuordnungen ohne Programm.",
      ],
    },
  },
  {
    version: '0.637.0-beta',
    date: '2026-11-11',
    time: '01:19',
    commit: '7a8e426',
    highlights: {
      en: [
        "Promoting someone to mentor now asks what should happen to their own open mentee relationships — turn them into coaching, end them, or leave them — instead of leaving them silently in the pipeline.",
      ],
      tr: [
        "Birini mentora terfi ettirirken artık kendi açık mentee ilişkilerine ne olacağı soruluyor — koçluğa çevir, kapat ya da dokunma — ilişkiler sessizce hatta bırakılmıyor.",
      ],
      de: [
        "Beim Befördern zum Mentor wird jetzt gefragt, was mit den eigenen offenen Mentee-Beziehungen geschehen soll — in Coaching umwandeln, beenden oder belassen — statt sie stillschweigend in der Pipeline zu lassen.",
      ],
    },
  },
  {
    version: '0.636.0-beta',
    date: '2026-11-06',
    time: '01:18',
    commit: 'ad85ca8',
    highlights: {
      en: [
        "Mentors and mentees can open their dashboard right inside a Microsoft Teams tab, signed in with their linked Microsoft account.",
      ],
      tr: [
        "Mentorlar ve mentee'ler, bağlı Microsoft hesaplarıyla oturum açarak panolarını doğrudan bir Microsoft Teams sekmesinde açabilir.",
      ],
      de: [
        "Mentoren und Mentees können ihr Dashboard direkt in einem Microsoft-Teams-Tab öffnen – angemeldet mit ihrem verknüpften Microsoft-Konto.",
      ],
    },
  },
  {
    version: '0.635.0-beta',
    date: '2026-11-06',
    time: '00:22',
    commit: 'cfb9802',
    highlights: {
      en: [
        "Groundwork for using the app inside a Microsoft Teams tab, signed in with your linked Microsoft account.",
      ],
      tr: [
        "Uygulamayı, bağlı Microsoft hesabınla oturum açarak bir Microsoft Teams sekmesinde kullanmanın altyapısı hazırlandı.",
      ],
      de: [
        "Grundlage dafür, die App in einem Microsoft-Teams-Tab zu nutzen – angemeldet mit deinem verknüpften Microsoft-Konto.",
      ],
    },
  },
  {
    version: '0.634.0-beta',
    date: '2026-11-06',
    time: '00:13',
    commit: '20adcb0',
    highlights: {
      en: [
        "Companies can now ask to be introduced to a candidate straight from the talent pool. The programme team approves each request before anything reaches the candidate.",
      ],
      tr: [
        "Şirketler artık yetenek havuzundaki bir adayla doğrudan tanıştırılmayı isteyebiliyor. Adaya bir şey ulaşmadan önce her talebi program ekibi onaylıyor.",
      ],
      de: [
        "Unternehmen können jetzt direkt aus dem Talent-Pool um eine Vorstellung bitten. Das Programmteam gibt jede Anfrage frei, bevor etwas bei der Kandidatin oder dem Kandidaten ankommt.",
      ],
    },
  },
  {
    version: '0.633.0-beta',
    date: '2026-11-06',
    time: '00:06',
    commit: '6caf430',
    highlights: {
      en: [
        "Mentees who own a project can now also add the mentors and fellow mentees of their mentoring group.",
      ],
      tr: [
        "Proje sahibi mentiler artık grup mentorluğundaki mentorları ve diğer mentileri de ekibe ekleyebilir.",
      ],
      de: [
        "Mentees, denen ein Projekt gehört, können jetzt auch die Mentoren und anderen Mentees ihrer Mentoring-Gruppe ins Team holen.",
      ],
    },
  },
  {
    version: '0.632.1-beta',
    date: '2026-11-05',
    time: '23:59',
    commit: 'fae2fcd',
    highlights: {
      en: [
        "Programme admins can now build the journey of the programmes they are responsible for.",
      ],
      tr: [
        "Program yöneticileri artık sorumlu oldukları programların akışını düzenleyebilir.",
      ],
      de: [
        "Programm-Admins können jetzt den Ablauf der Programme bearbeiten, für die sie zuständig sind.",
      ],
    },
  },
  {
    version: '0.632.0-beta',
    date: '2026-11-05',
    time: '23:49',
    commit: '251377d',
    highlights: {
      en: [
        "Coaching relations are now marked and no longer show a pipeline stage, and moving someone to Hired asks how the job was found — only jobs found through the programme count as placements.",
      ],
      tr: [
        "Koçluk ilişkileri artık işaretli ve pipeline aşaması göstermiyor; birini İşe alındı aşamasına taşırken işin nasıl bulunduğu soruluyor — yalnızca program aracılığıyla bulunan işler yerleştirme sayılıyor.",
      ],
      de: [
        "Coaching-Beziehungen sind jetzt gekennzeichnet und zeigen keine Pipeline-Phase mehr, und beim Verschieben auf „Eingestellt“ wird gefragt, wie die Stelle gefunden wurde – nur über das Programm gefundene Stellen zählen als Vermittlung.",
      ],
    },
  },
  {
    version: '0.631.0-beta',
    date: '2026-11-05',
    time: '23:28',
    commit: '2226699',
    highlights: {
      en: [
        "Mentees who own a project can now add their mentor and fellow mentees to the team, and set up the project's weekly meeting themselves.",
      ],
      tr: [
        "Proje sahibi mentiler artık mentorlarını ve aynı mentordaki diğer mentileri ekibe ekleyebilir, projenin haftalık toplantısını kendileri kurabilir.",
      ],
      de: [
        "Mentees, denen ein Projekt gehört, können jetzt ihren Mentor und andere Mentees ins Team holen und das wöchentliche Projektmeeting selbst einrichten.",
      ],
    },
  },
  {
    version: '0.630.1-beta',
    date: '2026-11-05',
    time: '23:25',
    commit: 'cfb7993',
    highlights: {
      en: [
        "Pages load a little faster, and a new notification no longer pops up twice in the browser.",
      ],
      tr: [
        "Sayfalar biraz daha hızlı yükleniyor; yeni bir bildirim tarayıcıda artık iki kez açılmıyor.",
      ],
      de: [
        "Seiten laden etwas schneller, und eine neue Benachrichtigung erscheint im Browser nicht mehr doppelt.",
      ],
    },
  },
  {
    version: '0.630.0-beta',
    date: '2026-11-05',
    time: '23:18',
    commit: '4af0908',
    highlights: {
      en: [
        "A company now sees in its notifications when a candidate accepts or declines its offer, and a mentor is told when their mentee receives one. Hiring updates also arrive in Slack or Teams for anyone who has linked a chat account.",
      ],
      tr: [
        "Şirket, adayın teklifini kabul ya da reddettiğini artık bildirimlerinde görüyor; mentor da mentisine teklif geldiğinde haberdar oluyor. İşe alım bildirimleri sohbet hesabını bağlayan herkese Slack veya Teams üzerinden de ulaşıyor.",
      ],
      de: [
        "Unternehmen sehen jetzt in ihren Benachrichtigungen, wenn eine Kandidatin oder ein Kandidat ihr Angebot annimmt oder ablehnt, und Mentor:innen erfahren, wenn ihr Mentee eines erhält. Hiring-Updates kommen außerdem per Slack oder Teams bei allen an, die ein Chat-Konto verknüpft haben.",
      ],
    },
  },
  {
    version: '0.629.0-beta',
    date: '2026-11-05',
    time: '22:54',
    commit: '01032e1',
    highlights: {
      en: [
        "New pairs get a short introduction in Slack or Microsoft Teams — the mentee can book a first session right from it.",
      ],
      tr: [
        "Yeni eşleşen çiftler Slack veya Microsoft Teams'te kısa bir tanışma mesajı alıyor; mentee ilk görüşmesini doğrudan oradan ayarlayabiliyor.",
      ],
      de: [
        "Neue Paare erhalten in Slack oder Microsoft Teams eine kurze Vorstellung – der Mentee kann direkt dort einen ersten Termin buchen.",
      ],
    },
  },
  {
    version: '0.628.0-beta',
    date: '2026-11-05',
    time: '22:50',
    commit: '62a8719',
    highlights: {
      en: [
        "Admins can clone a cohort for the next intake: its stage time limits, eligibility rules, journey and settings are copied, and no people are.",
      ],
      tr: [
        "Yöneticiler bir kohortu sonraki dönem için kopyalayabilir: aşama süreleri, uygunluk kuralları, program akışı ve ayarları kopyalanır, kişiler kopyalanmaz.",
      ],
      de: [
        "Admins können eine Kohorte für die nächste Aufnahme kopieren: Stufenfristen, Zulassungsregeln, Ablauf und Einstellungen werden übernommen, Personen nicht.",
      ],
    },
  },
  {
    version: '0.627.0-beta',
    date: '2026-11-05',
    time: '22:40',
    commit: 'd6bfdca',
    highlights: {
      en: [
        "Announcement reach is now a report too, and read counts are only shown where they are a real total: from 5 recipients, and while the in-app copies are still kept.",
      ],
      tr: [
        "Duyuru erişimi artık bir rapor olarak da var; okunma sayıları yalnızca gerçek bir toplam olduklarında gösteriliyor: 5 alıcıdan itibaren ve uygulama içi kopyalar saklandığı sürece.",
      ],
      de: [
        "Die Reichweite von Ankündigungen gibt es jetzt auch als Bericht, und Lesezahlen erscheinen nur, wo sie eine echte Summe sind: ab 5 Empfängern und solange die App-Kopien aufbewahrt werden.",
      ],
    },
  },
  {
    version: '0.626.0-beta',
    date: '2026-11-05',
    time: '22:13',
    commit: '2901535',
    highlights: {
      en: [
        "Type status, book or log in Slack or Microsoft Teams to see where you stand, book a session or add session notes.",
      ],
      tr: [
        "Slack veya Microsoft Teams'te status, book ya da log yazarak durumunu görebilir, görüşme ayarlayabilir veya görüşme notu ekleyebilirsin.",
      ],
      de: [
        "Gib in Slack oder Microsoft Teams status, book oder log ein, um deinen Stand zu sehen, einen Termin zu buchen oder Notizen zu ergänzen.",
      ],
    },
  },
  {
    version: '0.625.0-beta',
    date: '2026-11-05',
    time: '22:08',
    commit: '278e891',
    highlights: {
      en: [
        "See who is still waiting: candidates without a mentor have their own filter, oldest first, and the dashboard links straight to them.",
      ],
      tr: [
        "Kim hâlâ bekliyor, görün: mentörü olmayan adayların artık kendi süzgeci var, en uzun bekleyen önce; dashboard doğrudan onlara bağlantı veriyor.",
      ],
      de: [
        "Sehen Sie, wer noch wartet: Kandidat:innen ohne Mentor:in haben jetzt einen eigenen Filter, die Längstwartenden zuerst, und das Dashboard verlinkt direkt dorthin.",
      ],
    },
  },
  {
    version: '0.624.0-beta',
    date: '2026-11-05',
    time: '21:46',
    commit: '9510eaa',
    highlights: {
      en: [
        "Program admins can now open the stage-ageing and funnel reports for their own programmes.",
      ],
      tr: [
        "Program yöneticileri artık kendi programları için aşama bekleme ve dönüşüm hunisi raporlarını açabiliyor.",
      ],
      de: [
        "Programm-Admins können jetzt die Berichte zu Verweildauer und Trichter für ihre eigenen Programme öffnen.",
      ],
    },
  },
  {
    version: '0.623.0-beta',
    date: '2026-11-05',
    time: '21:45',
    commit: '47d9d20',
    highlights: {
      en: [
        "The invitation board now shows how many invitations were opened, turned into an account and led to a first sign-in, in total and per role.",
      ],
      tr: [
        "Davet panosu artık davetlerin kaçının açıldığını, hesaba dönüştüğünü ve ilk girişe ulaştığını gösteriyor; toplamda ve rol bazında.",
      ],
      de: [
        "Die Einladungsübersicht zeigt jetzt, wie viele Einladungen geöffnet wurden, zu einem Konto führten und mit einer ersten Anmeldung endeten – insgesamt und je Rolle.",
      ],
    },
  },
  {
    version: '0.622.0-beta',
    date: '2026-11-05',
    time: '21:31',
    commit: '10fffcc',
    highlights: {
      en: [
        "Programme eligibility rules can now apply to mentors too — for example, only senior staff mentor in a programme.",
      ],
      tr: [
        "Programa uygunluk kuralları artık mentorlar için de tanımlanabilir — örneğin bir programda yalnızca kıdemli çalışanlar mentorluk yapsın.",
      ],
      de: [
        "Zulassungsregeln für Programme können jetzt auch für Mentoren gelten – zum Beispiel, dass nur erfahrene Mitarbeitende in einem Programm mentorieren.",
      ],
    },
  },
  {
    version: '0.621.0-beta',
    date: '2026-11-04',
    time: '07:41',
    commit: '83a9c34',
    highlights: {
      en: [
        "Partners can ask a question about a commission or a customer straight from the partner portal; the admin sees which row it is about.",
      ],
      tr: [
        "Partnerler bir komisyon ya da müşteri hakkında doğrudan partner portalından soru sorabiliyor; admin hangi kayıtla ilgili olduğunu görüyor.",
      ],
      de: [
        "Partner können direkt im Partnerportal eine Frage zu einer Provision oder einem Kunden stellen; der Admin sieht, um welchen Eintrag es geht.",
      ],
    },
  },
  {
    version: '0.620.0-beta',
    date: '2026-11-04',
    time: '07:41',
    commit: '83a9c34',
    highlights: {
      en: [
        "Admins can give a customer a label (such as a company name) that the partner sees next to the customer reference in the partner portal.",
      ],
      tr: [
        "Yöneticiler bir müşteriye, partnerin portalda müşteri referansının yanında göreceği bir etiket (ör. firma adı) verebilir.",
      ],
      de: [
        "Admins können einem Kunden eine Bezeichnung (z. B. einen Firmennamen) geben, die der Partner im Partnerportal neben der Kundenreferenz sieht.",
      ],
    },
  },
  {
    version: '0.619.0-beta',
    date: '2026-10-31',
    time: '07:47',
    commit: '25aa69c',
    highlights: {
      en: [
        "Mentors can add what was discussed in a meeting straight from the Slack or Microsoft Teams card that follows it.",
      ],
      tr: [
        "Mentorlar bir toplantıda görüşülenleri, toplantıdan sonra gelen Slack veya Microsoft Teams kartından doğrudan ekleyebilir.",
      ],
      de: [
        "Mentoren können direkt auf der Slack- oder Microsoft-Teams-Karte nach einem Meeting ergänzen, was besprochen wurde.",
      ],
    },
  },
  {
    version: '0.618.0-beta',
    date: '2026-10-31',
    time: '07:30',
    commit: 'c5e519a',
    highlights: {
      en: [
        "Companies can now invite their team: owners, recruiters, hiring managers and interviewers each get exactly the access their role needs — interviewers only see the candidates they are meeting.",
      ],
      tr: [
        "Şirketler artık ekiplerini davet edebiliyor: sahipler, işe alım uzmanları, işe alım yöneticileri ve mülakatçılar rollerinin gerektirdiği kadar erişim alıyor — mülakatçılar yalnızca görüşecekleri adayları görüyor.",
      ],
      de: [
        "Unternehmen können jetzt ihr Team einladen: Inhaber:innen, Recruiter:innen, Hiring Manager:innen und Interviewer:innen erhalten genau den Zugriff, den ihre Rolle braucht – Interviewer:innen sehen nur die Kandidat:innen, die sie treffen.",
      ],
    },
  },
  {
    version: '0.617.0-beta',
    date: '2026-10-31',
    time: '07:01',
    commit: '163c689',
    highlights: {
      en: [
        "Program admins can now open the analytics overview — every figure counts their own programmes only.",
      ],
      tr: [
        "Program yöneticileri artık analitik özetini açabiliyor — her rakam yalnızca kendi programlarını sayıyor.",
      ],
      de: [
        "Programm-Admins können jetzt die Analytics-Übersicht öffnen – jede Zahl zählt nur ihre eigenen Programme.",
      ],
    },
  },
  {
    version: '0.616.0-beta',
    date: '2026-10-31',
    time: '06:59',
    commit: '4b37fa3',
    highlights: {
      en: [
        "Picking a mentee is now a search: type a name instead of scrolling through everyone, and the mentorship screens open faster in large programmes.",
      ],
      tr: [
        "Mentee seçmek artık bir arama: herkesi kaydırmak yerine bir isim yazın. Büyük programlarda mentorluk ekranları da daha hızlı açılıyor.",
      ],
      de: [
        "Mentees wählen Sie jetzt per Suche aus: Namen eintippen statt durch alle zu scrollen. In großen Programmen öffnen sich die Mentoring-Seiten schneller.",
      ],
    },
  },
  {
    version: '0.615.0-beta',
    date: '2026-10-31',
    time: '06:58',
    commit: '3e1249e',
    highlights: {
      en: [
        "Survey check-ins can now be answered with a few button clicks right in Slack or Microsoft Teams.",
      ],
      tr: [
        "Anket check-in'leri artık Slack veya Microsoft Teams içinde birkaç düğme tıklamasıyla yanıtlanabilir.",
      ],
      de: [
        "Umfrage-Check-ins lassen sich jetzt mit wenigen Klicks direkt in Slack oder Microsoft Teams beantworten.",
      ],
    },
  },
  {
    version: '0.614.1-beta',
    date: '2026-10-31',
    time: '06:52',
    commit: '5ac6275',
    highlights: {
      en: [
        "Time to hire now counts from the day someone entered the hiring pipeline, not from the day the mentoring began.",
      ],
      tr: [
        "İşe alım süresi artık mentorluğun başladığı günden değil, kişinin işe alım hattına girdiği günden sayılıyor.",
      ],
      de: [
        "Die Zeit bis zur Einstellung zählt jetzt ab dem Eintritt in die Einstellungspipeline, nicht ab Beginn des Mentorings.",
      ],
    },
  },
  {
    version: '0.614.0-beta',
    date: '2026-10-31',
    time: '06:49',
    commit: '5761916',
    highlights: {
      en: [
        "Matching rules can now weigh your organisation's own attributes — for example the same site, a different business unit, or a mentor at a higher level.",
      ],
      tr: [
        "Eşleştirme kuralları artık kurumunuzun kendi niteliklerini tartabilir — örneğin aynı lokasyon, farklı iş birimi ya da daha üst seviyede bir mentor.",
      ],
      de: [
        "Matching-Regeln können jetzt die eigenen Merkmale Ihrer Organisation gewichten – etwa denselben Standort, einen anderen Geschäftsbereich oder einen Mentor auf höherer Ebene.",
      ],
    },
  },
  {
    version: '0.613.0-beta',
    date: '2026-10-31',
    time: '06:49',
    commit: '0ada266',
    highlights: {
      en: [
        "Verified employers can now publish a public employer page with their story, website and open roles — linked from each job posting.",
      ],
      tr: [
        "Doğrulanmış işverenler artık hikâyelerini, web sitelerini ve açık pozisyonlarını içeren herkese açık bir işveren sayfası yayımlayabiliyor — her iş ilanından bağlantı veriliyor.",
      ],
      de: [
        "Verifizierte Arbeitgeber können jetzt eine öffentliche Arbeitgeberseite mit ihrer Geschichte, Website und offenen Stellen veröffentlichen – verlinkt aus jeder Stellenanzeige.",
      ],
    },
  },
  {
    version: '0.612.0-beta',
    date: '2026-10-31',
    time: '06:44',
    commit: 'bdc0627',
    highlights: {
      en: [
        "Writing to many mentees: the recipient list can be searched, and \"Select all\" picks everyone who matches the search.",
      ],
      tr: [
        "Çok sayıda mentee'ye yazarken alıcı listesinde arama yapabilirsiniz; \"Tümünü seç\" aramaya uyan herkesi seçer.",
      ],
      de: [
        "Beim Schreiben an viele Mentees ist die Empfängerliste durchsuchbar, und „Alle auswählen“ wählt alle, die zur Suche passen.",
      ],
    },
  },
  {
    version: '0.611.0-beta',
    date: '2026-10-31',
    time: '06:27',
    commit: 'ba0d7ec',
    highlights: {
      en: [
        "The public partner page can show figure cards — active partners and referred customers counted live, plus a satisfaction figure you enter — each one live, typed or hidden.",
      ],
      tr: [
        "Herkese açık partner sayfası artık rakam kartları gösterebiliyor: canlı sayılan aktif partner ve yönlendirilen müşteri sayısı ile sizin girdiğiniz memnuniyet oranı; her kart canlı, elle ya da gizli.",
      ],
      de: [
        "Die öffentliche Partnerseite kann jetzt Zahlenkarten zeigen – live gezählte aktive Partner und vermittelte Kunden sowie eine von Ihnen eingetragene Zufriedenheit; jede Karte live, eingetragen oder ausgeblendet.",
      ],
    },
  },
  {
    version: '0.610.0-beta',
    date: '2026-10-31',
    time: '06:19',
    commit: '665347f',
    highlights: {
      en: [
        "Admins can set entry conditions per pipeline stage — on every plan — and a blocked move now explains exactly what is missing, with a link to fix it.",
      ],
      tr: [
        "Yöneticiler her pipeline aşaması için giriş koşulları belirleyebilir — her planda — ve engellenen bir taşıma artık neyin eksik olduğunu, düzeltme bağlantısıyla birlikte açıkça söylüyor.",
      ],
      de: [
        "Admins können pro Pipeline-Phase Eingangsbedingungen festlegen – in jedem Plan –, und ein blockierter Schritt erklärt jetzt genau, was fehlt, mit einem Link zum Beheben.",
      ],
    },
  },
  {
    version: '0.609.0-beta',
    date: '2026-10-31',
    time: '06:11',
    commit: '0bb5096',
    highlights: {
      en: [
        "Answer right in Slack or Teams: say yes or no to a meeting invite, and approve or decline an interview request with one tap on the card.",
      ],
      tr: [
        "Doğrudan Slack ya da Teams'ten yanıt ver: toplantı davetine evet ya da hayır de, mülakat talebini karttaki tek dokunuşla onayla ya da reddet.",
      ],
      de: [
        "Direkt in Slack oder Teams antworten: Meeting-Einladungen zu- oder absagen und Interviewanfragen mit einem Tippen auf der Karte freigeben oder ablehnen.",
      ],
    },
  },
  {
    version: '0.608.1-beta',
    date: '2026-10-31',
    time: '06:01',
    commit: '54b89c4',
    highlights: {
      en: [
        "Program admins no longer receive notifications and digests about people outside their own programmes.",
      ],
      tr: [
        "Program yöneticileri artık kendi programları dışındaki kişilerle ilgili bildirim ve özet almıyor.",
      ],
      de: [
        "Programm-Admins erhalten keine Benachrichtigungen und Zusammenfassungen mehr über Personen außerhalb ihrer eigenen Programme.",
      ],
    },
  },
  {
    version: '0.608.0-beta',
    date: '2026-10-31',
    time: '06:00',
    commit: '7522835',
    highlights: {
      en: [
        "Employers can now sign up on their own from the For companies page. New accounts are verified before candidates see them — by the programme team, or instantly with a DNS record on the company domain — and a getting-started card guides them through their profile and first role.",
      ],
      tr: [
        "İşverenler artık Şirketler için sayfasından kendileri kaydolabiliyor. Yeni hesaplar adaylara görünmeden önce doğrulanıyor — program ekibi tarafından ya da şirket alan adına eklenen bir DNS kaydıyla anında — ve bir başlangıç kartı profil ve ilk pozisyon adımlarında yol gösteriyor.",
      ],
      de: [
        "Arbeitgeber können sich jetzt selbst über die Seite „Für Unternehmen“ registrieren. Neue Konten werden verifiziert, bevor Kandidat:innen sie sehen – durch das Programmteam oder sofort per DNS-Eintrag auf der Firmendomain –, und eine Startkarte führt durch Profil und erste Stelle.",
      ],
    },
  },
  {
    version: '0.607.0-beta',
    date: '2026-10-31',
    time: '05:58',
    commit: '251c783',
    highlights: {
      en: [
        "The admin board opens faster in large programmes: each column loads its first cards, and \"Show more\" brings the rest.",
      ],
      tr: [
        "Yönetici panosu büyük programlarda daha hızlı açılıyor: her sütun önce ilk kartlarını yüklüyor, \"Daha fazla göster\" geri kalanını getiriyor.",
      ],
      de: [
        "Das Admin-Board öffnet sich in großen Programmen schneller: Jede Spalte lädt zuerst ihre ersten Karten, „Mehr anzeigen“ holt den Rest.",
      ],
    },
  },
  {
    version: '0.606.2-beta',
    date: '2026-10-31',
    time: '05:49',
    commit: '6225fc8',
    highlights: {
      en: [
        "Forecasts, ROI, mentor impact and partner outcomes now count only placements made through your programme.",
      ],
      tr: [
        "Tahminler, ROI, mentor etkisi ve partner sonuçları artık yalnızca programınız aracılığıyla yapılan yerleştirmeleri sayıyor.",
      ],
      de: [
        "Prognose, ROI, Mentoren-Wirkung und Partnerergebnisse zählen jetzt nur Vermittlungen über Ihr Programm.",
      ],
    },
  },
  {
    version: '0.606.0-beta',
    date: '2026-10-31',
    time: '05:38',
    commit: '2234be8',
    highlights: {
      en: [
        "Customer payments can now arrive automatically from your billing system; partner commissions are calculated exactly as for a payment entered by hand.",
      ],
      tr: [
        "Müşteri ödemeleri artık faturalama sisteminizden otomatik gelebiliyor; partner komisyonları elle girilen ödemeyle birebir aynı şekilde hesaplanıyor.",
      ],
      de: [
        "Kundenzahlungen können jetzt automatisch aus Ihrem Abrechnungssystem kommen; Partnerprovisionen werden genau wie bei einer manuell erfassten Zahlung berechnet.",
      ],
    },
  },
  {
    version: '0.605.0-beta',
    date: '2026-10-31',
    time: '05:30',
    commit: 'ea4131f',
    highlights: {
      en: [
        "Goals now have steps: each step is a to-do on your list, and ticking it moves the goal's progress. Mentors can hand out starter goals from the shared pool, in each reader's language.",
      ],
      tr: [
        "Hedeflerin artık adımları var: her adım listendeki bir yapılacak iş, işaretlediğinde hedefin ilerlemesi güncellenir. Mentorlar ortak havuzdan, her okuyucunun dilinde başlangıç hedefleri verebilir.",
      ],
      de: [
        "Ziele haben jetzt Schritte: Jeder Schritt ist eine Aufgabe auf deiner Liste, und das Abhaken bewegt den Fortschritt des Ziels. Mentoren können Startziele aus dem gemeinsamen Pool vergeben – in der Sprache der Lesenden.",
      ],
    },
  },
  {
    version: '0.604.0-beta',
    date: '2026-10-31',
    time: '05:17',
    commit: 'c41048c',
    highlights: {
      en: [
        "A program admin now sees and edits only the pairings of the cohorts they were given — nothing else in the organisation.",
      ],
      tr: [
        "Program yöneticisi artık yalnızca kendisine verilen dönemlerin eşleşmelerini görüp düzenleyebiliyor — kurumun geri kalanını değil.",
      ],
      de: [
        "Programm-Admins sehen und bearbeiten jetzt nur noch die Tandems der ihnen zugewiesenen Kohorten – nichts sonst in der Organisation.",
      ],
    },
  },
  {
    version: '0.602.0-beta',
    date: '2026-10-31',
    time: '05:13',
    commit: '0a5366d',
    highlights: {
      en: [
        "Admins can now verify, reject or suspend employer accounts — a company that is not verified stays hidden from candidates and cannot publish roles. Company users can update their own profile (description, logo, industry, size, address, contact e-mail).",
      ],
      tr: [
        "Yöneticiler artık işveren hesaplarını doğrulayabiliyor, reddedebiliyor veya askıya alabiliyor — doğrulanmamış bir şirket adaylara görünmez ve ilan yayımlayamaz. Şirket kullanıcıları kendi profillerini (açıklama, logo, sektör, büyüklük, adres, iletişim e-postası) güncelleyebiliyor.",
      ],
      de: [
        "Admins können Arbeitgeberkonten jetzt verifizieren, ablehnen oder sperren – ein nicht verifiziertes Unternehmen bleibt für Kandidat:innen unsichtbar und kann keine Stellen veröffentlichen. Unternehmensnutzer:innen können ihr eigenes Profil (Beschreibung, Logo, Branche, Größe, Adresse, Kontakt-E-Mail) selbst pflegen.",
      ],
    },
  },
  {
    version: '0.601.2-beta',
    date: '2026-10-31',
    time: '05:04',
    commit: '18eb5a4',
    highlights: {
      en: [
        "The Excel export and the “what changed” summary on the analytics page now follow the selected programme too.",
      ],
      tr: [
        "Analitik sayfasındaki Excel dışa aktarımı ve “ne değişti” özeti artık seçili programı da izliyor.",
      ],
      de: [
        "Der Excel-Export und die „Was hat sich geändert“-Zusammenfassung auf der Analyseseite folgen jetzt ebenfalls dem gewählten Programm.",
      ],
    },
  },
  {
    version: '0.601.1-beta',
    date: '2026-10-31',
    time: '05:04',
    commit: 'a9c921a',
    highlights: {
      en: [
        "Visitors can switch the language of the partner programme page and its application form.",
      ],
      tr: [
        "Ziyaretçiler partner programı sayfasının ve başvuru formunun dilini değiştirebilir.",
      ],
      de: [
        "Besucher können die Sprache der Partnerprogramm-Seite und des Bewerbungsformulars wechseln.",
      ],
    },
  },
  {
    version: '0.601.0-beta',
    date: '2026-10-31',
    time: '05:02',
    commit: 'e33abdd',
    highlights: {
      en: [
        "Partner links can now point at your partner programme page: visitors who arrive with a referral code are sent straight to your sign-up page with that code.",
      ],
      tr: [
        "Partner linkleri artık partner programı sayfanızı gösterebilir: referans koduyla gelen ziyaretçiler aynı kodla doğrudan kayıt sayfanıza yönlendirilir.",
      ],
      de: [
        "Partnerlinks können jetzt auf Ihre Partnerprogrammseite zeigen: Besucher mit einem Empfehlungscode werden mit diesem Code direkt zu Ihrer Registrierungsseite weitergeleitet.",
      ],
    },
  },
  {
    version: '0.600.0-beta',
    date: '2026-10-31',
    time: '05:02',
    commit: '60bd089',
    highlights: {
      en: [
        "Partner applications have their own tab: approve one with a referral code and the partner is created and invited at once, or decline it with a reason the applicant receives by e-mail.",
      ],
      tr: [
        "Partner başvurularının artık kendi sekmesi var: bir başvuruyu referans koduyla onayladığınızda partner hemen oluşturulup davet edilir, ya da başvurana e-postayla gidecek bir gerekçeyle reddedebilirsiniz.",
      ],
      de: [
        "Partnerbewerbungen haben jetzt einen eigenen Reiter: Mit einem Empfehlungscode angenommen, wird der Partner sofort angelegt und eingeladen – oder Sie lehnen mit einem Grund ab, den die bewerbende Person per E-Mail erhält.",
      ],
    },
  },
  {
    version: '0.599.0-beta',
    date: '2026-10-31',
    time: '05:00',
    commit: 'cc28ccd',
    highlights: {
      en: [
        "Buttons in Slack and Teams now act as you — only after you have confirmed your chat link. First one: “my next meetings”, answered right in the chat.",
      ],
      tr: [
        "Slack ve Teams'teki düğmeler artık senin adına çalışıyor — yalnızca sohbet bağlantını onayladıktan sonra. İlki: “sıradaki toplantılarım”, cevabı doğrudan sohbette.",
      ],
      de: [
        "Schaltflächen in Slack und Teams handeln jetzt in deinem Namen – erst nachdem du deine Chat-Verknüpfung bestätigt hast. Die erste: „meine nächsten Meetings“, direkt im Chat beantwortet.",
      ],
    },
  },
  {
    version: '0.598.0-beta',
    date: '2026-10-31',
    time: '05:00',
    commit: 'cc28ccd',
    highlights: {
      en: [
        "Book a session right from Slack or Teams: pick one of three times that suit you both, and your mentor confirms it with one tap on the card.",
      ],
      tr: [
        "Randevuyu doğrudan Slack ya da Teams'ten al: ikinize de uyan üç saatten birini seç, mentorun karttaki tek dokunuşla onaylasın.",
      ],
      de: [
        "Termine direkt in Slack oder Teams buchen: Wähle eine von drei Zeiten, die euch beiden passen – deine Mentorin bzw. dein Mentor bestätigt mit einem Tippen auf der Karte.",
      ],
    },
  },
  {
    version: '0.597.0-beta',
    date: '2026-10-31',
    time: '03:43',
    commit: '1b35bcd',
    highlights: {
      en: [
        "New admins and mentors get a short, keyboard-friendly tour of their workspace — once, remembered across devices — and “?” buttons explain screens where you use them.",
      ],
      tr: [
        "Yeni yöneticiler ve mentorlar çalışma alanlarını kısa, klavyeyle de kullanılabilen bir turla tanıyor — yalnızca bir kez, cihazlar arasında hatırlanarak — ve “?” düğmeleri ekranları kullanıldıkları yerde açıklıyor.",
      ],
      de: [
        "Neue Admins und Mentor:innen bekommen eine kurze, tastaturfreundliche Tour durch ihren Arbeitsbereich – nur einmal, geräteübergreifend gemerkt – und „?“-Buttons erklären Bildschirme dort, wo du sie nutzt.",
      ],
    },
  },
  {
    version: '0.596.0-beta',
    date: '2026-10-31',
    time: '03:19',
    commit: '0c0a22e',
    highlights: {
      en: [
        "You now get a notification as soon as your certificate is ready to download.",
      ],
      tr: [
        "Katılım belgen indirilebilir hale gelir gelmez artık bildirim alıyorsun.",
      ],
      de: [
        "Du wirst jetzt benachrichtigt, sobald dein Zertifikat zum Download bereitsteht.",
      ],
    },
  },
  {
    version: '0.595.1-beta',
    date: '2026-10-30',
    time: '23:22',
    commit: 'dc294ad',
    highlights: {
      en: [
        "Sending a bug report with a screenshot works again.",
      ],
      tr: [
        "Ekran görüntülü hata bildirimi göndermek yeniden çalışıyor.",
      ],
      de: [
        "Fehlerberichte mit Screenshot lassen sich wieder senden.",
      ],
    },
  },
  {
    version: '0.595.0-beta',
    date: '2026-10-30',
    time: '22:45',
    commit: 'aa4f4f1',
    highlights: {
      en: [
        "Admins can now form mentoring groups — one mentor with several mentees — and add or remove members later.",
      ],
      tr: [
        "Yöneticiler artık mentorluk grupları kurabilir — bir mentor ve birden çok mentee — ve sonradan üye ekleyip çıkarabilir.",
      ],
      de: [
        "Admins können jetzt Mentoring-Gruppen bilden – ein Mentor mit mehreren Mentees – und später Mitglieder hinzufügen oder entfernen.",
      ],
    },
  },
  {
    version: '0.594.1-beta',
    date: '2026-10-30',
    time: '22:42',
    commit: 'a674077',
    highlights: {
      en: [
        "Placement rates now leave out coaching pairs and hires the person found on their own.",
      ],
      tr: [
        "Yerleştirme oranları artık koçluk eşleşmelerini ve kişinin kendi bulduğu işleri saymıyor.",
      ],
      de: [
        "Vermittlungsquoten lassen jetzt Coaching-Paare und selbst gefundene Stellen außen vor.",
      ],
    },
  },
  {
    version: '0.594.0-beta',
    date: '2026-10-30',
    time: '22:39',
    commit: 'd0dd7fa',
    highlights: {
      en: [
        "You can now sign in with Google, Microsoft or LinkedIn — and connect or disconnect those accounts from your account settings.",
      ],
      tr: [
        "Artık Google, Microsoft veya LinkedIn ile giriş yapabilir, bu hesapları hesap ayarlarından bağlayıp bağlantısını kesebilirsin.",
      ],
      de: [
        "Du kannst dich jetzt mit Google, Microsoft oder LinkedIn anmelden – und diese Konten in deinen Kontoeinstellungen verbinden oder trennen.",
      ],
    },
  },
  {
    version: '0.593.0-beta',
    date: '2026-10-30',
    time: '22:31',
    commit: '63d3f71',
    highlights: {
      en: [
        "Your own domain can now open on a welcome page in your words, with Sign in and Apply buttons, instead of our landing page.",
      ],
      tr: [
        "Kendi alan adınız artık bizim tanıtım sayfamız yerine, kendi sözlerinizle yazılmış bir karşılama sayfasıyla açılabilir; Giriş yap ve Başvur düğmeleriyle.",
      ],
      de: [
        "Deine eigene Domain kann jetzt mit einer Willkommensseite in deinen Worten öffnen, mit den Buttons Anmelden und Bewerben, statt mit unserer Landingpage.",
      ],
    },
  },
  {
    version: '0.592.1-beta',
    date: '2026-10-30',
    time: '22:26',
    commit: 'c2cd127',
    highlights: {
      en: [
        "A paused or early-ended pairing now says so wherever pairings are listed — with the reason on hover — and the pairings list can be filtered to paused or ended ones.",
      ],
      tr: [
        "Duraklatılmış ya da erken biten bir eşleşme artık eşleşmelerin listelendiği her yerde bunu gösteriyor — gerekçesi fareyle üzerine gelince — ve eşleşme listesi duraklatılmış ya da sona ermiş olanlara göre süzülebiliyor.",
      ],
      de: [
        "Eine pausierte oder vorzeitig beendete Paarung zeigt das jetzt überall, wo Paarungen aufgelistet sind — mit dem Grund beim Darüberfahren —, und die Paarungsliste lässt sich nach pausierten oder beendeten filtern.",
      ],
    },
  },
  {
    version: '0.592.0-beta',
    date: '2026-10-30',
    time: '22:18',
    commit: '345d8c1',
    highlights: {
      en: [
        "Mentors and mentees can now send each other a written thank-you — signed, private to the pair, no points.",
      ],
      tr: [
        "Mentör ve mentee artık birbirlerine yazılı bir teşekkür gönderebilir — imzalı, yalnızca ikisine özel, puan yok.",
      ],
      de: [
        "Mentoren und Mentees können sich jetzt gegenseitig ein schriftliches Dankeschön schicken — unterschrieben, nur für die beiden, ohne Punkte.",
      ],
    },
  },
  {
    version: '0.591.1-beta',
    date: '2026-10-30',
    time: '22:17',
    commit: '1b635b8',
    highlights: {
      en: [
        "Match explanations now show your own questions by name, and a rule whose question was switched off can be cleared in one click.",
      ],
      tr: [
        "Eşleşme açıklamaları artık kendi sorularınızı adıyla gösteriyor; sorusu kapatılan bir kural tek tıkla temizlenebiliyor.",
      ],
      de: [
        "Match-Erklärungen zeigen Ihre eigenen Fragen jetzt beim Namen, und eine Regel, deren Frage abgeschaltet wurde, lässt sich mit einem Klick entfernen.",
      ],
    },
  },
  {
    version: '0.590.0-beta',
    date: '2026-10-30',
    time: '22:15',
    commit: '652dfa6',
    highlights: {
      en: [
        "Organizations can now decide whether admins may sign in as their users: allowed, read-only (look but change nothing), or off.",
      ],
      tr: [
        "Kurumlar artık yöneticilerin kendi kullanıcıları olarak giriş yapıp yapamayacağına karar verebiliyor: izinli, salt okunur (bak ama değiştirme) veya kapalı.",
      ],
      de: [
        "Organisationen können jetzt festlegen, ob Admins sich als ihre Nutzer*innen anmelden dürfen: erlaubt, nur lesend (ansehen, nichts ändern) oder aus.",
      ],
    },
  },
  {
    version: '0.589.0-beta',
    date: '2026-10-30',
    time: '22:09',
    commit: 'abe9b3f',
    highlights: {
      en: [
        "A Zapier app is ready: connect the CRM to thousands of tools with triggers for applications, stage changes, accepted offers, meetings and interview requests, and actions to create candidates, log interactions and move stages.",
      ],
      tr: [
        "Zapier uygulaması hazır: başvurular, aşama değişiklikleri, kabul edilen teklifler, toplantılar ve mülakat talepleri için tetikleyiciler; aday oluşturma, etkileşim kaydetme ve aşama değiştirme eylemleriyle CRM'i binlerce araca bağlayın.",
      ],
      de: [
        "Eine Zapier-App ist bereit: Verbinden Sie das CRM mit Tausenden Tools – mit Triggern für Bewerbungen, Phasenwechsel, angenommene Angebote, Meetings und Interviewanfragen sowie Aktionen zum Anlegen von Kandidat:innen, Erfassen von Interaktionen und Wechseln der Phase.",
      ],
    },
  },
  {
    version: '0.588.0-beta',
    date: '2026-10-30',
    time: '22:05',
    commit: '5eaced1',
    highlights: {
      en: [
        "New Admin › Placements ledger: every hire is recorded automatically with its company, role, mentor, source and whether it came through you — ready to filter, export and mark as invoiced.",
      ],
      tr: [
        "Yeni Yönetim › Yerleştirmeler defteri: her işe alım şirketi, pozisyonu, mentörü, kaynağı ve sizin aracılığınızla olup olmadığıyla birlikte otomatik kaydedilir — filtrelenebilir, dışa aktarılabilir ve faturalandı olarak işaretlenebilir.",
      ],
      de: [
        "Neues Register unter Admin › Vermittlungen: Jede Einstellung wird automatisch mit Unternehmen, Stelle, Mentor:in, Quelle und Zurechnung erfasst – filterbar, exportierbar und als abgerechnet markierbar.",
      ],
    },
  },
  {
    version: '0.587.0-beta',
    date: '2026-10-30',
    time: '19:05',
    commit: '8f7d38d',
    highlights: {
      en: [
        "Linked Slack or Teams? Meeting invites and reminders now arrive there with a Join button — and when a meeting moves or is cancelled, the earlier message updates itself instead of leaving a stale one behind.",
      ],
      tr: [
        "Slack ya da Teams bağladıysan toplantı davetleri ve hatırlatmaları artık oraya “Katıl” düğmesiyle geliyor — toplantı kayar ya da iptal edilirse eski mesaj kendini güncelliyor, geride bayat bir mesaj kalmıyor.",
      ],
      de: [
        "Slack oder Teams verknüpft? Meeting-Einladungen und Erinnerungen kommen jetzt dort mit einem Teilnehmen-Button an – und wird ein Meeting verschoben oder abgesagt, aktualisiert sich die frühere Nachricht selbst, statt veraltet stehen zu bleiben.",
      ],
    },
  },
  {
    version: '0.586.0-beta',
    date: '2026-10-30',
    time: '18:36',
    commit: '6f1f686',
    highlights: {
      en: [
        "Your programme's own questions now also appear on the public application forms, and the answers follow the applicant into their account.",
      ],
      tr: [
        "Programınızın kendi soruları artık herkese açık başvuru formlarında da çıkıyor; cevaplar başvuranla birlikte hesabına taşınıyor.",
      ],
      de: [
        "Die eigenen Fragen Ihres Programms erscheinen jetzt auch in den öffentlichen Bewerbungsformularen, und die Antworten gehen mit ins Konto der Bewerbenden über.",
      ],
    },
  },
  {
    version: '0.585.0-beta',
    date: '2026-10-30',
    time: '18:32',
    commit: 'f7d86bc',
    highlights: {
      en: [
        "Admins can now see and set each admin's tier — org admin, programme admin or observer — and grant programme admins their cohorts and companies, with a guard that always keeps one org admin.",
      ],
      tr: [
        "Yöneticiler artık her yöneticinin kademesini — kurum yöneticisi, program yöneticisi veya gözlemci — görüp ayarlayabiliyor ve program yöneticilerine kohort ile şirket atayabiliyor; her zaman bir kurum yöneticisinin kalmasını sağlayan bir koruma var.",
      ],
      de: [
        "Admins können jetzt die Stufe jedes Admins – Org-Admin, Programm-Admin oder Beobachter – sehen und festlegen und Programm-Admins Kohorten und Unternehmen zuweisen; ein Schutz sorgt dafür, dass immer ein Org-Admin bleibt.",
      ],
    },
  },
  {
    version: '0.584.0-beta',
    date: '2026-10-30',
    time: '18:30',
    commit: '22d095a',
    highlights: {
      en: [
        "People who want to become partners can now apply through a form on your partner programme page; you are notified and they get a confirmation e-mail.",
      ],
      tr: [
        "Partner olmak isteyenler artık partner programı sayfanızdaki formla başvurabiliyor; size bildirim gelir, başvurana da onay e-postası gider.",
      ],
      de: [
        "Interessierte können sich jetzt über ein Formular auf Ihrer Partnerprogrammseite als Partner bewerben; Sie werden benachrichtigt, und die Bewerber erhalten eine Bestätigung per E-Mail.",
      ],
    },
  },
  {
    version: '0.582.0-beta',
    date: '2026-10-30',
    time: '18:23',
    commit: '8fe9259',
    highlights: {
      en: [
        "Analytics can now be filtered by programme — pick one in the new Programme selector and the funnel, KPI cards and trends show only that programme. The choice stays in the link, so a filtered view can be shared.",
      ],
      tr: [
        "Analitik artık programa göre süzülebiliyor — yeni Program seçicisinden birini seçince huni, KPI kartları ve eğilimler yalnızca o programı gösteriyor. Seçim bağlantıda kalıyor, süzülmüş görünüm paylaşılabiliyor.",
      ],
      de: [
        "Analysen lassen sich jetzt nach Programm filtern – im neuen Programm-Auswahlfeld eines wählen, und Trichter, KPI-Karten und Trends zeigen nur dieses Programm. Die Auswahl steht im Link, gefilterte Ansichten lassen sich teilen.",
      ],
    },
  },
  {
    version: '0.581.0-beta',
    date: '2026-10-30',
    time: '18:17',
    commit: '906967b',
    highlights: {
      en: [
        "Your programme's own questions now also appear during onboarding and when you ask for a mentor; admins see the answers on each person's page.",
      ],
      tr: [
        "Programınızın kendi soruları artık başlangıç adımlarında ve mentor talebinde de çıkıyor; yöneticiler cevapları her kişinin sayfasında görüyor.",
      ],
      de: [
        "Die eigenen Fragen Ihres Programms erscheinen jetzt auch beim Onboarding und bei der Mentoring-Anfrage; Admins sehen die Antworten auf der Seite jeder Person.",
      ],
    },
  },
  {
    version: '0.580.0-beta',
    date: '2026-10-30',
    time: '18:16',
    commit: '000dca9',
    highlights: {
      en: [
        "Put people on the bench between intakes: they keep their account and can still sign in, but are not matched or reminded — and bring them back, or re-invite the whole bench, in one click.",
      ],
      tr: [
        "Dönemler arasında kişileri beklemeye alın: hesaplarını korurlar ve giriş yapabilirler, ama eşleştirilmez ve hatırlatma almazlar — tek tıkla geri alın ya da beklemedekilerin hepsini yeniden davet edin.",
      ],
      de: [
        "Personen zwischen zwei Durchgängen pausieren: Sie behalten ihr Konto und können sich weiter anmelden, werden aber weder zugeordnet noch erinnert — mit einem Klick zurückholen oder alle Pausierten erneut einladen.",
      ],
    },
  },
  {
    version: '0.579.0-beta',
    date: '2026-10-30',
    time: '18:10',
    commit: 'cf726ab',
    highlights: {
      en: [
        "Mentors can now set a stage deadline for their mentee — a missed one shows as overdue.",
      ],
      tr: [
        "Mentörler artık mentee'leri için aşama son tarihi belirleyebilir — geçen tarih gecikmiş olarak görünür.",
      ],
      de: [
        "Mentoren können jetzt eine Stufenfrist für ihre Mentees setzen — eine verpasste Frist wird als überfällig angezeigt.",
      ],
    },
  },
  {
    version: '0.578.0-beta',
    date: '2026-10-30',
    time: '18:09',
    commit: '193c430',
    highlights: {
      en: [
        "Webhooks can now follow a requisition's status: opened, put on hold, filled or cancelled.",
      ],
      tr: [
        "Webhook'lar artık bir iş talebinin durumunu takip edebiliyor: açıldı, bekletmeye alındı, doldu ya da iptal edildi.",
      ],
      de: [
        "Webhooks können jetzt den Status einer Stellenanforderung verfolgen: eröffnet, pausiert, besetzt oder storniert.",
      ],
    },
  },
  {
    version: '0.577.0-beta',
    date: '2026-10-30',
    time: '17:56',
    commit: '4eb1893',
    highlights: {
      en: [
        "Admins can now reword the invitation, password-reset and email-verification mails in the template editor.",
      ],
      tr: [
        "Yöneticiler artık davet, parola sıfırlama ve e-posta doğrulama maillerinin metnini şablon düzenleyicide değiştirebilir.",
      ],
      de: [
        "Admins können jetzt die Einladungs-, Passwort-Reset- und E-Mail-Bestätigungsmails im Vorlagen-Editor umformulieren.",
      ],
    },
  },
  {
    version: '0.576.0-beta',
    date: '2026-10-30',
    time: '17:52',
    commit: '0e067b2',
    highlights: {
      en: [
        "Images you send to support can now be described too, so screen-reader users know what they show.",
      ],
      tr: [
        "Destek ekibine gönderdiğiniz resimleri de artık tanımlayabilirsiniz; ekran okuyucu kullananlar resimde ne olduğunu öğrenir.",
      ],
      de: [
        "Auch Bilder, die Sie an den Support senden, lassen sich jetzt beschreiben – so wissen Screenreader-Nutzer, was sie zeigen.",
      ],
    },
  },
  {
    version: '0.575.0-beta',
    date: '2026-10-30',
    time: '17:46',
    commit: 'e266b92',
    highlights: {
      en: [
        "Referring institutions now get an Outcomes page: how many of the candidates they referred are in progress or placed, where they stand, how long placement took, month by month — with an Excel export of their own referrals.",
      ],
      tr: [
        "Aday yönlendiren kurumlar artık bir Sonuçlar sayfasına sahip: yönlendirdikleri adaylardan kaçı süreçte, kaçı yerleşti, nerede duruyorlar ve yerleşme ne kadar sürdü — aylara göre, kendi yönlendirmelerinin Excel dışa aktarımıyla.",
      ],
      de: [
        "Vermittelnde Einrichtungen haben jetzt eine Ergebnisseite: wie viele der von ihnen vermittelten Kandidat:innen in Bearbeitung oder platziert sind, wo sie stehen und wie lange die Platzierung dauerte – Monat für Monat, mit Excel-Export der eigenen Vermittlungen.",
      ],
    },
  },
  {
    version: '0.574.0-beta',
    date: '2026-10-30',
    time: '17:44',
    commit: '4b331e9',
    highlights: {
      en: [
        "Your profile page now shows the short summary and themes matching uses to find you a fitting mentor or mentee — and you can have it made again.",
      ],
      tr: [
        "Profil sayfan artık eşleştirmenin sana uygun mentor ya da mentee bulmak için kullandığı kısa özeti ve temaları gösteriyor; istersen yeniden oluşturabilirsin.",
      ],
      de: [
        "Deine Profilseite zeigt jetzt die kurze Zusammenfassung und die Themen, mit denen das Matching passende Mentoren oder Mentees findet — und du kannst sie neu erstellen lassen.",
      ],
    },
  },
  {
    version: '0.573.0-beta',
    date: '2026-10-30',
    time: '17:44',
    commit: 'f3d3dea',
    highlights: {
      en: [
        "Matching rules can now weigh your own questions — for example \"target industry\" — just like skills or language.",
      ],
      tr: [
        "Eşleştirme kuralları artık kendi sorularınıza da — örneğin \"hedef sektör\" — beceri ya da dil gibi ağırlık verebiliyor.",
      ],
      de: [
        "Matching-Regeln können jetzt Ihre eigenen Fragen gewichten – etwa „Zielbranche“ – genau wie Fähigkeiten oder Sprache.",
      ],
    },
  },
  {
    version: '0.572.0-beta',
    date: '2026-10-30',
    time: '17:40',
    commit: 'c11edf8',
    highlights: {
      en: [
        "When a pairing ends you can write down the agreed next steps, and both sides can read them later.",
        "New report: how pairings ended — by reason, with what both sides said in a short close-loop survey. Only a completed pairing counts as a success.",
      ],
      tr: [
        "Bir eşleşme biterken üzerinde anlaşılan sonraki adımları yazabilirsiniz; iki taraf da bunları sonradan okuyabilir.",
        "Yeni rapor: eşleşmeler nasıl bitti — gerekçesine göre ve iki tarafın kısa kapanış anketinde söyledikleriyle. Yalnızca tamamlanan eşleşme başarı sayılır.",
      ],
      de: [
        "Beim Beenden einer Paarung könnt ihr die vereinbarten nächsten Schritte festhalten, und beide Seiten können sie später lesen.",
        "Neuer Bericht: wie Paarungen endeten — nach Grund und mit dem, was beide Seiten in einer kurzen Abschlussumfrage gesagt haben. Nur eine abgeschlossene Paarung zählt als Erfolg.",
      ],
    },
  },
  {
    version: '0.571.1-beta',
    date: '2026-10-30',
    time: '17:36',
    commit: 'f6b3d6b',
    highlights: {
      en: [
        "Admins can now see on the Integrations screen which company or referring organisation a self-created API key or webhook belongs to.",
      ],
      tr: [
        "Yöneticiler artık Entegrasyonlar ekranında, kendi oluşturulmuş bir API anahtarının veya webhook'un hangi şirkete ya da yönlendiren kuruma ait olduğunu görebiliyor.",
      ],
      de: [
        "Admins sehen jetzt unter Integrationen, zu welchem Unternehmen oder welcher vermittelnden Organisation ein selbst erstellter API-Schlüssel oder Webhook gehört.",
      ],
    },
  },
  {
    version: '0.571.0-beta',
    date: '2026-10-30',
    time: '17:32',
    commit: 'f773798',
    highlights: {
      en: [
        "A programme's own words now appear on its pages and for its mentors and mentees.",
      ],
      tr: [
        "Bir programın kendi kelimeleri artık o programın sayfalarında ve programdaki kişilerde görünür.",
      ],
      de: [
        "Die eigenen Begriffe eines Programms erscheinen jetzt auf seinen Seiten und bei seinen Teilnehmenden.",
      ],
    },
  },
  {
    version: '0.570.0-beta',
    date: '2026-10-30',
    time: '17:28',
    commit: 'ad34dc5',
    highlights: {
      en: [
        "On your organisation's own domain, the sign-in page now offers your single sign-on directly — no organisation code to type.",
      ],
      tr: [
        "Kurumunuzun kendi alan adında giriş sayfası artık doğrudan tek oturum açmayı sunuyor — organizasyon kodu yazmanıza gerek yok.",
      ],
      de: [
        "Auf der eigenen Domain Ihrer Organisation bietet die Anmeldeseite jetzt direkt Ihr Single Sign-on an – ohne Organisationscode.",
      ],
    },
  },
  {
    version: '0.568.0-beta',
    date: '2026-10-30',
    time: '17:21',
    commit: '0206396',
    highlights: {
      en: [
        "Mentors can now correct an interaction log — date, type, subject and notes — instead of deleting and retyping it.",
      ],
      tr: [
        "Mentorlar artık bir etkileşim kaydını silip yeniden yazmak yerine düzeltebilir — tarih, tür, konu ve notlar.",
      ],
      de: [
        "Mentorinnen und Mentoren können einen Interaktionseintrag jetzt korrigieren – Datum, Art, Betreff und Notizen –, statt ihn zu löschen und neu zu schreiben.",
      ],
    },
  },
  {
    version: '0.567.0-beta',
    date: '2026-10-30',
    time: '17:16',
    commit: '549b834',
    highlights: {
      en: [
        "Referring organisations can now register their own webhooks to hear when something happens to a candidate they referred.",
      ],
      tr: [
        "Yönlendiren kurumlar artık kendi webhook'larını kurup yönlendirdikleri bir adayla ilgili gelişmelerden anında haberdar olabiliyor.",
      ],
      de: [
        "Vermittelnde Organisationen können jetzt eigene Webhooks einrichten und erfahren sofort, wenn sich bei einer vermittelten Person etwas tut.",
      ],
    },
  },
  {
    version: '0.566.0-beta',
    date: '2026-10-30',
    time: '17:14',
    commit: 'c8a0456',
    highlights: {
      en: [
        "You can now answer a project group-chat message straight from your e-mail — the reply appears in the group conversation.",
      ],
      tr: [
        "Proje grup sohbeti mesajlarını artık doğrudan e-postanızdan yanıtlayabilirsiniz — yanıt grup sohbetinde görünür.",
      ],
      de: [
        "Nachrichten aus einem Projekt-Gruppenchat lassen sich jetzt direkt per E-Mail beantworten – die Antwort erscheint im Gruppenchat.",
      ],
    },
  },
  {
    version: '0.565.0-beta',
    date: '2026-10-30',
    time: '17:10',
    commit: 'ef1951b',
    highlights: {
      en: [
        "Customers who sign up through a partner's referral link are now attached to that partner automatically, so their payments earn the partner a commission without any manual linking.",
      ],
      tr: [
        "Bir partnerin referans bağlantısıyla kayıt olan müşteriler artık otomatik olarak o partnere bağlanıyor; ödemelerinin komisyonu elle eşleştirme gerekmeden partnere yazılıyor.",
      ],
      de: [
        "Kunden, die sich über den Empfehlungslink eines Partners registrieren, werden jetzt automatisch diesem Partner zugeordnet – ihre Zahlungen lösen ohne manuelle Zuordnung eine Provision aus.",
      ],
    },
  },
  {
    version: '0.564.0-beta',
    date: '2026-10-30',
    time: '17:05',
    commit: '9e29603',
    highlights: {
      en: [
        "Referring organisations can now create their own API keys under API keys, to read the candidates they referred — and only those.",
      ],
      tr: [
        "Yönlendiren kurumlar artık API anahtarları ekranından kendi anahtarlarını oluşturup yalnızca kendi yönlendirdikleri adayları okuyabiliyor.",
      ],
      de: [
        "Vermittelnde Organisationen können jetzt unter API-Schlüssel eigene Schlüssel erstellen, um die von ihnen vermittelten Kandidat:innen zu lesen – und nur diese.",
      ],
    },
  },
  {
    version: '0.563.0-beta',
    date: '2026-10-30',
    time: '17:01',
    commit: 'bc33c6d',
    highlights: {
      en: [
        "Programmes can now have eligibility rules: decide by department, location or your own attributes who may be enrolled, see how many current participants a rule admits before saving, and have the rules enforced everywhere — assignment, applications, single sign-on and matching.",
      ],
      tr: [
        "Programlara artık uygunluk kuralları eklenebiliyor: departman, konum veya size özel alanlara göre kimin kaydedilebileceğine karar verin, kaydetmeden önce bir kuralın mevcut katılımcılardan kaçını kabul ettiğini görün; kurallar atama, başvuru, tek oturum açma ve eşleştirmede her yerde uygulanır.",
      ],
      de: [
        "Programme können jetzt Zulassungsregeln haben: Legen Sie nach Abteilung, Standort oder eigenen Attributen fest, wer aufgenommen werden darf, sehen Sie vor dem Speichern, wie viele aktuelle Teilnehmende eine Regel zulässt – durchgesetzt bei Zuordnung, Bewerbung, Single Sign-on und Matching.",
      ],
    },
  },
  {
    version: '0.561.0-beta',
    date: '2026-10-30',
    time: '17:00',
    commit: '726767d',
    highlights: {
      en: [
        "Questions your programme adds now appear on your profile — answer them in your language and edit them any time.",
      ],
      tr: [
        "Programınızın eklediği sorular artık profilinizde — kendi dilinizde cevaplayın, istediğiniz zaman düzenleyin.",
      ],
      de: [
        "Fragen, die Ihr Programm hinzufügt, erscheinen jetzt in Ihrem Profil – beantworten Sie sie in Ihrer Sprache und ändern Sie sie jederzeit.",
      ],
    },
  },
  {
    version: '0.560.0-beta',
    date: '2026-10-30',
    time: '16:52',
    commit: 'db89720',
    highlights: {
      en: [
        "Two weeks before a pairing's agreed end date, both sides get one reminder to plan the wrap-up — and the mentor can extend it with one click, right from the e-mail.",
        "Your attention list now flags pairs that meet less often than they agreed.",
      ],
      tr: [
        "Bir eşleşmenin anlaşılan bitiş tarihinden iki hafta önce iki taraf da kapanışı planlamak için tek bir hatırlatma alıyor — mentor da e-postadan tek tıkla uzatabiliyor.",
        "Dikkat listeniz artık anlaşılandan seyrek görüşen eşleşmeleri gösteriyor.",
      ],
      de: [
        "Zwei Wochen vor dem vereinbarten Ende einer Paarung bekommen beide Seiten eine Erinnerung, den Abschluss zu planen — und der Mentor kann sie mit einem Klick direkt aus der E-Mail verlängern.",
        "Deine Aufmerksamkeitsliste zeigt jetzt Paarungen, die sich seltener treffen als vereinbart.",
      ],
    },
  },
  {
    version: '0.559.0-beta',
    date: '2026-10-30',
    time: '14:53',
    commit: '8250a64',
    highlights: {
      en: [
        "Partner programmes now have a public page on the marketing site: your texts, a commission table that always matches your plan, and buttons to apply, sign in, call or write to you.",
      ],
      tr: [
        "Partner programlarının artık marketing sitesinde herkese açık bir sayfası var: sizin metinleriniz, her zaman planınızla uyumlu bir komisyon tablosu ve başvuru, giriş, arama ve e-posta butonları.",
      ],
      de: [
        "Partnerprogramme haben jetzt eine öffentliche Seite auf der Marketing-Website: Ihre Texte, eine Provisionstabelle, die immer zu Ihrem Plan passt, und Schaltflächen zum Bewerben, Anmelden, Anrufen oder Schreiben.",
      ],
    },
  },
  {
    version: '0.558.0-beta',
    date: '2026-10-30',
    time: '14:53',
    commit: 'a191a4d',
    highlights: {
      en: [
        "Your partner account now shows your commission terms: the bands, the percent phase, the due days and the plan version, so you can check your own commissions.",
      ],
      tr: [
        "Partner hesabında artık komisyon koşulların görünüyor: kademeler, yüzde aşaması, vade günü ve plan sürümü; komisyonlarını kendin doğrulayabilirsin.",
      ],
      de: [
        "Ihr Partnerkonto zeigt jetzt Ihre Provisionsbedingungen: Staffeln, Prozentphase, Fälligkeitstage und Planversion – so können Sie Ihre Provisionen selbst prüfen.",
      ],
    },
  },
  {
    version: '0.557.1-beta',
    date: '2026-10-30',
    time: '14:53',
    commit: 'cd47c0f',
    highlights: {
      en: [
        "Turkish partner account: payouts made to you are now named \"Hak ediş ödemeleri\" and no longer share a name with customer payments.",
      ],
      tr: [
        "Partner hesabında sana yapılan ödemeler artık \"Hak ediş ödemeleri\" adıyla geçiyor; müşteri ödemeleriyle karışmıyor.",
      ],
      de: [
        "Türkisches Partnerkonto: Auszahlungen an Sie heißen jetzt \"Hak ediş ödemeleri\" und teilen sich keinen Namen mehr mit Kundenzahlungen.",
      ],
    },
  },
  {
    version: '0.557.0-beta',
    date: '2026-10-30',
    time: '14:53',
    commit: 'e77c53e',
    highlights: {
      en: [
        "Admins can now write their own registration, onboarding and profile questions in English, Turkish and German, preview them exactly as participants will see them, and publish new versions without losing earlier answers.",
      ],
      tr: [
        "Yöneticiler artık kayıt, başlangıç ve profil sorularını İngilizce, Türkçe ve Almanca olarak kendileri yazabiliyor, katılımcıların göreceği şekliyle önizleyebiliyor ve önceki cevapları kaybetmeden yeni sürümler yayınlayabiliyor.",
      ],
      de: [
        "Admins können jetzt eigene Fragen für Registrierung, Onboarding und Profil auf Englisch, Türkisch und Deutsch schreiben, sie genau so in der Vorschau sehen wie die Teilnehmenden und neue Versionen veröffentlichen, ohne frühere Antworten zu verlieren.",
      ],
    },
  },
  {
    version: '0.556.0-beta',
    date: '2026-10-30',
    time: '14:49',
    commit: '07249fb',
    highlights: {
      en: [
        "Images in announcements and newsletters can now be described, so screen-reader users hear what they show.",
      ],
      tr: [
        "Duyuru ve bültenlerdeki resimler artık tanımlanabiliyor; ekran okuyucu kullananlar resimde ne olduğunu duyuyor.",
      ],
      de: [
        "Bilder in Ankündigungen und Newslettern lassen sich jetzt beschreiben – Screenreader lesen vor, was sie zeigen.",
      ],
    },
  },
  {
    version: '0.555.0-beta',
    date: '2026-10-30',
    time: '14:46',
    commit: 'cb40d1f',
    highlights: {
      en: [
        "Single sign-on now keeps profiles up to date: department, title, location, your own attributes and the profile photo are refreshed from your identity provider at every sign-in.",
      ],
      tr: [
        "Tek oturum açma artık profilleri güncel tutuyor: departman, unvan, konum, size özel alanlar ve profil fotoğrafı her girişte kimlik sağlayıcınızdan yenileniyor.",
      ],
      de: [
        "Single Sign-on hält Profile jetzt aktuell: Abteilung, Position, Standort, Ihre eigenen Attribute und das Profilfoto werden bei jeder Anmeldung aus Ihrem Identitätsanbieter aktualisiert.",
      ],
    },
  },
  {
    version: '0.554.0-beta',
    date: '2026-10-30',
    time: '14:39',
    commit: 'cfa743a',
    highlights: {
      en: [
        "Matching rounds have a review board: see every proposed pair with its reasons, swap or lock pairs, find out why someone has no mentor, and publish the locked pairs in one confirmed step.",
      ],
      tr: [
        "Eşleştirme turlarının artık bir inceleme panosu var: önerilen her eşleşmeyi gerekçeleriyle görün, eşleşmeleri değiştirin veya kilitleyin, birinin neden mentoru olmadığını öğrenin ve kilitli eşleşmeleri tek onaylı adımda yayınlayın.",
      ],
      de: [
        "Matching-Runden haben jetzt ein Prüfboard: jedes vorgeschlagene Paar mit Begründung sehen, Paare tauschen oder sperren, herausfinden, warum jemand keinen Mentor hat, und die gesperrten Paare in einem bestätigten Schritt veröffentlichen.",
      ],
    },
  },
  {
    version: '0.552.0-beta',
    date: '2026-10-30',
    time: '14:24',
    commit: '3f555b8',
    highlights: {
      en: [
        "A pairing can now carry an agreed end date and meeting rhythm — set when it is created (or from your programme's defaults) and shown to the mentee on their portal.",
      ],
      tr: [
        "Bir eşleştirme artık üzerinde anlaşılan bir bitiş tarihi ve görüşme ritmi taşıyabiliyor — oluşturulurken (ya da programın varsayılanlarından) belirleniyor ve mentee'ye kendi portalında gösteriliyor.",
      ],
      de: [
        "Eine Paarung kann jetzt ein vereinbartes Enddatum und einen Treffrhythmus haben – beim Anlegen festgelegt (oder aus den Standards des Programms) und dem Mentee in seinem Portal angezeigt.",
      ],
    },
  },
  {
    version: '0.551.0-beta',
    date: '2026-10-30',
    time: '14:15',
    commit: 'b161bed',
    highlights: {
      en: [
        "Enterprise SSO over SAML can now sign its sign-in requests, accept encrypted assertions and refuse responses it never asked for — and a certificate change at the identity provider no longer interrupts sign-in.",
      ],
      tr: [
        "SAML ile kurumsal SSO artık giriş isteklerini imzalayabiliyor, şifreli assertion kabul ediyor ve istemediği yanıtları reddediyor — kimlik sağlayıcıdaki sertifika değişimi de artık girişi kesmiyor.",
      ],
      de: [
        "Enterprise-SSO per SAML kann Anmeldeanfragen jetzt signieren, verschlüsselte Assertions annehmen und Antworten ablehnen, die es nie angefordert hat — und ein Zertifikatswechsel beim Identity Provider unterbricht die Anmeldung nicht mehr.",
      ],
    },
  },
  {
    version: '0.549.1-beta',
    date: '2026-10-30',
    time: '14:01',
    commit: 'f5ad141',
    highlights: {
      en: [
        "The webhook event list on the integrations screen is now grouped by topic.",
      ],
      tr: [
        "Entegrasyonlar ekranındaki webhook olay listesi artık konuya göre gruplanıyor.",
      ],
      de: [
        "Die Webhook-Ereignisliste auf der Integrationsseite ist jetzt nach Themen gruppiert.",
      ],
    },
  },
  {
    version: '0.549.0-beta',
    date: '2026-10-30',
    time: '14:01',
    commit: 'd868b25',
    highlights: {
      en: [
        "Send an announcement to just the people it is for — by role, programme, stage, company or tag — now or at a time you choose, and see how many have read it.",
      ],
      tr: [
        "Duyuruyu yalnızca ilgili kişilere gönderin — role, programa, aşamaya, şirkete ya da etikete göre — hemen ya da seçtiğiniz bir zamanda; kaç kişinin okuduğunu görün.",
      ],
      de: [
        "Senden Sie eine Ankündigung nur an die Richtigen — nach Rolle, Programm, Phase, Unternehmen oder Tag —, sofort oder zu einem gewählten Zeitpunkt, und sehen Sie, wie viele sie gelesen haben.",
      ],
    },
  },
  {
    version: '0.548.1-beta',
    date: '2026-10-30',
    time: '13:58',
    commit: '3a6b88d',
    highlights: {
      en: [
        "A new organisation's \"Get started\" list no longer shows steps as done before you have done them.",
      ],
      tr: [
        "Yeni bir kuruluşun \"Başlarken\" listesi, adımları siz yapmadan tamamlanmış göstermiyor.",
      ],
      de: [
        "Die „Erste Schritte“-Liste einer neuen Organisation zeigt Schritte nicht mehr als erledigt, bevor Sie sie erledigt haben.",
      ],
    },
  },
  {
    version: '0.548.0-beta',
    date: '2026-10-30',
    time: '13:50',
    commit: '9655154',
    highlights: {
      en: [
        "Webhooks now fire when a weekly report is handed in, a document is added, a shared goal is completed and attendance is recorded.",
      ],
      tr: [
        "Webhook'lar artık haftalık rapor teslim edildiğinde, bir doküman eklendiğinde, paylaşılan bir hedef tamamlandığında ve katılım kaydedildiğinde tetikleniyor.",
      ],
      de: [
        "Webhooks werden jetzt ausgelöst, wenn ein Wochenbericht abgegeben, ein Dokument hinzugefügt, ein gemeinsames Ziel erreicht und die Anwesenheit erfasst wird.",
      ],
    },
  },
  {
    version: '0.547.0-beta',
    date: '2026-10-30',
    time: '13:47',
    commit: 'dabbe4c',
    highlights: {
      en: [
        "Organisations can now sign in with OpenID Connect (Microsoft Entra ID, Google Workspace, Okta) as well as SAML.",
      ],
      tr: [
        "Kurumlar artık SAML'in yanı sıra OpenID Connect ile (Microsoft Entra ID, Google Workspace, Okta) de giriş yapabiliyor.",
      ],
      de: [
        "Organisationen können sich jetzt neben SAML auch per OpenID Connect anmelden (Microsoft Entra ID, Google Workspace, Okta).",
      ],
    },
  },
  {
    version: '0.546.0-beta',
    date: '2026-10-30',
    time: '13:35',
    commit: '1b09933',
    highlights: {
      en: [
        "When you attach an image to a message you can now describe it, so people using a screen reader know what it shows.",
      ],
      tr: [
        "Bir mesaja resim eklediğinizde artık onu tanımlayabilirsiniz; ekran okuyucu kullananlar resimde ne olduğunu öğrenir.",
      ],
      de: [
        "Wenn Sie einer Nachricht ein Bild anhängen, können Sie es jetzt beschreiben – so erfahren Menschen mit Screenreader, was es zeigt.",
      ],
    },
  },
  {
    version: '0.545.0-beta',
    date: '2026-10-30',
    time: '13:31',
    commit: 'f02fd38',
    highlights: {
      en: [
        "Admins can run a matching round over everyone waiting for a mentor in one go: one proposal per person, mentor capacity respected within the round, and a reason for everyone who could not be placed.",
      ],
      tr: [
        "Yöneticiler mentor bekleyen herkes için tek seferde bir eşleştirme turu çalıştırabilir: kişi başına bir öneri, tur içinde mentor kapasitesine uyulur ve yerleştirilemeyen herkes için bir gerekçe gösterilir.",
      ],
      de: [
        "Admins können eine Matching-Runde für alle, die auf einen Mentor warten, in einem Durchgang ausführen: ein Vorschlag pro Person, die Mentorenkapazität wird innerhalb der Runde eingehalten, und für alle, die nicht vermittelt werden konnten, wird ein Grund angegeben.",
      ],
    },
  },
  {
    version: '0.544.0-beta',
    date: '2026-10-30',
    time: '13:29',
    commit: '606ee6b',
    highlights: {
      en: [
        "A mentorship request nobody answers now gets one reminder after a week and closes after 14 days, so the mentee can ask someone else; administrators can also withdraw a request with a reason the mentee sees.",
      ],
      tr: [
        "Yanıtlanmayan bir mentorluk talebi artık bir hafta sonra bir kez hatırlatılıyor ve 14 gün sonra kapanıyor, böylece mentee başka birine başvurabiliyor; yöneticiler de bir talebi mentee'nin göreceği bir gerekçeyle geri çekebiliyor.",
      ],
      de: [
        "Eine unbeantwortete Mentoring-Anfrage wird jetzt nach einer Woche einmal in Erinnerung gerufen und nach 14 Tagen geschlossen, damit der Mentee jemand anderen fragen kann; Administratoren können eine Anfrage außerdem mit einem Grund zurückziehen, den der Mentee sieht.",
      ],
    },
  },
  {
    version: '0.543.0-beta',
    date: '2026-10-30',
    time: '13:27',
    commit: '4edbbc2',
    highlights: {
      en: [
        "Companies can now add and remove their own webhooks on the API keys page.",
      ],
      tr: [
        "Şirketler artık kendi webhook'larını API anahtarları sayfasında ekleyip kaldırabiliyor.",
      ],
      de: [
        "Unternehmen können ihre eigenen Webhooks jetzt auf der Seite „API-Schlüssel“ hinzufügen und entfernen.",
      ],
    },
  },
  {
    version: '0.542.0-beta',
    date: '2026-10-30',
    time: '13:26',
    commit: '62e8904',
    highlights: {
      en: [
        "Choose when meeting reminders go out — for example a day and an hour before — for the whole programme, or per meeting, including no reminder at all.",
      ],
      tr: [
        "Toplantı hatırlatmalarının ne zaman gideceğini seçin — örneğin bir gün ve bir saat önce — tüm program için ya da toplantı bazında; hiç hatırlatma olmaması da dahil.",
      ],
      de: [
        "Legt fest, wann Besprechungserinnerungen verschickt werden – etwa einen Tag und eine Stunde vorher –, für das ganze Programm oder pro Besprechung, auch ganz ohne Erinnerung.",
      ],
    },
  },
  {
    version: '0.541.0-beta',
    date: '2026-10-30',
    time: '13:20',
    commit: '08f72af',
    highlights: {
      en: [
        "Companies can register their own webhooks for offers, interview requests and application updates — they only ever receive events about their own records.",
      ],
      tr: [
        "Şirketler teklifler, mülakat talepleri ve başvuru güncellemeleri için kendi webhook'larını kaydedebiliyor — yalnızca kendi kayıtlarıyla ilgili olayları alırlar.",
      ],
      de: [
        "Unternehmen können eigene Webhooks für Angebote, Interviewanfragen und Bewerbungsupdates registrieren — sie erhalten nur Ereignisse zu ihren eigenen Datensätzen.",
      ],
    },
  },
  {
    version: '0.540.2-beta',
    date: '2026-10-30',
    time: '13:19',
    commit: '5292ba3',
    highlights: {
      en: [
        "Signing up from an invitation no longer asks for your email address again, and offers take the position from the chosen requisition.",
      ],
      tr: [
        "Davetle kayıt olurken e-posta adresiniz tekrar sorulmuyor; teklifler pozisyonu seçilen iş talebinden alıyor.",
      ],
      de: [
        "Bei der Registrierung über eine Einladung wird die E-Mail-Adresse nicht mehr erneut abgefragt, und Angebote übernehmen die Position aus der gewählten Stellenanforderung.",
      ],
    },
  },
  {
    version: '0.540.0-beta',
    date: '2026-10-30',
    time: '13:14',
    commit: '598232e',
    highlights: {
      en: [
        "Affiliate settings have a new “Public programme page” section: write the page’s texts in English, Turkish and German and add the contact phone, e-mail and sign-up link.",
      ],
      tr: [
        "Affiliate ayarlarında yeni bir “Herkese açık program sayfası” bölümü var: sayfanın metinlerini İngilizce, Türkçe ve Almanca yazıp iletişim telefonunu, e-postasını ve kayıt linkini ekleyebilirsiniz.",
      ],
      de: [
        "Die Affiliate-Einstellungen haben einen neuen Bereich „Öffentliche Programmseite“: Texte auf Englisch, Türkisch und Deutsch pflegen und Telefon, E-Mail und Registrierungslink hinterlegen.",
      ],
    },
  },
  {
    version: '0.539.0-beta',
    date: '2026-10-30',
    time: '13:13',
    commit: '22a4474',
    highlights: {
      en: [
        "Organizations can now have a real Google Meet or Microsoft Teams room created automatically for each scheduled meeting, on the organizer's own connected calendar.",
      ],
      tr: [
        "Kurumlar artık planlanan her toplantı için, düzenleyenin kendi bağlı takviminde otomatik olarak gerçek bir Google Meet veya Microsoft Teams odası oluşturabilir.",
      ],
      de: [
        "Organisationen können jetzt für jedes geplante Meeting automatisch einen echten Google-Meet- oder Microsoft-Teams-Raum im verbundenen Kalender der organisierenden Person erstellen lassen.",
      ],
    },
  },
  {
    version: '0.538.0-beta',
    date: '2026-10-30',
    time: '13:07',
    commit: '6136473',
    highlights: {
      en: [
        "In your partner account, each commission now shows its type and the plan version it was calculated under, so you can check why it has that amount.",
      ],
      tr: [
        "Partner hesabında her komisyon artık türünü ve hesaplandığı plan sürümünü gösteriyor; tutarın neden o olduğunu kendin kontrol edebilirsin.",
      ],
      de: [
        "In Ihrem Partnerkonto zeigt jede Provision jetzt ihre Art und die Planversion, nach der sie berechnet wurde – so können Sie die Höhe selbst nachvollziehen.",
      ],
    },
  },
  {
    version: '0.537.0-beta',
    date: '2026-10-29',
    time: '12:58',
    commit: '388d392',
    highlights: {
      en: [
        "The trust page now offers a data processing agreement template, the record of processing activities, a DPIA starter and a plain description of how long data is kept and how it is exported and deleted.",
      ],
      tr: [
        "Güven sayfası artık bir veri işleme sözleşmesi şablonu, işleme faaliyetleri kaydı, bir etki değerlendirmesi başlangıcı ve verinin ne kadar saklandığını, nasıl dışa aktarılıp silindiğini anlatan bir açıklama sunuyor.",
      ],
      de: [
        "Die Trust-Seite bietet jetzt eine Vorlage für den Auftragsverarbeitungsvertrag, das Verzeichnis von Verarbeitungstätigkeiten, eine Ausgangsbasis für die Datenschutz-Folgenabschätzung und eine klare Beschreibung, wie lange Daten aufbewahrt und wie sie exportiert und gelöscht werden.",
      ],
    },
  },
  {
    version: '0.536.0-beta',
    date: '2026-10-29',
    time: '12:31',
    commit: '6318932',
    highlights: {
      en: [
        "Choose per kind of notification whether it shows in the app, arrives by e-mail or as a push on your phone — and set quiet hours: e-mails and pushes raised then wait until they end. Admins can also set days the programme is closed.",
      ],
      tr: [
        "Her bildirim türü için uygulamada mı görüneceğini, e-postayla mı yoksa telefonunuza push olarak mı geleceğini seçin — ve sessiz saatler belirleyin: o aralıkta oluşan e-posta ve push'lar aralık bitene kadar bekler. Yöneticiler programın kapalı olduğu günleri de tanımlayabilir.",
      ],
      de: [
        "Legen Sie je Benachrichtigungsart fest, ob sie in der App, per E-Mail oder als Push auf Ihr Telefon kommt — und richten Sie Ruhezeiten ein: E-Mails und Pushes aus dieser Zeit warten, bis sie endet. Admins können zudem Tage festlegen, an denen das Programm geschlossen ist.",
      ],
    },
  },
  {
    version: '0.535.0-beta',
    date: '2026-10-29',
    time: '11:13',
    commit: 'd5d5bb7',
    highlights: {
      en: [
        "Plan limits for admin seats, companies and programmes now apply when you add one more — with an upgrade prompt that says which limit you reached. Inviting mentors and mentees is never limited.",
      ],
      tr: [
        "Yönetici koltuğu, şirket ve program için paket sınırları artık bir tane daha eklerken uygulanıyor — hangi sınıra ulaştığınızı söyleyen bir yükseltme kutusuyla. Mentor ve mentee davet etmek hiçbir zaman sınırlanmaz.",
      ],
      de: [
        "Planlimits für Admin-Plätze, Unternehmen und Programme greifen jetzt, wenn Sie ein weiteres hinzufügen — mit einem Upgrade-Hinweis, welches Limit erreicht ist. Mentor:innen und Mentees einzuladen ist nie begrenzt.",
      ],
    },
  },
  {
    version: '0.534.0-beta',
    date: '2026-10-29',
    time: '11:13',
    commit: '617e3df',
    highlights: {
      en: [
        "Companies have a new \"API keys\" page: create a time-limited key for their requisitions, offers and interview requests, copy it once, and revoke it any time.",
      ],
      tr: [
        "Şirketlerin yeni bir \"API anahtarları\" sayfası var: iş talepleri, teklifler ve mülakat talepleri için süreli bir anahtar oluşturun, bir kez kopyalayın ve istediğiniz zaman iptal edin.",
      ],
      de: [
        "Unternehmen haben eine neue Seite „API-Schlüssel“: befristete Schlüssel für Stellen, Angebote und Interviewanfragen erstellen, einmal kopieren und jederzeit widerrufen.",
      ],
    },
  },
  {
    version: '0.533.0-beta',
    date: '2026-10-29',
    time: '11:07',
    commit: '99b4524',
    highlights: {
      en: [
        "Every pairing now keeps an audit record: the score and rules at the moment of the decision, who decided, whether they deviated from the suggested ranking, and their note.",
      ],
      tr: [
        "Her eşleştirme artık bir denetim kaydı tutuyor: karar anındaki skor ve kurallar, kararı kimin verdiği, önerilen sıralamadan sapılıp sapılmadığı ve karar notu.",
      ],
      de: [
        "Jede Paarung hat jetzt einen Prüfdatensatz: Score und Regeln zum Zeitpunkt der Entscheidung, wer entschieden hat, ob vom vorgeschlagenen Ranking abgewichen wurde, und die Notiz dazu.",
      ],
    },
  },
  {
    version: '0.532.0-beta',
    date: '2026-10-29',
    time: '11:05',
    commit: 'caeaabf',
    highlights: {
      en: [
        "Connect your Microsoft 365 / Outlook calendar on your account page — meetings appear there, move when they move and disappear when they are cancelled. Available once your organisation's operator switches it on.",
      ],
      tr: [
        "Hesap sayfandan Microsoft 365 / Outlook takvimini bağla — toplantılar orada görünür, taşınınca taşınır, iptal edilince kaybolur. Kurulumu yöneten kişi açtığında kullanılabilir.",
      ],
      de: [
        "Verbinde deinen Microsoft-365-/Outlook-Kalender auf deiner Kontoseite — Meetings erscheinen dort, wandern mit, wenn sie sich verschieben, und verschwinden, wenn sie abgesagt werden. Verfügbar, sobald der Betreiber es einschaltet.",
      ],
    },
  },
  {
    version: '0.531.0-beta',
    date: '2026-10-29',
    time: '11:02',
    commit: '3d30e7e',
    highlights: {
      en: [
        "Stage deadlines can now count business days: choose your working days and a holiday calendar, and a 3-day deadline started on Thursday is due on Tuesday, not Sunday.",
      ],
      tr: [
        "Aşama son tarihleri artık iş günü sayabilir: çalışma günlerinizi ve bir tatil takvimi seçin; perşembe başlayan 3 günlük bir süre pazar değil salı günü dolar.",
      ],
      de: [
        "Phasenfristen können jetzt in Arbeitstagen zählen: Arbeitstage und einen Feiertagskalender wählen – eine am Donnerstag begonnene 3-Tage-Frist ist am Dienstag fällig, nicht am Sonntag.",
      ],
    },
  },
  {
    version: '0.530.0-beta',
    date: '2026-10-29',
    time: '11:01',
    commit: '0b5e8ac',
    highlights: {
      en: [
        "Companies can now create their own API keys for their requisitions, offers and interview requests — no admin needed, always time-limited, and never reaching beyond the company's own records.",
      ],
      tr: [
        "Şirketler artık iş talepleri, teklifleri ve mülakat talepleri için kendi API anahtarlarını oluşturabiliyor — admin gerekmeden, her zaman süreli ve asla şirketin kendi kayıtlarının dışına çıkmadan.",
      ],
      de: [
        "Unternehmen können jetzt eigene API-Schlüssel für ihre Stellen, Angebote und Interviewanfragen erstellen — ohne Admin, immer befristet und nie über die eigenen Datensätze hinaus.",
      ],
    },
  },
  {
    version: '0.528.0-beta',
    date: '2026-10-29',
    time: '10:55',
    commit: 'dd9581e',
    highlights: {
      en: [
        "Organisations using Microsoft Teams can now find their people automatically too: each person still confirms their own link.",
      ],
      tr: [
        "Microsoft Teams kullanan organizasyonlar da artık kişilerini otomatik bulabiliyor; her kişi kendi bağlantısını yine kendisi onaylıyor.",
      ],
      de: [
        "Organisationen mit Microsoft Teams können ihre Personen jetzt ebenfalls automatisch finden: Jede Person bestätigt ihre Verknüpfung weiterhin selbst.",
      ],
    },
  },
  {
    version: '0.527.0-beta',
    date: '2026-10-29',
    time: '10:46',
    commit: '1461d77',
    highlights: {
      en: [
        "When an organisation removes the Microsoft Teams app, it is now switched off here automatically too.",
      ],
      tr: [
        "Bir organizasyon Microsoft Teams uygulamasını kaldırdığında, uygulama artık burada da otomatik olarak kapatılıyor.",
      ],
      de: [
        "Wenn eine Organisation die Microsoft-Teams-App entfernt, wird sie jetzt auch hier automatisch abgeschaltet.",
      ],
    },
  },
  {
    version: '0.526.0-beta',
    date: '2026-10-29',
    time: '10:42',
    commit: '82eb592',
    highlights: {
      en: [
        "Mentor suggestions now show a transparent score with the rules behind it — on candidate cards and in the mentorship request queue, where a request's preferred field counts too.",
      ],
      tr: [
        "Mentor önerileri artık arkasındaki kurallarla birlikte şeffaf bir skor gösteriyor — aday kartlarında ve mentorluk istek kuyruğunda; kuyrukta isteğin tercih edilen alanı da hesaba katılıyor.",
      ],
      de: [
        "Mentor:innen-Vorschläge zeigen jetzt einen nachvollziehbaren Score mit den Regeln dahinter — auf Kandidatenkarten und in der Warteschlange der Mentoring-Anfragen, wo auch das gewünschte Fachgebiet einer Anfrage zählt.",
      ],
    },
  },
  {
    version: '0.525.0-beta',
    date: '2026-10-29',
    time: '10:38',
    commit: 'abcd729',
    highlights: {
      en: [
        "The developer page now hands out a read-only sandbox key on the public demo, so you can try the API against synthetic data without an account.",
      ],
      tr: [
        "Geliştirici sayfası artık herkese açık demoda salt okunur bir sandbox anahtarı veriyor; API’yi hesap açmadan sentetik veriyle deneyebilirsiniz.",
      ],
      de: [
        "Die Entwicklerseite gibt auf der öffentlichen Demo jetzt einen schreibgeschützten Sandbox-Schlüssel aus, damit Sie die API ohne Konto mit synthetischen Daten testen können.",
      ],
    },
  },
  {
    version: '0.524.2-beta',
    date: '2026-10-29',
    time: '10:37',
    commit: 'a24ef71',
    highlights: {
      en: [
        "Certificates and reference letters can now be generated for names with Turkish letters.",
      ],
      tr: [
        "Türkçe karakter içeren isimler için sertifika ve referans mektubu artık sorunsuz oluşturuluyor.",
      ],
      de: [
        "Zertifikate und Referenzschreiben lassen sich jetzt auch für Namen mit türkischen Buchstaben erstellen.",
      ],
    },
  },
  {
    version: '0.524.0-beta',
    date: '2026-10-29',
    time: '10:36',
    commit: '9ea4239',
    highlights: {
      en: [
        "If your organisation uses Slack, you can confirm your Slack account on your account page to get notifications there too — and disconnect it at any time.",
      ],
      tr: [
        "Organizasyonunuz Slack kullanıyorsa, bildirimleri orada da almak için hesap sayfanızdan Slack hesabınızı onaylayabilir ve dilediğiniz zaman bağlantıyı kaldırabilirsiniz.",
      ],
      de: [
        "Wenn Ihre Organisation Slack nutzt, können Sie Ihr Slack-Konto auf Ihrer Kontoseite bestätigen, um Benachrichtigungen auch dort zu erhalten — und es jederzeit trennen.",
      ],
    },
  },
  {
    version: '0.523.0-beta',
    date: '2026-10-29',
    time: '10:34',
    commit: 'dc2446d',
    highlights: {
      en: [
        "Your phone now tells you when an offer arrives — and the groundwork is laid for meeting, stage and support pushes.",
      ],
      tr: [
        "Bir teklif geldiğinde artık telefonun da haber veriyor — toplantı, aşama ve destek bildirimleri için de altyapı hazır.",
      ],
      de: [
        "Dein Handy meldet sich jetzt, wenn ein Angebot eintrifft — die Grundlage für Push zu Terminen, Phasen und Support-Antworten ist gelegt.",
      ],
    },
  },
  {
    version: '0.522.0-beta',
    date: '2026-10-29',
    time: '10:32',
    commit: 'fb968ce',
    highlights: {
      en: [
        "Webhooks now fire when a pairing is paused, resumed, ended, reopened, handed to another mentor, re-matched or won back.",
      ],
      tr: [
        "Webhook'lar artık bir eşleşme duraklatıldığında, sürdürüldüğünde, sonlandırıldığında, yeniden açıldığında, başka bir mentöre devredildiğinde, yeniden eşleştirildiğinde veya geri kazanıldığında tetikleniyor.",
      ],
      de: [
        "Webhooks werden jetzt ausgelöst, wenn eine Begleitung pausiert, fortgesetzt, beendet, wieder geöffnet, an einen anderen Mentor übergeben, neu zugeordnet oder zurückgewonnen wird.",
      ],
    },
  },
  {
    version: '0.521.0-beta',
    date: '2026-10-29',
    time: '10:24',
    commit: '0e5f402',
    highlights: {
      en: [
        "Admins can now add the Slack or Microsoft Teams app to their organisation from the integrations page, and an app removed on Slack's side is switched off here automatically.",
      ],
      tr: [
        "Yöneticiler artık Slack veya Microsoft Teams uygulamasını entegrasyonlar sayfasından organizasyonlarına ekleyebiliyor; Slack tarafında kaldırılan uygulama burada otomatik olarak kapatılıyor.",
      ],
      de: [
        "Admins können die Slack- oder Microsoft-Teams-App jetzt über die Integrationsseite zu ihrer Organisation hinzufügen, und eine auf Slack-Seite entfernte App wird hier automatisch abgeschaltet.",
      ],
    },
  },
  {
    version: '0.520.0-beta',
    date: '2026-10-29',
    time: '10:20',
    commit: '5e0a6c8',
    highlights: {
      en: [
        "New developer page: the public API and signed webhooks are documented for everyone, with every endpoint, error type and event, a signature check you can copy, and a written deprecation policy.",
      ],
      tr: [
        "Yeni geliştirici sayfası: herkese açık API ve imzalı webhook’lar artık herkes için belgelenmiş — her uç nokta, hata türü ve olay, kopyalanabilir bir imza doğrulaması ve yazılı bir kullanımdan kaldırma politikasıyla.",
      ],
      de: [
        "Neue Entwicklerseite: Die öffentliche API und die signierten Webhooks sind jetzt für alle dokumentiert — mit jedem Endpunkt, Fehlertyp und Ereignis, einer kopierbaren Signaturprüfung und einer schriftlichen Deprecation-Regel.",
      ],
    },
  },
  {
    version: '0.519.0-beta',
    date: '2026-10-29',
    time: '10:15',
    commit: 'b7297a5',
    highlights: {
      en: [
        "Affiliate programme: saving the commission plan is instant even for large programmes — partners are re-evaluated in the background, and the settings show the progress.",
      ],
      tr: [
        "Affiliate programı: komisyon planını kaydetmek büyük programlarda da anında biter — partnerler arka planda yeniden değerlendiriliyor, ilerleme ayarlarda görünüyor.",
      ],
      de: [
        "Partnerprogramm: Das Speichern des Provisionsplans ist auch bei großen Programmen sofort erledigt – die Partner werden im Hintergrund neu bewertet, der Fortschritt steht in den Einstellungen.",
      ],
    },
  },
  {
    version: '0.518.0-beta',
    date: '2026-10-29',
    time: '10:14',
    commit: '2150eef',
    highlights: {
      en: [
        "Operators can prepare the permanent deletion of an archived organization in two confirmed steps with a waiting period; the feature stays switched off until a deployment explicitly enables it.",
      ],
      tr: [
        "Operatörler, arşivlenmiş bir organizasyonun kalıcı silinmesini bekleme süreli iki onaylı adımda hazırlayabiliyor; özellik bir kurulum açıkça etkinleştirene kadar kapalı kalıyor.",
      ],
      de: [
        "Betreiber können die endgültige Löschung einer archivierten Organisation in zwei bestätigten Schritten mit Wartezeit vorbereiten; die Funktion bleibt ausgeschaltet, bis eine Installation sie ausdrücklich aktiviert.",
      ],
    },
  },
  {
    version: '0.517.0-beta',
    date: '2026-10-29',
    time: '10:02',
    commit: '951e2a5',
    highlights: {
      en: [
        "Offers now come with an offer letter from your own template: candidates read it on their offer card, download it as a PDF and accept it with a recorded click.",
      ],
      tr: [
        "Teklifler artık kendi şablonunuzdan üretilen bir teklif mektubuyla geliyor: aday mektubu teklif kartında okuyor, PDF olarak indiriyor ve kayıtlı bir tıklamayla kabul ediyor.",
      ],
      de: [
        "Angebote kommen jetzt mit einem Angebotsschreiben aus eurer eigenen Vorlage: Kandidat:innen lesen es auf ihrer Angebotskarte, laden es als PDF herunter und nehmen es mit einem protokollierten Klick an.",
      ],
    },
  },
  {
    version: '0.516.0-beta',
    date: '2026-10-29',
    time: '02:16',
    commit: '5ebf9f1',
    highlights: {
      en: [
        "New skills-gap report in analytics: see which skills your open, hiring positions need that your talent pool lacks — per cohort, exportable.",
      ],
      tr: [
        "Analitikte yeni beceri açığı raporu: açık, işe alım yapan pozisyonlarının istediği ama yetenek havuzunda eksik olan becerileri gör — döneme göre, dışa aktarılabilir.",
      ],
      de: [
        "Neuer Skill-Lücken-Bericht in der Analyse: Sieh, welche Skills deine offenen Stellen brauchen, die deinem Talent-Pool fehlen — je Kohorte, exportierbar.",
      ],
    },
  },
  {
    version: '0.515.0-beta',
    date: '2026-10-29',
    time: '02:14',
    commit: 'b9d8fb4',
    highlights: {
      en: [
        "Edit the notification e-mails in your own words, per language — with a live preview, a test to yourself and a one-click reset.",
      ],
      tr: [
        "Bildirim e-postalarını her dil için kendi kelimelerinizle düzenleyin — canlı önizleme, kendinize test ve tek tıkla sıfırlama ile.",
      ],
      de: [
        "Bearbeiten Sie die Benachrichtigungs-E-Mails in Ihren eigenen Worten, je Sprache — mit Live-Vorschau, Test an sich selbst und Zurücksetzen per Klick.",
      ],
    },
  },
  {
    version: '0.514.0-beta',
    date: '2026-10-29',
    time: '02:10',
    commit: '2322215',
    highlights: {
      en: [
        "Organization admins and operators can download a complete export of an organization's data as one JSON file — passwords, keys and other credentials are left out.",
      ],
      tr: [
        "Organizasyon yöneticileri ve operatörler artık bir organizasyonun tüm verisini tek bir JSON dosyası olarak indirebiliyor — parolalar, anahtarlar ve diğer kimlik bilgileri dahil edilmiyor.",
      ],
      de: [
        "Organisations-Admins und Betreiber können jetzt einen vollständigen Export der Daten einer Organisation als eine JSON-Datei herunterladen — Passwörter, Schlüssel und andere Zugangsdaten sind ausgenommen.",
      ],
    },
  },
  {
    version: '0.513.0-beta',
    date: '2026-10-29',
    time: '02:08',
    commit: '1f19477',
    highlights: {
      en: [
        "Mentors with free capacity can now offer to mentor someone — but only mentees who switched on “mentors may offer to mentor me” can receive an offer.",
      ],
      tr: [
        "Boş kapasitesi olan mentorlar artık birine mentorluk teklif edebilir — ama yalnızca “mentorlar bana mentorluk teklif edebilir” seçeneğini açan mentee'ler teklif alabilir.",
      ],
      de: [
        "Mentorinnen und Mentoren mit freier Kapazität können jetzt jemandem ein Mentoring anbieten – aber nur Mentees, die „Mentoren dürfen mir ein Mentoring anbieten“ eingeschaltet haben.",
      ],
    },
  },
  {
    version: '0.512.0-beta',
    date: '2026-10-29',
    time: '02:05',
    commit: '78083ba',
    highlights: {
      en: [
        "Webhooks now fire when a company requests an interview, when the request is approved or declined, and when a company flags, shortlists or passes on a candidate.",
      ],
      tr: [
        "Webhook'lar artık bir şirket mülakat talep ettiğinde, talep onaylandığında veya reddedildiğinde ve bir şirket bir adayı işaretlediğinde, kısa listeye aldığında veya elediğinde tetikleniyor.",
      ],
      de: [
        "Webhooks werden jetzt ausgelöst, wenn ein Unternehmen ein Interview anfragt, die Anfrage genehmigt oder abgelehnt wird und wenn ein Unternehmen einen Kandidaten markiert, auf die Shortlist setzt oder absagt.",
      ],
    },
  },
  {
    version: '0.510.0-beta',
    date: '2026-10-29',
    time: '02:04',
    commit: 'ec856bb',
    highlights: {
      en: [
        "Affiliate programme: the Overview tab now shows your partners, customers, commission totals and the latest payout, with shortcuts to the commissions waiting for you — and the setup steps while the programme is new.",
      ],
      tr: [
        "Affiliate programı: Genel bakış sekmesi artık partnerleri, müşterileri, komisyon toplamlarını ve son payout'u gösteriyor; onay bekleyen komisyonlara kısayol var, yeni bir programda ise kurulum adımları görünüyor.",
      ],
      de: [
        "Partnerprogramm: Die Übersicht zeigt jetzt Partner, Kunden, Provisionssummen und die letzte Auszahlung, mit Abkürzungen zu den offenen Provisionen – und die Einrichtungsschritte, solange das Programm neu ist.",
      ],
    },
  },
  {
    version: '0.509.0-beta',
    date: '2026-10-29',
    time: '02:04',
    commit: 'e118b68',
    highlights: {
      en: [
        "When someone says a Slack or Teams message never arrived, admins can now see each recent delivery with its outcome and reason, and resend a failed one.",
      ],
      tr: [
        "Biri Slack veya Teams mesajının gelmediğini söylediğinde yöneticiler artık her son teslimatı sonucu ve sebebiyle görebiliyor ve başarısız olanı yeniden gönderebiliyor.",
      ],
      de: [
        "Wenn jemand sagt, eine Slack- oder Teams-Nachricht sei nie angekommen, sehen Admins jetzt jede letzte Zustellung mit Ergebnis und Grund und können eine fehlgeschlagene erneut senden.",
      ],
    },
  },
  {
    version: '0.508.0-beta',
    date: '2026-10-29',
    time: '02:02',
    commit: '42d07e8',
    highlights: {
      en: [
        "New public status page: see whether the platform is up, how it did over the last 90 days and any incidents — linked from the footer.",
      ],
      tr: [
        "Yeni herkese açık durum sayfası: platformun şu an çalışıp çalışmadığını, son 90 gündeki erişilebilirliğini ve olayları görün — alt bilgiden bağlantılı.",
      ],
      de: [
        "Neue öffentliche Statusseite: ob die Plattform erreichbar ist, wie sie in den letzten 90 Tagen lief und welche Vorfälle es gab — im Footer verlinkt.",
      ],
    },
  },
  {
    version: '0.507.0-beta',
    date: '2026-10-29',
    time: '01:57',
    commit: '5acb8b8',
    highlights: {
      en: [
        "The privacy notice and the AI page now explain how applicants are ranked for companies, what an AI may see, and that a person makes every decision.",
      ],
      tr: [
        "Gizlilik bildirimi ve yapay zekâ sayfası artık başvuranların şirketler için nasıl sıralandığını, yapay zekânın neyi görebileceğini ve her kararı bir insanın verdiğini açıklıyor.",
      ],
      de: [
        "Die Datenschutzerklärung und die KI-Seite erklären jetzt, wie Bewerbungen für Unternehmen sortiert werden, was eine KI sehen darf und dass jede Entscheidung ein Mensch trifft.",
      ],
    },
  },
  {
    version: '0.506.1-beta',
    date: '2026-10-29',
    time: '01:57',
    commit: '08210f8',
    highlights: {
      en: [
        "Participants who reach the project limit now see a plain \"no new projects right now\" message, and your admins are told why.",
      ],
      tr: [
        "Proje sınırına ulaşan katılımcılar artık sade bir \"şu anda yeni proje oluşturulamıyor\" mesajı görüyor; nedeni yöneticilerinize bildiriliyor.",
      ],
      de: [
        "Teilnehmende, die das Projektlimit erreichen, sehen jetzt einen schlichten Hinweis „derzeit keine neuen Projekte“, und Ihre Admins erfahren den Grund.",
      ],
    },
  },
  {
    version: '0.506.0-beta',
    date: '2026-10-29',
    time: '01:55',
    commit: '0874114',
    highlights: {
      en: [
        "Webhooks now follow every offer: sent, withdrawn, accepted, declined or expired — and when an accepted offer fills a requisition.",
      ],
      tr: [
        "Webhook'lar artık her teklifi izliyor: gönderildi, geri çekildi, kabul edildi, reddedildi veya süresi doldu — ve kabul edilen bir teklif bir iş talebini doldurduğunda.",
      ],
      de: [
        "Webhooks begleiten jetzt jedes Angebot: gesendet, zurückgezogen, angenommen, abgelehnt oder abgelaufen — und wenn ein angenommenes Angebot eine Stelle besetzt.",
      ],
    },
  },
  {
    version: '0.505.0-beta',
    date: '2026-10-29',
    time: '01:55',
    commit: 'a5f1381',
    highlights: {
      en: [
        "Operators can now rename an organization, change its address slug, and archive it: an archived organization's people can no longer sign in or receive mail, and everything comes back when it is unarchived.",
      ],
      tr: [
        "Operatörler artık bir organizasyonun adını ve slug’ını değiştirebiliyor ve onu arşivleyebiliyor: arşivli bir organizasyonun kişileri giriş yapamaz ve e-posta almaz; arşivden çıkarıldığında her şey geri gelir.",
      ],
      de: [
        "Betreiber können eine Organisation jetzt umbenennen, ihren Slug ändern und sie archivieren: Personen einer archivierten Organisation können sich nicht mehr anmelden und erhalten keine E-Mails; nach Aufhebung der Archivierung ist alles wieder da.",
      ],
    },
  },
  {
    version: '0.504.0-beta',
    date: '2026-10-29',
    time: '01:54',
    commit: 'c027909',
    highlights: {
      en: [
        "Write your own reminders under Nudges: pick who gets them and when, preview exactly who a rule would reach before switching it on, and see what it sent.",
      ],
      tr: [
        "Hatırlatmalar bölümünde kendi hatırlatmalarınızı yazın: kime ve ne zaman gideceğini seçin, bir kuralı açmadan önce tam olarak kime ulaşacağını önizleyin ve neler gönderdiğini görün.",
      ],
      de: [
        "Schreiben Sie unter „Erinnerungen“ Ihre eigenen Erinnerungen: wählen Sie, wer sie wann bekommt, sehen Sie vor dem Einschalten genau, wen eine Regel erreicht, und was sie gesendet hat.",
      ],
    },
  },
  {
    version: '0.503.2-beta',
    date: '2026-10-29',
    time: '01:51',
    commit: '0d8c795',
    highlights: {
      en: [
        "Affiliate import: the file pickers now speak the app's language and match light and dark mode.",
      ],
      tr: [
        "Affiliate içe aktarma: dosya seçiciler artık uygulamanın dilinde ve açık/koyu temaya uyumlu.",
      ],
      de: [
        "Affiliate-Import: Die Dateiauswahl spricht jetzt die Sprache der App und passt zum hellen und dunklen Design.",
      ],
    },
  },
  {
    version: '0.503.0-beta',
    date: '2026-10-29',
    time: '01:50',
    commit: '9d8d358',
    highlights: {
      en: [
        "The privacy notice now says exactly what deleting your account removes. After an account is deleted, the few records kept by law are themselves removed once their legal period is over.",
      ],
      tr: [
        "Gizlilik metni artık hesabınızı sildiğinizde neyin silindiğini açıkça söylüyor. Hesap silindikten sonra yasa gereği tutulan birkaç kayıt da yasal süreleri dolunca kendiliğinden siliniyor.",
      ],
      de: [
        "Die Datenschutzerklärung sagt jetzt genau, was beim Löschen Ihres Kontos entfernt wird. Die wenigen nach dem Löschen gesetzlich aufbewahrten Datensätze werden nach Ablauf ihrer Frist ebenfalls automatisch entfernt.",
      ],
    },
  },
  {
    version: '0.502.0-beta',
    date: '2026-10-29',
    time: '01:50',
    commit: 'd1555d3',
    highlights: {
      en: [
        "A company's open positions now come only from its requisitions — the company form links straight to them instead of keeping a separate list.",
      ],
      tr: [
        "Bir firmanın açık pozisyonları artık yalnızca iş taleplerinden geliyor — firma formu ayrı bir liste tutmak yerine doğrudan onlara bağlanıyor.",
      ],
      de: [
        "Die offenen Stellen eines Unternehmens kommen jetzt nur noch aus seinen Stellenanforderungen – das Unternehmensformular verlinkt direkt dorthin, statt eine eigene Liste zu führen.",
      ],
    },
  },
  {
    version: '0.501.0-beta',
    date: '2026-10-29',
    time: '01:49',
    commit: '04b2c2f',
    highlights: {
      en: [
        "Your own words now reach e-mails too, can differ per programme, and you can preview them before saving.",
      ],
      tr: [
        "Kendi kelimeleriniz artık e-postalarda da görünür, programa göre farklılaşabilir ve kaydetmeden önce önizlenebilir.",
      ],
      de: [
        "Ihre eigenen Begriffe erscheinen jetzt auch in E-Mails, können je Programm abweichen und lassen sich vor dem Speichern in der Vorschau prüfen.",
      ],
    },
  },
  {
    version: '0.500.0-beta',
    date: '2026-10-29',
    time: '01:48',
    commit: '20bc003',
    highlights: {
      en: [
        "When a place opens up in a full group session, the first person on the waitlist now also gets an e-mail — and everyone registered is e-mailed if the session is cancelled.",
      ],
      tr: [
        "Dolu bir grup oturumunda yer açılınca yedek listedeki ilk kişiye artık e-posta da gidiyor; oturum iptal edilirse kayıtlı herkese e-posta gönderiliyor.",
      ],
      de: [
        "Wird in einer vollen Gruppensitzung ein Platz frei, bekommt die erste Person auf der Warteliste jetzt auch eine E-Mail — und alle Angemeldeten werden per E-Mail informiert, wenn die Sitzung abgesagt wird.",
      ],
    },
  },
  {
    version: '0.499.0-beta',
    date: '2026-10-29',
    time: '01:48',
    commit: '492b3f8',
    highlights: {
      en: [
        "A brand-new organization now opens on a three-step guide to its first mentor–mentee pair instead of empty lists.",
      ],
      tr: [
        "Yeni açılan bir organizasyon artık boş listeler yerine ilk mentor–mentee eşleşmesine giden üç adımlık bir rehberle açılıyor.",
      ],
      de: [
        "Eine neue Organisation öffnet jetzt mit einer Drei-Schritte-Anleitung zum ersten Mentor–Mentee-Paar statt mit leeren Listen.",
      ],
    },
  },
  {
    version: '0.498.1-beta',
    date: '2026-10-29',
    time: '01:47',
    commit: '25ae422',
    highlights: {
      en: [
        "Dark mode: message reactions, the AI draft panels and the onboarding steps no longer show as pale boxes with unreadable text.",
      ],
      tr: [
        "Karanlık mod: mesaj tepkileri, yapay zekâ taslak panelleri ve kayıt adımları artık okunamayan yazılı açık renkli kutular olarak görünmüyor.",
      ],
      de: [
        "Dunkelmodus: Nachrichtenreaktionen, die KI-Entwurfsfelder und die Onboarding-Schritte erscheinen nicht mehr als helle Kästen mit unlesbarem Text.",
      ],
    },
  },
  {
    version: '0.498.0-beta',
    date: '2026-10-29',
    time: '01:46',
    commit: '8447dfa',
    highlights: {
      en: [
        "New public ROI calculator: build your business case with your own numbers, see every step of the arithmetic and our published price beside the result — no sign-up.",
      ],
      tr: [
        "Yeni herkese açık yatırım getirisi hesaplayıcı: kendi rakamlarınızla iş gerekçenizi kurun, hesabın her adımını ve yayımlanmış fiyatımızı sonucun yanında görün — kayıt gerekmez.",
      ],
      de: [
        "Neuer öffentlicher ROI-Rechner: Bauen Sie Ihren Business Case mit Ihren eigenen Zahlen, sehen Sie jeden Rechenschritt und unseren veröffentlichten Preis neben dem Ergebnis — ohne Anmeldung.",
      ],
    },
  },
  {
    version: '0.497.0-beta',
    date: '2026-10-29',
    time: '01:46',
    commit: '071a0f1',
    highlights: {
      en: [
        "Companies now see a short written reason beside each applicant explaining how they fit the role — and, with the AI package, can have the top applicants' reasons written by AI. A person makes every decision.",
      ],
      tr: [
        "Şirketler artık her başvuranın yanında role nasıl uyduğunu açıklayan kısa bir gerekçe görüyor; AI paketiyle en üstteki adayların gerekçelerini yapay zekâya yazdırabiliyor. Her kararı bir insan veriyor.",
      ],
      de: [
        "Unternehmen sehen jetzt neben jeder Bewerbung eine kurze Begründung, wie sie zur Stelle passt — mit dem KI-Paket lassen sich die Begründungen der besten Bewerbungen von KI schreiben. Jede Entscheidung trifft ein Mensch.",
      ],
    },
  },
  {
    version: '0.496.0-beta',
    date: '2026-10-29',
    time: '01:46',
    commit: '837e025',
    highlights: {
      en: [
        "Admins can see which Slack or Teams workspace is connected, who installed it and what it may do, switch it off without uninstalling, and uninstall it so its access is revoked and nothing is left behind.",
      ],
      tr: [
        "Yöneticiler hangi Slack veya Teams çalışma alanının bağlı olduğunu, kimin kurduğunu ve neye izni olduğunu görebilir; kaldırmadan kapatabilir ve kaldırdığında erişim iptal edilir, geride hiçbir şey kalmaz.",
      ],
      de: [
        "Admins sehen, welcher Slack- oder Teams-Workspace verbunden ist, wer ihn installiert hat und was er darf, können ihn abschalten, ohne ihn zu deinstallieren, und ihn so deinstallieren, dass der Zugriff widerrufen wird und nichts zurückbleibt.",
      ],
    },
  },
  {
    version: '0.494.1-beta',
    date: '2026-10-29',
    time: '01:45',
    commit: '78d2bd3',
    highlights: {
      en: [
        "The operations console now appears in the menu for the default organization's admins too, and links to the error tracker when one is set up.",
      ],
      tr: [
        "Operasyon konsolu artık varsayılan kurumun yöneticilerinin menüsünde de görünüyor ve kuruluysa hata izleyiciye bağlantı veriyor.",
      ],
      de: [
        "Die Betriebskonsole erscheint jetzt auch im Menü der Admins der Standardorganisation und verlinkt den Fehler-Tracker, wenn einer eingerichtet ist.",
      ],
    },
  },
  {
    version: '0.494.0-beta',
    date: '2026-10-29',
    time: '01:45',
    commit: '82a30d3',
    highlights: {
      en: [
        "Admins can record a screening for each mentor application — references, interview, checklist — and require chosen checks before approval.",
      ],
      tr: [
        "Yöneticiler artık her mentor başvurusu için ön eleme kaydı tutabilir — referans, görüşme, kontrol listesi — ve onaydan önce seçtikleri kontrolleri zorunlu kılabilir.",
      ],
      de: [
        "Admins können zu jeder Mentoren-Bewerbung eine Prüfung festhalten – Referenzen, Gespräch, Checkliste – und ausgewählte Prüfpunkte vor der Freigabe verlangen.",
      ],
    },
  },
  {
    version: '0.493.4-beta',
    date: '2026-10-29',
    time: '01:44',
    commit: 'bdb2593',
    highlights: {
      en: [
        "Affiliate settings: the referral address error disappears as you fix the address, and the example link shows again.",
      ],
      tr: [
        "Affiliate ayarları: referans adresi hatası adresi düzeltirken kayboluyor ve örnek link yeniden görünüyor.",
      ],
      de: [
        "Affiliate-Einstellungen: Der Fehler zur Empfehlungsadresse verschwindet beim Korrigieren, und der Beispiellink erscheint wieder.",
      ],
    },
  },
  {
    version: '0.493.0-beta',
    date: '2026-10-29',
    time: '01:38',
    commit: '5834441',
    highlights: {
      en: [
        "Group sessions now appear on your calendar, and a programme journey step can announce a group session and invite the participants to register.",
      ],
      tr: [
        "Grup oturumları artık takviminde görünüyor; bir program adımı da grup oturumunu duyurup katılımcıları kayda davet edebiliyor.",
      ],
      de: [
        "Gruppensitzungen erscheinen jetzt im Kalender, und ein Programmschritt kann eine Gruppensitzung ankündigen und zur Anmeldung einladen.",
      ],
    },
  },
  {
    version: '0.492.0-beta',
    date: '2026-10-29',
    time: '01:36',
    commit: '71618e6',
    highlights: {
      en: [
        "Stage automation: when a candidate enters or leaves a stage, notify people, send a ready-made e-mail, set a deadline, hand out a goal, ask for a document or add a tag — dry-run each rule against your real history before switching it on, and see every run in the log.",
      ],
      tr: [
        "Aşama otomasyonu: bir aday bir aşamaya girdiğinde ya da çıktığında kişileri bilgilendir, hazır bir e-posta gönder, son tarih koy, hedef ver, belge iste ya da etiket ekle — her kuralı açmadan önce gerçek geçmişinize karşı kuru çalıştırın ve her çalıştırmayı kayıtta görün.",
      ],
      de: [
        "Phasen-Automatisierung: Betritt oder verlässt eine Person eine Phase, Beteiligte benachrichtigen, eine fertige E-Mail senden, eine Frist setzen, ein Ziel vergeben, ein Dokument anfordern oder ein Tag setzen — jede Regel vor dem Einschalten im Probelauf gegen die echte Historie prüfen und jede Ausführung im Protokoll sehen.",
      ],
    },
  },
  {
    version: '0.491.2-beta',
    date: '2026-10-28',
    time: '05:44',
    commit: 'aa410e7',
    highlights: {
      en: [
        "Screen readers now announce the number of unread notifications on the notification bell.",
      ],
      tr: [
        "Ekran okuyucular artık bildirim zilindeki okunmamış bildirim sayısını da okuyor.",
      ],
      de: [
        "Screenreader sagen an der Benachrichtigungsglocke jetzt auch die Anzahl ungelesener Benachrichtigungen an.",
      ],
    },
  },
  {
    version: '0.491.0-beta',
    date: '2026-10-28',
    time: '00:06',
    commit: 'ba28663',
    highlights: {
      en: [
        "Matching candidates for a requisition are now ranked by a fit score with a rule-by-rule explanation, and match alerts say how well the candidate fits which role.",
      ],
      tr: [
        "Bir iş talebine uyan adaylar artık kural kural açıklanan bir uygunluk puanına göre sıralanıyor; eşleşme uyarıları adayın hangi role ne kadar uyduğunu söylüyor.",
      ],
      de: [
        "Passende Kandidaten für eine Stellenanforderung werden jetzt nach einem Eignungswert mit Regel-für-Regel-Erklärung sortiert, und Match-Hinweise nennen, wie gut jemand zu welcher Stelle passt.",
      ],
    },
  },
  {
    version: '0.490.0-beta',
    date: '2026-10-28',
    time: '00:06',
    commit: 'f797e17',
    highlights: {
      en: [
        "When your plan's limit or a locked feature stops you, you now see what is blocked, which plan unlocks it and its price — and can request the upgrade in one click. Applicants are only ever told the programme is full.",
      ],
      tr: [
        "Paketinizin sınırına veya kilitli bir özelliğe takıldığınızda artık neyin engellendiğini, hangi paketin açtığını ve fiyatını görüyor, yükseltmeyi tek tıkla talep edebiliyorsunuz. Başvuranlara yalnızca programın dolu olduğu söyleniyor.",
      ],
      de: [
        "Wenn das Limit Ihres Plans oder eine gesperrte Funktion Sie stoppt, sehen Sie jetzt, was blockiert ist, welcher Plan es freischaltet und was er kostet — und können das Upgrade mit einem Klick anfragen. Bewerbenden wird nur mitgeteilt, dass das Programm voll ist.",
      ],
    },
  },
  {
    version: '0.487.0-beta',
    date: '2026-10-28',
    time: '00:02',
    commit: 'c616246',
    highlights: {
      en: [
        "Settings now show whether each value is set for your organization or inherited, with a history of who changed it and when — and a one-click way back to the inherited value.",
      ],
      tr: [
        "Ayarlar artık her değerin kurumunuz için mi ayarlandığını yoksa miras mı alındığını, kimin ne zaman değiştirdiğini gösteriyor — ve tek tıkla mirasa dönmeyi sağlıyor.",
      ],
      de: [
        "Einstellungen zeigen jetzt, ob ein Wert für Ihre Organisation festgelegt oder geerbt ist, wer ihn wann geändert hat — und setzen ihn mit einem Klick auf den geerbten Wert zurück.",
      ],
    },
  },
  {
    version: '0.486.0-beta',
    date: '2026-10-27',
    time: '23:57',
    commit: '8ed9e0d',
    highlights: {
      en: [
        "Group sessions and office hours: publish a session with a seat limit, let people register or join the waitlist, and record who attended.",
      ],
      tr: [
        "Grup oturumları ve ofis saatleri: kontenjanlı bir oturum yayımla, katılımcılar kaydolsun ya da yedek listeye girsin, kimin katıldığını kaydet.",
      ],
      de: [
        "Gruppensitzungen und Sprechstunden: eine Sitzung mit Platzlimit veröffentlichen, Anmeldung oder Warteliste ermöglichen und die Teilnahme erfassen.",
      ],
    },
  },
  {
    version: '0.485.0-beta',
    date: '2026-10-27',
    time: '23:53',
    commit: '0126467',
    highlights: {
      en: [
        "See how your skills grew: your goals page now shows, per skill, the level you started at and where you are now.",
      ],
      tr: [
        "Becerilerinin nasıl geliştiğini gör: hedefler sayfan artık her beceri için başladığın seviyeyi ve şu anki seviyeni gösteriyor.",
      ],
      de: [
        "Sieh, wie deine Skills gewachsen sind: Deine Zielseite zeigt jetzt pro Skill, wo du angefangen hast und wo du jetzt stehst.",
      ],
    },
  },
  {
    version: '0.484.0-beta',
    date: '2026-10-27',
    time: '23:53',
    commit: '99a7fb4',
    highlights: {
      en: [
        "Webhooks now fire when a mentee's mentor is changed.",
      ],
      tr: [
        "Webhook'lar artık bir mentee'nin mentörü değiştirildiğinde tetikleniyor.",
      ],
      de: [
        "Webhooks werden jetzt ausgelöst, wenn der Mentor eines Mentees gewechselt wird.",
      ],
    },
  },
  {
    version: '0.483.0-beta',
    date: '2026-10-27',
    time: '23:52',
    commit: '3f17748',
    highlights: {
      en: [
        "Screen readers now hear how many results a search or filter leaves on every list.",
      ],
      tr: [
        "Ekran okuyucular artık her listede bir arama ya da filtrenin kaç sonuç bıraktığını duyuyor.",
      ],
      de: [
        "Screenreader hören jetzt in jeder Liste, wie viele Ergebnisse eine Suche oder ein Filter übrig lässt.",
      ],
    },
  },
  {
    version: '0.481.1-beta',
    date: '2026-10-27',
    time: '23:47',
    commit: 'f5df2fd',
    highlights: {
      en: [
        "On the billing page, \"How pricing works\" now takes you straight to the section that explains how active pairs are counted.",
      ],
      tr: [
        "Faturalandırma sayfasındaki \"Fiyatlandırma nasıl işler\" bağlantısı artık doğrudan aktif çiftlerin nasıl sayıldığını anlatan bölüme götürüyor.",
      ],
      de: [
        "Auf der Abrechnungsseite führt „So funktioniert die Preisgestaltung“ jetzt direkt zu dem Abschnitt, der erklärt, wie aktive Paare gezählt werden.",
      ],
    },
  },
  {
    version: '0.481.0-beta',
    date: '2026-10-27',
    time: '23:45',
    commit: '4adac88',
    highlights: {
      en: [
        "See every webhook delivery attempt on the Integrations page, replay a failed one or the last events, and get one e-mail if a dead endpoint is switched off.",
      ],
      tr: [
        "Entegrasyonlar sayfasında her webhook teslimat denemesini görün, başarısız olanı veya son olayları tekrar gönderin; ölü bir uç nokta kapatılırsa tek bir e-posta alın.",
      ],
      de: [
        "Sehen Sie jeden Webhook-Zustellversuch auf der Seite „Integrationen“, senden Sie einen fehlgeschlagenen oder die letzten Ereignisse erneut und erhalten Sie eine E-Mail, wenn ein toter Endpunkt abgeschaltet wird.",
      ],
    },
  },
  {
    version: '0.480.0-beta',
    date: '2026-10-27',
    time: '23:45',
    commit: '82716dc',
    highlights: {
      en: [
        "The SLA compliance rate and the escalation to administrators now follow per-cohort and per-mentor service levels, and an override can set its own escalation.",
      ],
      tr: [
        "SLA uyum oranı ve yöneticilere üst kademe bildirimi artık dönem ve mentör bazındaki süre hedeflerini izliyor; bir istisna kendi üst kademe süresini de belirleyebiliyor.",
      ],
      de: [
        "Die SLA-Einhaltungsquote und die Eskalation an Administratoren folgen jetzt den Servicelevels je Kohorte und Mentor:in, und eine Ausnahme kann ihre eigene Eskalation festlegen.",
      ],
    },
  },
  {
    version: '0.479.0-beta',
    date: '2026-10-27',
    time: '23:44',
    commit: '331cc46',
    highlights: {
      en: [
        "Admins can now see and fix any mentor's availability, away days and booking rules from Admin › Availability — without signing in as them.",
      ],
      tr: [
        "Yöneticiler artık herhangi bir mentorun müsaitliğini, izin günlerini ve randevu kurallarını Yönetim › Müsaitlik ekranından — onun hesabına girmeden — görüp düzeltebiliyor.",
      ],
      de: [
        "Admins können jetzt die Verfügbarkeit, Abwesenheiten und Buchungsregeln jedes Mentors unter Admin › Verfügbarkeit sehen und korrigieren – ohne sich als dieser anzumelden.",
      ],
    },
  },
  {
    version: '0.477.0-beta',
    date: '2026-10-27',
    time: '23:44',
    commit: 'c27ab48',
    highlights: {
      en: [
        "Webhooks can now subscribe to application stage changes — shortlisted, interview, offer, hired, rejected or withdrawn.",
      ],
      tr: [
        "Webhook'lar artık başvuru aşaması değişikliklerine abone olabiliyor — kısa liste, mülakat, teklif, işe alındı, reddedildi veya geri çekildi.",
      ],
      de: [
        "Webhooks können jetzt Statuswechsel von Bewerbungen abonnieren — Shortlist, Interview, Angebot, eingestellt, abgelehnt oder zurückgezogen.",
      ],
    },
  },
  {
    version: '0.476.1-beta',
    date: '2026-10-27',
    time: '23:43',
    commit: '48d2edb',
    highlights: {
      en: [
        "Pages load faster: each page now downloads only the translations it uses.",
      ],
      tr: [
        "Sayfalar daha hızlı açılıyor: her sayfa artık yalnızca kullandığı çevirileri indiriyor.",
      ],
      de: [
        "Seiten laden schneller: Jede Seite lädt jetzt nur die Übersetzungen, die sie braucht.",
      ],
    },
  },
  {
    version: '0.475.0-beta',
    date: '2026-10-27',
    time: '23:42',
    commit: 'e9a9936',
    highlights: {
      en: [
        "Mentors can now confirm — or correct — a mentee's self-assessed skill level. Confirmed levels are marked on the mentee's profile and for companies.",
      ],
      tr: [
        "Mentorlar artık mentee'nin kendi verdiği beceri seviyesini onaylayabiliyor ya da düzeltebiliyor. Onaylanan seviyeler mentee'nin profilinde ve şirketler için işaretleniyor.",
      ],
      de: [
        "Mentor:innen können jetzt das selbst eingeschätzte Skill-Level ihrer Mentees bestätigen oder korrigieren. Bestätigte Level werden im Profil und für Unternehmen markiert.",
      ],
    },
  },
  {
    version: '0.474.0-beta',
    date: '2026-10-27',
    time: '23:41',
    commit: 'ae6e072',
    highlights: {
      en: [
        "Security researchers now have a published address and policy: /.well-known/security.txt plus a vulnerability disclosure policy with scope, safe harbour and response targets.",
        "Our security testing is public — including what has never been tested and the findings still open. No external penetration test has been commissioned yet, and the page says so.",
      ],
      tr: [
        "Güvenlik araştırmacıları için artık yayımlanmış bir adres ve politika var: /.well-known/security.txt ve kapsamı, güvenli limanı ve yanıt sürelerini yazan bir zafiyet bildirim politikası.",
        "Güvenlik testlerimiz herkese açık — hiç test edilmemiş alanlar ve hâlâ açık olan bulgular dahil. Henüz dış bir sızma testi yapılmadı ve sayfa bunu açıkça söylüyor.",
      ],
      de: [
        "Sicherheitsforschende haben jetzt eine veröffentlichte Adresse und Richtlinie: /.well-known/security.txt sowie eine Richtlinie zur Offenlegung von Schwachstellen mit Geltungsbereich, Safe Harbour und Reaktionszeiten.",
        "Unsere Sicherheitstests sind öffentlich — einschließlich der nie geprüften Bereiche und der noch offenen Feststellungen. Ein externer Penetrationstest wurde bisher nicht beauftragt, und die Seite sagt das.",
      ],
    },
  },
  {
    version: '0.472.0-beta',
    date: '2026-10-27',
    time: '23:39',
    commit: '0d0a62f',
    highlights: {
      en: [
        "A new Usage tab under Billing shows everything your plan measures — active pairs, admin seats, companies, programmes, AI calls, broadcast recipients and video — against its limit, with the last four months.",
      ],
      tr: [
        "Faturalandırma altındaki yeni Kullanım sekmesi, planınızın ölçtüğü her şeyi — aktif çiftler, admin koltukları, şirketler, programlar, AI çağrıları, toplu gönderim alıcıları ve video — limitiyle ve son dört ayla birlikte gösterir.",
      ],
      de: [
        "Der neue Tab „Verbrauch“ unter Abrechnung zeigt alles, was Ihr Plan misst — aktive Paare, Admin-Plätze, Unternehmen, Programme, KI-Aufrufe, Empfänger von Rundsendungen und Video — mit Limit und den letzten vier Monaten.",
      ],
    },
  },
  {
    version: '0.470.0-beta',
    date: '2026-10-27',
    time: '23:35',
    commit: '968721f',
    highlights: {
      en: [
        "Before you are signed out for inactivity, the app now warns you and lets you stay signed in with one click.",
      ],
      tr: [
        "Hareketsizlik nedeniyle oturumunuz kapanmadan önce uygulama artık sizi uyarıyor ve tek tıkla oturumu açık tutmanıza izin veriyor.",
      ],
      de: [
        "Bevor Sie wegen Inaktivität abgemeldet werden, warnt die App Sie jetzt und Sie bleiben mit einem Klick angemeldet.",
      ],
    },
  },
  {
    version: '0.469.0-beta',
    date: '2026-10-27',
    time: '23:34',
    commit: 'c57de3a',
    highlights: {
      en: [
        "The software bill of materials for every release is now published at /sbom.cdx.json, alongside a third-party licence inventory and a written vulnerability remediation policy — no account needed to read any of them.",
      ],
      tr: [
        "Her sürümün yazılım bileşen listesi (SBOM) artık /sbom.cdx.json adresinde yayınlanıyor; yanında üçüncü taraf lisans envanteri ve yazılı zafiyet giderme politikası da var — hiçbiri için hesap gerekmiyor.",
      ],
      de: [
        "Die Software-Stückliste (SBOM) jeder Version wird jetzt unter /sbom.cdx.json veröffentlicht — zusammen mit einem Verzeichnis der Drittanbieter-Lizenzen und einer schriftlichen Richtlinie zur Behebung von Sicherheitslücken, alle ohne Konto einsehbar.",
      ],
    },
  },
  {
    version: '0.468.0-beta',
    date: '2026-10-27',
    time: '23:34',
    commit: '415c340',
    highlights: {
      en: [
        "Webhooks now fire when a meeting is moved to another time or called off.",
      ],
      tr: [
        "Webhook'lar artık bir toplantı başka bir saate taşındığında veya iptal edildiğinde tetikleniyor.",
      ],
      de: [
        "Webhooks werden jetzt ausgelöst, wenn ein Termin verschoben oder abgesagt wird.",
      ],
    },
  },
  {
    version: '0.467.0-beta',
    date: '2026-10-27',
    time: '23:31',
    commit: 'b4cee97',
    highlights: {
      en: [
        "Setting a stage service level now applies right away to candidates who are already waiting in that stage — no reminder burst, and they show up in the aging report immediately.",
      ],
      tr: [
        "Bir aşama süre hedefi kaydedildiğinde artık o aşamada zaten bekleyen adaylara hemen uygulanıyor — toplu hatırlatma olmadan, bekleme raporunda anında görünüyorlar.",
      ],
      de: [
        "Ein gespeichertes Phasen-Servicelevel gilt jetzt sofort auch für Kandidaten, die bereits in der Phase warten — ohne Erinnerungswelle, und sie erscheinen gleich im Wartezeit-Bericht.",
      ],
    },
  },
  {
    version: '0.466.0-beta',
    date: '2026-10-27',
    time: '23:31',
    commit: '31f22fd',
    highlights: {
      en: [
        "Webhooks now fire when an interview is scheduled or cancelled, when a panel is closed early and when a panel's decision is recorded.",
      ],
      tr: [
        "Webhook'lar artık bir mülakat planlandığında veya iptal edildiğinde, bir panel erken kapatıldığında ve panel kararı kaydedildiğinde tetikleniyor.",
      ],
      de: [
        "Webhooks werden jetzt ausgelöst, wenn ein Interview geplant oder abgesagt, ein Panel vorzeitig geschlossen oder eine Panel-Entscheidung erfasst wird.",
      ],
    },
  },
  {
    version: '0.465.0-beta',
    date: '2026-10-27',
    time: '23:25',
    commit: '863f313',
    highlights: {
      en: [
        "New operations console for the platform operator: every scheduled job with its last run, next run and an alarm when it fell behind or failed, failure counts for the last day, and an integration health summary — with a \"Run now\" button.",
      ],
      tr: [
        "Platform operatörü için yeni operasyon konsolu: her zamanlanmış işin son ve sonraki çalışması, geride kaldığında veya başarısız olduğunda alarm, son bir günün hata sayıları ve entegrasyon sağlığı özeti — \"Şimdi çalıştır\" düğmesiyle.",
      ],
      de: [
        "Neue Betriebskonsole für den Plattformbetreiber: jeder geplante Job mit letztem und nächstem Lauf, ein Alarm bei Rückstand oder Fehler, die Fehlerzahlen des letzten Tages und eine Übersicht zur Integrationsgesundheit — mit „Jetzt ausführen“-Schaltfläche.",
      ],
    },
  },
  {
    version: '0.464.0-beta',
    date: '2026-10-27',
    time: '23:25',
    commit: '76cb73e',
    highlights: {
      en: [
        "Your pipeline board now groups stages into collapsible phases, and a stage over its work-in-progress limit is highlighted — just like the admin board.",
      ],
      tr: [
        "Pipeline panon artık aşamaları daraltılabilir fazlar hâlinde grupluyor ve iş limitini aşan bir aşama vurgulanıyor — tıpkı admin panosundaki gibi.",
      ],
      de: [
        "Dein Pipeline-Board fasst die Phasen jetzt in einklappbare Abschnitte zusammen, und eine Phase über ihrem Arbeitslimit wird hervorgehoben — genau wie im Admin-Board.",
      ],
    },
  },
  {
    version: '0.463.0-beta',
    date: '2026-10-27',
    time: '23:24',
    commit: '5992454',
    highlights: {
      en: [
        "Admins can import every mentor's capacity, self-match limit and booking limits from a spreadsheet — with a preview of each row before anything is saved.",
      ],
      tr: [
        "Yöneticiler artık tüm mentorların kapasitesini, kendi seçim limitini ve görüşme limitlerini bir tablodan içe aktarabilir — kaydedilmeden önce her satırın önizlemesiyle.",
      ],
      de: [
        "Admins können Kapazität, Selbstwahl-Limit und Termin-Limits aller Mentorinnen und Mentoren aus einer Tabelle importieren – mit einer Vorschau jeder Zeile, bevor etwas gespeichert wird.",
      ],
    },
  },
  {
    version: '0.462.0-beta',
    date: '2026-10-27',
    time: '23:23',
    commit: '6a4c3f9',
    highlights: {
      en: [
        "The candidate page now has a Hiring card: which companies want this person, for which role, and where each application and interview request stands.",
      ],
      tr: [
        "Aday sayfasında artık bir İşe alım kartı var: hangi şirket bu kişiyi hangi pozisyon için istiyor, her başvuru ve mülakat talebi hangi aşamada.",
      ],
      de: [
        "Die Kandidatenseite hat jetzt eine Recruiting-Karte: welche Unternehmen diese Person für welche Stelle wollen und wo jede Bewerbung und Interviewanfrage steht.",
      ],
    },
  },
  {
    version: '0.461.1-beta',
    date: '2026-10-27',
    time: '23:23',
    commit: '1867028',
    highlights: {
      en: [
        "On a phone, the meeting list's buttons no longer run off the screen, and the last notification is no longer hidden behind the feedback button.",
      ],
      tr: [
        "Telefonda toplantı listesindeki düğmeler artık ekrandan taşmıyor ve son bildirim geri bildirim düğmesinin arkasında kalmıyor.",
      ],
      de: [
        "Auf dem Smartphone laufen die Schaltflächen der Terminliste nicht mehr aus dem Bildschirm, und die letzte Benachrichtigung liegt nicht mehr unter der Feedback-Schaltfläche.",
      ],
    },
  },
  {
    version: '0.461.0-beta',
    date: '2026-10-27',
    time: '23:22',
    commit: 'cc13622',
    highlights: {
      en: [
        "Use your own words: rename mentors, mentees, programmes, cohorts and mentorships per language in Settings — menus, screens and e-mails follow.",
      ],
      tr: [
        "Kendi kelimelerinizi kullanın: Ayarlar'da mentor, mentee, program, kohort ve mentorluk adlarını her dil için değiştirin — menüler, ekranlar ve e-postalar da değişir.",
      ],
      de: [
        "Eigene Begriffe: Benennen Sie Mentoren, Mentees, Programme, Kohorten und Mentorings in den Einstellungen je Sprache um — Menüs, Seiten und E-Mails übernehmen es.",
      ],
    },
  },
  {
    version: '0.460.0-beta',
    date: '2026-10-27',
    time: '23:15',
    commit: '8e192cb',
    highlights: {
      en: [
        "Download the calendar range on screen as a .ics file for Google Calendar or Outlook, or print it as a clean sheet.",
      ],
      tr: [
        "Takvimde ekrandaki aralığı Google Takvim veya Outlook için .ics dosyası olarak indirin ya da sade bir sayfa olarak yazdırın.",
      ],
      de: [
        "Laden Sie den angezeigten Kalenderzeitraum als .ics-Datei für Google Kalender oder Outlook herunter oder drucken Sie ihn als aufgeräumtes Blatt.",
      ],
    },
  },
  {
    version: '0.459.0-beta',
    date: '2026-10-27',
    time: '23:14',
    commit: '46371e3',
    highlights: {
      en: [
        "Mentors can now cap how many mentees may pick them themselves, separately from their total capacity — the programme can still assign them up to that capacity.",
      ],
      tr: [
        "Mentorlar artık toplam kapasitelerinden ayrı olarak kendilerini kaç menteenin kendisinin seçebileceğini sınırlayabilir — program onları yine kapasiteye kadar atayabilir.",
      ],
      de: [
        "Mentorinnen und Mentoren können jetzt begrenzen, wie viele Mentees sie selbst wählen dürfen – getrennt von ihrer Gesamtkapazität; das Programm kann sie weiterhin bis zur Kapazität zuweisen.",
      ],
    },
  },
  {
    version: '0.458.0-beta',
    date: '2026-10-27',
    time: '23:13',
    commit: 'ccb5a47',
    highlights: {
      en: [
        "Stage service levels can now differ per cohort and per mentor: pick a cohort or mentor in the settings card to override the organisation's number and see which value applies.",
      ],
      tr: [
        "Aşama süre hedefleri artık dönem ve mentör bazında farklılaşabiliyor: ayarlar kartında bir dönem ya da mentör seçerek kurumun sayısını geçersiz kıl ve hangi değerin geçerli olduğunu gör.",
      ],
      de: [
        "Phasen-Servicelevels können jetzt je Kohorte und je Mentor:in abweichen: Wählen Sie in der Einstellungskarte eine Kohorte oder Mentor:in, um die Zahl der Organisation zu überschreiben, und sehen Sie, welcher Wert gilt.",
      ],
    },
  },
  {
    version: '0.456.0-beta',
    date: '2026-10-27',
    time: '23:07',
    commit: 'da206c4',
    highlights: {
      en: [
        "Changes to your organization's SSO, branding, webhooks and API keys are now recorded in the audit trail with the previous and the new value — certificates and secrets only ever as \"changed\".",
      ],
      tr: [
        "Kurumunuzun SSO, marka, webhook ve API anahtarı ayarlarındaki değişiklikler artık denetim kaydına eski ve yeni değeriyle yazılıyor — sertifika ve sırlar yalnızca \"değişti\" olarak.",
      ],
      de: [
        "Änderungen an SSO, Branding, Webhooks und API-Schlüsseln Ihrer Organisation werden jetzt mit altem und neuem Wert im Audit-Protokoll festgehalten — Zertifikate und Geheimnisse nur als „geändert“.",
      ],
    },
  },
  {
    version: '0.455.0-beta',
    date: '2026-10-27',
    time: '23:03',
    commit: 'e7f70c2',
    highlights: {
      en: [
        "Companies get a calendar: a company login now sees its own scheduled interviews, and nothing else, under Calendar.",
      ],
      tr: [
        "Şirketlere takvim: şirket hesabı artık Takvim altında kendi planlanmış mülakatlarını — yalnızca onları — görüyor.",
      ],
      de: [
        "Kalender für Firmen: Ein Firmenkonto sieht unter „Kalender“ jetzt seine eigenen geplanten Vorstellungsgespräche – und nur diese.",
      ],
    },
  },
  {
    version: '0.454.0-beta',
    date: '2026-10-27',
    time: '23:02',
    commit: 'cffe9a7',
    highlights: {
      en: [
        "Open a requisition to see which candidates fit it and why, and add them to the shortlist yourself.",
      ],
      tr: [
        "Bir iş talebini açın: hangi adayların uyduğunu ve nedenini görün, onları kısa listeye kendiniz ekleyin.",
      ],
      de: [
        "Öffnen Sie eine Stellenanforderung, um zu sehen, welche Kandidat:innen passen und warum, und setzen Sie sie selbst auf die Shortlist.",
      ],
    },
  },
  {
    version: '0.453.1-beta',
    date: '2026-10-27',
    time: '23:01',
    commit: 'd52087c',
    highlights: {
      en: [
        "Deleting or anonymising an account now also removes survey answers, application notes, meeting feedback, a mentor application and a connected Google Calendar.",
      ],
      tr: [
        "Bir hesabı silmek veya anonimleştirmek artık anket cevaplarını, başvuru notlarını, toplantı geri bildirimlerini, mentör başvurusunu ve bağlı Google Takvim'i de kaldırıyor.",
      ],
      de: [
        "Das Löschen oder Anonymisieren eines Kontos entfernt jetzt auch Umfrageantworten, Bewerbungsnotizen, Meeting-Feedback, eine Mentoren-Bewerbung und einen verbundenen Google-Kalender.",
      ],
    },
  },
  {
    version: '0.453.0-beta',
    date: '2026-10-27',
    time: '23:00',
    commit: 'b6740c6',
    highlights: {
      en: [
        "You can now turn off the single-key \"?\" shortcut from the keyboard shortcut list — handy with speech input.",
      ],
      tr: [
        "Tek tuşlu \"?\" kısayolunu artık klavye kısayolları listesinden kapatabilirsiniz — sesle yazarken işe yarar.",
      ],
      de: [
        "Das Einzeltasten-Kürzel „?“ lässt sich jetzt in der Liste der Tastenkürzel ausschalten — praktisch bei Spracheingabe.",
      ],
    },
  },
  {
    version: '0.452.0-beta',
    date: '2026-10-27',
    time: '22:58',
    commit: 'b56ac3d',
    highlights: {
      en: [
        "Stage service levels now also apply to candidates who were already waiting in a stage when the rule was set, so the aging report shows them right away — without a burst of reminder emails.",
      ],
      tr: [
        "Aşama süre hedefleri artık kural tanımlandığında zaten o aşamada bekleyen adaylara da uygulanıyor; bekleme raporu onları hemen gösteriyor — toplu hatırlatma e-postası olmadan.",
      ],
      de: [
        "Stufen-Servicelevels gelten jetzt auch für Kandidaten, die beim Festlegen der Regel bereits in der Stufe warteten — der Wartezeit-Bericht zeigt sie sofort, ohne eine Welle von Erinnerungs-E-Mails.",
      ],
    },
  },
  {
    version: '0.451.0-beta',
    date: '2026-10-27',
    time: '22:57',
    commit: '310b128',
    highlights: {
      en: [
        "Export the audit trail as CSV — every row matching your filters, not just the page on screen. Audit entries are now kept for two years by default.",
      ],
      tr: [
        "Denetim kaydını CSV olarak dışa aktarın — yalnızca ekrandaki sayfayı değil, filtrenize uyan tüm satırları. Denetim kayıtları artık varsayılan olarak iki yıl saklanıyor.",
      ],
      de: [
        "Exportieren Sie das Prüfprotokoll als CSV — alle Zeilen, die zu Ihren Filtern passen, nicht nur die angezeigte Seite. Prüfprotokolleinträge werden jetzt standardmäßig zwei Jahre aufbewahrt.",
      ],
    },
  },
  {
    version: '0.450.0-beta',
    date: '2026-10-27',
    time: '22:57',
    commit: '376e1b3',
    highlights: {
      en: [
        "Upsell signal: an account on the free plan that goes past its monthly usage quota now shows up in its owner's attention queue.",
      ],
      tr: [
        "Upsell sinyali: ücretsiz plandaki bir hesap aylık kullanım kotasını aştığında artık sorumlusunun dikkat listesinde görünüyor.",
      ],
      de: [
        "Upsell-Signal: Ein Konto im kostenlosen Plan, das sein monatliches Nutzungskontingent überschreitet, erscheint jetzt in der Aufmerksamkeitsliste der zuständigen Person.",
      ],
    },
  },
  {
    version: '0.448.0-beta',
    date: '2026-10-23',
    time: '00:03',
    commit: 'eb29cd7',
    highlights: {
      en: [
        "Before sending a bug report you can now watch the recording that will be attached — or start a recording yourself, show us what goes wrong for up to 20 minutes, and stop it when you are done.",
      ],
      tr: [
        "Hata bildirimi göndermeden önce eklenecek kaydı izleyebilirsin — ya da kaydı kendin başlatıp sorunu 20 dakikaya kadar gösterebilir, bitince durdurabilirsin.",
      ],
      de: [
        "Bevor du eine Fehlermeldung sendest, kannst du dir die angehängte Aufzeichnung ansehen — oder selbst eine Aufnahme starten, bis zu 20 Minuten zeigen, was schiefgeht, und sie dann beenden.",
      ],
    },
  },
  {
    version: '0.447.1-beta',
    date: '2026-10-22',
    time: '23:43',
    commit: '41c2eb8',
    highlights: {
      en: [
        "The bug-report recording player now shows all its controls in dark mode, plus the recording's length and size and a download link.",
      ],
      tr: [
        "Hata bildirimi kayıt oynatıcısı artık karanlık modda tüm kontrollerini gösteriyor; ayrıca kaydın süresi, boyutu ve bir indirme bağlantısı var.",
      ],
      de: [
        "Der Player für Fehlermeldungs-Aufzeichnungen zeigt im Dunkelmodus jetzt alle Bedienelemente, dazu Länge und Größe der Aufzeichnung und einen Download-Link.",
      ],
    },
  },
  {
    version: '0.447.0-beta',
    date: '2026-10-27',
    time: '22:38',
    commit: '5bcb3dd',
    highlights: {
      en: [
        "When you send a bug report and allow us to contact you, the support team can now let you know by e-mail once it is being worked on or fixed.",
      ],
      tr: [
        "Bir hata bildirimi gönderip iletişime izin verdiğinde, destek ekibi artık üzerinde çalışılmaya başlandığında ya da düzeltildiğinde sana e-postayla haber verebiliyor.",
      ],
      de: [
        "Wenn du eine Fehlermeldung sendest und eine Kontaktaufnahme erlaubst, kann dich das Support-Team jetzt per E-Mail informieren, sobald daran gearbeitet wird oder sie behoben ist.",
      ],
    },
  },
  {
    version: '0.446.0-beta',
    date: '2026-10-23',
    time: '23:34',
    commit: '2fd1880',
    highlights: {
      en: [
        "Move your existing affiliate programme over: import partners, commissions and payouts from CSV files, checked first and reconciled to the cent per partner.",
      ],
      tr: [
        "Mevcut affiliate programınızı taşıyın: partnerleri, komisyonları ve ödemeleri CSV dosyalarından içe aktarın — önce kontrol edilir, partner başına kuruşu kuruşuna mutabık tutulur.",
      ],
      de: [
        "Übernehmen Sie Ihr bestehendes Partnerprogramm: Partner, Provisionen und Auszahlungen per CSV importieren – vorab geprüft und je Partner centgenau abgestimmt.",
      ],
    },
  },
  {
    version: '0.445.0-beta',
    date: '2026-10-23',
    time: '22:35',
    commit: 'e92aeb0',
    highlights: {
      en: [
        "Invite your affiliate partners to their own portal: they accept the contract, share their referral link and follow their customers, commissions and payouts.",
      ],
      tr: [
        "Affiliate partnerlerinizi kendi portallarına davet edin: sözleşmeyi kabul eder, referans linklerini paylaşır, müşterilerini, komisyonlarını ve ödemelerini takip ederler.",
      ],
      de: [
        "Laden Sie Ihre Affiliate-Partner in ihr eigenes Portal ein: Sie nehmen den Vertrag an, teilen ihren Empfehlungslink und verfolgen ihre Kunden, Provisionen und Auszahlungen.",
      ],
    },
  },
  {
    version: '0.444.0-beta',
    date: '2026-10-23',
    time: '01:23',
    commit: '1619314',
    highlights: {
      en: [
        "Leads from Klaviyo now land in an unassigned pool — each rep takes the ones they want with “Take it”.",
        "Lead pages show the person's real e-mail address, and your company's own phone number is no longer stored as a lead's phone.",
        "New on the Klaviyo card: delete what Klaviyo brought in and import it again cleanly — anything your team already worked on is kept.",
      ],
      tr: [
        "Klaviyo'dan gelen lead'ler artık atanmamış bir havuza düşüyor — her temsilci istediğini “Üzerime al” ile alıyor.",
        "Lead sayfaları kişinin gerçek e-posta adresini gösteriyor; şirketinizin kendi telefon numarası artık lead'in telefonu olarak kaydedilmiyor.",
        "Klaviyo kartında yeni: Klaviyo'dan gelenleri silip temiz biçimde yeniden aktarın — ekibinizin üzerinde çalıştığı kayıtlar korunur.",
      ],
      de: [
        "Leads aus Klaviyo landen jetzt in einem Pool ohne Zuständigen — jede:r im Vertrieb übernimmt die gewünschten mit „Übernehmen“.",
        "Lead-Seiten zeigen die echte E-Mail-Adresse der Person, und die eigene Telefonnummer Ihres Unternehmens wird nicht mehr als Telefon eines Leads gespeichert.",
        "Neu auf der Klaviyo-Karte: aus Klaviyo Übernommenes löschen und sauber neu einlesen — woran Ihr Team schon gearbeitet hat, bleibt erhalten.",
      ],
    },
  },
  {
    version: '0.443.0-beta',
    date: '2026-10-22',
    time: '23:28',
    commit: '9b465fd',
    highlights: {
      en: [
        "Safety lock for the marketing product's test phase: leads and customers receive no e-mail at all — only your own team does.",
      ],
      tr: [
        "Marketing ürününün test dönemi için güvenlik kilidi: lead'lere ve müşterilere hiçbir e-posta gitmez — yalnızca kendi ekibiniz alır.",
      ],
      de: [
        "Sicherheitssperre für die Testphase des Marketing-Produkts: Leads und Kunden erhalten keinerlei E-Mail — nur Ihr eigenes Team.",
      ],
    },
  },
  {
    version: '0.442.0-beta',
    date: '2026-10-22',
    time: '23:18',
    commit: 'a77fbfd',
    highlights: {
      en: [
        "Support messages now arrive as push notifications: admins are notified on their phone or browser when someone writes to support, and you are notified when support replies.",
      ],
      tr: [
        "Destek mesajları artık anlık bildirim olarak geliyor: biri desteğe yazdığında admin'ler telefonda ya da tarayıcıda haberdar oluyor, destek yanıt verdiğinde de sen haberdar oluyorsun.",
      ],
      de: [
        "Support-Nachrichten kommen jetzt als Push-Benachrichtigung: Admins werden auf dem Handy oder im Browser benachrichtigt, wenn jemand dem Support schreibt, und du, wenn der Support antwortet.",
      ],
    },
  },
  {
    version: '0.441.0-beta',
    date: '2026-10-22',
    time: '23:02',
    commit: 'd8067ef',
    highlights: {
      en: [
        "Bug reports can now include a short replay of the last moments on screen, so the support team sees exactly what happened. Anything you typed and private fields are never recorded, and nothing is sent until you press Send.",
      ],
      tr: [
        "Hata bildirimlerine artık ekrandaki son anların kısa bir kaydı eklenebiliyor; destek ekibi tam olarak ne olduğunu görüyor. Yazdıkların ve gizli alanlar asla kaydedilmez, Gönder’e basana kadar hiçbir şey gönderilmez.",
      ],
      de: [
        "Fehlermeldungen können jetzt eine kurze Wiedergabe der letzten Momente auf dem Bildschirm enthalten, damit das Support-Team genau sieht, was passiert ist. Eingaben und private Felder werden nie aufgezeichnet, und nichts wird gesendet, bevor du auf Senden drückst.",
      ],
    },
  },
  {
    version: '0.440.0-beta',
    date: '2026-10-22',
    time: '22:46',
    commit: '7b75f8b',
    highlights: {
      en: [
        "Klaviyo now brings in more than profiles: lists and segments with their members, e-mail engagement and order events, campaigns with their results, and flows — each with its own sync status on the integrations page.",
      ],
      tr: [
        "Klaviyo artık profillerden fazlasını getiriyor: üyeleriyle birlikte listeler ve segmentler, e-posta etkileşimi ve sipariş olayları, sonuçlarıyla kampanyalar ve akışlar — her biri entegrasyonlar sayfasında kendi eşitleme durumuyla.",
      ],
      de: [
        "Klaviyo bringt jetzt mehr als Profile: Listen und Segmente mit ihren Mitgliedern, E-Mail-Interaktionen und Bestell-Events, Kampagnen mit ihren Ergebnissen und Flows — jeweils mit eigenem Synchronisierungsstatus auf der Integrationsseite.",
      ],
    },
  },
  {
    version: '0.439.3-beta',
    date: '2026-10-22',
    time: '22:20',
    commit: '95833ba',
    highlights: {
      en: [
        "The sales CRM no longer shows the Skills screen — it only fed mentor and candidate matching.",
      ],
      tr: [
        "Satış CRM'inde Beceriler ekranı artık görünmüyor — yalnızca mentor ve aday eşleştirmesini besliyordu.",
      ],
      de: [
        "Im Vertriebs-CRM erscheint der Bildschirm „Fähigkeiten“ nicht mehr — er diente nur dem Mentoren- und Kandidaten-Matching.",
      ],
    },
  },
  {
    version: '0.439.0-beta',
    date: '2026-10-22',
    time: '21:44',
    commit: '6c0e973',
    highlights: {
      en: [
        "Found a problem? The new feedback button in the bottom-right corner sends the support team a screenshot and the technical details of the page in one go — passwords and other sensitive values are removed first.",
      ],
      tr: [
        "Bir sorun mu buldun? Sağ alttaki yeni geri bildirim butonu, destek ekibine ekran görüntüsünü ve sayfanın teknik ayrıntılarını tek seferde gönderir — parolalar ve diğer hassas değerler önce çıkarılır.",
      ],
      de: [
        "Ein Problem gefunden? Der neue Feedback-Button unten rechts schickt dem Support-Team einen Screenshot und die technischen Details der Seite in einem Schritt — Passwörter und andere sensible Werte werden vorher entfernt.",
      ],
    },
  },
  {
    version: '0.438.4-beta',
    date: '2026-10-22',
    time: '20:23',
    commit: '1cbf785',
    highlights: {
      en: [
        "Erasing a lead now also removes that person's name, e-mail address and phone number from the account they were the contact of.",
      ],
      tr: [
        "Bir lead silindiğinde, muhatabı olduğu hesaptaki adı, e-posta adresi ve telefonu da artık siliniyor.",
      ],
      de: [
        "Beim Löschen eines Leads werden jetzt auch Name, E-Mail-Adresse und Telefonnummer der Person beim Account entfernt, dessen Kontakt sie war.",
      ],
    },
  },
  {
    version: '0.437.0-beta',
    date: '2026-10-22',
    time: '16:44',
    commit: '1a5e865',
    highlights: {
      en: [
        "A paused pairing gets no reminders and does not count as active until it is resumed; its stage deadline picks up where it left off.",
      ],
      tr: [
        "Duraklatılmış bir eşleşmeye hatırlatma gitmez ve devam ettirilene kadar aktif sayılmaz; aşama süresi kaldığı yerden devam eder.",
      ],
      de: [
        "Eine pausierte Zusammenarbeit bekommt keine Erinnerungen und zählt bis zur Fortsetzung nicht als aktiv; ihre Phasenfrist läuft danach dort weiter, wo sie stand.",
      ],
    },
  },
  {
    version: '0.436.0-beta',
    date: '2026-10-22',
    time: '16:23',
    commit: 'ec105d5',
    highlights: {
      en: [
        "Pairings can now be paused and resumed, and ending one asks why — an early end is no longer recorded as a completion.",
      ],
      tr: [
        "Eşleşmeler artık duraklatılıp devam ettirilebiliyor; bir eşleşmeyi sonlandırırken sebebi soruluyor — erken bitiş artık tamamlanma olarak kaydedilmiyor.",
      ],
      de: [
        "Zusammenarbeiten lassen sich jetzt pausieren und fortsetzen, und beim Beenden wird nach dem Grund gefragt — ein vorzeitiges Ende zählt nicht mehr als Abschluss.",
      ],
    },
  },
  {
    version: '0.435.0-beta',
    date: '2026-10-22',
    time: '16:15',
    commit: '543f0cf',
    highlights: {
      en: [
        "You can now add and remove pipeline stages in the stage editor. A stage that still has candidates on it cannot be removed.",
      ],
      tr: [
        "Aşama düzenleyicisinde artık pipeline aşaması ekleyip kaldırabilirsiniz. Üzerinde hâlâ aday bulunan bir aşama kaldırılamaz.",
      ],
      de: [
        "Im Phasen-Editor lassen sich jetzt Pipeline-Phasen hinzufügen und entfernen. Eine Phase, in der noch Kandidat:innen stehen, kann nicht entfernt werden.",
      ],
    },
  },
  {
    version: '0.434.0-beta',
    date: '2026-10-22',
    time: '16:12',
    commit: '85f6f3a',
    highlights: {
      en: [
        "Admins can now connect an HR export as a scheduled roster feed: map its columns from a sample file, preview a run, apply it, and see every row it changed.",
      ],
      tr: [
        "Yöneticiler artık bir İK dışa aktarımını zamanlanmış kişi listesi beslemesi olarak bağlayabilir: sütunları örnek bir dosyadan eşleyin, bir çalıştırmayı önizleyin, uygulayın ve değiştirdiği her satırı görün.",
      ],
      de: [
        "Admins können jetzt einen HR-Export als geplanten Personen-Feed anbinden: Spalten anhand einer Beispieldatei zuordnen, einen Lauf als Vorschau prüfen, anwenden und jede geänderte Zeile einsehen.",
      ],
    },
  },
  {
    version: '0.433.1-beta',
    date: '2026-10-22',
    time: '16:06',
    commit: '3191662',
    highlights: {
      en: [
        "Settings no longer run off the edge of a phone screen.",
      ],
      tr: [
        "Ayarlar artık telefon ekranından taşmıyor.",
      ],
      de: [
        "Die Einstellungen laufen auf dem Handy nicht mehr über den Bildschirmrand.",
      ],
    },
  },
  {
    version: '0.432.0-beta',
    date: '2026-10-22',
    time: '15:13',
    commit: '82166dc',
    highlights: {
      en: [
        "A company that shortlisted a candidate can now ask to send them a message — the candidate's programme team reviews it first, and the candidate can close the conversation at any time.",
      ],
      tr: [
        "Bir adayı kısa listeye alan firma artık ona mesaj göndermek için talepte bulunabilir — önce adayın program ekibi inceler ve aday sohbeti istediği an kapatabilir.",
      ],
      de: [
        "Ein Unternehmen, das eine Person in die engere Wahl genommen hat, kann jetzt anfragen, ihr eine Nachricht zu senden — zuerst prüft das Programmteam, und die Person kann das Gespräch jederzeit schließen.",
      ],
    },
  },
  {
    version: '0.431.0-beta',
    date: '2026-10-22',
    time: '14:47',
    commit: '98af2d9',
    highlights: {
      en: [
        "Run your affiliate programme in the CRM: set the commission plan and partner contract, add partners, record customer payments, approve commissions and record payouts — every change is logged.",
      ],
      tr: [
        "Affiliate programınızı CRM'de yönetin: komisyon planını ve partner sözleşmesini belirleyin, partner ekleyin, müşteri ödemelerini kaydedin, komisyonları onaylayın ve payout'ları kaydedin — her değişiklik kayıt altında.",
      ],
      de: [
        "Führen Sie Ihr Partnerprogramm im CRM: Provisionsplan und Partnervertrag festlegen, Partner anlegen, Kundenzahlungen erfassen, Provisionen freigeben und Auszahlungen erfassen — jede Änderung wird protokolliert.",
      ],
    },
  },
  {
    version: '0.430.0-beta',
    date: '2026-10-22',
    time: '11:06',
    commit: '9ff0a22',
    highlights: {
      en: [
        "Affiliate partners get their own sign-in area and are covered by your two-factor policy.",
        "Partners must accept the current programme contract before they can use their area, and they are notified whenever their payout bank details change.",
      ],
      tr: [
        "Affiliate partnerleri kendi giriş alanına sahip ve iki adımlı doğrulama politikanız onları da kapsıyor.",
        "Partnerler, alanlarını kullanmadan önce güncel program sözleşmesini kabul ediyor ve ödeme banka bilgileri her değiştiğinde bilgilendiriliyor.",
      ],
      de: [
        "Affiliate-Partner erhalten einen eigenen Anmeldebereich und sind von Ihrer Zwei-Faktor-Richtlinie erfasst.",
        "Partner müssen den aktuellen Programmvertrag akzeptieren, bevor sie ihren Bereich nutzen, und werden bei jeder Änderung ihrer Bankverbindung für Auszahlungen benachrichtigt.",
      ],
    },
  },
  {
    version: '0.429.0-beta',
    date: '2026-10-21',
    time: '17:47',
    commit: '6defb72',
    highlights: {
      en: [
        "Single sign-on setup can now import your identity provider's metadata file or URL, warns 30 and 7 days before its certificate expires, and has a Test connection button.",
      ],
      tr: [
        "Tek oturum açma kurulumu artık kimlik sağlayıcının metadata dosyasını veya adresini içe aktarabiliyor, sertifikanın süresi dolmadan 30 ve 7 gün önce uyarıyor ve bir Bağlantıyı test et düğmesi sunuyor.",
      ],
      de: [
        "Die Single-Sign-on-Einrichtung kann jetzt die Metadaten-Datei oder -URL Ihres Identity Providers importieren, warnt 30 und 7 Tage vor Ablauf des Zertifikats und bietet eine Schaltfläche „Verbindung testen“.",
      ],
    },
  },
  {
    version: '0.428.0-beta',
    date: '2026-10-21',
    time: '17:41',
    commit: '53859ec',
    highlights: {
      en: [
        "Candidates can apply to open roles from the Jobs page — answering the company's screening questions — follow their applications and withdraw them.",
      ],
      tr: [
        "Adaylar İlanlar sayfasından açık pozisyonlara başvurabilir — şirketin ön eleme sorularını yanıtlayarak —, başvurularını izleyebilir ve geri çekebilir.",
      ],
      de: [
        "Kandidat:innen können sich auf der Stellenseite auf offene Stellen bewerben – mit den Vorauswahlfragen des Unternehmens –, ihre Bewerbungen verfolgen und zurückziehen.",
      ],
    },
  },
  {
    version: '0.427.0-beta',
    date: '2026-10-21',
    time: '17:40',
    commit: '6392a89',
    highlights: {
      en: [
        "Mentors and mentees now read and accept the mentoring agreement when their pairing starts, and admins can see and filter which pairings have signed — nothing is ever locked while it is unsigned.",
      ],
      tr: [
        "Mentorlar ve mentee'ler artık eşleşmeleri başlarken mentorluk sözleşmesini okuyup kabul ediyor; yöneticiler hangi eşleşmelerin imzaladığını görüp filtreleyebiliyor — imzalanmadığı sürece hiçbir şey kilitlenmez.",
      ],
      de: [
        "Mentor:innen und Mentees lesen und bestätigen die Mentoring-Vereinbarung jetzt zum Start ihres Paares, und Admins sehen und filtern, welche Paare unterschrieben haben — solange nichts unterschrieben ist, wird nichts gesperrt.",
      ],
    },
  },
  {
    version: '0.426.0-beta',
    date: '2026-10-21',
    time: '17:37',
    commit: '9300378',
    highlights: {
      en: [
        "Admins have a new Audit trail page: who impersonated whom, password resets, merges and decisions — with filters, and the IP and browser behind each impersonation.",
      ],
      tr: [
        "Yöneticiler için yeni Denetim kaydı sayfası: kim kimin hesabına girdi, parola sıfırlamaları, birleştirmeler ve kararlar — süzgeçlerle ve her hesaba girmenin IP ve tarayıcı bilgisiyle.",
      ],
      de: [
        "Admins haben eine neue Seite „Prüfprotokoll“: wer wessen Konto übernommen hat, Passwort-Resets, Zusammenführungen und Entscheidungen — mit Filtern sowie IP und Browser hinter jedem Identitätswechsel.",
      ],
    },
  },
  {
    version: '0.424.0-beta',
    date: '2026-10-21',
    time: '17:29',
    commit: '6653d92',
    highlights: {
      en: [
        "Integrations can now send up to 500 candidates in one API call; each one is checked for duplicates and reported back individually, with an optional dry run that changes nothing.",
      ],
      tr: [
        "Entegrasyonlar artık tek bir API çağrısıyla 500'e kadar aday gönderebiliyor; her biri mükerrer kayıt için kontrol edilip tek tek raporlanıyor, hiçbir şeyi değiştirmeyen isteğe bağlı bir deneme çalıştırması da var.",
      ],
      de: [
        "Integrationen können jetzt bis zu 500 Kandidat:innen in einem API-Aufruf senden; jede:r wird auf Dubletten geprüft und einzeln zurückgemeldet, mit einem optionalen Probelauf, der nichts verändert.",
      ],
    },
  },
  {
    version: '0.421.0-beta',
    date: '2026-10-21',
    time: '14:08',
    commit: 'e460969',
    highlights: {
      en: [
        "New Matching rules page: decide which criteria count and how much, mark rules as required, and try a draft on your unmatched mentees before saving it — it shows who would match whom and which rule is too tight.",
      ],
      tr: [
        "Yeni Eşleştirme kuralları sayfası: hangi ölçütlerin ne kadar önemli olduğunu belirle, kuralları zorunlu işaretle ve bir taslağı kaydetmeden önce mentörü olmayan mentee'ler üzerinde dene — kimin kimle eşleşeceğini ve hangi kuralın fazla sıkı olduğunu gösterir.",
      ],
      de: [
        "Neue Seite „Matching-Regeln“: Lege fest, welche Kriterien wie stark zählen, markiere Pflichtregeln und teste einen Entwurf an Mentees ohne Mentor, bevor du ihn speicherst — sie zeigt, wer zu wem passen würde und welche Regel zu streng ist.",
      ],
    },
  },
  {
    version: '0.419.0-beta',
    date: '2026-10-21',
    time: '14:01',
    commit: 'f0d8253',
    highlights: {
      en: [
        "Connect Klaviyo with a read-only key: every profile becomes a lead on your pipeline and stays in sync every 15 minutes — nothing is written back and no lead is e-mailed.",
      ],
      tr: [
        "Klaviyo’yu salt okunur bir anahtarla bağlayın: her profil satış hattınızda bir potansiyel müşteri olur ve 15 dakikada bir eşitlenir — geri hiçbir şey yazılmaz, potansiyel müşterilere e-posta gitmez.",
      ],
      de: [
        "Verbinden Sie Klaviyo mit einem nur lesenden Schlüssel: Jedes Profil wird ein Lead in Ihrer Pipeline und bleibt alle 15 Minuten synchron — nichts wird zurückgeschrieben, kein Lead wird angeschrieben.",
      ],
    },
  },
  {
    version: '0.418.2-beta',
    date: '2026-10-21',
    time: '13:57',
    commit: 'b65ca8e',
    highlights: {
      en: [
        "Paused mentorships are no longer flagged in relationship health, and the destination report never lets a small group be worked out from the totals.",
      ],
      tr: [
        "Duraklatılmış mentorluklar artık ilişki sağlığında işaretlenmiyor ve destinasyon raporu küçük bir grubun sonucunun toplamlardan çıkarılmasına izin vermiyor.",
      ],
      de: [
        "Pausierte Mentorings werden in der Beziehungsgesundheit nicht mehr markiert, und der Verbleibsbericht lässt eine kleine Gruppe nie aus den Gesamtzahlen herausrechnen.",
      ],
    },
  },
  {
    version: '0.418.1-beta',
    date: '2026-10-21',
    time: '13:57',
    commit: '15ac636',
    highlights: {
      en: [
        "The skill vocabulary page now fits on a phone screen.",
      ],
      tr: [
        "Beceri sözlüğü sayfası artık telefon ekranına sığıyor.",
      ],
      de: [
        "Die Seite mit dem Kompetenz-Vokabular passt jetzt auf einen Handybildschirm.",
      ],
    },
  },
  {
    version: '0.418.0-beta',
    date: '2026-10-21',
    time: '13:54',
    commit: '828e7c5',
    highlights: {
      en: [
        "When a meeting is moved or cancelled, everyone invited — guests included — is told, with the old and new time or the reason. Anyone who cannot make a meeting can now suggest another time, and the organiser can accept it in one click.",
      ],
      tr: [
        "Bir toplantı taşındığında veya iptal edildiğinde, misafirler dahil davet edilen herkese eski ve yeni saatle ya da gerekçeyle haber verilir. Toplantıya katılamayan kişi artık başka bir saat önerebilir; düzenleyen tek tıkla kabul edebilir.",
      ],
      de: [
        "Wird ein Meeting verschoben oder abgesagt, erfahren es alle Eingeladenen, auch Gäste, mit alter und neuer Zeit oder dem Grund. Wer nicht kann, schlägt jetzt eine andere Zeit vor, und die organisierende Person nimmt sie mit einem Klick an.",
      ],
    },
  },
  {
    version: '0.417.0-beta',
    date: '2026-10-21',
    time: '13:50',
    commit: '1d0061d',
    highlights: {
      en: [
        "Custom pipeline stages can be placed in a board phase, and “advance selected” now works on custom pipelines — and tells you which candidates did not move and why.",
      ],
      tr: [
        "Özel pipeline aşamaları panoda bir evreye yerleştirilebilir; “seçilenleri ilerlet” artık özel pipeline'larda da çalışıyor ve hangi adayların neden yerinde kaldığını söylüyor.",
      ],
      de: [
        "Eigene Pipeline-Phasen lassen sich einem Board-Abschnitt zuordnen, und „Auswahl weiterschieben“ funktioniert jetzt auch bei eigenen Pipelines — und sagt, wer nicht bewegt wurde und warum.",
      ],
    },
  },
  {
    version: '0.415.0-beta',
    date: '2026-10-21',
    time: '13:25',
    commit: 'ce09349',
    highlights: {
      en: [
        "Mentees get a Jobs page: the open roles of the programme's companies, searchable by role, company, city, work mode and skill.",
      ],
      tr: [
        "Menteeler için İlanlar sayfası: programdaki şirketlerin açık pozisyonları; pozisyona, şirkete, şehre, çalışma şekline ve yetkinliğe göre aranabilir.",
      ],
      de: [
        "Mentees erhalten eine Stellenseite: die offenen Stellen der Unternehmen im Programm, durchsuchbar nach Stelle, Unternehmen, Stadt, Arbeitsmodell und Kompetenz.",
      ],
    },
  },
  {
    version: '0.414.0-beta',
    date: '2026-10-21',
    time: '13:24',
    commit: '9751169',
    highlights: {
      en: [
        "Integrations can now request a full export of a data set through the API and download it as a single file, through a link that expires on its own.",
      ],
      tr: [
        "Entegrasyonlar artık API üzerinden bir veri kümesinin tamamını dışa aktarmayı isteyip tek bir dosya olarak indirebiliyor; indirme bağlantısının süresi kendiliğinden doluyor.",
      ],
      de: [
        "Integrationen können jetzt über die API einen vollständigen Export eines Datenbestands anfordern und ihn als eine Datei herunterladen, über einen Link, der von selbst abläuft.",
      ],
    },
  },
  {
    version: '0.413.0-beta',
    date: '2026-10-21',
    time: '13:00',
    commit: '2e94241',
    highlights: {
      en: [
        "Billing now shows which features your plan includes and which were granted on top, with the end date of any time-limited grant.",
      ],
      tr: [
        "Faturalandırma artık planınızın hangi özellikleri içerdiğini ve hangilerinin ek olarak tanımlandığını, süreli tanımların bitiş tarihiyle birlikte gösteriyor.",
      ],
      de: [
        "Die Abrechnung zeigt jetzt, welche Funktionen Ihr Plan enthält und welche zusätzlich freigeschaltet wurden, samt Enddatum befristeter Freischaltungen.",
      ],
    },
  },
  {
    version: '0.412.0-beta',
    date: '2026-10-21',
    time: '12:59',
    commit: '630346f',
    highlights: {
      en: [
        "Document requirements can now require approval — by a mentor, the programme, the company or an external reviewer by e-mail link, in order — and can expire after a set number of days.",
      ],
      tr: [
        "Belge gereklilikleri artık onay isteyebilir — mentor, program, şirket ya da e-posta bağlantısıyla harici bir onaylayıcı tarafından, sırayla — ve belirli bir gün sonra süresi dolabilir.",
      ],
      de: [
        "Dokumentanforderungen können jetzt eine Freigabe verlangen – durch Mentor, Programm, Unternehmen oder eine externe Person per E-Mail-Link, der Reihe nach – und nach einer festgelegten Anzahl Tage ablaufen.",
      ],
    },
  },
  {
    version: '0.409.0-beta',
    date: '2026-10-21',
    time: '05:05',
    commit: 'd23b6d6',
    highlights: {
      en: [
        "Programme admins can now write a mentoring agreement in English, Turkish and German — every change is saved as a new version, so what someone accepted never changes.",
      ],
      tr: [
        "Program yöneticileri artık İngilizce, Türkçe ve Almanca bir mentorluk sözleşmesi yazabiliyor — her değişiklik yeni bir sürüm olarak kaydedilir, böylece birinin kabul ettiği metin asla değişmez.",
      ],
      de: [
        "Programmverantwortliche können jetzt eine Mentoring-Vereinbarung auf Englisch, Türkisch und Deutsch verfassen — jede Änderung wird als neue Version gespeichert, damit sich nie ändert, was jemand angenommen hat.",
      ],
    },
  },
  {
    version: '0.408.0-beta',
    date: '2026-10-21',
    time: '05:03',
    commit: '9e0176b',
    highlights: {
      en: [
        "New SLA queue for administrators: every overdue stage in one list, with filters, bulk acknowledge and snooze — plus your stage SLA compliance rate, with exactly how it is counted.",
      ],
      tr: [
        "Yöneticiler için yeni SLA kuyruğu: geciken tüm aşamalar tek listede, filtreler, toplu onay ve erteleme ile — ayrıca aşama SLA uyum oranınız ve tam olarak nasıl hesaplandığı.",
      ],
      de: [
        "Neue SLA-Warteschlange für Administratoren: alle überfälligen Phasen in einer Liste, mit Filtern, Sammelbestätigung und Zurückstellen — dazu eure Phasen-SLA-Einhaltung und genau, wie sie gezählt wird.",
      ],
    },
  },
  {
    version: '0.406.2-beta',
    date: '2026-10-21',
    time: '04:55',
    commit: '64a3b54',
    highlights: {
      en: [
        "Single sign-on pages and several screen-reader labels now appear in your language.",
      ],
      tr: [
        "Tek oturum açma (SSO) sayfaları ve birkaç ekran okuyucu etiketi artık sizin dilinizde görünüyor.",
      ],
      de: [
        "Die Single-Sign-on-Seiten und mehrere Screenreader-Beschriftungen erscheinen jetzt in Ihrer Sprache.",
      ],
    },
  },
  {
    version: '0.406.0-beta',
    date: '2026-10-21',
    time: '01:46',
    commit: 'ce42015',
    highlights: {
      en: [
        "Admins can ask to move to another plan; operators apply or decline the request from a queue, and the plan changes immediately.",
      ],
      tr: [
        "Adminler başka bir plana geçmeyi talep edebilir; operatörler talebi bir kuyruktan uygular ya da reddeder ve plan hemen değişir.",
      ],
      de: [
        "Admins können einen Planwechsel anfragen; Operatoren wenden die Anfrage aus einer Warteschlange an oder lehnen sie ab, und der Plan ändert sich sofort.",
      ],
    },
  },
  {
    version: '0.405.0-beta',
    date: '2026-10-21',
    time: '01:44',
    commit: '0896fe0',
    highlights: {
      en: [
        "Each active mentorship now shows its health score, a 30-day trend and the reasons behind it wherever the pair is opened.",
      ],
      tr: [
        "Her aktif mentorluk, eşleşmenin açıldığı her yerde artık sağlık puanını, 30 günlük eğilimini ve bunun gerekçelerini gösteriyor.",
      ],
      de: [
        "Jede aktive Mentoring-Beziehung zeigt jetzt überall, wo das Paar geöffnet wird, ihren Gesundheitswert, den 30-Tage-Verlauf und die Gründe dafür.",
      ],
    },
  },
  {
    version: '0.404.0-beta',
    date: '2026-10-21',
    time: '01:40',
    commit: '9424bee',
    highlights: {
      en: [
        "Single sign-on now supports Single Logout: signing out of your identity provider signs you out here on every device, and signing out here also signs you out at your identity provider.",
      ],
      tr: [
        "Tek oturum açma artık Tek Çıkış'ı (Single Logout) destekliyor: kimlik sağlayıcınızdan çıkmak sizi buradan tüm cihazlarda çıkarır, buradan çıkmak da kimlik sağlayıcınızdan çıkarır.",
      ],
      de: [
        "Single Sign-on unterstützt jetzt Single Logout: Wer sich beim Identity Provider abmeldet, ist hier auf allen Geräten abgemeldet, und wer sich hier abmeldet, auch beim Identity Provider.",
      ],
    },
  },
  {
    version: '0.400.0-beta',
    date: '2026-10-21',
    time: '01:37',
    commit: '200d06d',
    highlights: {
      en: [
        "Admins can now create a survey from a ready-made instrument and send it right away; questions that too few people answered stay hidden in the results.",
      ],
      tr: [
        "Yöneticiler artık hazır bir şablondan anket oluşturup hemen gönderebiliyor; çok az kişinin yanıtladığı sorular sonuçlarda gizli kalıyor.",
      ],
      de: [
        "Admins können jetzt eine Umfrage aus einer fertigen Vorlage anlegen und sofort versenden; Fragen, die zu wenige beantwortet haben, bleiben in den Ergebnissen verborgen.",
      ],
    },
  },
  {
    version: '0.399.0-beta',
    date: '2026-10-21',
    time: '01:37',
    commit: 'c741a8d',
    highlights: {
      en: [
        "Reports can be sliced by your own attributes — department, location, tenure and more — on the new Reports screen and in scheduled reports. Groups under five people are always combined, and the totals still add up.",
      ],
      tr: [
        "Raporlar artık kendi özniteliklerinize — bölüm, konum, kıdem ve daha fazlası — göre yeni Raporlar ekranında ve zamanlanmış raporlarda kırılabilir. Beş kişiden küçük gruplar her zaman birleştirilir ve toplamlar tutar.",
      ],
      de: [
        "Berichte lassen sich jetzt nach Ihren eigenen Attributen — Abteilung, Standort, Betriebszugehörigkeit und mehr — aufschlüsseln, im neuen Bildschirm „Berichte“ und in geplanten Berichten. Gruppen unter fünf Personen werden immer zusammengefasst, und die Summen stimmen.",
      ],
    },
  },
  {
    version: '0.398.0-beta',
    date: '2026-10-21',
    time: '01:35',
    commit: '400304e',
    highlights: {
      en: [
        "The executive dashboard now shows how many people in your pipeline reach the finish line by a date you choose, at your current conversion rate, and which stage needs more mentors. The arithmetic is shown.",
      ],
      tr: [
        "Yönetici panosu artık, mevcut dönüşüm oranınızla hattınızdaki kaç kişinin seçtiğiniz tarihe kadar hedefe ulaştığını ve hangi aşamada daha fazla mentor gerektiğini gösteriyor. Hesap da açıkça görülüyor.",
      ],
      de: [
        "Das Executive-Dashboard zeigt jetzt, wie viele Personen in Ihrer Pipeline bei der aktuellen Konversionsrate bis zu einem gewählten Datum das Ziel erreichen und auf welcher Stufe mehr Mentorinnen und Mentoren gebraucht werden. Die Rechnung ist sichtbar.",
      ],
    },
  },
  {
    version: '0.397.0-beta',
    date: '2026-10-21',
    time: '01:28',
    commit: '9255259',
    highlights: {
      en: [
        "Addresses that bounce or report our mail as spam are no longer mailed; admins can review and delist them under Settings → Email deliverability → Suppressions.",
      ],
      tr: [
        "Geri dönen ya da e-postalarımızı spam olarak bildiren adreslere artık e-posta gönderilmiyor; yöneticiler bunları Ayarlar → E-posta ulaşılabilirliği → Engellenenler altında inceleyip listeden çıkarabilir.",
      ],
      de: [
        "An Adressen, die zurückprallen oder unsere Mails als Spam melden, wird nicht mehr gesendet; Admins können sie unter Einstellungen → E-Mail-Zustellbarkeit → Sperrungen prüfen und entsperren.",
      ],
    },
  },
  {
    version: '0.396.0-beta',
    date: '2026-10-21',
    time: '01:14',
    commit: 'df8c7c4',
    highlights: {
      en: [
        "Invitation links now open a sign-up page in the inviting organization's own colours and logo.",
      ],
      tr: [
        "Davet bağlantıları artık kayıt sayfasını davet eden kurumun kendi renkleri ve logosuyla açıyor.",
      ],
      de: [
        "Einladungslinks öffnen die Registrierungsseite jetzt in den Farben und mit dem Logo der einladenden Organisation.",
      ],
    },
  },
  {
    version: '0.395.0-beta',
    date: '2026-10-21',
    time: '01:14',
    commit: 'df4e543',
    highlights: {
      en: [
        "Companies get a recruiting report: funnel, time to hire, time to fill, where candidates came from and a monthly trend for any period — with print, Excel export and, on Employer Plus, an anonymous benchmark.",
      ],
      tr: [
        "Şirketler bir işe alım raporu alıyor: herhangi bir dönem için huni, işe alım süresi, doldurma süresi, adayların nereden geldiği ve aylık eğilim — yazdırma, Excel dışa aktarma ve Employer Plus'ta anonim kıyaslama ile.",
      ],
      de: [
        "Unternehmen erhalten einen Recruiting-Bericht: Trichter, Zeit bis zur Einstellung, Besetzungsdauer, Herkunft der Bewerbungen und monatlicher Verlauf für jeden Zeitraum – mit Drucken, Excel-Export und, in Employer Plus, einem anonymen Vergleich.",
      ],
    },
  },
  {
    version: '0.392.0-beta',
    date: '2026-10-21',
    time: '01:08',
    commit: '56b70a2',
    highlights: {
      en: [
        "Stage service levels can now escalate: if a stage is still overdue a set number of days after its deadline, your organisation's administrators are told too — once.",
      ],
      tr: [
        "Aşama hizmet seviyeleri artık üst kademeye iletilebiliyor: bir aşama, son tarihinden belirlenen gün sayısı sonra hâlâ gecikmişse kurumunuzun yöneticilerine de bir kez haber verilir.",
      ],
      de: [
        "Phasen-Servicelevel können jetzt eskalieren: Ist eine Phase eine festgelegte Zahl von Tagen nach ihrer Frist noch überfällig, werden auch die Administratoren deiner Organisation informiert — einmal.",
      ],
    },
  },
  {
    version: '0.390.0-beta',
    date: '2026-10-21',
    time: '00:18',
    commit: 'ce43ba9',
    highlights: {
      en: [
        "The analytics screen now draws real charts, including a new line that shows how conversion changes month by month over the period you pick.",
      ],
      tr: [
        "Analiz ekranı artık gerçek grafikler çiziyor. Yeni bir çizgi grafik, seçtiğiniz dönemde dönüşümün aydan aya nasıl değiştiğini gösteriyor.",
      ],
      de: [
        "Die Analyseansicht zeichnet jetzt echte Diagramme, darunter eine neue Linie, die zeigt, wie sich die Konversion im gewählten Zeitraum von Monat zu Monat entwickelt.",
      ],
    },
  },
  {
    version: '0.388.0-beta',
    date: '2026-10-21',
    time: '00:12',
    commit: 'ee0f298',
    highlights: {
      en: [
        "Admins can now see their own plan, this month's active pairs against the plan's band and the last twelve months under Billing.",
      ],
      tr: [
        "Adminler artık Faturalandırma altında kendi planlarını, bu ayki aktif çiftlerini planın bandına göre ve son on iki ayı görebilir.",
      ],
      de: [
        "Admins sehen unter Abrechnung jetzt ihren eigenen Plan, die aktiven Paare dieses Monats im Verhältnis zum Kontingent und die letzten zwölf Monate.",
      ],
    },
  },
  {
    version: '0.386.0-beta',
    date: '2026-10-20',
    time: '23:51',
    commit: '0bd1ee6',
    highlights: {
      en: [
        "Mentor suggestions now understand related skills — a mentee who knows React is also shown mentors with Frontend experience, ranked below an exact match and labelled as related.",
        "Open-position alerts for companies now match on the role's required skills and list which skills matched.",
      ],
      tr: [
        "Mentor önerileri artık ilişkili becerileri anlıyor — React bilen bir mentee'ye Frontend deneyimli mentorlar da gösteriliyor; tam eşleşmenin altında ve “ilişkili” olarak işaretli.",
        "Firmalara giden açık pozisyon uyarıları artık pozisyonun gerekli becerilerine göre eşleşiyor ve hangi becerilerin eşleştiğini listeliyor.",
      ],
      de: [
        "Mentor-Vorschläge verstehen jetzt verwandte Skills — wer React kann, sieht auch Mentor:innen mit Frontend-Erfahrung, unterhalb eines exakten Treffers und als verwandt markiert.",
        "Hinweise auf offene Stellen für Unternehmen gleichen jetzt die geforderten Skills der Stelle ab und nennen die passenden Skills.",
      ],
    },
  },
  {
    version: '0.385.0-beta',
    date: '2026-10-20',
    time: '23:34',
    commit: 'e52225d',
    highlights: {
      en: [
        "Automation platforms can now subscribe to events and unsubscribe again by themselves through the public API, and check a key without reading any data.",
      ],
      tr: [
        "Otomasyon platformları artık genel API üzerinden olaylara kendileri abone olup aboneliği kaldırabiliyor ve bir anahtarı hiçbir veri okumadan doğrulayabiliyor.",
      ],
      de: [
        "Automatisierungsplattformen können Ereignisse jetzt selbst über die öffentliche API abonnieren und wieder abbestellen und einen Schlüssel prüfen, ohne Daten zu lesen.",
      ],
    },
  },
  {
    version: '0.384.1-beta',
    date: '2026-10-20',
    time: '20:26',
    commit: '6c434e5',
    highlights: {
      en: [
        "Searching mentors, candidates or the talent pool by skill now finds everyone who has it — no matter how long the list is — and the count is exact.",
      ],
      tr: [
        "Mentorları, adayları veya yetenek havuzunu beceriye göre aramak artık o beceriye sahip herkesi buluyor — liste ne kadar uzun olursa olsun — ve sayı tam doğru.",
      ],
      de: [
        "Die Skill-Suche in Mentor:innen, Kandidat:innen und im Talentpool findet jetzt alle, die den Skill haben — egal wie lang die Liste ist — und die Anzahl stimmt genau.",
      ],
    },
  },
  {
    version: '0.384.0-beta',
    date: '2026-10-20',
    time: '20:24',
    commit: '85bdadb',
    highlights: {
      en: [
        "Attribute values can be imported from a CSV file, with a preview that shows unmatched and invalid rows before anything is written.",
      ],
      tr: [
        "Öznitelik değerleri bir CSV dosyasından içe aktarılabilir; önizleme, hiçbir şey yazılmadan önce eşleşmeyen ve hatalı satırları gösterir.",
      ],
      de: [
        "Attributwerte lassen sich aus einer CSV-Datei importieren — mit einer Vorschau, die nicht zugeordnete und fehlerhafte Zeilen zeigt, bevor etwas geschrieben wird.",
      ],
    },
  },
  {
    version: '0.383.0-beta',
    date: '2026-10-20',
    time: '20:21',
    commit: '8658f66',
    highlights: {
      en: [
        "Skill fields now suggest skills as you type — pick one with the arrow keys and Enter, so everyone's “React” is the same React. Anything not on the list can still be added.",
      ],
      tr: [
        "Beceri alanları artık yazarken öneri sunuyor — ok tuşları ve Enter ile seç; böylece herkesin “React”i aynı React oluyor. Listede olmayan bir beceriyi yine de ekleyebilirsin.",
      ],
      de: [
        "Skill-Felder schlagen jetzt beim Tippen Skills vor — mit Pfeiltasten und Enter auswählen, damit „React“ bei allen dasselbe React ist. Was nicht in der Liste steht, lässt sich trotzdem hinzufügen.",
      ],
    },
  },
  {
    version: '0.382.0-beta',
    date: '2026-10-20',
    time: '20:10',
    commit: '1f8ba76',
    highlights: {
      en: [
        "Mentors and mentees now see the programme journey on their pairing — what is due now, what comes next, and what is already done, with the same dates on both sides.",
      ],
      tr: [
        "Mentorlar ve mentee'ler artık eşleşmelerinde program akışını görüyor — şimdi ne var, sırada ne var ve ne tamamlandı; iki tarafta da aynı tarihlerle.",
      ],
      de: [
        "Mentor:innen und Mentees sehen jetzt den Programmablauf ihres Paares — was jetzt fällig ist, was als Nächstes kommt und was schon erledigt ist, auf beiden Seiten mit denselben Terminen.",
      ],
    },
  },
  {
    version: '0.381.0-beta',
    date: '2026-10-20',
    time: '20:08',
    commit: '020b011',
    highlights: {
      en: [
        "Other systems can now create and update candidates, move a relationship's stage and log interactions through the public API — with the same notifications and history as in the app.",
      ],
      tr: [
        "Diğer sistemler artık genel API üzerinden aday oluşturup güncelleyebiliyor, bir ilişkinin aşamasını ilerletebiliyor ve etkileşim kaydedebiliyor — uygulamadakiyle aynı bildirim ve geçmişle.",
      ],
      de: [
        "Andere Systeme können jetzt über die öffentliche API Kandidaten anlegen und ändern, die Phase einer Beziehung verschieben und Interaktionen erfassen — mit denselben Benachrichtigungen und demselben Verlauf wie in der App.",
      ],
    },
  },
  {
    version: '0.380.0-beta',
    date: '2026-10-20',
    time: '19:46',
    commit: '912277b',
    highlights: {
      en: [
        "Admins can define their own attributes — such as department, level, location or start date — in three languages, as the dimensions reports will be sliced by.",
      ],
      tr: [
        "Yöneticiler bölüm, seviye, konum veya başlangıç tarihi gibi kendi özniteliklerini üç dilde tanımlayabilir; raporlar bu boyutlara göre kırılacak.",
      ],
      de: [
        "Admins können eigene Attribute wie Abteilung, Ebene, Standort oder Eintrittsdatum in drei Sprachen anlegen — die Dimensionen, nach denen Berichte aufgeschlüsselt werden.",
      ],
    },
  },
  {
    version: '0.379.1-beta',
    date: '2026-10-20',
    time: '19:39',
    commit: 'ff9f700',
    highlights: {
      en: [
        "Changes to an organization's settings now always appear in that organization's own audit log and audit stream.",
      ],
      tr: [
        "Bir organizasyonun ayarlarındaki değişiklikler artık her zaman o organizasyonun kendi denetim kaydında ve denetim akışında görünür.",
      ],
      de: [
        "Änderungen an den Einstellungen einer Organisation erscheinen jetzt immer im Audit-Protokoll und Audit-Stream genau dieser Organisation.",
      ],
    },
  },
  {
    version: '0.379.0-beta',
    date: '2026-10-20',
    time: '19:38',
    commit: '5bbbce7',
    highlights: {
      en: [
        "New hiring desk for programme admins: interview requests awaiting a decision, stalled applications, offers about to expire and open roles with no applicants — on one screen, each with a link to where you act.",
      ],
      tr: [
        "Program yöneticileri için yeni işe alım masası: karar bekleyen mülakat talepleri, takılan başvurular, süresi dolmak üzere olan teklifler ve adayı olmayan açık pozisyonlar — tek ekranda, her biri işlem yapılacak yere bağlantılı.",
      ],
      de: [
        "Neuer Recruiting-Schreibtisch für Programm-Admins: Gesprächsanfragen ohne Entscheidung, festgefahrene Bewerbungen, bald ablaufende Angebote und offene Stellen ohne Bewerbungen – auf einem Bildschirm, jeweils mit einem Link dorthin, wo du handelst.",
      ],
    },
  },
  {
    version: '0.378.0-beta',
    date: '2026-10-20',
    time: '19:30',
    commit: '061f320',
    highlights: {
      en: [
        "Admins can now curate the skill list under Admin → Skills: fix labels in English, Turkish and German, add spellings, merge duplicates (with a preview of who is affected), retire skills and mark which skills are close neighbours.",
      ],
      tr: [
        "Yöneticiler artık beceri listesini Yönetim → Beceriler altında düzenleyebilir: etiketleri İngilizce, Türkçe ve Almanca düzelt, yazımlar ekle, kopyaları birleştir (kimin etkileneceğini önceden görerek), becerileri emekliye ayır ve hangi becerilerin yakın komşu olduğunu işaretle.",
      ],
      de: [
        "Admins können die Skill-Liste jetzt unter Admin → Skills pflegen: Bezeichnungen auf Englisch, Türkisch und Deutsch korrigieren, Schreibweisen ergänzen, Duplikate zusammenführen (mit Vorschau, wer betroffen ist), Skills stilllegen und enge Nachbarn markieren.",
      ],
    },
  },
  {
    version: '0.377.0-beta',
    date: '2026-10-20',
    time: '19:14',
    commit: '2fa0d31',
    highlights: {
      en: [
        "Programme owners can now lay out a journey step by step — a nudge on day 3, a first goal on day 7 — preview the dates for any pair, and publish it.",
      ],
      tr: [
        "Program sahipleri artık akışı adım adım kurgulayabilir — 3. günde bir hatırlatma, 7. günde ilk hedef — herhangi bir ikilinin tarihlerini önizleyip yayınlayabilir.",
      ],
      de: [
        "Programmverantwortliche können jetzt einen Ablauf Schritt für Schritt anlegen — eine Erinnerung an Tag 3, ein erstes Ziel an Tag 7 —, die Termine für jedes Paar vorab ansehen und ihn veröffentlichen.",
      ],
    },
  },
  {
    version: '0.375.0-beta',
    date: '2026-10-20',
    time: '18:59',
    commit: '7edb1e0',
    highlights: {
      en: [
        "A role's page is now an applicant board: one column per stage with live counts, filters by skill, city and name, moving one or several candidates at once, and a candidate preview without leaving the page.",
      ],
      tr: [
        "Bir pozisyonun sayfası artık bir aday panosu: her aşama için bir sütun ve güncel sayılar, yetkinliğe, şehre ve isme göre filtreler, bir veya birkaç adayı birlikte taşıma ve sayfadan çıkmadan aday önizlemesi.",
      ],
      de: [
        "Die Seite einer Stelle ist jetzt eine Bewerbungsübersicht: eine Spalte pro Phase mit aktuellen Zahlen, Filter nach Kompetenz, Stadt und Name, eine oder mehrere Bewerbungen auf einmal verschieben und eine Vorschau der Person, ohne die Seite zu verlassen.",
      ],
    },
  },
  {
    version: '0.374.0-beta',
    date: '2026-10-20',
    time: '18:42',
    commit: 'fe5e900',
    highlights: {
      en: [
        "The public API now also reads relationships, interactions, meetings, companies, requisitions, offers and interview requests — each with its own permission, and interaction notes only with an extra one.",
      ],
      tr: [
        "Genel API artık ilişkileri, etkileşimleri, toplantıları, şirketleri, iş taleplerini, teklifleri ve mülakat taleplerini de okuyabiliyor — her biri kendi izniyle; etkileşim notları ise yalnızca ek bir izinle.",
      ],
      de: [
        "Die öffentliche API liest jetzt auch Beziehungen, Interaktionen, Meetings, Unternehmen, Stellen, Angebote und Interviewanfragen — jeweils mit eigener Berechtigung, Interaktionsnotizen nur mit einer zusätzlichen.",
      ],
    },
  },
  {
    version: '0.373.1-beta',
    date: '2026-10-20',
    time: '18:41',
    commit: 'c4cfb77',
    highlights: {
      en: [
        "Opening a link to an older release note now reliably scrolls to that entry.",
      ],
      tr: [
        "Eski bir sürüm notuna giden bağlantı artık sayfayı güvenilir şekilde o kayda kaydırıyor.",
      ],
      de: [
        "Ein Link auf einen älteren Versionshinweis scrollt jetzt zuverlässig zu diesem Eintrag.",
      ],
    },
  },
  {
    version: '0.371.0-beta',
    date: '2026-10-20',
    time: '18:25',
    commit: 'aa3797b',
    highlights: {
      en: [
        "The public API now pages through candidates with a cursor, can return only what changed since a given time, and answers every error with a stable, machine-readable type.",
      ],
      tr: [
        "Genel API artık adayları bir imleçle sayfa sayfa dönüyor, yalnızca belirli bir andan beri değişenleri verebiliyor ve her hatayı makinenin okuyabileceği sabit bir türle yanıtlıyor.",
      ],
      de: [
        "Die öffentliche API blättert Kandidaten jetzt per Cursor, liefert auf Wunsch nur seit einem Zeitpunkt Geändertes und beantwortet jeden Fehler mit einem stabilen, maschinenlesbaren Typ.",
      ],
    },
  },
  {
    version: '0.369.0-beta',
    date: '2026-10-20',
    time: '18:07',
    commit: '2e974b8',
    highlights: {
      en: [
        "When a candidate accepts an offer, their application for that role is marked hired automatically.",
      ],
      tr: [
        "Bir aday teklifi kabul ettiğinde, o pozisyon için başvurusu otomatik olarak işe alındı olarak işaretlenir.",
      ],
      de: [
        "Nimmt eine Kandidatin oder ein Kandidat ein Angebot an, wird die Bewerbung für diese Stelle automatisch als eingestellt markiert.",
      ],
    },
  },
  {
    version: '0.368.7-beta',
    date: '2026-10-20',
    time: '17:58',
    commit: 'ca2149e',
    highlights: {
      en: [
        "Signing in through your organisation's single sign-on, or being signed back in on a remembered device, no longer occasionally drops you on the sign-in page.",
      ],
      tr: [
        "Kurumunuzun tek oturum açma (SSO) sistemiyle girişte ya da hatırlanan bir cihazda yeniden oturum açılırken ara sıra giriş sayfasına düşme sorunu giderildi.",
      ],
      de: [
        "Die Anmeldung über das Single Sign-on Ihrer Organisation und die erneute Anmeldung auf einem gemerkten Gerät landen nicht mehr gelegentlich auf der Anmeldeseite.",
      ],
    },
  },
  {
    version: '0.368.4-beta',
    date: '2026-10-19',
    time: '20:54',
    commit: '43de234',
    highlights: {
      en: [
        "The sales product now speaks only in leads, sales reps, accounts and deals — no mentoring or internship wording is left on its screens, e-mails or notifications.",
      ],
      tr: [
        "Satış ürünü artık yalnızca müşteri adayı, satış temsilcisi, hesap ve fırsat diliyle konuşuyor — ekranlarında, e-postalarında ve bildirimlerinde mentorluk ya da staj ifadesi kalmadı.",
      ],
      de: [
        "Das Vertriebsprodukt spricht jetzt nur noch von Leads, Vertriebsmitarbeitern, Accounts und Deals — auf Bildschirmen, in E-Mails und Benachrichtigungen ist keine Mentoring- oder Praktikumsformulierung mehr übrig.",
      ],
    },
  },
  {
    version: '0.368.3-beta',
    date: '2026-10-19',
    time: '20:28',
    commit: '0526b5f',
    highlights: {
      en: [
        "The setup checklist's help texts now speak in leads, sales reps and deals instead of mentoring terms.",
      ],
      tr: [
        "Kurulum kontrol listesindeki yardım metinleri artık mentorluk terimleri yerine müşteri adayı, satış temsilcisi ve fırsat diliyle konuşuyor.",
      ],
      de: [
        "Die Hilfetexte der Einrichtungs-Checkliste sprechen jetzt von Leads, Vertriebsmitarbeitern und Deals statt von Mentoring.",
      ],
    },
  },
  {
    version: '0.368.2-beta',
    date: '2026-10-19',
    time: '20:07',
    commit: 'b7f9d8b',
    highlights: {
      en: [
        "Document requirements show role names in your product's words (e.g. Lead, Sales rep) instead of internal codes.",
      ],
      tr: [
        "Belge gereksinimleri artık rolleri dahili kodlar yerine ürününün diliyle gösteriyor (ör. Müşteri adayı, Satış temsilcisi).",
      ],
      de: [
        "Dokumentanforderungen zeigen Rollen jetzt in den Begriffen deines Produkts (z. B. Lead, Vertriebsmitarbeiter) statt interner Codes.",
      ],
    },
  },
  {
    version: '0.368.1-beta',
    date: '2026-10-19',
    time: '09:05',
    commit: '590d631',
    highlights: {
      en: [
        "Sales teams: records that only have a placeholder address never trigger an e-mail or a draft, the internship check-in mail is no longer sent to leads, and expired trials show the day they actually ended.",
      ],
      tr: [
        "Satış ekipleri: yalnızca yer tutucu adresi olan kayıtlar hiçbir e-posta ya da taslak üretmez, staj programına ait hatırlatma maili artık müşteri adaylarına gitmez ve süresi dolan denemeler gerçekte bittikleri günü gösterir.",
      ],
      de: [
        "Vertriebsteams: Datensätze mit nur einer Platzhalteradresse lösen keine E-Mail und keinen Entwurf mehr aus, die Nachfass-Mail aus dem Praktikumsprogramm geht nicht mehr an Leads, und abgelaufene Testphasen zeigen den Tag, an dem sie tatsächlich endeten.",
      ],
    },
  },
  {
    version: '0.368.0-beta',
    date: '2026-10-19',
    time: '08:49',
    commit: '076fa85',
    highlights: {
      en: [
        "Account events from the product you sell now cover cancellations and returning customers: a cancellation is filed as a lost deal with its reason, and a customer who comes back starts a new journey linked to the old one. History can be replayed in batches of up to 200 events, with a dry run that shows every outcome first and writes nothing.",
      ],
      tr: [
        "Sattığınız üründen gelen hesap olayları artık iptalleri ve geri dönen müşterileri de kapsıyor: bir iptal gerekçesiyle birlikte kaybedilmiş anlaşma olarak işlenir, geri dönen bir müşteri eskisine bağlı yeni bir yolculuk başlatır. Geçmiş, 200 olaya kadar partilerle yeniden oynatılabilir; deneme çalıştırması önce her sonucu gösterir ve hiçbir şey yazmaz.",
      ],
      de: [
        "Account-Ereignisse aus dem Produkt, das Sie verkaufen, decken jetzt Kündigungen und zurückkehrende Kunden ab: Eine Kündigung wird mit ihrem Grund als verlorener Deal erfasst, und ein Kunde, der zurückkommt, beginnt eine neue, mit der alten verknüpfte Journey. Historie lässt sich in Paketen von bis zu 200 Ereignissen nachspielen, mit einem Probelauf, der zuerst jedes Ergebnis zeigt und nichts schreibt.",
      ],
    },
  },
  {
    version: '0.367.2-beta',
    date: '2026-10-19',
    time: '07:18',
    commit: '2e25aab',
    highlights: {
      en: [
        "Voice control now reaches the account menu and the site logo by the words you can actually see on them.",
      ],
      tr: [
        "Sesle kumanda artık hesap menüsüne ve site logosuna ekranda yazan sözcüklerle ulaşıyor.",
      ],
      de: [
        "Sprachsteuerung erreicht das Kontomenü und das Logo jetzt über die Wörter, die tatsächlich darauf stehen.",
      ],
    },
  },
  {
    version: '0.367.0-beta',
    date: '2026-10-19',
    time: '07:03',
    commit: '727eacb',
    highlights: {
      en: [
        "New outbox for sales teams: switch on approval in Settings and automated mail to your leads and customers waits for you — preview each one, then send it now, schedule it or discard it.",
      ],
      tr: [
        "Satış ekipleri için yeni giden kutusu: Ayarlar’dan onayı açın; müşteri adaylarınıza ve müşterilerinize giden otomatik e-postalar sizi beklesin — her birini önizleyin, sonra hemen gönderin, zamanlayın ya da silin.",
      ],
      de: [
        "Neuer Postausgang für Vertriebsteams: Schalten Sie die Freigabe in den Einstellungen ein, und automatische E-Mails an Ihre Leads und Kunden warten auf Sie — Vorschau ansehen, dann sofort senden, planen oder verwerfen.",
      ],
    },
  },
  {
    version: '0.366.0-beta',
    date: '2026-10-19',
    time: '06:51',
    commit: '4e2a4c9',
    highlights: {
      en: [
        "Sales reps can now add a lead themselves: “New lead” on their dashboard puts it straight on their own board, with the same duplicate checks as the admin form and without e-mailing the contact.",
      ],
      tr: [
        "Satış temsilcileri artık lead'i kendileri ekleyebiliyor: panolarındaki “Yeni lead” onu doğrudan kendi panolarına koyuyor; yönetici formundaki tekrar kontrolleri aynen geçerli ve kişiye e-posta gitmiyor.",
      ],
      de: [
        "Vertriebsmitarbeitende können Leads jetzt selbst anlegen: „Neuer Lead“ im Dashboard legt ihn direkt auf das eigene Board — mit denselben Dublettenprüfungen wie im Admin-Formular und ohne E-Mail an den Kontakt.",
      ],
    },
  },
  {
    version: '0.365.0-beta',
    date: '2026-10-16',
    time: '04:11',
    commit: '6b628ad',
    highlights: {
      en: [
        "Administrators who run the installation can now see the outgoing mail queue under Settings → Email deliverability → Queue: what is waiting, what could not be delivered, and whether the mail server is pausing. Undelivered mail can be retried and waiting mail cancelled.",
      ],
      tr: [
        "Kurulumu yöneten yöneticiler artık giden e-posta kuyruğunu Ayarlar → E-posta ulaşılabilirliği → Kuyruk altında görebilir: neyin beklediğini, neyin teslim edilemediğini ve posta sunucusunun duraklayıp duraklamadığını. Teslim edilemeyen e-postalar yeniden denenebilir, bekleyenler iptal edilebilir.",
      ],
      de: [
        "Administratoren, die die Installation betreiben, sehen die ausgehende E-Mail-Warteschlange jetzt unter Einstellungen → E-Mail-Zustellbarkeit → Warteschlange: was wartet, was nicht zugestellt werden konnte und ob der Mailserver pausiert. Nicht zugestellte E-Mails lassen sich erneut versuchen, wartende stornieren.",
      ],
    },
  },
  {
    version: '0.364.0-beta',
    date: '2026-10-16',
    time: '02:33',
    commit: '4e5b22c',
    highlights: {
      en: [
        "Large sends such as announcements, newsletters and bulk invitations are now paced instead of tripping the mail server. The confirmation tells you how many emails are queued and roughly how long delivery will take.",
      ],
      tr: [
        "Duyurular, bültenler ve toplu davetler gibi büyük gönderimler artık posta sunucusunu zorlamak yerine aralıklarla gönderiliyor. Onay mesajı kaç e-postanın kuyrukta olduğunu ve teslimatın yaklaşık ne kadar süreceğini gösteriyor.",
      ],
      de: [
        "Große Sendungen wie Ankündigungen, Newsletter und Sammeleinladungen werden jetzt verteilt zugestellt, statt den Mailserver zu überlasten. Die Bestätigung zeigt, wie viele E-Mails in der Warteschlange sind und wie lange die Zustellung ungefähr dauert.",
      ],
    },
  },
  {
    version: '0.363.0-beta',
    date: '2026-10-16',
    time: '01:17',
    commit: 'f02aae5',
    highlights: {
      en: [
        "Emails that a mail server temporarily refuses or delays are now queued and retried automatically instead of being lost, and sign-in and password-reset emails no longer keep you waiting when the mail server is slow.",
      ],
      tr: [
        "Bir e-posta sunucusunun geçici olarak reddettiği ya da geciktirdiği e-postalar artık kaybolmuyor; sıraya alınıp otomatik olarak yeniden gönderiliyor. E-posta sunucusu yavaş olduğunda giriş ve şifre sıfırlama e-postaları da sizi bekletmiyor.",
      ],
      de: [
        "E-Mails, die ein Mailserver vorübergehend ablehnt oder verzögert, gehen nicht mehr verloren: Sie werden in eine Warteschlange gestellt und automatisch erneut gesendet. Anmelde- und Passwort-Zurücksetzen-E-Mails lassen Sie bei einem langsamen Mailserver nicht mehr warten.",
      ],
    },
  },
  {
    version: '0.362.0-beta',
    date: '2026-10-15',
    time: '23:30',
    commit: '6142144',
    highlights: {
      en: [
        "A marketing site that has not set up its own brand now shows a neutral look — the coreCRM name, the standard blue and a simple app icon — and its pricing page invites you to ask for an offer instead of listing figures.",
      ],
      tr: [
        "Kendi markasını henüz tanımlamamış bir pazarlama sitesi artık sade bir görünüm sunuyor — coreCRM adı, standart mavi ve basit bir uygulama simgesi — ve fiyat sayfası rakam listelemek yerine teklif istemeye davet ediyor.",
      ],
      de: [
        "Eine Marketing-Seite ohne eigenes Branding zeigt jetzt ein neutrales Erscheinungsbild — den Namen coreCRM, das Standardblau und ein schlichtes App-Symbol — und die Preisseite lädt dazu ein, ein Angebot anzufragen, statt Zahlen aufzulisten.",
      ],
    },
  },
  {
    version: '0.361.0-beta',
    date: '2026-10-15',
    time: '16:26',
    commit: 'd8cc6e1',
    highlights: {
      en: [
        "Sales organizations can set how long the decision window after a trial lasts, and can save their own default letter for postal campaigns.",
      ],
      tr: [
        "Satış organizasyonları denemeden sonraki karar penceresinin süresini ayarlayabilir ve posta kampanyaları için kendi varsayılan mektuplarını kaydedebilir.",
      ],
      de: [
        "Vertriebsorganisationen können festlegen, wie lange das Entscheidungsfenster nach einer Testphase dauert, und einen eigenen Standardbrief für Briefkampagnen speichern.",
      ],
    },
  },
  {
    version: '0.360.0-beta',
    date: '2026-10-15',
    time: '14:09',
    commit: 'e972729',
    highlights: {
      en: [
        "Organizations can upload their logo mark and get a complete set of app icons generated from it — home-screen and maskable icons, favicon, shortcut icons and iOS launch screens — plus a tile colour, a default accent and, optionally, their own colour palette that members can pick as \"Organization colour\".",
      ],
      tr: [
        "Kurumlar logo işaretlerini yükleyip ondan üretilmiş eksiksiz bir uygulama simgesi seti alabilir — ana ekran ve maskelenebilir simgeler, favicon, kısayol simgeleri ve iOS açılış ekranları — ayrıca bir zemin rengi, varsayılan vurgu rengi ve isteğe bağlı olarak üyelerin \"Kurum rengi\" diye seçebileceği kendi renk paletleri.",
      ],
      de: [
        "Organisationen können ihr Logo-Zeichen hochladen und erhalten daraus einen vollständigen Satz App-Icons — Homescreen- und maskierbare Icons, Favicon, Shortcut-Icons und iOS-Startbildschirme — dazu eine Kachelfarbe, eine Standard-Akzentfarbe und auf Wunsch eine eigene Farbpalette, die Mitglieder als „Organisationsfarbe“ wählen können.",
      ],
    },
  },
  {
    version: '0.359.0-beta',
    date: '2026-10-13',
    time: '19:43',
    commit: '0b36dcd',
    highlights: {
      en: [
        "Admins can now require two-factor authentication for everyone, and see per role who has enrolled — with a list of the accounts that have not, downloadable as CSV. Switching to a stricter policy shows how many people it will affect and asks you to confirm first.",
      ],
      tr: [
        "Yöneticiler artık iki adımlı doğrulamayı herkes için zorunlu kılabilir ve rol başına kimin kurduğunu görebilir; kurmamış hesapların listesi CSV olarak indirilebilir. Daha sıkı bir politikaya geçerken kaç kişinin etkileneceği gösterilir ve önce onay istenir.",
      ],
      de: [
        "Admins können die Zwei-Faktor-Authentifizierung jetzt für alle verlangen und je Rolle sehen, wer sie eingerichtet hat — mit einer Liste der Konten ohne 2FA, auch als CSV. Beim Wechsel zu einer strengeren Richtlinie wird angezeigt, wie viele Personen betroffen sind, und vorher eine Bestätigung verlangt.",
      ],
    },
  },
  {
    version: '0.358.0-beta',
    date: '2026-10-13',
    time: '19:20',
    commit: '332e82c',
    highlights: {
      en: [
        "The Android app now notifies you of new messages even when it is closed. Tap the notification to open the conversation — in the right product, if you use both. Signing out of one product stops its notifications only, and you can see and revoke the app under Account settings → Devices receiving push notifications.",
      ],
      tr: [
        "Android uygulaması artık kapalıyken bile yeni mesajları bildiriyor. Bildirime dokununca sohbet açılıyor — iki ürünü de kullanıyorsan doğru üründe. Bir üründen çıkış yapmak yalnızca o ürünün bildirimlerini durdurur; uygulamayı Hesap ayarları → Anlık bildirim alan cihazlar altında görüp kaldırabilirsin.",
      ],
      de: [
        "Die Android-App benachrichtigt dich jetzt auch bei geschlossener App über neue Nachrichten. Ein Tipp auf die Benachrichtigung öffnet das Gespräch — im richtigen Produkt, wenn du beide nutzt. Die Abmeldung von einem Produkt beendet nur dessen Benachrichtigungen, und unter Kontoeinstellungen → Geräte, die Push-Benachrichtigungen erhalten, kannst du die App sehen und widerrufen.",
      ],
    },
  },
  {
    version: '0.357.0-beta',
    date: '2026-10-13',
    time: '18:48',
    commit: '5996a71',
    highlights: {
      en: [
        "The account import takes the day a customer’s contract ends, so customers who already gave notice arrive with their notice period.",
      ],
      tr: [
        "Hesap içe aktarımı müşterinin sözleşme bitiş gününü alır; fesih bildirmiş müşteriler ihbar süreleriyle birlikte gelir.",
      ],
      de: [
        "Der Account-Import übernimmt das Vertragsende, sodass Kunden, die bereits gekündigt haben, mit ihrer Kündigungsfrist ankommen.",
      ],
    },
  },
  {
    version: '0.356.0-beta',
    date: '2026-10-13',
    time: '18:48',
    commit: '5996a71',
    highlights: {
      en: [
        "A week before an expired trial’s decision window closes, it shows up in your attention queue with the date, and you get one reminder.",
      ],
      tr: [
        "Süresi dolan bir denemenin karar penceresi kapanmadan bir hafta önce, tarihiyle birlikte dikkat kuyruğunuzda görünür ve bir kez hatırlatılırsınız.",
      ],
      de: [
        "Eine Woche bevor das Entscheidungsfenster einer abgelaufenen Testphase schließt, erscheint sie mit Datum in Ihrer Aufmerksamkeitsliste, und Sie werden einmal erinnert.",
      ],
    },
  },
  {
    version: '0.355.0-beta',
    date: '2026-10-12',
    time: '16:14',
    commit: '623af3d',
    highlights: {
      en: [
        "Interview panels now produce a decision: once the scorecards are in and the panel is closed, record whether the candidate advances, goes to offer or is not selected (with a reason). The company sees the decision only, never the scores. Scheduling an interview can convene the scorecard panel at the same time.",
      ],
      tr: [
        "Mülakat panelleri artık bir karar üretiyor: puan kartları girilip panel kapandığında adayın ilerlediğini, teklife geçtiğini ya da seçilmediğini (gerekçeyle) kaydedin. Şirket yalnızca kararı görür, puanları asla. Mülakat planlarken puan kartı paneli aynı anda kurulabilir.",
      ],
      de: [
        "Interview-Panels liefern jetzt eine Entscheidung: Sind die Bewertungen da und das Panel geschlossen, halte fest, ob die Person weiterkommt, ein Angebot erhält oder nicht ausgewählt wurde (mit Grund). Das Unternehmen sieht nur die Entscheidung, nie die Bewertungen. Beim Terminieren eines Interviews kann das Bewertungs-Panel gleich mit einberufen werden.",
      ],
    },
  },
  {
    version: '0.354.0-beta',
    date: '2026-10-12',
    time: '15:29',
    commit: 'bb5e741',
    highlights: {
      en: [
        "You now get an e-mail (and an in-app notice) when your account is signed in to from a new browser, when your password or e-mail address changes, when two-factor authentication is turned on or off, when your recovery codes are replaced, or when every device is signed out — even if you have switched all other notifications off.",
      ],
      tr: [
        "Hesabına yeni bir tarayıcıdan giriş yapıldığında, parolan veya e-posta adresin değiştiğinde, iki adımlı doğrulama açılıp kapatıldığında, kurtarma kodların yenilendiğinde ya da tüm cihazlardan çıkış yapıldığında artık bir e-posta (ve uygulama içi bildirim) alıyorsun — diğer tüm bildirimleri kapatmış olsan bile.",
      ],
      de: [
        "Du erhältst jetzt eine E-Mail (und eine Benachrichtigung in der App), wenn sich jemand aus einem neuen Browser an deinem Konto anmeldet, wenn sich dein Passwort oder deine E-Mail-Adresse ändert, wenn die Zwei-Faktor-Authentifizierung ein- oder ausgeschaltet wird, wenn deine Wiederherstellungscodes ersetzt werden oder wenn alle Geräte abgemeldet werden — auch wenn du alle anderen Benachrichtigungen ausgeschaltet hast.",
      ],
    },
  },
  {
    version: '0.353.0-beta',
    date: '2026-10-12',
    time: '15:28',
    commit: '4c4ccd9',
    highlights: {
      en: [
        "Minutes you write for a session now become that meeting's entry in the interaction history, replacing the automatic one-liner. Any line that starts with \"- [ ]\" is an action item: tick it in the minutes or turn it into a to-do for either of you — the two stay in step.",
      ],
      tr: [
        "Bir oturum için yazdığın tutanak artık o toplantının etkileşim geçmişindeki kaydı oluyor ve otomatik tek cümlenin yerine geçiyor. \"- [ ]\" ile başlayan her satır bir aksiyon maddesi: tutanakta işaretle ya da ikinizden biri için yapılacak yap — ikisi birlikte güncellenir.",
      ],
      de: [
        "Das Protokoll, das ihr für eine Sitzung schreibt, wird jetzt zum Eintrag dieses Termins in der Interaktionshistorie und ersetzt den automatischen Einzeiler. Jede Zeile, die mit „- [ ]\" beginnt, ist ein Aktionspunkt: im Protokoll abhaken oder für eine von euch zur Aufgabe machen — beides bleibt im Gleichschritt.",
      ],
    },
  },
  {
    version: '0.352.0-beta',
    date: '2026-10-08',
    time: '07:25',
    commit: '30b913d',
    highlights: {
      en: [
        "Teams that live in Slack can meet in a huddle: paste a channel's huddle link as your personal room or into a meeting, and the app recognises it — the meeting panel offers “Open in Slack Huddle” and the hint under the link box says where it opens. Only workspace members can join a huddle, so keep a built-in room for mentees and guests outside Slack.",
      ],
      tr: [
        "Slack'te yaşayan ekipler huddle'da görüşebilir: bir kanalın huddle bağlantısını kişisel odan olarak ya da bir görüşmeye yapıştır, uygulama bunu tanır — toplantı paneli “Slack Huddle ile aç” der ve bağlantı kutusunun altındaki ipucu nerede açılacağını söyler. Huddle'a yalnızca çalışma alanı üyeleri katılabilir; Slack dışındaki mentee ve konuklar için yerleşik odayı kullan.",
      ],
      de: [
        "Teams, die in Slack arbeiten, können sich im Huddle treffen: Füge den Huddle-Link eines Kanals als persönlichen Raum oder in eine Besprechung ein, und die App erkennt ihn — das Panel bietet „In Slack Huddle öffnen“ an, und der Hinweis unter dem Linkfeld sagt, wo er sich öffnet. Einem Huddle können nur Workspace-Mitglieder beitreten; für Mentees und Gäste außerhalb von Slack bleibt der eingebaute Raum.",
      ],
    },
  },
  {
    version: '0.351.0-beta',
    date: '2026-10-08',
    time: '00:26',
    commit: '2fc299e',
    highlights: {
      en: [
        "Admins can now switch AI off for the whole organisation in one click, or turn single features off (for example CV parsing) while keeping others on, and give a feature its own monthly allowance. People see \"AI is turned off\" rather than a quota message when that is the reason.",
      ],
      tr: [
        "Yöneticiler artık yapay zekâyı tüm kurum için tek tıkla kapatabilir, tek tek özellikleri (örneğin CV ayrıştırma) kapatıp diğerlerini açık tutabilir ve bir özelliğe kendi aylık hakkını verebilir. Sebep buysa kullanıcılar kota mesajı değil \"yapay zekâ kapalı\" görür.",
      ],
      de: [
        "Admins können KI jetzt für die ganze Organisation mit einem Klick abschalten, einzelne Funktionen (etwa die Lebenslauf-Auswertung) deaktivieren und andere anlassen, und einer Funktion ein eigenes Monatskontingent geben. Ist das der Grund, sehen die Leute „KI ist abgeschaltet“ statt einer Kontingent-Meldung.",
      ],
    },
  },
  {
    version: '0.350.0-beta',
    date: '2026-10-08',
    time: '00:18',
    commit: '0ccbc28',
    highlights: {
      en: [
        "Interview requests can now be scheduled in the app: pick one of the company's proposed times (or another one), name the time zone, invite the company's interviewers by e-mail, and everyone sees the confirmed time on their own clock. A scheduled interview can be cancelled with a reason, which also removes it from the calendars.",
      ],
      tr: [
        "Mülakat talepleri artık uygulamada planlanıyor: şirketin önerdiği saatlerden birini (ya da başka bir saati) seç, saat dilimini belirt, şirketin mülakatçılarını e-postayla davet et; herkes kesinleşen saati kendi saatine göre görür. Planlanan bir mülakat gerekçeyle iptal edilebilir, iptal takvimlerden de düşer.",
      ],
      de: [
        "Interviewanfragen lassen sich jetzt in der App terminieren: einen der vom Unternehmen vorgeschlagenen Termine (oder einen anderen) wählen, die Zeitzone angeben, die Interviewer des Unternehmens per E-Mail einladen – alle sehen die bestätigte Zeit auf ihrer eigenen Uhr. Ein geplantes Interview kann mit Begründung abgesagt werden, was es auch aus den Kalendern entfernt.",
      ],
    },
  },
  {
    version: '0.348.0-beta',
    date: '2026-10-07',
    time: '23:29',
    commit: '523546a',
    highlights: {
      en: [
        "Organizations can now set their own password rules — minimum length, upper/lower case, digit, symbol — and the sign-up, reset and account forms show and check exactly those rules as you type. New passwords are also screened against known data breaches (Have I Been Pwned, privacy-preserving: only a five-character fingerprint leaves the server), and an outage of that service never blocks you.",
      ],
      tr: [
        "Kuruluşlar artık kendi parola kurallarını belirleyebiliyor — en az uzunluk, büyük/küçük harf, rakam, sembol — ve kayıt, sıfırlama ve hesap formları siz yazarken tam olarak bu kuralları gösterip denetliyor. Yeni parolalar ayrıca bilinen veri sızıntılarına karşı taranıyor (Have I Been Pwned, gizliliği koruyarak: sunucudan yalnızca beş karakterlik bir parmak izi çıkıyor); bu servisin kesintisi sizi asla engellemiyor.",
      ],
      de: [
        "Organisationen können jetzt eigene Passwortregeln festlegen — Mindestlänge, Groß-/Kleinbuchstaben, Ziffer, Sonderzeichen — und die Formulare für Registrierung, Zurücksetzen und Konto zeigen und prüfen beim Tippen genau diese Regeln. Neue Passwörter werden außerdem gegen bekannte Datenlecks geprüft (Have I Been Pwned, datenschutzfreundlich: nur ein fünfstelliger Fingerabdruck verlässt den Server); ein Ausfall dieses Dienstes blockiert nie.",
      ],
    },
  },
  {
    version: '0.347.0-beta',
    date: '2026-10-07',
    time: '18:56',
    commit: 'a7421ab',
    highlights: {
      en: [
        "Safeguarding for programme admins: private messages that share a phone number or an e-mail address, or use one of your watch keywords, appear in a review queue — without ever being blocked.",
        "Programmes can now choose how long message text is kept; older text is removed every night and the conversation stays intact.",
      ],
      tr: [
        "Program yöneticileri için koruma: telefon numarası ya da e-posta adresi paylaşılan veya izleme listenizdeki bir kelimeyi içeren özel mesajlar bir inceleme listesinde görünür — hiçbir zaman engellenmeden.",
        "Programlar artık mesaj metinlerinin ne kadar süre saklanacağını seçebiliyor; daha eski metinler her gece kaldırılır, konuşmanın kendisi bozulmaz.",
      ],
      de: [
        "Safeguarding für Programmverantwortliche: Private Nachrichten, in denen eine Telefonnummer oder E-Mail-Adresse geteilt oder eines Ihrer Beobachtungswörter verwendet wird, erscheinen in einer Prüfliste — ohne jemals blockiert zu werden.",
        "Programme können jetzt festlegen, wie lange Nachrichtentext aufbewahrt wird; älterer Text wird jede Nacht entfernt, die Unterhaltung bleibt erhalten.",
      ],
    },
  },
  {
    version: '0.346.0-beta',
    date: '2026-10-07',
    time: '18:51',
    commit: '5eda233',
    highlights: {
      en: [
        "Session agendas can now be personalised with AI: one click proposes agenda lines adapted to the pair's open goals, the previous session and the latest notes. The proposal is a draft until you add it, and when AI is not available the guide is shown as written — never a paywall.",
      ],
      tr: [
        "Oturum gündemleri artık yapay zekâ ile kişiselleştirilebiliyor: tek tıkla çiftin açık hedeflerine, önceki oturuma ve son notlara göre uyarlanmış gündem maddeleri önerilir. Öneri siz ekleyene kadar taslaktır; yapay zekâ kullanılamadığında rehber yazıldığı hâliyle gösterilir — asla ödeme duvarı yok.",
      ],
      de: [
        "Sitzungsagenden lassen sich jetzt mit KI personalisieren: Ein Klick schlägt Agendapunkte vor, die auf die offenen Ziele des Paars, die vorherige Sitzung und die neuesten Notizen abgestimmt sind. Der Vorschlag bleibt ein Entwurf, bis du ihn hinzufügst; ist KI nicht verfügbar, wird der Leitfaden so gezeigt, wie er geschrieben ist — nie eine Bezahlschranke.",
      ],
    },
  },
  {
    version: '0.345.0-beta',
    date: '2026-10-07',
    time: '18:43',
    commit: '52e76df',
    highlights: {
      en: [
        "After a session, either of you can write the minutes — what was said and agreed — and both of you read and edit the same text. Every save keeps a version with who saved it. Your private notes stay private; this is a new, shared record beside them.",
      ],
      tr: [
        "Oturumdan sonra ikinizden biri tutanağı yazabilir — ne konuşuldu, nelerde anlaşıldı — ve ikiniz de aynı metni okuyup düzenlersiniz. Her kayıt, kimin kaydettiğiyle birlikte bir sürüm olarak saklanır. Özel notlarınız özel kalır; bu, onların yanında yeni ve ortak bir kayıttır.",
      ],
      de: [
        "Nach einer Sitzung kann jede Seite das Protokoll schreiben — was besprochen und vereinbart wurde — und beide lesen und bearbeiten denselben Text. Jedes Speichern behält eine Version mit der Person, die gespeichert hat. Eure privaten Notizen bleiben privat; das hier ist eine neue, gemeinsame Aufzeichnung daneben.",
      ],
    },
  },
  {
    version: '0.343.0-beta',
    date: '2026-10-07',
    time: '17:53',
    commit: 'e8cc39b',
    highlights: {
      en: [
        "The admin AI tools — the match rationale, survey summaries, open-text insights and the analytics narrative — are now part of the AI pack. Everything a mentee or mentor uses for themselves stays free, and organisations that already had the tools keep them.",
      ],
      tr: [
        "Yönetici yapay zekâ araçları — eşleştirme gerekçesi, anket özetleri, açık metin içgörüleri ve analitik anlatısı — artık AI paketinin parçası. Mentee ve mentorların kendileri için kullandığı her şey ücretsiz kalıyor; bu araçlara zaten sahip olan kurumlar onları korumaya devam ediyor.",
      ],
      de: [
        "Die KI-Werkzeuge für Administratoren — Matching-Begründung, Umfrage-Zusammenfassungen, Freitext-Insights und die Analytics-Erzählung — gehören jetzt zum KI-Paket. Alles, was Mentees und Mentoren für sich selbst nutzen, bleibt kostenlos, und Organisationen, die die Werkzeuge bereits hatten, behalten sie.",
      ],
    },
  },
  {
    version: '0.342.0-beta',
    date: '2026-10-07',
    time: '17:40',
    commit: 'b3cc5de',
    highlights: {
      en: [
        "Procurement can now open our accessibility conformance report (VPAT 2.5): WCAG 2.2, EN 301 549 and Section 508, criterion by criterion, each row with the test or file behind it — from the accessibility statement and the trust page, no sign-in needed.",
      ],
      tr: [
        "Satın alma ekipleri artık erişilebilirlik uygunluk raporumuzu (VPAT 2.5) açabilir: WCAG 2.2, EN 301 549 ve Section 508, kriter kriter, her satırda arkasındaki test ya da dosya ile — erişilebilirlik bildiriminden ve güven sayfasından, giriş gerekmeden.",
      ],
      de: [
        "Die Beschaffung kann jetzt unseren Barrierefreiheits-Konformitätsbericht (VPAT 2.5) öffnen: WCAG 2.2, EN 301 549 und Section 508, Kriterium für Kriterium, jede Zeile mit dem Test oder der Datei dahinter – von der Barrierefreiheitserklärung und der Trust-Seite aus, ohne Anmeldung.",
      ],
    },
  },
  {
    version: '0.341.0-beta',
    date: '2026-10-07',
    time: '17:28',
    commit: 'b382502',
    highlights: {
      en: [
        "Administrators can now manage the library of session guides under Session guides: write a conversation once in English, Turkish and German, with its prompts and a note for the mentor, reword it later and every session that used it follows, or retire it without touching sessions already held.",
      ],
      tr: [
        "Yöneticiler artık oturum rehberleri kütüphanesini Oturum rehberleri altında yönetebilir: bir konuşmayı sorularıyla ve mentora notuyla İngilizce, Türkçe ve Almanca bir kez yaz, sonra düzelt — onu kullanan her oturum takip eder — ya da yapılmış oturumlara dokunmadan kaldır.",
      ],
      de: [
        "Administratoren verwalten die Bibliothek der Gesprächsleitfäden jetzt unter Gesprächsleitfäden: ein Gespräch einmal auf Englisch, Türkisch und Deutsch schreiben, mit Fragen und einem Hinweis für die Mentor-Seite, später umformulieren — jede Sitzung, die es nutzt, folgt — oder zurückziehen, ohne bereits gehaltene Sitzungen anzurühren.",
      ],
    },
  },
  {
    version: '0.340.0-beta',
    date: '2026-10-07',
    time: '17:25',
    commit: 'cb89bd8',
    highlights: {
      en: [
        "Stream your audit trail to your own SIEM: register a receiver under Integrations and every audit event — impersonation, password resets, account merges, cancellations — arrives as signed, newline-delimited JSON (or Elastic Common Schema). An outage is replayed from the last delivered row, never lost; a test button sends two synthetic rows so you can prove the signature first.",
      ],
      tr: [
        "Denetim izinizi kendi SIEM'inize akıtın: Entegrasyonlar altında bir alıcı tanımlayın; her denetim olayı — taklit oturumlar, parola sıfırlamaları, hesap birleştirmeleri, iptaller — imzalı, satır-satır JSON (veya Elastic Common Schema) olarak ulaşsın. Kesintide akış son teslim edilen satırdan devam eder, hiçbir kayıt kaybolmaz; test düğmesi önce imzayı kanıtlamanız için iki sentetik satır gönderir.",
      ],
      de: [
        "Streame dein Audit-Protokoll an dein eigenes SIEM: Registriere unter Integrationen einen Empfänger, und jedes Audit-Ereignis — Impersonation, Passwort-Resets, Kontozusammenführungen, Kündigungen — kommt als signiertes, zeilenweises JSON (oder Elastic Common Schema) an. Ein Ausfall wird ab der letzten zugestellten Zeile nachgeliefert, nichts geht verloren; ein Test-Button sendet zwei synthetische Zeilen, damit du zuerst die Signatur prüfen kannst.",
      ],
    },
  },
  {
    version: '0.339.0-beta',
    date: '2026-10-07',
    time: '17:20',
    commit: '79ecf1e',
    highlights: {
      en: [
        "Practise a job interview for your target role by typing your answers, then get a private report on what went well and the two things to work on next — share it with your mentor if you like.",
      ],
      tr: [
        "Hedef rolün için yanıtlarını yazarak bir iş mülakatı provası yap, ardından neyin iyi gittiğini ve sırada üzerinde çalışman gereken iki şeyi gösteren özel bir rapor al — istersen mentorunla paylaş.",
      ],
      de: [
        "Übe ein Vorstellungsgespräch für deine Zielrolle, indem du deine Antworten tippst, und erhalte einen privaten Bericht, was gut lief und woran du als Nächstes arbeiten solltest — teile ihn, wenn du magst, mit deiner Mentorin oder deinem Mentor.",
      ],
    },
  },
  {
    version: '0.338.0-beta',
    date: '2026-10-07',
    time: '15:04',
    commit: '2abffa3',
    highlights: {
      en: [
        "Every mentoring session can now have an agenda: pick one of the guided conversations or start an empty list, tick the points off together during the call — both of you see the same list update live — and carry whatever was not finished into the next session.",
      ],
      tr: [
        "Her mentorluk oturumunun artık bir gündemi olabilir: rehberli konuşmalardan birini seç ya da boş bir listeyle başla, görüşme sırasında maddeleri birlikte işaretle — ikiniz de aynı listeyi anlık görürsünüz — ve bitmeyenleri bir sonraki oturuma devret.",
      ],
      de: [
        "Jede Mentoring-Sitzung kann jetzt eine Agenda haben: wähle einen der Gesprächsleitfäden oder beginne mit einer leeren Liste, hakt die Punkte während des Gesprächs gemeinsam ab — beide sehen dieselbe Liste live — und übernimm, was nicht geschafft wurde, in die nächste Sitzung.",
      ],
    },
  },
  {
    version: '0.337.0-beta',
    date: '2026-10-07',
    time: '14:59',
    commit: 'fe970ff',
    highlights: {
      en: [
        "Offers can now carry structured pay — currency, base amount and period, hours, contract type, bonuses — next to the free-text note. Candidates see it on their offer card; admins get a compensation benchmark on the Offers page (median and quartiles per position, hidden for fewer than five offers).",
      ],
      tr: [
        "Teklifler artık serbest notun yanında yapılandırılmış ücret taşıyor: para birimi, temel ücret ve dönem, haftalık saat, sözleşme türü, primler. Adaylar bunu teklif kartında görüyor; yöneticiler Teklifler sayfasında pozisyon başına medyan ve çeyrekliklerle bir ücret kıyaslaması alıyor (beşten az teklif gizlenir).",
      ],
      de: [
        "Angebote tragen jetzt neben der Freitextnotiz strukturierte Vergütung: Währung, Grundbetrag und Zeitraum, Wochenstunden, Vertragsart, Boni. Kandidaten sehen sie auf ihrer Angebotskarte; Admins erhalten auf der Angebotsseite einen Vergütungs-Benchmark (Median und Quartile je Position, bei weniger als fünf Angeboten ausgeblendet).",
      ],
    },
  },
  {
    version: '0.336.0-beta',
    date: '2026-10-07',
    time: '14:54',
    commit: 'a017f90',
    highlights: {
      en: [
        "The follow-up field on a mentee's record now speaks your language: an internship example instead of a sales one, a line that says who sees the note (you and the admins — never the mentee), ready-made next steps for the current stage you can click into the field, and a one-click AI suggestion based on the interaction log.",
      ],
      tr: [
        "Mentee kaydındaki takip alanı artık senin dilinde: satış değil staj örneği, notu kimin gördüğünü söyleyen bir satır (sen ve yöneticiler — mentee asla), bulunulan aşamaya göre tıklayınca alana dolan hazır adımlar ve etkileşim kaydına dayanan tek tıklık AI önerisi.",
      ],
      de: [
        "Das Wiedervorlage-Feld auf dem Datensatz eines Mentees spricht jetzt deine Sprache: ein Praktikumsbeispiel statt eines Verkaufsbeispiels, eine Zeile, wer die Notiz sieht (du und die Admins — nie der Mentee), fertige nächste Schritte zur aktuellen Phase per Klick ins Feld und ein KI-Vorschlag auf Basis des Interaktionsprotokolls.",
      ],
    },
  },
  {
    version: '0.335.0-beta',
    date: '2026-10-07',
    time: '14:43',
    commit: '83a46e0',
    highlights: {
      en: [
        "When someone unsubscribes, every bulk email they no longer receive is now on record — and admins can look up an address to show that the opt-out was respected.",
      ],
      tr: [
        "Biri abonelikten çıktığında, artık almadığı her toplu e-posta kayda geçiyor — yöneticiler bir adresi arayıp tercihine uyulduğunu gösterebilir.",
      ],
      de: [
        "Wenn sich jemand abmeldet, wird jede Sammel-E-Mail, die er nicht mehr bekommt, protokolliert — und Admins können eine Adresse nachschlagen und zeigen, dass die Abmeldung respektiert wurde.",
      ],
    },
  },
  {
    version: '0.334.0-beta',
    date: '2026-10-07',
    time: '14:00',
    commit: 'e0dc89e',
    highlights: {
      en: [
        "Turn a one-line brief into an announcement or template in all three languages, and let mentors fill their profile from a pasted career summary — every suggestion is yours to accept or skip, and nothing is sent or saved without you.",
      ],
      tr: [
        "Tek satırlık bir nottan üç dilde duyuru ya da şablon taslağı oluştur; mentorlar da yapıştırdıkları kariyer özetinden profillerini doldursun — her öneriyi sen kabul eder ya da geçersin, sen istemeden hiçbir şey gönderilmez ya da kaydedilmez.",
      ],
      de: [
        "Mach aus einer Kurzinfo eine Ankündigung oder Vorlage in allen drei Sprachen, und Mentor:innen füllen ihr Profil aus einem eingefügten Karriereüberblick — jeden Vorschlag übernimmst oder überspringst du selbst, und ohne dich wird nichts gesendet oder gespeichert.",
      ],
    },
  },
  {
    version: '0.333.0-beta',
    date: '2026-10-07',
    time: '13:44',
    commit: '0178cb5',
    highlights: {
      en: [
        "Write an announcement or template in one language and fill the other two with one click. Machine translations are marked until you review them, and a translation you wrote yourself is never overwritten.",
      ],
      tr: [
        "Bir duyuruyu ya da şablonu tek dilde yaz, diğer iki dili tek tıkla doldur. Makine çevirileri sen gözden geçirene kadar işaretli kalır; kendi yazdığın bir çeviri asla üzerine yazılmaz.",
      ],
      de: [
        "Schreib eine Ankündigung oder Vorlage in einer Sprache und fülle die anderen beiden mit einem Klick. Maschinelle Übersetzungen bleiben markiert, bis du sie prüfst, und eine selbst geschriebene Übersetzung wird nie überschrieben.",
      ],
    },
  },
  {
    version: '0.332.0-beta',
    date: '2026-10-07',
    time: '13:20',
    commit: '9d6db5c',
    highlights: {
      en: [
        "CV feedback is now a score out of 100 with a checklist of what to fix, section by section — and it can be tailored to a role a company is considering you for. Re-review after an update and see how much you improved.",
      ],
      tr: [
        "CV geri bildirimi artık 100 üzerinden bir puan ve bölüm bölüm neyin düzeltileceğini gösteren bir kontrol listesi — ve bir şirketin seni düşündüğü bir role göre uyarlanabiliyor. Güncellemeden sonra yeniden incelet, ne kadar geliştiğini gör.",
      ],
      de: [
        "Das Lebenslauf-Feedback ist jetzt ein Score von 100 mit einer Checkliste, was Abschnitt für Abschnitt zu verbessern ist — und es lässt sich auf eine Stelle zuschneiden, für die ein Unternehmen dich in Betracht zieht. Nach einer Überarbeitung erneut prüfen und sehen, wie viel besser du geworden bist.",
      ],
    },
  },
  {
    version: '0.331.0-beta',
    date: '2026-10-07',
    time: '12:57',
    commit: 'b0e81ca',
    highlights: {
      en: [
        "API keys can now have a daily or monthly request allowance, each key gets its own per-minute budget, and every API response tells the integration how many requests it has left.",
      ],
      tr: [
        "API anahtarlarına artık günlük veya aylık istek hakkı tanımlanabiliyor, her anahtarın kendi dakikalık bütçesi var ve her API yanıtı entegrasyona kaç isteği kaldığını söylüyor.",
      ],
      de: [
        "API-Schlüssel können jetzt ein Tages- oder Monatskontingent haben, jeder Schlüssel bekommt sein eigenes Minutenbudget, und jede API-Antwort sagt der Integration, wie viele Anfragen ihr noch bleiben.",
      ],
    },
  },
  {
    version: '0.330.0-beta',
    date: '2026-10-07',
    time: '12:38',
    commit: 'c9068dd',
    highlights: {
      en: [
        "Admins get an AI usage screen: calls, failures and spend per AI feature for this and last month, the monthly AI budget you can change in place, and whether the AI provider is connected.",
      ],
      tr: [
        "Yöneticiler için AI kullanım ekranı: bu ay ve geçen ay her AI özelliği için çağrılar, hatalar ve harcama, yerinde değiştirilebilen aylık AI bütçesi ve AI sağlayıcısının bağlı olup olmadığı.",
      ],
      de: [
        "Admins erhalten eine Übersicht zur KI-Nutzung: Aufrufe, Fehler und Ausgaben je KI-Funktion für diesen und den letzten Monat, das monatliche KI-Budget zum direkten Ändern und ob der KI-Anbieter angebunden ist.",
      ],
    },
  },
  {
    version: '0.329.0-beta',
    date: '2026-10-07',
    time: '12:18',
    commit: '260935e',
    highlights: {
      en: [
        "AI features are harder to manipulate: text you upload or write is always treated as data, contact details are removed before anything is sent where they are not needed, and AI answers are always shown as plain text.",
      ],
      tr: [
        "AI özelliklerini yönlendirmek artık daha zor: yüklediğin ya da yazdığın metin her zaman veri olarak ele alınıyor, gerekmeyen yerlerde iletişim bilgileri gönderilmeden önce siliniyor ve AI yanıtları her zaman düz metin olarak gösteriliyor.",
      ],
      de: [
        "KI-Funktionen lassen sich schwerer manipulieren: Hochgeladener oder geschriebener Text wird immer als Daten behandelt, Kontaktdaten werden vor dem Senden entfernt, wo sie nicht gebraucht werden, und KI-Antworten werden immer als reiner Text angezeigt.",
      ],
    },
  },
  {
    version: '0.328.0-beta',
    date: '2026-10-07',
    time: '11:47',
    commit: 'fe81b17',
    highlights: {
      en: [
        "Mentors can get an AI draft for a first message, a check-in to a quiet mentee or an outcome note — written in the mentee's language, based only on what the relation shows, and never sent until you press Send.",
      ],
      tr: [
        "Mentorlar ilk mesaj, sessiz kalan bir mentee'ye hatırlatma veya sonuç notu için AI taslağı alabilir — mentee'nin dilinde, yalnızca ilişkide görünen bilgilere dayanarak ve sen Gönder'e basmadan asla gönderilmeden.",
      ],
      de: [
        "Mentor:innen erhalten einen KI-Entwurf für die erste Nachricht, eine Nachfrage bei einer stillen Mentee oder eine Ergebnisnotiz — in der Sprache der Mentee, nur auf Basis dessen, was die Beziehung zeigt, und nie gesendet, bevor du auf Senden drückst.",
      ],
    },
  },
  {
    version: '0.327.0-beta',
    date: '2026-10-07',
    time: '11:17',
    commit: '8770914',
    highlights: {
      en: [
        "Creating an organization is now a guided five-step setup: name and address, plan, branding, starter pack, and an invitation for its first administrator, all created in one go.",
      ],
      tr: [
        "Organizasyon oluşturmak artık beş adımlı bir kurulum: ad ve adres, paket, marka, başlangıç paketi ve ilk yöneticinin daveti, hepsi tek seferde oluşturuluyor.",
      ],
      de: [
        "Eine Organisation anzulegen ist jetzt eine geführte Einrichtung in fünf Schritten: Name und Adresse, Tarif, Branding, Startpaket und die Einladung der ersten Administration, alles in einem Zug.",
      ],
    },
  },
  {
    version: '0.326.0-beta',
    date: '2026-10-07',
    time: '11:13',
    commit: '98161d3',
    highlights: {
      en: [
        "Catch up on a long conversation in a few lines, and get a suggested reply in three tones that you can edit before you send it. Nothing is ever sent for you.",
      ],
      tr: [
        "Uzun bir sohbeti birkaç satırda özetle; göndermeden önce düzenleyebileceğin üç farklı tonda yanıt önerisi al. Senin yerine hiçbir şey gönderilmez.",
      ],
      de: [
        "Lass dir eine lange Unterhaltung in wenigen Zeilen zusammenfassen und erhalte einen Antwortvorschlag in drei Tonarten, den du vor dem Senden bearbeiten kannst. Es wird nie etwas für dich gesendet.",
      ],
    },
  },
  {
    version: '0.325.0-beta',
    date: '2026-10-07',
    time: '05:45',
    commit: '56b0a4b',
    highlights: {
      en: [
        "Sign in without a password: choose \"Email me a sign-in link\" on the sign-in page and we send you a link that works once and expires in 15 minutes. If you use an authenticator app, it still asks for your code.",
      ],
      tr: [
        "Parolasız giriş: giriş sayfasında \"Bana giriş bağlantısı gönder\"i seçin, size bir kez çalışan ve 15 dakika içinde geçerliliğini yitiren bir bağlantı gönderelim. Doğrulama uygulaması kullanıyorsanız kodunuz yine sorulur.",
      ],
      de: [
        "Anmelden ohne Passwort: Wähle auf der Anmeldeseite „Anmeldelink per E-Mail senden“ und wir schicken dir einen Link, der einmal funktioniert und nach 15 Minuten abläuft. Wer eine Authenticator-App nutzt, wird weiterhin nach dem Code gefragt.",
      ],
    },
  },
  {
    version: '0.324.0-beta',
    date: '2026-10-07',
    time: '05:33',
    commit: '0c0f9ff',
    highlights: {
      en: [
        "A goal can now say how you will know it is achieved, carry a target date next to its deadline, show a progress bar, and be shared with the pair, with the programme, or kept private to you — a private goal is invisible to everyone else, including administrators.",
      ],
      tr: [
        "Bir hedef artık başarıldığını nereden anlayacağını söyleyebilir, bitiş tarihinin yanında bir hedef tarih taşıyabilir, ilerleme çubuğu gösterebilir ve mentor–mentee ikilisiyle, programla paylaşılabilir ya da yalnızca sana özel kalabilir — özel bir hedefi yöneticiler dahil kimse göremez.",
      ],
      de: [
        "Ein Ziel kann jetzt festhalten, woran du erkennst, dass es erreicht ist, neben der Frist ein Zieldatum tragen, einen Fortschrittsbalken zeigen und mit dem Tandem, mit dem Programm geteilt oder nur für dich privat gehalten werden — ein privates Ziel sieht sonst niemand, auch keine Administratoren.",
      ],
    },
  },
  {
    version: '0.323.0-beta',
    date: '2026-10-07',
    time: '05:31',
    highlights: {
      en: [
        "A lost customer who comes back starts a new journey with one click — a new trial or signed straight away — and the return counts as a new win.",
      ],
      tr: [
        "Geri dönen kayıp bir müşteri tek tıkla yeni bir yolculuğa başlar — yeni deneme ya da doğrudan imza — ve dönüş yeni bir kazanım sayılır.",
      ],
      de: [
        "Ein verlorener Kunde, der zurückkommt, startet mit einem Klick eine neue Customer Journey — neue Testphase oder direkt unterschrieben — und die Rückkehr zählt als neuer Gewinn.",
      ],
    },
  },
  {
    version: '0.322.0-beta',
    date: '2026-10-07',
    time: '05:31',
    highlights: {
      en: [
        "New sales workspaces follow a trial-led journey: no proposal or negotiation stage — a deal is won straight out of the trial’s decision window.",
      ],
      tr: [
        "Yeni satış alanları deneme odaklı bir yolculuğu izler: teklif ve pazarlık aşaması yok — iş doğrudan denemenin karar penceresinden kazanılır.",
      ],
      de: [
        "Neue Vertriebsbereiche folgen einer Customer Journey ab der Testphase: keine Angebots- oder Verhandlungsphase — der Deal wird direkt aus dem Entscheidungsfenster der Testphase gewonnen.",
      ],
    },
  },
  {
    version: '0.321.0-beta',
    date: '2026-10-07',
    time: '05:31',
    highlights: {
      en: [
        "When a customer gives notice, record the day their contract ends: they stay a won customer, show up in your attention queue for the whole notice period, and you get a reminder on the last day.",
      ],
      tr: [
        "Bir müşteri fesih bildirdiğinde sözleşmenin bittiği günü kaydedin: kazanılmış müşteri olarak kalır, ihbar süresi boyunca dikkat kuyruğunuzda görünür ve son gün size hatırlatma gelir.",
      ],
      de: [
        "Kündigt ein Kunde, tragen Sie den Tag ein, an dem der Vertrag endet: Er bleibt ein gewonnener Kunde, erscheint während der gesamten Kündigungsfrist in Ihrer Aufmerksamkeitsliste, und am letzten Tag werden Sie erinnert.",
      ],
    },
  },
  {
    version: '0.320.0-beta',
    date: '2026-10-07',
    time: '01:15',
    commit: 'd4277a2',
    highlights: {
      en: [
        "Once product usage flows in, accounts whose usage drops and trials nobody has started using show up in your attention queue, and each account page charts its last 90 days.",
      ],
      tr: [
        "Ürün kullanım verisi gelmeye başladığında, kullanımı düşen hesaplar ve kimsenin kullanmaya başlamadığı denemeler dikkat kuyruğunuzda görünür; her hesap sayfası son 90 günü grafikle gösterir.",
      ],
      de: [
        "Sobald Nutzungsdaten eintreffen, erscheinen Accounts mit sinkender Nutzung und ungenutzte Testphasen in Ihrer Aufmerksamkeitsliste, und jede Account-Seite zeigt die letzten 90 Tage als Diagramm.",
      ],
    },
  },
  {
    version: '0.319.0-beta',
    date: '2026-10-07',
    time: '01:15',
    commit: '5526b44',
    highlights: {
      en: [
        "Meet in the tool your organization already uses: save your personal Zoom, Meet or Teams room on the account page, and an organization can ask that meetings always use its own conferencing tool. A pasted link still wins, and when a link cannot be shown inside the app the panel now says where it opens.",
      ],
      tr: [
        "Kuruluşunun zaten kullandığı araçla görüş: kişisel Zoom, Meet veya Teams odanı hesap sayfasına kaydet; bir kuruluş görüşmelerin her zaman kendi konferans aracını kullanmasını isteyebilir. Yapıştırılan bağlantı yine kazanır ve bir bağlantı uygulama içinde gösterilemediğinde panel artık nerede açılacağını söylüyor.",
      ],
      de: [
        "Triff dich in dem Tool, das deine Organisation ohnehin nutzt: Speichere deinen persönlichen Zoom-, Meet- oder Teams-Raum auf der Kontoseite, und eine Organisation kann verlangen, dass Besprechungen immer ihr eigenes Konferenz-Tool verwenden. Ein eingefügter Link gewinnt weiterhin, und wenn ein Link nicht in der App angezeigt werden kann, sagt das Panel jetzt, wo er sich öffnet.",
      ],
    },
  },
  {
    version: '0.318.0-beta',
    date: '2026-10-07',
    time: '01:14',
    commit: 'd293ec4',
    highlights: {
      en: [
        "Groundwork for session agendas: the data model and a six-conversation starter library (kickoff, goal-setting, mid-point review, career, feedback, closing) in English, Turkish and German. The agenda panel itself follows.",
      ],
      tr: [
        "Oturum gündemleri için altyapı: veri modeli ve İngilizce, Türkçe, Almanca altı başlangıç konuşması (tanışma, hedef belirleme, ara değerlendirme, kariyer, geri bildirim, kapanış). Gündem paneli bir sonraki adımda geliyor.",
      ],
      de: [
        "Grundlage für Sitzungsagenden: das Datenmodell und eine Startbibliothek mit sechs Gesprächen (Auftakt, Ziele setzen, Zwischenbilanz, Karriere, Feedback, Abschluss) auf Englisch, Türkisch und Deutsch. Das Agenda-Panel selbst folgt.",
      ],
    },
  },
  {
    version: '0.317.0-beta',
    date: '2026-10-07',
    time: '01:01',
    commit: '4d93914',
    highlights: {
      en: [
        "AI calls now record which model answered, the tokens used and what they cost, so an operator can answer \"what did AI cost us last month\" — and route each task to a different model from the environment, without a deploy.",
      ],
      tr: [
        "Yapay zekâ çağrıları artık hangi modelin yanıt verdiğini, kullanılan token'ları ve maliyeti kaydediyor; operatör \"geçen ay yapay zekâ bize ne kadara mal oldu\" sorusunu yanıtlayabiliyor ve her görevi deploy olmadan, ortam değişkeniyle farklı bir modele yönlendirebiliyor.",
      ],
      de: [
        "KI-Aufrufe halten jetzt fest, welches Modell geantwortet hat, wie viele Tokens verbraucht wurden und was das gekostet hat — der Betreiber kann „Was hat uns KI letzten Monat gekostet?“ beantworten und jede Aufgabe per Umgebungsvariable ohne Deploy auf ein anderes Modell leiten.",
      ],
    },
  },
  {
    version: '0.316.1-beta',
    date: '2026-10-07',
    time: '00:59',
    commit: '14569e3',
    highlights: {
      en: [
        "The SSO role mapping now uses your product's own role names and offers only the roles your product has.",
      ],
      tr: [
        "SSO rol eşleme artık ürününüzün kendi rol adlarını kullanıyor ve yalnızca ürününüzde bulunan rolleri sunuyor.",
      ],
      de: [
        "Die SSO-Rollenzuordnung verwendet jetzt die Rollennamen Ihres Produkts und bietet nur die Rollen an, die es dort gibt.",
      ],
    },
  },
  {
    version: '0.316.0-beta',
    date: '2026-10-07',
    time: '00:33',
    commit: 'd7d0121',
    highlights: {
      en: [
        "Pin important conversations to the top of your inbox, archive the ones you are done with, and mute a conversation for 8 hours, a week or until you turn it back on. Filter your inbox by Unread, Pinned or Archived.",
      ],
      tr: [
        "Önemli sohbetleri gelen kutunun en üstüne sabitle, işin biten sohbetleri arşivle, bir sohbeti 8 saat, 1 hafta ya da sen açana kadar sessize al. Gelen kutunu Okunmamış, Sabitlenmiş veya Arşiv olarak filtrele.",
      ],
      de: [
        "Hefte wichtige Unterhaltungen oben in deinem Posteingang an, archiviere erledigte und schalte eine Unterhaltung für 8 Stunden, eine Woche oder bis auf Weiteres stumm. Filtere deinen Posteingang nach Ungelesen, Angeheftet oder Archiviert.",
      ],
    },
  },
  {
    version: '0.315.0-beta',
    date: '2026-10-07',
    time: '00:28',
    commit: 'f419bba',
    highlights: {
      en: [
        "Admins who also work leads can narrow the account list to “My accounts”.",
      ],
      tr: [
        "Kendi lead'leriyle de çalışan adminler hesap listesini “Benim hesaplarım” ile daraltabilir.",
      ],
      de: [
        "Admins, die selbst Leads betreuen, können die Account-Liste auf „Meine Accounts“ eingrenzen.",
      ],
    },
  },
  {
    version: '0.314.0-beta',
    date: '2026-10-07',
    time: '00:19',
    commit: 'fe0fb74',
    highlights: {
      en: [
        "Forward a customer’s reply to your CRM address and it is logged on their account as an incoming contact — with the original date and subject, never the content.",
      ],
      tr: [
        "Bir müşterinin yanıtını CRM adresinize yönlendirin; hesabına gelen bir temas olarak kaydedilir — asıl tarih ve konuyla, içerik asla.",
      ],
      de: [
        "Leiten Sie die Antwort eines Kunden an Ihre CRM-Adresse weiter, und sie wird an seinem Account als eingehender Kontakt erfasst — mit Originaldatum und -betreff, nie mit dem Inhalt.",
      ],
    },
  },
  {
    version: '0.313.0-beta',
    date: '2026-10-07',
    time: '00:19',
    commit: '887266c',
    highlights: {
      en: [
        "Long conversations open instantly: you see the newest messages first, and older ones load as you scroll up.",
        "Search your messages from the inbox. A result opens the conversation at that exact message.",
      ],
      tr: [
        "Uzun sohbetler anında açılıyor: önce en yeni mesajları görüyorsun, eskiler yukarı kaydırdıkça yükleniyor.",
        "Gelen kutusundan mesajlarında arama yapabilirsin. Bir sonuç, sohbeti tam o mesajda açar.",
      ],
      de: [
        "Lange Unterhaltungen öffnen sich sofort: Du siehst zuerst die neuesten Nachrichten, ältere werden beim Hochscrollen nachgeladen.",
        "Durchsuche deine Nachrichten direkt im Posteingang. Ein Treffer öffnet die Unterhaltung genau bei dieser Nachricht.",
      ],
    },
  },
  {
    version: '0.312.0-beta',
    date: '2026-10-06',
    time: '23:03',
    commit: '84573b8',
    highlights: {
      en: [
        "New Migrate a programme page: upload your old platform's export, check the proposed column and stage mapping, preview every row, then migrate — nobody is e-mailed.",
      ],
      tr: [
        "Yeni Program taşıma sayfası: eski platformunun dışa aktarımını yükle, önerilen sütun ve aşama eşlemesini kontrol et, her satırı ön izle, sonra taşı — kimseye e-posta gitmez.",
      ],
      de: [
        "Neue Seite „Programm übernehmen“: Export der bisherigen Plattform hochladen, vorgeschlagene Spalten- und Phasenzuordnung prüfen, jede Zeile in der Vorschau sehen, dann übernehmen — niemand bekommt eine E-Mail.",
      ],
    },
  },
  {
    version: '0.311.0-beta',
    date: '2026-10-06',
    time: '23:01',
    commit: '7234123',
    highlights: {
      en: [
        "The starter pack can also add a labelled sample programme so a new organization's screens are not empty on day one — and remove it again in one click.",
      ],
      tr: [
        "Başlangıç paketi, yeni bir kurumun ekranları ilk gün boş kalmasın diye etiketli bir örnek program da ekleyebiliyor — ve tek tıkla yeniden kaldırabiliyor.",
      ],
      de: [
        "Das Startpaket kann zusätzlich ein gekennzeichnetes Beispielprogramm anlegen, damit die Seiten einer neuen Organisation am ersten Tag nicht leer sind — und es mit einem Klick wieder entfernen.",
      ],
    },
  },
  {
    version: '0.310.0-beta',
    date: '2026-10-06',
    time: '22:51',
    commit: '3671a05',
    highlights: {
      en: [
        "Moving from another platform mid-programme: people, pairs, their stage history and session notes can now be migrated in one rehearsable run — with nothing e-mailed until you decide to invite.",
      ],
      tr: [
        "Program ortasında başka bir platformdan geçiş: kişiler, eşleşmeler, aşama geçmişleri ve görüşme notları artık provası yapılabilen tek bir çalıştırmayla taşınabiliyor — siz davet etmeye karar verene kadar hiç e-posta gitmeden.",
      ],
      de: [
        "Wechsel von einer anderen Plattform mitten im Programm: Personen, Paare, ihre Phasenhistorie und Gesprächsnotizen lassen sich jetzt in einem probefähigen Lauf übernehmen — ohne dass eine E-Mail rausgeht, bis Sie einladen.",
      ],
    },
  },
  {
    version: '0.309.0-beta',
    date: '2026-10-06',
    time: '22:49',
    commit: 'a998c74',
    highlights: {
      en: [
        "New organizations can start from a ready-made setup: stages, service levels, required documents, an evaluation framework and goal templates in one click from Settings — and applying it again never changes what you edited.",
      ],
      tr: [
        "Yeni kurumlar hazır bir kurulumla başlayabiliyor: aşamalar, hizmet süreleri, gerekli belgeler, bir değerlendirme çerçevesi ve hedef şablonları Ayarlar’dan tek tıkla — tekrar uygulamak düzenlediğin hiçbir şeyi değiştirmez.",
      ],
      de: [
        "Neue Organisationen können mit einer fertigen Einrichtung starten: Phasen, Servicezeiten, erforderliche Dokumente, ein Bewertungsrahmen und Zielvorlagen mit einem Klick in den Einstellungen — erneutes Anwenden ändert nichts, was Sie bearbeitet haben.",
      ],
    },
  },
  {
    version: '0.308.0-beta',
    date: '2026-10-06',
    time: '22:20',
    commit: '7ecbb0d',
    highlights: {
      en: [
        "Importing people from a spreadsheet now reads exports from German or Turkish Excel (with ; as the separator) and shows each row's result — and why — in a clearer table, before and after the import.",
      ],
      tr: [
        "Elektronik tablodan kişi içe aktarma artık Almanca ya da Türkçe Excel dışa aktarımlarını (ayraç olarak ; ile) okuyor ve her satırın sonucunu — ve nedenini — içe aktarmadan önce ve sonra daha anlaşılır bir tabloda gösteriyor.",
      ],
      de: [
        "Der Import von Personen aus einer Tabelle liest jetzt Exporte aus deutschem oder türkischem Excel (mit ; als Trennzeichen) und zeigt das Ergebnis jeder Zeile — samt Grund — vor und nach dem Import in einer übersichtlicheren Tabelle.",
      ],
    },
  },
  {
    version: '0.307.0-beta',
    date: '2026-10-06',
    time: '22:12',
    commit: '3fe9f7d',
    highlights: {
      en: [
        "Relationship health now marks pairs whose evaluation comments or weekly-report blockers fall into a negative theme on the Insights page — as a note to read, without changing the score.",
      ],
      tr: [
        "İlişki sağlığı artık değerlendirme yorumları ya da haftalık rapor engelleri İçgörüler sayfasında olumsuz bir temaya düşen eşleşmeleri işaretliyor — puanı değiştirmeden, okunacak bir not olarak.",
      ],
      de: [
        "Die Beziehungsgesundheit markiert jetzt Paare, deren Bewertungskommentare oder Wochenbericht-Hindernisse auf der Seite „Einblicke“ in ein negatives Thema fallen — als Hinweis zum Lesen, ohne die Bewertung zu ändern.",
      ],
    },
  },
  {
    version: '0.306.0-beta',
    date: '2026-10-06',
    time: '22:05',
    commit: 'b15ed95',
    highlights: {
      en: [
        "Times now read the quick way: \"5 min. ago\", \"8 days ago\" instead of a full date — on the release notes and across messages, notifications, activity and lists. Hover to see the exact date and time.",
      ],
      tr: [
        "Zamanlar artık bir bakışta okunuyor: tam tarih yerine \"5 dk. önce\", \"8 gün önce\" — sürüm notlarında ve mesajlar, bildirimler, etkinlik ve listelerde. Tam tarih ve saati görmek için üzerine gelmen yeterli.",
      ],
      de: [
        "Zeiten lesen sich jetzt auf einen Blick: \"vor 5 Min.\", \"vor 8 Tagen\" statt eines vollen Datums — in den Versionshinweisen sowie in Nachrichten, Benachrichtigungen, Aktivitäten und Listen. Mit der Maus darüber siehst du Datum und Uhrzeit genau.",
      ],
    },
  },
  {
    version: '0.305.0-beta',
    date: '2026-10-06',
    time: '21:49',
    commit: '04029f9',
    highlights: {
      en: [
        "The AI summary of a survey question now shows how many answers each theme stands for and opens them on click.",
        "The analytics page can write a short “what changed” paragraph from its own figures — and throws it away if it cites a number that is not on the page.",
      ],
      tr: [
        "Bir anket sorusunun yapay zekâ özeti artık her temanın kaç yanıta dayandığını gösteriyor ve tıklayınca o yanıtları açıyor.",
        "Analiz sayfası kendi rakamlarından kısa bir “ne değişti” paragrafı yazabiliyor — sayfada olmayan bir sayı anarsa paragrafı atıyor.",
      ],
      de: [
        "Die KI-Zusammenfassung einer Umfragefrage zeigt jetzt, für wie viele Antworten jedes Thema steht, und öffnet sie per Klick.",
        "Die Analyseseite kann aus ihren eigenen Zahlen einen kurzen Absatz „Was sich verändert hat“ schreiben — und verwirft ihn, wenn er eine Zahl nennt, die nicht auf der Seite steht.",
      ],
    },
  },
  {
    version: '0.304.0-beta',
    date: '2026-10-06',
    time: '21:48',
    commit: '90fe1df',
    highlights: {
      en: [
        "The product tour on the home page now shows the screens in your language.",
      ],
      tr: [
        "Ana sayfadaki ürün turu artık ekranları senin dilinde gösteriyor.",
      ],
      de: [
        "Die Produkttour auf der Startseite zeigt die Bildschirme jetzt in deiner Sprache.",
      ],
    },
  },
  {
    version: '0.303.0-beta',
    date: '2026-10-06',
    time: '21:47',
    commit: '90b43b5',
    highlights: {
      en: [
        "Put your organisation’s CRM address in BCC when you e-mail a customer, and the contact is logged on their account automatically — date, subject and recipients only, never the content.",
      ],
      tr: [
        "Bir müşteriye e-posta yazarken kurumunuzun CRM adresini gizli kopyaya (BCC) ekleyin; temas hesabına kendiliğinden kaydedilir — yalnızca tarih, konu ve alıcılar, içerik asla.",
      ],
      de: [
        "Setzen Sie die CRM-Adresse Ihrer Organisation in BCC, wenn Sie einem Kunden schreiben, und der Kontakt wird automatisch an seinem Account erfasst — nur Datum, Betreff und Empfänger, nie der Inhalt.",
      ],
    },
  },
  {
    version: '0.302.0-beta',
    date: '2026-10-06',
    time: '21:20',
    commit: '88eaefe',
    highlights: {
      en: [
        "New Insights page for admins: see the recurring themes in evaluation comments and weekly-report blockers, open the rows behind every theme, and see who has not handed in last week's report.",
      ],
      tr: [
        "Yöneticiler için yeni İçgörüler sayfası: değerlendirme yorumlarında ve haftalık rapor engellerinde tekrarlayan temaları gör, her temanın arkasındaki satırları aç ve geçen haftanın raporunu kimin teslim etmediğini gör.",
      ],
      de: [
        "Neue Seite „Einblicke“ für Admins: wiederkehrende Themen in Bewertungskommentaren und Hindernissen aus Wochenberichten sehen, die Zeilen hinter jedem Thema öffnen und sehen, wer den Bericht der letzten Woche nicht abgegeben hat.",
      ],
    },
  },
  {
    version: '0.301.0-beta',
    date: '2026-10-06',
    time: '20:55',
    commit: '2fb1227',
    highlights: {
      en: [
        "The AI summary of your interaction log is kept: it is there when you come back, and asking again for an unchanged log costs nothing.",
      ],
      tr: [
        "Etkileşim kaydının yapay zekâ özeti artık saklanıyor: geri döndüğünde orada ve kayıt değişmediyse tekrar istemek ücretsiz.",
      ],
      de: [
        "Die KI-Zusammenfassung deines Interaktionsprotokolls wird gespeichert: Sie ist da, wenn du zurückkommst, und eine erneute Anfrage zu einem unveränderten Protokoll kostet nichts.",
      ],
    },
  },
  {
    version: '0.300.0-beta',
    date: '2026-10-06',
    time: '20:40',
    commit: '5c2cc02',
    highlights: {
      en: [
        "If your Google Calendar is connected, bookings now respect the times it shows as busy. Only the busy times are read, never what they are.",
      ],
      tr: [
        "Google Takvimin bağlıysa randevular artık orada dolu görünen saatlere saygı gösteriyor. Yalnızca dolu saatler okunur, ne oldukları asla.",
      ],
      de: [
        "Ist dein Google Kalender verbunden, berücksichtigen Buchungen jetzt die dort als belegt markierten Zeiten. Gelesen werden nur die belegten Zeiten, nie was sie sind.",
      ],
    },
  },
  {
    version: '0.299.0-beta',
    date: '2026-10-06',
    time: '20:39',
    commit: 'c994356',
    highlights: {
      en: [
        "Your CV feedback and interview prep are now kept: they are still there after a reload, asking the same question again answers from the saved copy at no cost, and you can choose to share a result with your mentor.",
      ],
      tr: [
        "CV geri bildirimin ve mülakat hazırlığın artık saklanıyor: sayfayı yenilesen de duruyor, aynı soruyu tekrar sorduğunda kayıtlı kopyadan ücretsiz yanıt geliyor ve istersen bir sonucu mentorunla paylaşabiliyorsun.",
      ],
      de: [
        "Dein CV-Feedback und deine Interviewvorbereitung werden jetzt gespeichert: Sie bleiben nach dem Neuladen erhalten, dieselbe Frage wird kostenlos aus der gespeicherten Kopie beantwortet, und du kannst ein Ergebnis mit deinem Mentor teilen.",
      ],
    },
  },
  {
    version: '0.298.0-beta',
    date: '2026-10-06',
    time: '20:20',
    commit: '60511d7',
    highlights: {
      en: [
        "When you schedule or request a meeting, Suggested times now offers slots that suit both of you, within working hours on each person's clock. One tap fills in the form.",
      ],
      tr: [
        "Toplantı planlarken ya da talep ederken artık Önerilen saatler, ikinize de uyan ve herkesin kendi saatine göre mesai içinde kalan saatleri gösteriyor. Tek dokunuşla form doluyor.",
      ],
      de: [
        "Beim Planen oder Anfragen eines Meetings schlägt Vorgeschlagene Zeiten jetzt Termine vor, die für euch beide passen und auf der Uhr jeder Person in der Arbeitszeit liegen. Ein Tipp füllt das Formular aus.",
      ],
    },
  },
  {
    version: '0.297.0-beta',
    date: '2026-10-06',
    time: '19:53',
    commit: '6bad6da',
    highlights: {
      en: [
        "Mentors can set booking rules on their Availability page: minimum notice, a break between meetings, a weekly or monthly limit and a session length. When a request is refused, mentees see which rule applied.",
      ],
      tr: [
        "Mentörler Uygunluk sayfasından randevu kuralları belirleyebiliyor: en az önceden haber, toplantılar arası mola, haftalık ya da aylık sınır ve görüşme süresi. Bir talep reddedildiğinde mentee hangi kurala takıldığını görüyor.",
      ],
      de: [
        "Mentorinnen und Mentoren können auf ihrer Verfügbarkeitsseite Buchungsregeln festlegen: Mindestvorlauf, Pause zwischen Meetings, ein Wochen- oder Monatslimit und die Sitzungslänge. Wird eine Anfrage abgelehnt, sehen Mentees, welche Regel gegriffen hat.",
      ],
    },
  },
  {
    version: '0.296.0-beta',
    date: '2026-10-06',
    time: '19:21',
    commit: '832171c',
    highlights: {
      en: [
        "New First destination screen in Analytics: where participants ended up, with the share you actually know about, by cohort and source. It prints as a one-page report and is included in the Excel export.",
      ],
      tr: [
        "Analitik'te yeni İlk varış yeri ekranı: katılımcıların nereye vardığı ve bunun ne kadarını gerçekten bildiğin, kohort ve kaynağa göre. Tek sayfalık rapor olarak yazdırılabiliyor ve Excel dışa aktarımında yer alıyor.",
      ],
      de: [
        "Neue Ansicht Verbleib in der Analyse: wo Teilnehmende gelandet sind und für welchen Anteil du es wirklich weißt, nach Kohorte und Quelle. Sie lässt sich als einseitiger Bericht drucken und ist im Excel-Export enthalten.",
      ],
    },
  },
  {
    version: '0.295.0-beta',
    date: '2026-10-06',
    time: '19:01',
    commit: '4ce414d',
    highlights: {
      en: [
        "You can now edit an availability slot in place, offer a one-off time on a specific date, and mark days you're away: none of your hours are offered then, and your weekly pattern stays as it is.",
      ],
      tr: [
        "Artık bir uygunluk slotunu yerinde düzenleyebilir, belirli bir tarihe tek seferlik saat açabilir ve uzakta olacağın günleri işaretleyebilirsin: o günlerde hiçbir saatin önerilmez, haftalık düzenin olduğu gibi kalır.",
      ],
      de: [
        "Du kannst einen Verfügbarkeits-Slot jetzt direkt bearbeiten, an einem bestimmten Datum eine einmalige Zeit anbieten und Tage markieren, an denen du abwesend bist: Dann werden keine deiner Zeiten angeboten, und dein Wochenmuster bleibt, wie es ist.",
      ],
    },
  },
  {
    version: '0.294.0-beta',
    date: '2026-10-06',
    time: '18:55',
    commit: '2f4ebfa',
    highlights: {
      en: [
        "Programmes can now ask participants where they ended up, 30, 90 or 180 days after the programme, and see the answers by cohort and source, always alongside how many people actually answered.",
      ],
      tr: [
        "Programlar artık katılımcılara, program bittikten 30, 90 ya da 180 gün sonra nereye vardıklarını sorabiliyor ve cevapları kohort ve kaynağa göre görebiliyor. Kaç kişinin gerçekten cevap verdiği her zaman yanında yazıyor.",
      ],
      de: [
        "Programme können Teilnehmende jetzt 30, 90 oder 180 Tage nach Programmende fragen, wo sie gelandet sind, und die Antworten nach Kohorte und Quelle sehen, immer zusammen mit der Zahl derer, die tatsächlich geantwortet haben.",
      ],
    },
  },
  {
    version: '0.293.0-beta',
    date: '2026-10-06',
    time: '18:31',
    commit: 'e4e934e',
    highlights: {
      en: [
        "Saved views now follow you to any device and can be shared with your team — and you can save them on the board, mentors, companies and users lists too.",
      ],
      tr: [
        "Kayıtlı görünümler artık her cihazda seninle ve ekibinle paylaşılabiliyor — ayrıca pano, mentorlar, şirketler ve kullanıcılar listelerinde de görünüm kaydedebilirsin.",
      ],
      de: [
        "Gespeicherte Ansichten begleiten dich jetzt auf jedes Gerät und lassen sich mit deinem Team teilen — und du kannst sie auch auf dem Board sowie in den Listen für Mentor:innen, Unternehmen und Nutzer speichern.",
      ],
    },
  },
  {
    version: '0.292.0-beta',
    date: '2026-10-06',
    time: '18:29',
    commit: 'd175cd3',
    highlights: {
      en: [
        "Nobody gets double-booked any more: a meeting can't be scheduled, moved or requested into an hour that's already taken, and you see what's in the way. Booked hours no longer appear among the times you can request.",
      ],
      tr: [
        "Artık kimseye aynı saate iki toplantı konmuyor: dolu bir saate toplantı planlanamıyor, taşınamıyor ya da talep edilemiyor ve neyle çakıştığı gösteriliyor. Dolu saatler artık talep edebileceğin saatler arasında görünmüyor.",
      ],
      de: [
        "Niemand wird mehr doppelt gebucht: In eine bereits belegte Stunde lässt sich kein Meeting mehr planen, verschieben oder anfragen, und du siehst, was im Weg ist. Belegte Zeiten erscheinen nicht mehr unter den Zeiten, die du anfragen kannst.",
      ],
    },
  },
  {
    version: '0.291.1-beta',
    date: '2026-10-06',
    time: '17:44',
    commit: '4adef55',
    highlights: {
      en: [
        "When the AI service has a hiccup, AI features now retry quietly and, if it is still down, say \"temporarily unavailable\" instead of failing — and a failed attempt never counts against your monthly allowance.",
      ],
      tr: [
        "AI hizmeti aksadığında AI özellikleri artık sessizce yeniden deniyor; hâlâ yanıt yoksa hata vermek yerine \"geçici olarak kullanılamıyor\" diyor — ve başarısız bir deneme aylık hakkından düşülmüyor.",
      ],
      de: [
        "Wenn der KI-Dienst hakt, versuchen KI-Funktionen es jetzt still erneut und sagen, falls er weiter ausfällt, „vorübergehend nicht verfügbar“ statt zu scheitern — ein fehlgeschlagener Versuch zählt nie gegen dein Monatskontingent.",
      ],
    },
  },
  {
    version: '0.291.0-beta',
    date: '2026-10-06',
    time: '17:33',
    commit: '1c9852d',
    highlights: {
      en: [
        "When you end a meeting, you can now note who was there in one tap — and each mentorship shows whether the pair meets on the rhythm you agreed.",
      ],
      tr: [
        "Bir görüşmeyi bitirirken artık kimin katıldığını tek dokunuşla not edebilirsin — her mentorlukta da çiftin anlaşılan sıklıkta görüşüp görüşmediği görünüyor.",
      ],
      de: [
        "Wenn du ein Treffen beendest, kannst du jetzt mit einem Tipp festhalten, wer dabei war — und jedes Mentoring zeigt, ob sich das Paar im vereinbarten Rhythmus trifft.",
      ],
    },
  },
  {
    version: '0.290.0-beta',
    date: '2026-10-06',
    time: '17:21',
    commit: '274c66b',
    highlights: {
      en: [
        "The programme health card now also shows evaluation coverage — how many of the evaluations that fell due were actually written.",
      ],
      tr: [
        "Program sağlığı kartı artık değerlendirme kapsamını da gösteriyor — zamanı gelen değerlendirmelerin ne kadarının gerçekten yazıldığını.",
      ],
      de: [
        "Die Programm-Health-Karte zeigt jetzt auch die Abdeckung der Bewertungen — wie viele der fälligen Bewertungen tatsächlich geschrieben wurden.",
      ],
    },
  },
  {
    version: '0.289.1-beta',
    date: '2026-10-06',
    time: '17:18',
    commit: '2a0bf92',
    highlights: {
      en: [
        "In dark mode, links stay readable when you hover them: the footer's release-notes link, your mentor's e-mail address and the back button in Messages.",
      ],
      tr: [
        "Koyu temada bağlantılar üzerine gelince de okunur kalıyor: alt bilgideki sürüm notları bağlantısı, mentorunun e-posta adresi ve Mesajlar'daki geri düğmesi.",
      ],
      de: [
        "Im Dunkelmodus bleiben Links auch beim Überfahren lesbar: der Link zu den Versionshinweisen in der Fußzeile, die E-Mail-Adresse deines Mentors und die Zurück-Schaltfläche in Nachrichten.",
      ],
    },
  },
  {
    version: '0.289.0-beta',
    date: '2026-10-06',
    time: '17:14',
    commit: '7c84bbe',
    highlights: {
      en: [
        "Survey campaigns can now repeat: send a short pulse every week or month, and everyone gets one invitation per round.",
      ],
      tr: [
        "Anket kampanyaları artık tekrarlanabiliyor: her hafta ya da ay kısa bir nabız anketi gönder, herkes her turda tek bir davet alır.",
      ],
      de: [
        "Umfragekampagnen können sich jetzt wiederholen: Schicke jede Woche oder jeden Monat eine kurze Pulsumfrage, und jede Person erhält pro Runde eine Einladung.",
      ],
    },
  },
  {
    version: '0.288.0-beta',
    date: '2026-10-06',
    time: '17:10',
    commit: 'd4894ae',
    highlights: {
      en: [
        "Analytics now shows whether your pairs actually meet: who met in the last 30 days, who keeps the agreed rhythm, and the no-show rate — counted from real meetings, never predicted.",
      ],
      tr: [
        "Analitik artık çiftlerin gerçekten görüşüp görüşmediğini gösteriyor: son 30 günde kimin görüştüğünü, kimin anlaşılan sıklığı tuttuğunu ve gelmeme oranını — tahminle değil, gerçek görüşmelerden sayılarak.",
      ],
      de: [
        "Die Analytics zeigen jetzt, ob sich deine Paare wirklich treffen: wer sich in den letzten 30 Tagen getroffen hat, wer den vereinbarten Rhythmus hält und die Quote des Nichterscheinens — gezählt aus echten Treffen, nie vorhergesagt.",
      ],
    },
  },
  {
    version: '0.287.0-beta',
    date: '2026-10-06',
    time: '16:55',
    commit: '0cb71a1',
    highlights: {
      en: [
        "The programme health card now shows your Net Promoter Score and survey response rate, and your surveys appear in the printable report and the Excel export.",
      ],
      tr: [
        "Program sağlığı kartı artık Net Tavsiye Skorunu ve anket yanıt oranını gösteriyor; anketlerin de yazdırılabilir raporda ve Excel dışa aktarımında yer alıyor.",
      ],
      de: [
        "Die Programm-Health-Karte zeigt jetzt deinen Net Promoter Score und die Rücklaufquote der Umfragen, und deine Umfragen erscheinen im druckbaren Bericht und im Excel-Export.",
      ],
    },
  },
  {
    version: '0.286.0-beta',
    date: '2026-10-06',
    time: '16:36',
    commit: 'f99866c',
    highlights: {
      en: [
        "Mentors are now reminded when an interim or final evaluation is due — on the day and once more a week later — and the reminders stop the moment it is written. Set when each one falls due in Settings.",
      ],
      tr: [
        "Mentorlara artık ara ya da final değerlendirmenin zamanı geldiğinde hatırlatılıyor — o gün ve bir hafta sonra bir kez daha — ve değerlendirme yazıldığı anda hatırlatmalar duruyor. Ne zaman geleceklerini Ayarlar'dan belirle.",
      ],
      de: [
        "Mentor:innen werden jetzt erinnert, wenn eine Zwischen- oder Abschlussbewertung fällig ist — am Tag selbst und eine Woche später noch einmal — und die Erinnerungen hören auf, sobald sie geschrieben ist. Wann sie fällig werden, legst du in den Einstellungen fest.",
      ],
    },
  },
  {
    version: '0.285.0-beta',
    date: '2026-10-06',
    time: '16:20',
    commit: '0a64a5f',
    highlights: {
      en: [
        "Too many written answers to read? Summarise them with AI into themes, with quotes taken word for word from the answers — and nobody is ever named.",
      ],
      tr: [
        "Okunamayacak kadar çok yazılı yanıt mı var? AI ile temalara özetle; alıntılar yanıtlardan kelimesi kelimesine alınır ve kimsenin adı geçmez.",
      ],
      de: [
        "Zu viele Freitextantworten zum Lesen? Fasse sie mit KI zu Themen zusammen, mit wörtlichen Zitaten aus den Antworten — und niemand wird je genannt.",
      ],
    },
  },
  {
    version: '0.284.2-beta',
    date: '2026-10-06',
    time: '16:12',
    commit: 'a3ad16d',
    highlights: {
      en: [
        "The Marketing CRM no longer records internal pipeline-stage changes as notifications on a lead's own account.",
      ],
      tr: [
        "Marketing CRM artık iç satış aşaması değişikliklerini müşteri adayının kendi hesabına bildirim olarak yazmıyor.",
      ],
      de: [
        "Das Marketing-CRM legt interne Phasenwechsel nicht mehr als Benachrichtigungen im Konto des Leads ab.",
      ],
    },
  },
  {
    version: '0.284.0-beta',
    date: '2026-10-06',
    time: '15:53',
    commit: '02ddd7a',
    highlights: {
      en: [
        "The estimated deal value now shows the net change per month and comes along in both Excel exports and the printable report.",
      ],
      tr: [
        "Tahmini iş değeri artık her ay için net değişimi gösteriyor; iki Excel dışa aktarımında ve yazdırılabilir raporda da yer alıyor.",
      ],
      de: [
        "Der geschätzte Deal-Wert zeigt jetzt die monatliche Nettoveränderung und ist in beiden Excel-Exporten sowie im druckbaren Bericht enthalten.",
      ],
    },
  },
  {
    version: '0.283.0-beta',
    date: '2026-10-06',
    time: '15:49',
    commit: 'e710446',
    highlights: {
      en: [
        "Surveys now remind people who have not answered — twice at most — and a new completion screen shows who still owes an answer, with a \"remind now\" button. Anonymous surveys show only the numbers.",
      ],
      tr: [
        "Anketler artık yanıtlamayanlara en fazla iki kez hatırlatıyor; yeni tamamlanma ekranı kimin henüz yanıtlamadığını gösteriyor ve \"şimdi hatırlat\" düğmesi sunuyor. Anonim anketlerde yalnızca sayılar görünür.",
      ],
      de: [
        "Umfragen erinnern jetzt alle, die noch nicht geantwortet haben — höchstens zweimal — und eine neue Rücklauf-Seite zeigt, wer noch aussteht, mit einem „Jetzt erinnern“-Knopf. Bei anonymen Umfragen sind nur die Zahlen sichtbar.",
      ],
    },
  },
  {
    version: '0.282.1-beta',
    date: '2026-10-06',
    time: '15:40',
    commit: '46098da',
    highlights: {
      en: [
        "Going back from a conversation twice in a row no longer shows an error screen.",
      ],
      tr: [
        "Bir sohbetten art arda iki kez geri dönünce artık hata ekranı çıkmıyor.",
      ],
      de: [
        "Zweimal hintereinander aus einer Unterhaltung zurückzugehen, zeigt keinen Fehlerbildschirm mehr.",
      ],
    },
  },
  {
    version: '0.282.0-beta',
    date: '2026-10-06',
    time: '15:21',
    commit: '4c78444',
    highlights: {
      en: [
        "Survey results are here: see your programme's Net Promoter Score, how it moves week by week and how each question was answered — with groups smaller than five never shown.",
      ],
      tr: [
        "Anket sonuçları geldi: programının Net Tavsiye Skorunu, haftadan haftaya nasıl değiştiğini ve her sorunun nasıl yanıtlandığını gör — beş kişiden küçük gruplar hiçbir zaman gösterilmez.",
      ],
      de: [
        "Umfrageergebnisse sind da: Sieh den Net Promoter Score deines Programms, wie er sich Woche für Woche entwickelt und wie jede Frage beantwortet wurde — Gruppen unter fünf Personen werden nie angezeigt.",
      ],
    },
  },
  {
    version: '0.281.0-beta',
    date: '2026-10-06',
    time: '15:03',
    highlights: {
      en: [
        "The Marketing CRM now has a published price list: three plans for sales teams, billed per user, on the pricing page.",
      ],
      tr: [
        "Marketing CRM'in artık yayımlanmış bir fiyat listesi var: fiyatlandırma sayfasında, kullanıcı başına faturalanan üç satış ekibi paketi.",
      ],
      de: [
        "Das Marketing-CRM hat jetzt eine veröffentlichte Preisliste: drei Pläne für Vertriebsteams, abgerechnet pro Nutzer, auf der Preisseite.",
      ],
    },
  },
  {
    version: '0.280.0-beta',
    date: '2026-10-06',
    time: '14:38',
    commit: 'ca8c947',
    highlights: {
      en: [
        "Surveys can now go out on their own: when someone reaches a stage, a set number of days after they start or before a deadline, or once to everyone — each person invited once, and anyone who turned survey e-mails off is left alone.",
      ],
      tr: [
        "Anketler artık kendiliğinden gidebiliyor: biri bir aşamaya ulaştığında, başladıktan ya da bir son tarihten belirli gün önce veya herkese bir kez — her kişi yalnızca bir kez davet ediliyor ve anket e-postalarını kapatanlara hiç gönderilmiyor.",
      ],
      de: [
        "Umfragen können jetzt von selbst verschickt werden: wenn jemand eine Phase erreicht, eine bestimmte Anzahl Tage nach dem Start oder vor einer Frist, oder einmal an alle — jede Person wird nur einmal eingeladen, und wer Umfrage-E-Mails abgeschaltet hat, bekommt keine.",
      ],
    },
  },
  {
    version: '0.279.1-beta',
    date: '2026-10-06',
    time: '14:27',
    commit: 'fdc551e',
    highlights: {
      en: [
        "In dark mode, the missing-field links on your profile stay readable when you hover them.",
      ],
      tr: [
        "Koyu temada profilindeki eksik alan bağlantıları, üzerine gelince de okunur kalıyor.",
      ],
      de: [
        "Im Dunkelmodus bleiben die Links zu fehlenden Profilfeldern auch beim Überfahren lesbar.",
      ],
    },
  },
  {
    version: '0.279.0-beta',
    date: '2026-10-06',
    time: '14:20',
    commit: '020937a',
    highlights: {
      en: [
        "Surveys can now be answered straight from the e-mail link — no login, one question per screen on a phone, and a link that works once.",
      ],
      tr: [
        "Anketler artık doğrudan e-postadaki bağlantıdan cevaplanabiliyor — giriş yok, telefonda her ekranda bir soru ve yalnızca bir kez çalışan bir bağlantı.",
      ],
      de: [
        "Umfragen lassen sich jetzt direkt über den Link in der E-Mail beantworten — ohne Anmeldung, auf dem Handy eine Frage pro Bildschirm, und der Link funktioniert genau einmal.",
      ],
    },
    media: {
      poster: "release-media/survey-token-answering.png",
      alt: {
        en: "A survey opened from an e-mail link: a note that answers are anonymous, a 0 to 10 recommendation scale with 9 selected, a 1 to 5 expectation scale with 4 selected, a free-text answer and a Send answers button",
        tr: "E-posta bağlantısından açılmış bir anket: cevapların anonim olduğunu belirten not, 9 seçili 0–10 tavsiye ölçeği, 4 seçili 1–5 beklenti ölçeği, serbest metin cevabı ve Cevapları gönder düğmesi",
        de: "Eine über einen E-Mail-Link geöffnete Umfrage: ein Hinweis, dass die Antworten anonym sind, eine Empfehlungsskala von 0 bis 10 mit 9 gewählt, eine Erwartungsskala von 1 bis 5 mit 4 gewählt, eine Freitextantwort und die Schaltfläche Antworten senden",
      },
      width: 576,
      height: 586,
    },
  },
  {
    version: '0.278.0-beta',
    date: '2026-10-06',
    time: '13:52',
    commit: '4d85cc7',
    highlights: {
      en: [
        "After a meeting you can now say in one tap whether it happened and how helpful it was — in the app right after ending it, or from a single e-mail without logging in. The other person only ever sees an average of several answers.",
      ],
      tr: [
        "Bir toplantıdan sonra artık tek dokunuşla toplantının gerçekleşip gerçekleşmediğini ve ne kadar faydalı olduğunu söyleyebilirsin — bitirdikten hemen sonra uygulamada ya da giriş yapmadan tek bir e-postadan. Karşı taraf yalnızca birkaç cevabın ortalamasını görür.",
      ],
      de: [
        "Nach einem Termin kannst du jetzt mit einem Tipp angeben, ob er stattgefunden hat und wie hilfreich er war — direkt nach dem Beenden in der App oder ohne Anmeldung aus einer einzigen E-Mail. Die andere Person sieht immer nur einen Durchschnitt aus mehreren Antworten.",
      ],
    },
    media: {
      poster: "release-media/meeting-feedback.png",
      alt: {
        en: "The meeting feedback card: did it take place, answered yes; how helpful was it, 4 of 5 selected; an optional note field; Send and Skip; and a line saying the other person only sees an average",
        tr: "Toplantı geri bildirim kartı: gerçekleşti mi sorusuna evet; ne kadar faydalıydı sorusunda 5 üzerinden 4 seçili; isteğe bağlı not alanı; Gönder ve Geç; karşı tarafın yalnızca ortalamayı gördüğünü söyleyen bir satır",
        de: "Die Feedback-Karte zum Termin: Hat er stattgefunden, mit Ja beantwortet; wie hilfreich war er, 4 von 5 gewählt; ein optionales Notizfeld; Senden und Überspringen; und ein Hinweis, dass die andere Person nur einen Durchschnitt sieht",
      },
      width: 960,
      height: 358,
    },
  },
  {
    version: '0.276.0-beta',
    date: '2026-10-06',
    time: '13:14',
    commit: '5fccf6b',
    highlights: {
      en: [
        "Analytics now opens with a Programme health card: each indicator measured against a published target, marked on track, watch or act now — with a link straight to the screen where a slipping one is fixed.",
      ],
      tr: [
        "Analitik artık bir Program sağlığı kartıyla açılıyor: her gösterge yayımlanmış bir hedefe göre ölçülüyor ve yolunda, izlenmeli ya da hemen ilgilen olarak işaretleniyor — geride kalanın düzeltileceği ekrana doğrudan bağlantıyla.",
      ],
      de: [
        "Die Analysen beginnen jetzt mit einer Karte „Programm-Gesundheit“: Jeder Indikator wird an einem veröffentlichten Ziel gemessen und als im Plan, beobachten oder handeln markiert — mit einem direkten Link zur Seite, auf der ein abrutschender behoben wird.",
      ],
    },
    media: {
      poster: "release-media/program-scorecard.png",
      alt: {
        en: "The programme health card: invitations accepted, participants matched and at-risk relationships on track; time to first meeting and monthly meetings to watch; stalled relationships to act on now, each slipping row with a link; evaluation coverage, survey response rate and NPS marked not yet measurable",
        tr: "Program sağlığı kartı: kabul edilen davetler, eşleşen katılımcılar ve risk altındaki ilişkiler yolunda; ilk görüşmeye kadar geçen süre ve aylık görüşmeler izlenmeli; ilerlemeyen ilişkiler için hemen ilgilenilmeli, geride kalan her satırda bir bağlantı; değerlendirme kapsamı, anket yanıt oranı ve NPS henüz ölçülemiyor",
        de: "Die Karte „Programm-Gesundheit“: angenommene Einladungen, zugeordnete Teilnehmende und gefährdete Beziehungen im Plan; Zeit bis zum ersten Termin und monatliche Termine zu beobachten; stockende Beziehungen zum Handeln, jede abrutschende Zeile mit Link; Bewertungsabdeckung, Rücklaufquote und NPS noch nicht messbar",
      },
      width: 960,
      height: 537,
    },
  },
  {
    version: '0.275.0-beta',
    date: '2026-10-06',
    time: '12:42',
    commit: '68f9676',
    highlights: {
      en: [
        "New Executive dashboard for admins: Engagement, Progression and Placement as scores from 0 to 100, each with its trend and the exact arithmetic behind it — ready to print on one page for sponsors.",
      ],
      tr: [
        "Yöneticiler için yeni Yönetici panosu: Etkileşim, İlerleme ve Yerleştirme 0–100 arası skorlar olarak, her biri eğilimi ve arkasındaki hesapla birlikte — sponsorlar için tek sayfada yazdırılabilir.",
      ],
      de: [
        "Neues Executive-Dashboard für Admins: Engagement, Fortschritt und Vermittlung als Scores von 0 bis 100, jeweils mit Verlauf und der genauen Rechnung dahinter — für Förderer auf einer Seite druckbar.",
      ],
    },
    media: {
      poster: "release-media/executive-dashboard.png",
      alt: {
        en: "The executive dashboard: Engagement 67, Progression 33 and Placement 25, each with a bar trend over six periods and a sentence comparing it with the previous period, beside a Capability card marked not yet measurable",
        tr: "Yönetici panosu: Etkileşim 67, İlerleme 33 ve Yerleştirme 25; her biri altı dönemlik çubuk eğilimi ve önceki dönemle karşılaştıran bir cümleyle, yanında henüz ölçülemiyor olarak işaretli Yetkinlik kartı",
        de: "Das Executive-Dashboard: Engagement 67, Fortschritt 33 und Vermittlung 25, jeweils mit Balkenverlauf über sechs Zeiträume und einem Satz zum Vergleich mit dem vorherigen Zeitraum, daneben die Karte Kompetenz als noch nicht messbar",
      },
      width: 960,
      height: 378,
    },
  },
  {
    version: '0.274.0-beta',
    date: '2026-10-06',
    time: '12:33',
    commit: '8bd0882',
    highlights: {
      en: [
        "New Programme ROI report for admins: what the programme cost, what it returned and every step of the calculation in between — with the assumptions on screen to adjust, and a one-page printout for sponsors.",
      ],
      tr: [
        "Yöneticiler için yeni Program yatırım getirisi raporu: programın maliyeti, getirisi ve aradaki hesabın her adımı — ekranda ayarlanabilen varsayımlarla ve sponsorlar için tek sayfalık çıktıyla.",
      ],
      de: [
        "Neuer Bericht „Programm-ROI“ für Admins: was das Programm gekostet und eingebracht hat und jeder Rechenschritt dazwischen — mit anpassbaren Annahmen auf dem Bildschirm und einem einseitigen Ausdruck für Förderer.",
      ],
    },
    media: {
      poster: "release-media/roi-executive-dashboards.png",
      alt: {
        en: "The programme ROI working: recorded costs, placements, recorded and assumed placement value, cost per placement, net return and a 146% return on investment, each with its calculation, beside the cost broken down by category",
        tr: "Program yatırım getirisi hesabı: kayıtlı maliyetler, yerleştirmeler, kayıtlı ve varsayılan yerleştirme değeri, yerleştirme başına maliyet, net getiri ve %146 yatırım getirisi; her biri hesabıyla, yanında kategoriye göre maliyet",
        de: "Der Rechenweg des Programm-ROI: erfasste Kosten, Vermittlungen, erfasster und angenommener Vermittlungswert, Kosten pro Vermittlung, Nettoertrag und 146 % Return on Investment, jeweils mit Rechnung, daneben die Kosten nach Kategorie",
      },
      width: 960,
      height: 572,
    },
  },
  {
    version: '0.273.0-beta',
    date: '2026-10-06',
    time: '12:04',
    commit: '974ab70',
    highlights: {
      en: [
        "New Relationship health screen for admins: every active mentoring relationship, worst first, with the reasons it is slipping and one click to the fix — message the mentor, reassign, set a stage deadline or record why it ended.",
      ],
      tr: [
        "Yöneticiler için yeni İlişki sağlığı ekranı: tüm aktif mentorluk ilişkileri en kötüden başlayarak, neden zayıfladıkları ve tek tıkla çözümü — mentöre yaz, yeniden ata, aşama son tarihi koy ya da neden bittiğini kaydet.",
      ],
      de: [
        "Neue Ansicht „Beziehungs-Health“ für Admins: alle aktiven Mentoring-Beziehungen, die schwächsten zuerst, mit den Gründen und einem Klick zur Lösung — Mentor anschreiben, neu zuordnen, Phasenfrist setzen oder den Abbruchgrund erfassen.",
      ],
    },
    media: {
      poster: "release-media/admin-health-monitor.png",
      alt: {
        en: "The relationship health queue: three mentoring relationships ranked worst first, each with its score, a 30-day trend in bars, the reasons it is slipping and one next action such as recording a drop-off reason or setting a stage deadline",
        tr: "İlişki sağlığı kuyruğu: en kötüden başlayarak sıralanmış üç mentorluk ilişkisi; her birinde skor, çubuklarla 30 günlük eğilim, zayıflama nedenleri ve ayrılma nedenini kaydetmek ya da aşama son tarihi koymak gibi tek bir sonraki adım",
        de: "Die Warteschlange „Beziehungs-Health“: drei Mentoring-Beziehungen, die schwächste zuerst, jeweils mit Score, 30-Tage-Verlauf als Balken, den Gründen und einem nächsten Schritt wie „Abbruchgrund erfassen“ oder „Phasenfrist setzen“",
      },
      width: 958,
      height: 355,
    },
  },
  {
    version: '0.272.0-beta',
    date: '2026-10-06',
    time: '11:48',
    commit: '69965e7',
    highlights: {
      en: [
        "Admins now get one short e-mail when a mentoring relationship turns at-risk — with the reasons, such as how long the pair has been out of touch — instead of having to check every relationship themselves.",
      ],
      tr: [
        "Bir mentorluk ilişkisi riskli banda geçtiğinde yöneticiler artık gerekçeleriyle (örneğin eşleşmenin kaç gündür temasta olmadığı) kısa bir e-posta alıyor; her ilişkiyi tek tek kontrol etmek gerekmiyor.",
      ],
      de: [
        "Admins erhalten jetzt eine kurze E-Mail, wenn eine Mentoring-Beziehung in den Risikobereich rutscht – mit den Gründen, etwa wie lange das Paar keinen Kontakt hatte –, statt jede Beziehung selbst prüfen zu müssen.",
      ],
    },
  },
  {
    version: '0.270.0-beta',
    date: '2026-10-06',
    time: '10:36',
    highlights: {
      en: [
        "The public API and webhooks are now part of Program Plus and Enterprise. Organisations already using them keep them; taking an integration down always works.",
      ],
      tr: [
        "Public API ve webhook'lar artık Program Plus ve Enterprise planlarının parçası. Bunları zaten kullanan kuruluşlar kullanmaya devam ediyor; bir entegrasyonu kapatmak her zaman mümkün.",
      ],
      de: [
        "Die öffentliche API und Webhooks sind jetzt Teil von Program Plus und Enterprise. Organisationen, die sie bereits nutzen, behalten sie; eine Integration abzuschalten ist immer möglich.",
      ],
    },
  },
  {
    version: '0.269.0-beta',
    date: '2026-10-06',
    time: '09:25',
    commit: 'e73fa63',
    highlights: {
      en: [
        "The weekly analytics e-mail is now a scheduled report you can manage: every admin who received it keeps it, in their own language, and can change the day, the format or unsubscribe on the Scheduled reports page.",
      ],
      tr: [
        "Haftalık analiz e-postası artık yönetebileceğiniz bir zamanlanmış rapor: onu alan her yönetici kendi dilinde almaya devam ediyor ve günü, biçimi değiştirebilir ya da Zamanlanmış raporlar sayfasından abonelikten çıkabilir.",
      ],
      de: [
        "Die wöchentliche Analyse-E-Mail ist jetzt ein geplanter Bericht, den Sie verwalten können: Alle Admins, die sie bisher erhielten, bekommen sie weiter in ihrer Sprache und können Tag und Format ändern oder sie auf der Seite „Geplante Berichte“ abbestellen.",
      ],
    },
  },
  {
    version: '0.268.0-beta',
    date: '2026-10-06',
    time: '08:56',
    commit: '9a04c47',
    highlights: {
      en: [
        "Scheduled reports: send any report weekly, monthly or quarterly to someone on your team or to an outside stakeholder — a dean, a sponsor, a funder — in their language, as a table in the e-mail or as an Excel/CSV file. Recipients without an account can unsubscribe with one click.",
      ],
      tr: [
        "Zamanlanmış raporlar: herhangi bir raporu haftalık, aylık ya da üç aylık olarak ekibinizden birine veya dışarıdan bir paydaşa — dekan, sponsor, fon veren — kendi dilinde, e-postada tablo ya da Excel/CSV dosyası olarak gönderin. Hesabı olmayan alıcılar tek tıkla abonelikten çıkabilir.",
      ],
      de: [
        "Geplante Berichte: Senden Sie jeden Bericht wöchentlich, monatlich oder vierteljährlich an jemanden aus Ihrem Team oder an externe Beteiligte – Dekanat, Sponsor, Förderer – in deren Sprache, als Tabelle in der E-Mail oder als Excel-/CSV-Datei. Empfänger ohne Konto können sich mit einem Klick abmelden.",
      ],
    },
    media: {
      poster: "release-media/report-subscriptions-ui.png",
      alt: {
        en: "The scheduled reports screen: a weekly compliance report to a team member and a monthly cohort comparison to a dean, with its delivery history open",
        tr: "Zamanlanmış raporlar ekranı: bir ekip üyesine haftalık uyum raporu ve bir dekana aylık grup karşılaştırması, gönderim geçmişi açık",
        de: "Die Seite „Geplante Berichte“: ein wöchentlicher Compliance-Bericht an ein Teammitglied und ein monatlicher Kohortenvergleich an ein Dekanat, mit geöffnetem Versandverlauf",
      },
      width: 780,
      height: 388,
    },
  },
  {
    version: '0.266.1-beta',
    date: '2026-10-06',
    time: '08:11',
    commit: 'd807488',
    highlights: {
      en: [
        "Bulk CSV import: a row that cannot be saved (for example an over-long name) is now listed with its reason instead of stopping the whole import, the test run promises exactly what the real run creates, and large files import much faster.",
      ],
      tr: [
        "Toplu CSV içe aktarım: kaydedilemeyen bir satır (örneğin çok uzun bir isim) artık tüm aktarımı durdurmak yerine nedeniyle birlikte listeleniyor, deneme çalıştırması gerçek çalıştırmanın oluşturacağını birebir gösteriyor ve büyük dosyalar çok daha hızlı aktarılıyor.",
      ],
      de: [
        "CSV-Massenimport: Eine Zeile, die nicht gespeichert werden kann (z. B. ein zu langer Name), wird jetzt mit Begründung aufgeführt, statt den ganzen Import abzubrechen; der Testlauf verspricht genau, was der echte Lauf anlegt, und große Dateien werden deutlich schneller importiert.",
      ],
    },
  },
  {
    version: '0.266.0-beta',
    date: '2026-10-06',
    time: '08:07',
    highlights: {
      en: [
        "The Marketing CRM home page now shows the product in action: the pipeline board, a rep's dashboard and the funnel analytics.",
        "On a phone, a long workspace name no longer covers the buttons in the top bar.",
      ],
      tr: [
        "Marketing CRM ana sayfası artık ürünü çalışırken gösteriyor: pipeline panosu, satışçı paneli ve huni analizi.",
        "Telefonda uzun bir çalışma alanı adı artık üst çubuktaki düğmelerin üstüne binmiyor.",
      ],
      de: [
        "Die Startseite des Marketing-CRM zeigt das Produkt jetzt in Aktion: das Pipeline-Board, das Dashboard im Vertrieb und die Funnel-Analyse.",
        "Auf dem Handy verdeckt ein langer Name des Arbeitsbereichs nicht mehr die Schaltflächen in der oberen Leiste.",
      ],
    },
  },
  {
    version: '0.265.0-beta',
    date: '2026-10-06',
    time: '08:02',
    commit: '933a31b',
    highlights: {
      en: [
        "Exported analytics reports now combine groups of fewer than 5 people into one row, so no individual can be singled out — the totals still add up, and the analytics page notes it.",
      ],
      tr: [
        "Dışa aktarılan analiz raporları artık 5 kişiden küçük grupları tek satırda birleştiriyor; böylece kimse tek başına ayırt edilemiyor — toplamlar yine tutuyor ve analiz sayfası bunu belirtiyor.",
      ],
      de: [
        "Exportierte Analyseberichte fassen Gruppen mit weniger als 5 Personen jetzt zu einer Zeile zusammen, damit niemand einzeln erkennbar ist – die Summen stimmen weiterhin, und die Analyseseite weist darauf hin.",
      ],
    },
  },
  {
    version: '0.262.0-beta',
    date: '2026-10-06',
    time: '07:02',
    commit: '910ef31',
    highlights: {
      en: [
        "Accounts now show which marketplaces, shop systems and carriers a merchant uses — from the import or set by hand — and a postal campaign can target, say, every OTTO seller.",
      ],
      tr: [
        "Hesaplar artık tüccarın hangi pazaryeri, mağaza sistemi ve kargo firmasını kullandığını gösteriyor — içe aktarımdan ya da elle — ve bir posta kampanyası örneğin tüm OTTO satıcılarını hedefleyebiliyor.",
      ],
      de: [
        "Accounts zeigen jetzt, welche Marktplätze, Shopsysteme und Versanddienstleister ein Händler nutzt — aus dem Import oder von Hand gepflegt — und eine Briefkampagne kann z. B. gezielt alle OTTO-Händler ansprechen.",
      ],
    },
  },
  {
    version: '0.260.1-beta',
    date: '2026-10-06',
    time: '06:50',
    commit: '5c8d236',
    highlights: {
      en: [
        "A new public page explains how to delete your account, what is deleted and what stays — linked from the privacy policy.",
      ],
      tr: [
        "Yeni bir herkese açık sayfa, hesabını nasıl sileceğini, nelerin silinip nelerin kaldığını anlatıyor — gizlilik politikasından bağlantılı.",
      ],
      de: [
        "Eine neue öffentliche Seite erklärt, wie Sie Ihr Konto löschen, was gelöscht wird und was bleibt – verlinkt in der Datenschutzerklärung.",
      ],
    },
  },
  {
    version: '0.260.0-beta',
    date: '2026-10-05',
    time: '17:38',
    highlights: {
      en: [
        "The home page's product tour now shows each screen in action, in a clean browser or phone frame.",
        "In dark mode the Marketing CRM home page keeps its own accent colour.",
      ],
      tr: [
        "Ana sayfadaki ürün turu artık her ekranı çalışırken, temiz bir tarayıcı veya telefon çerçevesinde gösteriyor.",
        "Koyu temada Marketing CRM ana sayfası kendi vurgu rengini koruyor.",
      ],
      de: [
        "Die Produkttour auf der Startseite zeigt jeden Bildschirm jetzt in Aktion, in einem sauberen Browser- oder Handyrahmen.",
        "Im Dunkelmodus behält die Startseite des Marketing-CRM ihre eigene Akzentfarbe.",
      ],
    },
  },
  {
    version: '0.258.0-beta',
    date: '2026-10-05',
    time: '16:39',
    commit: 'd1bf531',
    highlights: {
      en: [
        "Accounts can now hold several contacts. Mark one as the primary contact, edit or remove the others, or move a person to another account when they change jobs.",
      ],
      tr: [
        "Hesaplar artık birden fazla muhatap tutabiliyor. Birini birincil muhatap olarak işaretle, diğerlerini düzenle ya da kaldır; iş değiştiren birini başka bir hesaba taşı.",
      ],
      de: [
        "Konten können jetzt mehrere Ansprechpartner haben. Markiere einen als Hauptkontakt, bearbeite oder entferne die anderen, oder verschiebe eine Person zu einem anderen Konto, wenn sie den Job wechselt.",
      ],
    },
  },
  {
    version: '0.257.3-beta',
    date: '2026-10-05',
    time: '16:23',
    commit: 'b444b55',
    highlights: {
      en: [
        "The weekly analytics report e-mail now arrives in your own language, stage names included.",
      ],
      tr: [
        "Haftalık analiz raporu e-postası artık aşama adları dahil kendi dilinizde geliyor.",
      ],
      de: [
        "Der wöchentliche Analysebericht per E-Mail kommt jetzt in Ihrer Sprache an – einschließlich der Phasennamen.",
      ],
    },
  },
  {
    version: '0.257.2-beta',
    date: '2026-10-05',
    time: '16:19',
    commit: '8c18f41',
    highlights: {
      en: [
        "The sales leaderboard now always lists your admins too, not only in months they close a deal.",
      ],
      tr: [
        "Satış sıralaması artık yöneticileri de her zaman listeliyor; yalnızca anlaşma kazandıkları aylarda değil.",
      ],
      de: [
        "Die Vertriebsrangliste zeigt jetzt auch Ihre Admins immer an – nicht nur in Monaten, in denen sie einen Deal abschließen.",
      ],
    },
  },
  {
    version: '0.257.1-beta',
    date: '2026-10-05',
    time: '16:18',
    commit: 'b58d452',
    highlights: {
      en: [
        "The site footer is simpler: the “Built and maintained by” line is gone.",
      ],
      tr: [
        "Site alt bilgisi sadeleşti: “Geliştiren ve yaşatan” satırı kaldırıldı.",
      ],
      de: [
        "Die Fußzeile ist schlanker: Die Zeile „Gebaut und gepflegt von“ entfällt.",
      ],
    },
  },
  {
    version: '0.256.1-beta',
    date: '2026-10-05',
    time: '16:11',
    commit: 'b815803',
    highlights: {
      en: [
        "Notifications about a lead changing stage now name the stages in your own language.",
      ],
      tr: [
        "Bir müşteri adayının aşama değiştirdiğini bildiren bildirimler artık aşamaları kendi dilinizde gösteriyor.",
      ],
      de: [
        "Benachrichtigungen über einen Phasenwechsel eines Leads nennen die Phasen jetzt in Ihrer Sprache.",
      ],
    },
  },
  {
    version: '0.256.0-beta',
    date: '2026-10-05',
    time: '15:24',
    commit: '6ecf029',
    highlights: {
      en: [
        "Coordinators get a new Weekly reports screen: every intern’s weekly reports for the term in one matrix, a reminder for those who are behind (never sent twice in a week), an Excel export and a printable report booklet per intern.",
      ],
      tr: [
        "Koordinatörler için yeni Haftalık raporlar ekranı: dönem boyunca her stajyerin haftalık raporları tek bir matriste, geride kalanlara hatırlatma (aynı hafta asla iki kez gönderilmez), Excel dışa aktarma ve stajyer başına yazdırılabilir rapor defteri.",
      ],
      de: [
        "Neue Seite Wochenberichte für Koordinatoren: die Wochenberichte aller Praktikanten im Zeitraum in einer Matrix, eine Erinnerung für alle im Rückstand (nie zweimal pro Woche), ein Excel-Export und ein druckbares Berichtsheft je Praktikant.",
      ],
    },
    media: {
      poster: "release-media/weekly-report-oversight-screen.png",
      alt: {
        en: "The Weekly reports screen: filters, a summary band with the submission rate, a legend and a matrix of three interns with one coloured, lettered cell per week",
        tr: "Haftalık raporlar ekranı: filtreler, teslim oranlı özet bandı, açıklama ve üç stajyerin her hafta için renkli, harfli bir hücre gösterdiği matris",
        de: "Die Seite Wochenberichte: Filter, eine Übersicht mit der Abgabequote, eine Legende und eine Matrix mit drei Praktikanten und einer farbigen, beschrifteten Zelle pro Woche",
      },
      width: 960,
      height: 678,
    },
  },
  {
    version: '0.254.1-beta',
    date: '2026-10-05',
    time: '12:34',
    commit: '783d663',
    highlights: {
      en: [
        "Sales pipeline stages now appear in your own language instead of always in English.",
      ],
      tr: [
        "Satış hattındaki aşamalar artık her zaman İngilizce değil, kendi dilinizde görünüyor.",
      ],
      de: [
        "Die Phasen der Vertriebspipeline erscheinen jetzt in Ihrer Sprache statt immer auf Englisch.",
      ],
    },
  },
  {
    version: '0.254.0-beta',
    date: '2026-10-05',
    time: '06:20',
    commit: 'ca1d338',
    highlights: {
      en: [
        "The home page now shows the product itself: three real screens — what a mentee sees of their journey, the mentor’s board and a company’s candidate view — in your theme and sized for your device.",
      ],
      tr: [
        "Ana sayfa artık ürünün kendisini gösteriyor: üç gerçek ekran — mentee’nin yolculuğu, mentorun panosu ve şirketin aday görünümü — sizin temanızda ve cihazınıza uygun boyutta.",
      ],
      de: [
        "Die Startseite zeigt jetzt das Produkt selbst: drei echte Ansichten – die Reise eines Mentees, das Board des Mentors und die Kandidatenansicht eines Unternehmens – in Ihrem Farbschema und passend für Ihr Gerät.",
      ],
    },
    media: {
      poster: "release-media/landing-product-tour.png",
      alt: {
        en: "The landing’s product tour: a company’s candidate view with the candidate’s profile and the Interested, Shortlisted and Pass buttons, under the caption “Companies review candidates, not CVs in an inbox”",
        tr: "Ana sayfanın ürün turu: “Şirketler gelen kutusundaki CV’leri değil, adayları değerlendirir” başlığı altında, aday profili ve ilgi düğmeleriyle şirketin aday ekranı",
        de: "Die Produkttour der Startseite: die Kandidatenansicht eines Unternehmens mit Profil und den Schaltflächen für eine Rückmeldung, unter der Überschrift „Unternehmen sichten Kandidaten statt Lebensläufe im Postfach“",
      },
      width: 1024,
      height: 683,
    },
  },
  {
    version: '0.253.0-beta',
    date: '2026-10-05',
    time: '01:43',
    highlights: {
      en: [
        "Sales teams can set a monthly target for won deals: every rep sees how many they have won this month against it, with a progress bar. Admins can also switch on a team leaderboard for reps — names and counts only.",
      ],
      tr: [
        "Satış ekipleri kazanılan anlaşmalar için aylık bir hedef belirleyebilir: her temsilci bu ay kaç anlaşma kazandığını hedefe karşı bir ilerleme çubuğuyla görür. Yöneticiler temsilciler için bir ekip sıralamasını da açabilir — yalnızca isimler ve sayılar.",
      ],
      de: [
        "Vertriebsteams können ein Monatsziel für gewonnene Deals festlegen: Jede Vertriebsperson sieht mit einem Fortschrittsbalken, wie viele sie diesen Monat gewonnen hat. Admins können zusätzlich eine Team-Rangliste für das Team einschalten — nur Namen und Anzahlen.",
      ],
    },
  },
  {
    version: '0.252.0-beta',
    date: '2026-10-05',
    time: '01:43',
    highlights: {
      en: [
        "Your portal now shows how complete your profile is, with a short list of the fields that are still empty — each one takes you straight to the field. The fuller your profile, the more matching and the people reviewing it have to work with.",
      ],
      tr: [
        "Portalın artık profilinin ne kadar dolu olduğunu ve hâlâ boş olan alanların kısa bir listesini gösteriyor — her madde seni doğrudan o alana götürür. Profilin ne kadar doluysa eşleştirme ve profilini inceleyenler o kadar çok bilgiyle çalışır.",
      ],
      de: [
        "Dein Portal zeigt jetzt, wie vollständig dein Profil ist, mit einer kurzen Liste der noch leeren Felder — jeder Eintrag führt dich direkt zum Feld. Je vollständiger dein Profil, desto mehr haben das Matching und alle, die es ansehen, in der Hand.",
      ],
    },
  },
  {
    version: '0.251.0-beta',
    date: '2026-10-05',
    time: '01:43',
    highlights: {
      en: [
        "Your completion certificate is now in your portal: download the PDF or add it to your LinkedIn profile in one click, with the name, issuer and date already filled in.",
      ],
      tr: [
        "Tamamlama belgen artık portalında: PDF olarak indir ya da adı, düzenleyen kurumu ve tarihi hazır doldurulmuş şekilde tek tıkla LinkedIn profiline ekle.",
      ],
      de: [
        "Dein Abschlusszertifikat ist jetzt in deinem Portal: als PDF herunterladen oder mit einem Klick zu deinem LinkedIn-Profil hinzufügen – Name, Aussteller und Datum sind bereits ausgefüllt.",
      ],
    },
  },
  {
    version: '0.250.0-beta',
    date: '2026-10-05',
    time: '01:43',
    highlights: {
      en: [
        "Mentors now see a private summary of their own impact on the dashboard: how many people they have guided, how many they guide now, and how many reached an internship or a hire. Only you see it — no points, no rankings, no comparisons.",
      ],
      tr: [
        "Mentorlar artık panolarında kendi katkılarının özel bir özetini görüyor: kaç kişiye yol gösterdikleri, şu an kaç kişiyle çalıştıkları ve kaç kişinin staja ya da işe ulaştığı. Bunu yalnızca sen görürsün — puan yok, sıralama yok, karşılaştırma yok.",
      ],
      de: [
        "Mentoren sehen auf ihrem Dashboard jetzt eine private Übersicht ihrer eigenen Wirkung: wie viele Personen sie begleitet haben, wie viele sie gerade begleiten und wie viele ein Praktikum oder eine Einstellung erreicht haben. Nur du siehst sie — keine Punkte, kein Ranking, keine Vergleiche.",
      ],
    },
  },
  {
    version: '0.249.0-beta',
    date: '2026-10-05',
    time: '00:16',
    highlights: {
      en: [
        "Postal campaigns: win new customers by letter — the one cold channel German law allows. Pick accounts, print letters with the privacy notice on the back, and see every demo request that came through the letter’s link.",
        "Record an advertising objection on an account: every channel is blocked for good, even if the account is later deleted.",
      ],
      tr: [
        "Posta kampanyaları: Alman hukukunun izin verdiği tek soğuk kanalla, mektupla yeni müşteri kazanın. Hesapları seçin, arkasında gizlilik notu olan mektupları yazdırın ve mektubun linkinden gelen her demo talebini görün.",
        "Bir hesapta reklam itirazını kaydedin: hesap sonradan silinse bile bütün kanallar kalıcı olarak kapanır.",
      ],
      de: [
        "Briefkampagnen: Neukunden per Brief gewinnen — über den einzigen kalten Kanal, den das deutsche Recht erlaubt. Accounts auswählen, Briefe mit Datenschutzhinweis auf der Rückseite drucken und jede Demo-Anfrage sehen, die über den Link im Brief kam.",
        "Werbewiderspruch am Account erfassen: Alle Kanäle sind dauerhaft gesperrt, auch wenn der Account später gelöscht wird.",
      ],
    },
  },
  {
    version: '0.248.0-beta',
    date: '2026-10-04',
    time: '23:06',
    commit: 'db2deba',
    highlights: {
      en: [
        "A simpler home page: one idea per section, pick your side in one tap.",
      ],
      tr: [
        "Daha sade ana sayfa: her bölümde tek fikir, tarafını tek dokunuşla seç.",
      ],
      de: [
        "Eine einfachere Startseite: eine Idee pro Abschnitt, deine Seite mit einem Tipp wählen.",
      ],
    },
  },
  {
    version: '0.247.0-beta',
    date: '2026-10-04',
    time: '22:41',
    commit: 'e581efa',
    highlights: {
      en: [
        "The public site now has its own address in each language — for example /tr for Turkish and /de for German. A link you share opens in the language you sent it in, and switching language keeps you on the same page.",
      ],
      tr: [
        "Herkese açık sitenin artık her dil için kendi adresi var — örneğin Türkçe için /tr, Almanca için /de. Paylaştığınız bir bağlantı, gönderdiğiniz dilde açılır; dil değiştirmek sizi aynı sayfada tutar.",
      ],
      de: [
        "Die öffentliche Website hat jetzt für jede Sprache eine eigene Adresse — zum Beispiel /de für Deutsch und /tr für Türkisch. Ein geteilter Link öffnet sich in der Sprache, in der Sie ihn geschickt haben, und ein Sprachwechsel bleibt auf derselben Seite.",
      ],
    },
  },
  {
    version: '0.246.0-beta',
    date: '2026-10-04',
    time: '22:22',
    commit: '9b3b00e',
    highlights: {
      en: [
        "The \"What's new\" page now opens much faster: it shows the latest 20 releases and loads older ones when you tap \"Load more\".",
      ],
      tr: [
        "\"Yenilikler\" sayfası artık çok daha hızlı açılıyor: son 20 sürümü gösteriyor, eskileri \"Daha fazla yükle\"ye dokundukça yükleniyor.",
      ],
      de: [
        "Die Seite „Neuigkeiten“ öffnet jetzt deutlich schneller: Sie zeigt die neuesten 20 Versionen, ältere werden mit „Mehr laden“ nachgeladen.",
      ],
    },
  },
  {
    version: '0.245.0-beta',
    date: '2026-10-02',
    time: '19:37',
    commit: '22f7cda',
    highlights: {
      en: [
        "The Marketing CRM home page now answers the most common questions in an FAQ, and every public page tells search engines and AI assistants its one true address.",
      ],
      tr: [
        "Marketing CRM ana sayfası artık en sık sorulan soruları bir SSS bölümünde yanıtlıyor; her herkese açık sayfa da arama motorlarına ve yapay zekâ asistanlarına tek ve doğru adresini bildiriyor.",
      ],
      de: [
        "Die Startseite des Marketing-CRM beantwortet die häufigsten Fragen jetzt in einem FAQ, und jede öffentliche Seite nennt Suchmaschinen und KI-Assistenten ihre eine richtige Adresse.",
      ],
    },
  },
  {
    version: '0.244.8-beta',
    date: '2026-10-01',
    time: '13:23',
    commit: '9a2db9c',
    highlights: {
      en: [
        "Each organization's monthly AI allowance now counts only its own AI calls. Another organization's usage no longer uses up yours.",
      ],
      tr: [
        "Her kuruluşun aylık yapay zekâ kotası artık yalnızca kendi çağrılarını sayıyor; başka bir kuruluşun kullanımı sizin kotanızdan düşmüyor.",
      ],
      de: [
        "Das monatliche KI-Kontingent jeder Organisation zählt jetzt nur noch ihre eigenen KI-Aufrufe. Die Nutzung anderer Organisationen verbraucht Ihr Kontingent nicht mehr.",
      ],
    },
  },
  {
    version: '0.244.7-beta',
    date: '2026-10-01',
    time: '08:24',
    commit: '16cc084',
    highlights: {
      en: [
        "The data-retention page now shows only your own organization's candidates and applicants.",
      ],
      tr: [
        "Veri saklama sayfası artık yalnızca kendi kuruluşunuzun adaylarını ve başvuranlarını gösteriyor.",
      ],
      de: [
        "Die Seite zur Datenaufbewahrung zeigt jetzt nur noch Kandidaten und Bewerber Ihrer eigenen Organisation.",
      ],
    },
  },
  {
    version: '0.244.6-beta',
    date: '2026-10-01',
    time: '06:30',
    commit: '1ae5157',
    highlights: {
      en: [
        "Settings saved by an administrator now apply only to their own organisation.",
      ],
      tr: [
        "Bir yöneticinin kaydettiği ayarlar artık yalnızca kendi kuruluşunda geçerli.",
      ],
      de: [
        "Von einer Administratorin oder einem Administrator gespeicherte Einstellungen gelten jetzt nur noch für die eigene Organisation.",
      ],
    },
  },
  {
    version: '0.244.5-beta',
    date: '2026-10-01',
    time: '06:07',
    highlights: {
      en: [
        "Everything you do in the Marketing CRM now stays in the Marketing CRM (and the same for Internship CRM): password-reset and verification e-mails, notifications, reminders, calendar entries and links always come from the product you are using.",
      ],
      tr: [
        "Marketing CRM'de yaptığın her şey artık Marketing CRM'de kalıyor (Internship CRM için de aynısı): şifre sıfırlama ve doğrulama e-postaları, bildirimler, hatırlatmalar, takvim kayıtları ve bağlantılar her zaman kullandığın üründen geliyor.",
      ],
      de: [
        "Alles, was du im Marketing-CRM tust, bleibt jetzt im Marketing-CRM (und genauso bei Internship CRM): Passwort-Reset- und Bestätigungsmails, Benachrichtigungen, Erinnerungen, Kalendereinträge und Links kommen immer aus dem Produkt, das du gerade nutzt.",
      ],
    },
  },
  {
    version: '0.244.3-beta',
    date: '2026-09-30',
    time: '22:33',
    commit: '8a31aeb',
    highlights: {
      en: [
        "The weekly analytics email now follows your own organization's premium analytics setting.",
      ],
      tr: [
        "Haftalık analiz e-postası artık kendi kuruluşunuzun premium analiz ayarına göre gönderiliyor.",
      ],
      de: [
        "Die wöchentliche Analyse-E-Mail richtet sich jetzt nach der Premium-Analyse-Einstellung Ihrer eigenen Organisation.",
      ],
    },
  },
  {
    version: '0.244.2-beta',
    date: '2026-09-30',
    time: '22:27',
    commit: '62753e7',
    highlights: {
      en: [
        "In the marketing product, admins switch between the admin view and their own sales view; the mentor view and the project field on invites are gone there.",
      ],
      tr: [
        "Pazarlama ürününde yöneticiler yönetici görünümü ile kendi satış görünümü arasında geçiş yapar; mentor görünümü ve davetteki proje alanı orada artık yok.",
      ],
      de: [
        "Im Marketing-Produkt wechseln Admins zwischen Admin-Ansicht und ihrer eigenen Vertriebsansicht; die Mentor-Ansicht und das Projektfeld in Einladungen entfallen dort.",
      ],
    },
  },
  {
    version: '0.244.0-beta',
    date: '2026-09-30',
    time: '21:30',
    commit: 'cc63dfb',
    highlights: {
      en: [
        "Sharing a page on LinkedIn, WhatsApp, Slack or X now shows a proper preview card with the page's title and a short description, instead of a bare link.",
      ],
      tr: [
        "Bir sayfayı LinkedIn, WhatsApp, Slack ya da X'te paylaştığınızda artık çıplak bir link yerine sayfanın başlığını ve kısa açıklamasını gösteren bir önizleme kartı çıkıyor.",
      ],
      de: [
        "Wer eine Seite auf LinkedIn, WhatsApp, Slack oder X teilt, sieht jetzt statt eines nackten Links eine Vorschaukarte mit dem Titel der Seite und einer kurzen Beschreibung.",
      ],
    },
    media: {
      poster: "release-media/og-share-cards.png",
      alt: {
        en: "The share card for the features page: the product name at the top, the page title and a one-line description",
        tr: "Özellikler sayfasının paylaşım kartı: üstte ürün adı, altında sayfa başlığı ve tek satırlık açıklama",
        de: "Die Vorschaukarte der Funktionsseite: oben der Produktname, darunter der Seitentitel und eine einzeilige Beschreibung",
      },
      width: 1200,
      height: 630,
    },
  },
  {
    version: '0.243.3-beta',
    date: '2026-09-30',
    time: '20:48',
    commit: '5dfde9d',
    highlights: {
      en: [
        "Every public page now has its own title in your browser tab and in search results — in English, Turkish or German, matching the language you read it in.",
      ],
      tr: [
        "Her genel sayfanın artık tarayıcı sekmesinde ve arama sonuçlarında kendi başlığı var — okuduğunuz dile göre Türkçe, Almanca ya da İngilizce.",
      ],
      de: [
        "Jede öffentliche Seite hat jetzt ihren eigenen Titel im Browser-Tab und in Suchergebnissen – auf Deutsch, Türkisch oder Englisch, passend zur gewählten Sprache.",
      ],
    },
  },
  {
    version: '0.243.2-beta',
    date: '2026-09-30',
    time: '20:12',
    commit: '6d05bff',
    highlights: {
      en: [
        "Better contrast in the mentee portal: the mentor and company labels, the RSVP buttons in dark mode and the filter pills on your notes are now easier to read.",
      ],
      tr: [
        "Mentee portalında daha iyi kontrast: mentor ve şirket etiketleri, koyu temadaki katılım (RSVP) butonları ve notlardaki filtre düğmeleri artık daha kolay okunuyor.",
      ],
      de: [
        "Besserer Kontrast im Mentee-Portal: Die Beschriftungen für Mentor und Unternehmen, die Zu-/Absage-Buttons im Dunkelmodus und die Filter bei Ihren Notizen sind jetzt besser lesbar.",
      ],
    },
  },
  {
    version: '0.243.1-beta',
    date: '2026-09-30',
    time: '19:39',
    commit: '397ba8f',
    highlights: {
      en: [
        "Creating or editing a project in the portal now keeps the form open until the updated list is shown, instead of briefly showing the old list.",
      ],
      tr: [
        "Portalda proje oluştururken veya düzenlerken form artık güncellenmiş liste görünene kadar açık kalıyor; kısa süreliğine eski listenin görünmesi sona erdi.",
      ],
      de: [
        "Beim Anlegen oder Bearbeiten eines Projekts im Portal bleibt das Formular jetzt offen, bis die aktualisierte Liste angezeigt wird – statt kurz die alte Liste zu zeigen.",
      ],
    },
  },
  {
    version: '0.243.0-beta',
    date: '2026-09-30',
    time: '19:03',
    commit: 'e655f9a',
    highlights: {
      en: [
        "You can now turn a 1:1 into a recurring meeting — every week or every few weeks, open-ended, until a date or for a set number of meetings. Both of you get it on your calendar, with reminders the day before and an hour before.",
      ],
      tr: [
        "Artık birebir görüşmeyi tekrarlayan bir toplantıya dönüştürebilirsiniz: her hafta ya da birkaç haftada bir, süresiz, belirli bir tarihe kadar veya belirli sayıda görüşme için. Toplantı ikinizin de takvimine düşer ve bir gün ile bir saat önce hatırlatma gelir.",
      ],
      de: [
        "Ein Einzelgespräch lässt sich jetzt als wiederkehrender Termin anlegen: jede Woche oder alle paar Wochen, unbefristet, bis zu einem Datum oder für eine feste Anzahl Termine. Der Termin steht in beiden Kalendern, mit Erinnerungen am Vortag und eine Stunde vorher.",
      ],
    },
  },
  {
    version: '0.241.1-beta',
    date: '2026-09-30',
    time: '15:51',
    commit: '968bf90',
    highlights: {
      en: [
        "Calendar: screen readers now announce each day's full date and its events, and the view buttons say which one is active.",
      ],
      tr: [
        "Takvim: ekran okuyucular artık her günün tam tarihini ve etkinliklerini okuyor; görünüm düğmeleri de hangisinin seçili olduğunu söylüyor.",
      ],
      de: [
        "Kalender: Screenreader lesen jetzt das vollständige Datum jedes Tages samt Terminen vor, und die Ansichtsschalter sagen, welcher aktiv ist.",
      ],
    },
  },
  {
    version: '0.241.0-beta',
    date: '2026-09-30',
    time: '15:14',
    commit: 'e0e2fb5',
    highlights: {
      en: [
        "A project's weekly meeting now appears in each member's connected Google Calendar as one recurring event — and moves or disappears with it.",
      ],
      tr: [
        "Projenin haftalık toplantısı artık Google Takvimi bağlı her üyenin takviminde tek bir tekrarlayan etkinlik olarak görünüyor — ve toplantıyla birlikte taşınıyor ya da kalkıyor.",
      ],
      de: [
        "Das wöchentliche Projekttreffen erscheint jetzt im verbundenen Google Kalender jedes Mitglieds als ein einziger Serientermin — und wird mit ihm verschoben oder entfernt.",
      ],
    },
  },
  {
    version: '0.240.0-beta',
    date: '2026-09-30',
    time: '14:47',
    commit: '506f1d6',
    highlights: {
      en: [
        "New setting: when an offer is accepted, the record can move to the hired stage by itself — with the usual stage history and notifications. Off by default.",
      ],
      tr: [
        "Yeni ayar: bir teklif kabul edildiğinde kayıt kendiliğinden işe alındı aşamasına geçebilir — olağan aşama geçmişi ve bildirimleriyle. Varsayılan kapalı.",
      ],
      de: [
        "Neue Einstellung: Wird ein Angebot angenommen, kann der Datensatz von selbst in die Phase „Eingestellt“ wechseln — mit dem üblichen Phasenverlauf und den Benachrichtigungen. Standardmäßig aus.",
      ],
    },
  },
  {
    version: '0.239.0-beta',
    date: '2026-09-30',
    time: '14:28',
    commit: '6170e36',
    highlights: {
      en: [
        "Enterprise SSO: map a group from your identity provider to a role, so mentors and company contacts land in the right place on their first sign-in.",
      ],
      tr: [
        "Kurumsal SSO: kimlik sağlayıcınızdaki bir grubu bir role eşleyin — mentorlar ve şirket temsilcileri ilk girişte doğru yere düşsün.",
      ],
      de: [
        "Enterprise-SSO: Ordnen Sie eine Gruppe Ihres Identitätsanbieters einer Rolle zu, damit Mentoren und Firmenkontakte schon bei der ersten Anmeldung am richtigen Ort landen.",
      ],
    },
  },
  {
    version: '0.238.0-beta',
    date: '2026-09-30',
    time: '14:16',
    commit: '7d3e89e',
    highlights: {
      en: [
        "The board now opens on your own people: empty stages fold into a slim strip (you can still drop cards onto them), so everyone in three different stages is visible at once. \"Show empty stages\" brings the full width back.",
      ],
      tr: [
        "Pano artık doğrudan kendi kişilerinle açılıyor: boş aşamalar ince bir şeride katlanıyor (kartları yine üzerlerine bırakabilirsin), böylece üç farklı aşamadaki herkes aynı anda görünüyor. \"Boş aşamaları göster\" tam genişliği geri getirir.",
      ],
      de: [
        "Das Board öffnet jetzt direkt bei deinen Leuten: Leere Phasen klappen zu einem schmalen Streifen zusammen (Karten lassen sich weiterhin darauf ablegen), sodass alle in drei verschiedenen Phasen gleichzeitig sichtbar sind. \"Leere Phasen anzeigen\" stellt die volle Breite wieder her.",
      ],
    },
    media: {
      poster: "release-media/board-empty-stages-collapsed.png",
      alt: {
        en: "The mentor board with three occupied stage columns side by side and the empty stages folded into slim strips between them",
        tr: "Yan yana üç dolu aşama sütunu ve aralarında ince şeritlere katlanmış boş aşamalarla mentor panosu",
        de: "Das Mentor-Board mit drei belegten Phasenspalten nebeneinander und den leeren Phasen als schmale Streifen dazwischen",
      },
      width: 960,
      height: 476,
    },
  },
  {
    version: '0.237.2-beta',
    date: '2026-09-30',
    time: '13:43',
    commit: '741ef1c',
    highlights: {
      en: [
        "The site now opens in your browser's language (English, Turkish or German) on your first visit — no need to find the language switch first.",
      ],
      tr: [
        "Site artık ilk ziyaretinizde tarayıcınızın dilinde açılıyor (Türkçe, Almanca ya da İngilizce) — önce dil düğmesini bulmanız gerekmiyor.",
      ],
      de: [
        "Die Seite öffnet sich beim ersten Besuch jetzt in der Sprache Ihres Browsers (Deutsch, Türkisch oder Englisch) — ohne vorher den Sprachschalter suchen zu müssen.",
      ],
    },
  },
  {
    version: '0.237.1-beta',
    date: '2026-09-30',
    time: '13:15',
    commit: 'a2280ab',
    highlights: {
      en: [
        "If a mentor page cannot load its data, it now says so and offers a retry, instead of showing \"Loading…\" forever.",
      ],
      tr: [
        "Bir mentor sayfası verisini yükleyemezse artık bunu söylüyor ve tekrar deneme sunuyor; sonsuza kadar \"Yükleniyor…\" göstermiyor.",
      ],
      de: [
        "Kann eine Mentor-Seite ihre Daten nicht laden, sagt sie das jetzt und bietet einen neuen Versuch an, statt endlos \"Wird geladen…\" anzuzeigen.",
      ],
    },
  },
  {
    version: '0.237.0-beta',
    date: '2026-09-30',
    time: '12:53',
    commit: 'b7d2020',
    highlights: {
      en: [
        "Meetings now have a length you choose (15–90 minutes) — and it is the same everywhere: in the app, in the calendar file you download or subscribe to, and in your Google Calendar. Downloaded meetings no longer end half an hour early.",
      ],
      tr: [
        "Toplantıların artık seçtiğiniz bir süresi var (15–90 dakika) ve bu süre her yerde aynı: uygulamada, indirdiğiniz ya da abone olduğunuz takvim dosyasında ve Google Takvim'inizde. İndirilen toplantılar artık yarım saat erken bitmiyor.",
      ],
      de: [
        "Besprechungen haben jetzt eine wählbare Dauer (15–90 Minuten) — und zwar überall dieselbe: in der App, in der heruntergeladenen oder abonnierten Kalenderdatei und in Ihrem Google Kalender. Heruntergeladene Termine enden nicht mehr eine halbe Stunde zu früh.",
      ],
    },
  },
  {
    version: '0.236.0-beta',
    date: '2026-09-30',
    time: '11:17',
    commit: '88ddfb2',
    highlights: {
      en: [
        "When a candidate accepts an offer, its requisition's filled count goes up by itself — and the requisition closes as filled when the last seat is taken.",
      ],
      tr: [
        "Aday bir teklifi kabul ettiğinde iş talebinin dolu kontenjanı kendiliğinden artıyor; son yer dolduğunda talep \"dolu\" olarak kapanıyor.",
      ],
      de: [
        "Nimmt eine Kandidatin oder ein Kandidat ein Angebot an, zählt die Stellenanforderung die besetzte Stelle automatisch mit — und schließt sich als besetzt, sobald die letzte Stelle vergeben ist.",
      ],
    },
  },
  {
    version: '0.235.0-beta',
    date: '2026-09-30',
    time: '11:16',
    commit: 'c4e6136',
    highlights: {
      en: [
        "Each product now has its own super admin: the internship and the marketing operator see and manage only their own product's organizations, and a new organization is always created with its product chosen explicitly. Internship-only screens — the newsletter, e-mail to mentees, re-engagement, testimonials — no longer open for a marketing organization, not even by typing their address.",
      ],
      tr: [
        "Her ürünün artık kendi süper yöneticisi var: internship ve marketing operatörü yalnızca kendi ürünlerinin organizasyonlarını görür ve yönetir; yeni bir organizasyon her zaman ürünü açıkça seçilerek oluşturulur. Yalnızca internship'e ait ekranlar — bülten, mentilere e-posta, yeniden kazanım, başarı hikâyeleri — bir marketing organizasyonunda artık açılmıyor, adresi doğrudan yazıldığında bile.",
      ],
      de: [
        "Jedes Produkt hat jetzt einen eigenen Super-Admin: Die Betreiber von Internship und Marketing sehen und verwalten nur die Organisationen ihres eigenen Produkts, und eine neue Organisation wird immer mit ausdrücklich gewähltem Produkt angelegt. Reine Internship-Seiten — Newsletter, E-Mail an Mentees, Reaktivierung, Erfolgsgeschichten — öffnen sich für eine Marketing-Organisation nicht mehr, auch nicht über die direkte Adresse.",
      ],
    },
  },
  {
    version: '0.234.12-beta',
    date: '2026-09-30',
    time: '11:16',
    commit: 'c4e6136',
    highlights: {
      en: [
        "Each organization now sees only its own mentorships, meetings and calendar entries.",
      ],
      tr: [
        "Her kurum artık yalnızca kendi mentorluklarını, toplantılarını ve takvim kayıtlarını görüyor.",
      ],
      de: [
        "Jede Organisation sieht jetzt nur noch ihre eigenen Mentorings, Termine und Kalendereinträge.",
      ],
    },
  },
  {
    version: '0.234.11-beta',
    date: '2026-09-30',
    time: '11:16',
    commit: 'c4e6136',
    highlights: {
      en: [
        "Admin notifications and summary e-mails now only ever cover your own organization.",
      ],
      tr: [
        "Yönetici bildirimleri ve özet e-postaları artık yalnızca kendi kuruluşunuzu kapsıyor.",
      ],
      de: [
        "Admin-Benachrichtigungen und Zusammenfassungs-E-Mails betreffen jetzt ausschließlich Ihre eigene Organisation.",
      ],
    },
  },
  {
    version: '0.234.10-beta',
    date: '2026-09-30',
    time: '11:16',
    commit: 'c4e6136',
    highlights: {
      en: [
        "Each organization now sees only its own activity log, support tickets and templates.",
      ],
      tr: [
        "Her kurum artık yalnızca kendi etkinlik günlüğünü, destek taleplerini ve şablonlarını görüyor.",
      ],
      de: [
        "Jede Organisation sieht jetzt nur noch ihr eigenes Aktivitätsprotokoll, ihre Support-Tickets und Vorlagen.",
      ],
    },
  },
  {
    version: '0.234.7-beta',
    date: '2026-09-30',
    time: '10:33',
    commit: '93b8d35',
    highlights: {
      en: [
        "If you connected Google Calendar, meetings accepted from a request now appear there too, and meetings that are removed disappear from it.",
      ],
      tr: [
        "Google Takvim'i bağladıysanız, bir talepten kabul edilen toplantılar artık orada da görünüyor; kaldırılan toplantılar takvimden siliniyor.",
      ],
      de: [
        "Wenn Sie Google Kalender verbunden haben, erscheinen aus einer Anfrage angenommene Termine jetzt auch dort, und entfernte Termine verschwinden daraus.",
      ],
    },
  },
  {
    version: '0.234.6-beta',
    date: '2026-09-30',
    time: '10:20',
    commit: '1be0906',
    highlights: {
      en: [
        "On a customised pipeline, the cohorts page now counts hires correctly, and a placed candidate is no longer shown as past their stage deadline.",
      ],
      tr: [
        "Özelleştirilmiş aşamalarda kohort sayfası işe yerleşenleri artık doğru sayıyor; yerleşmiş bir aday aşama süresi geçmiş olarak gösterilmiyor.",
      ],
      de: [
        "Bei einer angepassten Pipeline zählt die Kohortenseite Einstellungen jetzt korrekt, und eine vermittelte Person wird nicht mehr als über der Phasenfrist angezeigt.",
      ],
    },
  },
  {
    version: '0.234.5-beta',
    date: '2026-09-30',
    time: '10:00',
    commit: '0b236a6',
    highlights: {
      en: [
        "On a customised pipeline, mentors no longer get deadline reminders for candidates on a final stage, and the weekly analytics mail shows your own organisation's figures and stage names.",
      ],
      tr: [
        "Özelleştirilmiş aşamalarda mentörlere son aşamadaki adaylar için artık süre hatırlatması gitmiyor; haftalık analiz maili yalnızca kendi kurumunuzun rakamlarını ve aşama adlarını gösteriyor.",
      ],
      de: [
        "Bei einer angepassten Pipeline erhalten Mentoren für Kandidaten in einer Endphase keine Fristerinnerungen mehr, und die wöchentliche Analyse-Mail zeigt die Zahlen und Phasennamen Ihrer eigenen Organisation.",
      ],
    },
  },
  {
    version: '0.234.4-beta',
    date: '2026-09-30',
    time: '08:58',
    commit: 'f4bbddb',
    highlights: {
      en: [
        "The duplicate-candidates page opens much faster on large candidate lists and shows 25 pairs at a time.",
      ],
      tr: [
        "Yinelenen adaylar sayfası büyük aday listelerinde çok daha hızlı açılıyor ve çiftleri 25'er 25'er gösteriyor.",
      ],
      de: [
        "Die Seite „Doppelte Kandidaten“ öffnet sich bei großen Kandidatenlisten deutlich schneller und zeigt 25 Paare auf einmal.",
      ],
    },
  },
  {
    version: '0.234.1-beta',
    date: '2026-09-30',
    time: '08:32',
    commit: 'cf3ffe9',
    highlights: {
      en: [
        "Deleting or anonymising an account now also removes the person's evaluations, weekly reports, questions, goals, offer and interview notes, and their notifications.",
      ],
      tr: [
        "Bir hesabı silmek ya da anonimleştirmek artık kişinin değerlendirmelerini, haftalık raporlarını, sorularını, hedeflerini, teklif ve görüşme notlarını ve bildirimlerini de temizliyor.",
      ],
      de: [
        "Beim Löschen oder Anonymisieren eines Kontos werden jetzt auch Bewertungen, Wochenberichte, Fragen, Ziele, Angebots- und Interviewnotizen sowie die Benachrichtigungen der Person entfernt.",
      ],
    },
  },
  {
    version: '0.234.0-beta',
    date: '2026-09-30',
    time: '08:25',
    highlights: {
      en: [
        "The analytics page has a new Trial → paid card for sales pipelines with a trial stage: of the trials that started in a month, how many became paying customers — and, on the premium tier, the same rate by lead source.",
        "A month shows a dash until every trial started in it has ended, because a trial that is still running has not had its chance to convert yet. Handing an account over to a new owner now counts as one customer, not two, in the funnel conversion, cohort, retention and trial reports.",
      ],
      tr: [
        "Analitik sayfasına deneme aşaması olan satış pipeline'ları için yeni bir Deneme → ücretli kartı eklendi: bir ayda başlayan denemelerin kaçı ücretli müşteriye döndü — premium pakette aynı oran müşteri adayı kaynağına göre de.",
        "Bir ayda başlayan denemelerin hepsi bitene kadar o ay tire gösterir, çünkü süren bir deneme henüz dönüşme fırsatı bulmadı. Bir hesabın yeni bir sorumluya devri artık funnel dönüşümü, kohort, elde tutma ve deneme raporlarında iki değil tek müşteri sayılıyor.",
      ],
      de: [
        "Die Analyse-Seite hat eine neue Karte Testphase → zahlend für Vertriebspipelines mit einer Testphase: Wie viele der in einem Monat begonnenen Testphasen wurden zu zahlenden Kunden — und im Premium-Paket dieselbe Quote nach Lead-Quelle.",
        "Ein Monat zeigt einen Strich, bis jede darin begonnene Testphase geendet hat, denn eine laufende Testphase hatte noch keine Gelegenheit zu konvertieren. Die Übergabe eines Accounts an einen neuen Verantwortlichen zählt in den Berichten zu Funnel-Konversion, Kohorten, Bindung und Testphasen jetzt als ein Kunde, nicht als zwei.",
      ],
    },
  },
  {
    version: '0.233.0-beta',
    date: '2026-09-30',
    time: '08:25',
    highlights: {
      en: [
        "Super admins can now invite the first administrator of any organization straight from the Organizations screen — including from a phone: the registration link appears with Copy and Share buttons, and the invitation is emailed too.",
      ],
      tr: [
        "Süper adminler artık herhangi bir organizasyonun ilk yöneticisini doğrudan Organizasyonlar ekranından davet edebiliyor — telefondan da: kayıt bağlantısı Kopyala ve Paylaş düğmeleriyle görünür, davet ayrıca e-postayla gönderilir.",
      ],
      de: [
        "Super-Admins können den ersten Administrator jeder Organisation jetzt direkt in der Organisationsübersicht einladen — auch vom Handy: Der Registrierungslink erscheint mit Kopieren- und Teilen-Schaltfläche, und die Einladung wird zusätzlich per E-Mail verschickt.",
      ],
    },
  },
  {
    version: '0.232.1-beta',
    date: '2026-09-30',
    time: '08:25',
    highlights: {
      en: [
        "For a marketing organisation, the invite, users, analytics, settings and account screens — and the invitation, assignment and reminder e-mails — now talk about leads and sales reps instead of mentees and mentors.",
      ],
      tr: [
        "Pazarlama organizasyonlarında davet, kullanıcılar, analiz, ayarlar ve hesap ekranları — davet, atama ve hatırlatma e-postaları da — artık mentee ve mentor yerine müşteri adayı ve satış temsilcisinden söz ediyor.",
      ],
      de: [
        "In einer Marketing-Organisation sprechen die Einladungs-, Benutzer-, Analyse-, Einstellungs- und Kontoseiten — und die Einladungs-, Zuweisungs- und Erinnerungs-E-Mails — jetzt von Leads und Vertriebsmitarbeitern statt von Mentees und Mentoren.",
      ],
    },
  },
  {
    version: '0.231.0-beta',
    date: '2026-09-30',
    time: '08:25',
    highlights: {
      en: [
        "Marketing organisations can import their customer table themselves: Settings → import → \"Marketing accounts\". Preview the file first — nothing is written — then apply it; running the same file again changes nothing.",
        "Imported accounts can carry their product id and their trial and customer-since dates, so imported trials get their reminders like any other.",
      ],
      tr: [
        "Pazarlama organizasyonları müşteri tablolarını artık kendileri içe aktarabiliyor: Ayarlar → içe aktarma → \"Pazarlama hesapları\". Önce dosyayı önizleyin — hiçbir şey yazılmaz — sonra uygulayın; aynı dosyayı yeniden çalıştırmak hiçbir şeyi değiştirmez.",
        "İçe aktarılan hesaplar ürün kimliklerini, deneme ve müşteri olma tarihlerini taşıyabiliyor; böylece içe aktarılan denemeler de hatırlatmalarını alıyor.",
      ],
      de: [
        "Marketing-Organisationen können ihre Kundentabelle jetzt selbst importieren: Einstellungen → Import → „Marketing-Konten“. Zuerst die Vorschau prüfen — dabei wird nichts geschrieben —, dann übernehmen; derselbe Lauf ein zweites Mal ändert nichts.",
        "Importierte Konten können ihre Produkt-ID sowie Test- und Kunde-seit-Daten mitbringen, sodass importierte Testphasen ihre Erinnerungen wie alle anderen erhalten.",
      ],
    },
  },
  {
    version: '0.230.0-beta',
    date: '2026-09-30',
    time: '08:25',
    highlights: {
      en: [
        "Leads from the website demo form, the account import and the manual lead form are now attributed to a source automatically — the campaign they came from, or the source you typed — so the source report on the analytics page counts them. Leads with no known source are listed separately.",
        "Two organisations can now each have a source with the same name, such as \"Google Ads\".",
      ],
      tr: [
        "Web sitesindeki demo formundan, hesap içe aktarımından ve elle girilen lead formundan gelen lead'ler artık otomatik olarak bir kaynağa bağlanıyor — geldikleri kampanyaya ya da yazdığınız kaynağa — ve analitik sayfasındaki kaynak raporu onları sayıyor. Kaynağı bilinmeyen lead'ler ayrıca gösteriliyor.",
        "İki organizasyon artık aynı adlı bir kaynağa, örneğin \"Google Ads\"e, ayrı ayrı sahip olabiliyor.",
      ],
      de: [
        "Leads aus dem Demo-Formular der Website, dem Konto-Import und dem manuellen Lead-Formular werden jetzt automatisch einer Quelle zugeordnet — der Kampagne, über die sie kamen, oder der Quelle, die Sie eingetragen haben — und der Quellenbericht auf der Analyseseite zählt sie. Leads ohne bekannte Quelle werden gesondert ausgewiesen.",
        "Zwei Organisationen können jetzt jeweils eine Quelle mit demselben Namen haben, etwa „Google Ads“.",
      ],
    },
  },
  {
    version: '0.229.1-beta',
    date: '2026-09-30',
    time: '08:25',
    highlights: {
      en: [
        "Signing in with your company's SSO, or connecting Google Calendar, from the Marketing CRM now brings you back to it — and the unsubscribe and preference links in its e-mails open it too.",
      ],
      tr: [
        "Marketing CRM'den şirketinin SSO'suyla giriş yapmak ya da Google Takvim'i bağlamak artık seni yine Marketing CRM'e döndürüyor; onun e-postalarındaki abonelikten çıkma ve tercih bağlantıları da Marketing CRM'i açıyor.",
      ],
      de: [
        "Die Anmeldung per Firmen-SSO und das Verbinden von Google Kalender aus dem Marketing-CRM führen jetzt dorthin zurück – und die Abmelde- und Einstellungslinks in seinen E-Mails öffnen ebenfalls das Marketing-CRM.",
      ],
    },
  },
  {
    version: '0.229.0-beta',
    date: '2026-09-30',
    time: '08:25',
    highlights: {
      en: [
        "Sales records can now carry an estimated monthly value, and the analytics page shows month by month what was won, what was lost and the estimated monthly value of the accounts you hold.",
      ],
      tr: [
        "Satış kayıtlarına artık tahmini bir aylık değer girilebiliyor; analiz sayfası ay ay neyin kazanıldığını, neyin kaybedildiğini ve elde tutulan hesapların tahmini aylık değerini gösteriyor.",
      ],
      de: [
        "Vertriebsdatensätze können jetzt einen geschätzten Monatswert tragen, und die Analyseseite zeigt Monat für Monat, was gewonnen und was verloren wurde und wie viel die gehaltenen Accounts geschätzt pro Monat wert sind.",
      ],
    },
  },
  {
    version: '0.228.0-beta',
    date: '2026-09-30',
    time: '08:25',
    highlights: {
      en: [
        "Every account now shows on what basis you may contact it — a confirmed double opt-in, a §7(3) existing-customer record with its reason, or only a reply to their own request — with the proof, and a warning when there is no provable e-mail permission. The product-news box on the demo form sends one confirmation e-mail and only counts once the person clicks it; imports never create a permission. The company list can be filtered to the accounts you may actually e-mail.",
      ],
      tr: [
        "Her hesap artık onunla hangi dayanakla iletişim kurabileceğinizi gösteriyor — onaylanmış çift onay (DOI), gerekçesiyle §7(3) mevcut müşteri kaydı ya da yalnızca kendi talebine yanıt — kanıtıyla birlikte; kanıtlanabilir e-posta izni yoksa uyarı çıkar. Demo formundaki ürün haberleri kutusu tek bir onay e-postası gönderir ve ancak kişi tıkladığında geçerli olur; içe aktarmalar asla izin üretmez. Şirket listesi, gerçekten e-posta gönderebileceğiniz hesaplara göre süzülebilir.",
      ],
      de: [
        "Jeder Account zeigt jetzt, auf welcher Grundlage Sie ihn kontaktieren dürfen — ein bestätigtes Double-Opt-in, ein Bestandskunden-Eintrag nach §7 Abs. 3 UWG mit Begründung oder nur die Antwort auf die eigene Anfrage — samt Nachweis, und warnt, wenn keine nachweisbare E-Mail-Erlaubnis besteht. Das Kästchen für Produktneuigkeiten im Demo-Formular versendet eine Bestätigungs-E-Mail und zählt erst mit dem Klick der Person; Importe erzeugen nie eine Erlaubnis. Die Firmenliste lässt sich auf die Accounts filtern, die Sie wirklich anschreiben dürfen.",
      ],
    },
  },
  {
    version: '0.227.4-beta',
    date: '2026-09-30',
    time: '08:03',
    commit: 'ef6e884',
    highlights: {
      en: [
        "Message notification e-mails no longer invite you to reply by e-mail when replies can't be received; they point you to the app instead.",
      ],
      tr: [
        "Mesaj bildirimi e-postaları, yanıtlar alınamadığında artık \"bu e-postayı yanıtla\" demiyor; bunun yerine uygulamaya yönlendiriyor.",
      ],
      de: [
        "Benachrichtigungs-Mails zu Nachrichten fordern nicht mehr zum Antworten per E-Mail auf, wenn Antworten nicht ankommen können, sondern verweisen auf die App.",
      ],
    },
  },
  {
    version: '0.227.3-beta',
    date: '2026-09-30',
    time: '07:51',
    commit: '3e1fef4',
    highlights: {
      en: [
        "The e-mail delivery log in the settings is now shown only to the platform operator. Workspace admins no longer see mail sent to other workspaces.",
      ],
      tr: [
        "Ayarlardaki e-posta teslim kaydı artık yalnızca platform yöneticisine gösteriliyor; çalışma alanı yöneticileri başka alanlara giden mailleri görmüyor.",
      ],
      de: [
        "Das E-Mail-Zustellprotokoll in den Einstellungen sieht jetzt nur noch der Plattformbetreiber; Admins eines Arbeitsbereichs sehen keine Mails an andere Arbeitsbereiche mehr.",
      ],
    },
  },
  {
    version: '0.227.2-beta',
    date: '2026-09-30',
    time: '07:44',
    commit: 'd58f31c',
    highlights: {
      en: [
        "On a marketing workspace, the privacy settings on your account page no longer offer consents for mentorship features that workspace doesn't have.",
      ],
      tr: [
        "Pazarlama çalışma alanında hesap sayfasındaki gizlilik ayarları artık o alanda bulunmayan mentorluk özellikleri için onay sormuyor.",
      ],
      de: [
        "In einem Marketing-Arbeitsbereich bieten die Datenschutzeinstellungen auf deiner Kontoseite keine Einwilligungen mehr für Mentoring-Funktionen an, die es dort nicht gibt.",
      ],
    },
  },
  {
    version: '0.227.1-beta',
    date: '2026-09-30',
    time: '06:39',
    commit: '2fcfc60',
    highlights: {
      en: [
        "Company enquiries are now kept for two years: an enquiry that never became an account is then deleted, and an older converted one keeps only the company details.",
      ],
      tr: [
        "Firma talepleri artık iki yıl saklanıyor: hesaba dönüşmeyen talep sonra siliniyor, dönüşmüş eski bir talepte ise yalnızca firma bilgileri kalıyor.",
      ],
      de: [
        "Firmenanfragen werden jetzt zwei Jahre aufbewahrt: Eine Anfrage, aus der nie ein Konto wurde, wird danach gelöscht; bei einer älteren umgewandelten bleiben nur die Firmendaten.",
      ],
    },
  },
  {
    version: '0.227.0-beta',
    date: '2026-09-30',
    time: '06:30',
    commit: '571a0b7',
    highlights: {
      en: [
        "Admins can now erase the personal data of a company contact who never signed up — from the enquiry list, within their own organisation only.",
      ],
      tr: [
        "Yöneticiler artık hiç kayıt olmamış bir firma muhatabının kişisel verisini talepler listesinden, yalnızca kendi kurumları içinde silebiliyor.",
      ],
      de: [
        "Admins können jetzt die personenbezogenen Daten eines Firmenkontakts ohne eigenes Konto löschen — direkt aus der Anfrageliste und nur innerhalb der eigenen Organisation.",
      ],
    },
  },
  {
    version: '0.226.0-beta',
    date: '2026-09-29',
    time: '22:54',
    commit: '950af5c',
    highlights: {
      en: [
        "In the Marketing CRM, a lost deal now records why in sales terms — price, a missing marketplace or feature, a competitor, no response and more — and the analytics break losses down by those reasons.",
      ],
      tr: [
        "Marketing CRM'de kaybedilen bir fırsat artık satış diliyle kaydediliyor — fiyat, eksik pazaryeri ya da özellik, rakip, yanıt yok ve diğerleri — ve analizler kayıpları bu nedenlere göre ayırıyor.",
      ],
      de: [
        "Im Marketing-CRM wird bei einem verlorenen Deal der Grund jetzt in Vertriebsbegriffen erfasst — Preis, fehlender Marktplatz oder fehlende Funktion, Wettbewerber, keine Antwort und mehr —, und die Analyse schlüsselt Verluste danach auf.",
      ],
    },
  },
  {
    version: '0.225.3-beta',
    date: '2026-09-29',
    time: '22:13',
    commit: '2316b30',
    highlights: {
      en: [
        "In the Marketing CRM, the analytics, settings and account pages no longer mention mentors or mentees.",
      ],
      tr: [
        "Marketing CRM'de analiz, ayarlar ve hesap sayfaları artık mentor ya da mentee'den söz etmiyor.",
      ],
      de: [
        "Im Marketing-CRM erwähnen die Analyse-, Einstellungs- und Kontoseiten keine Mentoren oder Mentees mehr.",
      ],
    },
  },
  {
    version: '0.225.1-beta',
    date: '2026-09-29',
    time: '22:00',
    commit: '61fdc24',
    highlights: {
      en: [
        "In the Marketing CRM, inviting your team and the user list now talk about sales reps and leads, and the invitation e-mail invites a sales rep.",
      ],
      tr: [
        "Marketing CRM'de ekip daveti ve kullanıcı listesi artık satış temsilcisi ve müşteri adayından söz ediyor; davet e-postası da satış temsilcisi olarak davet ediyor.",
      ],
      de: [
        "Im Marketing-CRM sprechen die Team-Einladung und die Benutzerliste jetzt von Vertriebsmitarbeitern und Leads, und die Einladungs-E-Mail lädt als Vertriebsmitarbeiter ein.",
      ],
    },
  },
  {
    version: '0.225.0-beta',
    date: '2026-09-29',
    time: '21:35',
    commit: '25301cb',
    highlights: {
      en: [
        "One e-mail address can now have an account in Internship CRM and another in the Marketing CRM at the same time. The site you sign in on decides which one you get: interncrm.com opens Internship CRM, the marketing site opens the Marketing CRM, and your session stays in that product.",
        "Entering the right password on the wrong site no longer says \"invalid email or password\". It tells you which product your account is in and links straight to its sign-in page.",
      ],
      tr: [
        "Aynı e-posta adresiyle artık hem Internship CRM'de hem Marketing CRM'de ayrı birer hesabın olabilir. Hangisine gireceğini oturum açtığın site belirler: interncrm.com Internship CRM'i, marketing sitesi Marketing CRM'i açar ve oturumun o üründe kalır.",
        "Doğru parolayı yanlış sitede girmek artık \"e-posta veya parola hatalı\" demiyor. Hesabının hangi üründe olduğunu söylüyor ve doğrudan o ürünün giriş sayfasına bağlantı veriyor.",
      ],
      de: [
        "Dieselbe E-Mail-Adresse kann jetzt gleichzeitig ein Konto in Internship CRM und ein weiteres im Marketing-CRM haben. Welches Konto geöffnet wird, entscheidet die Seite, auf der die Anmeldung erfolgt: interncrm.com öffnet Internship CRM, die Marketing-Seite öffnet das Marketing-CRM, und die Sitzung bleibt in diesem Produkt.",
        "Wer das richtige Passwort auf der falschen Seite eingibt, sieht nicht mehr „E-Mail oder Passwort ungültig“. Stattdessen steht dort, in welchem Produkt das Konto liegt, mit einem Link direkt zu dessen Anmeldeseite.",
      ],
    },
  },
  {
    version: '0.224.5-beta',
    date: '2026-09-29',
    time: '21:25',
    commit: 'cbf2267',
    highlights: {
      en: [
        "In the Marketing CRM, the lead page and the suggested first messages now talk about reps, demos and trials instead of mentors and internships.",
      ],
      tr: [
        "Marketing CRM'de müşteri adayı sayfası ve önerilen ilk mesajlar artık mentor ve staj yerine temsilci, demo ve denemeden söz ediyor.",
      ],
      de: [
        "Im Marketing-CRM sprechen die Lead-Seite und die vorgeschlagenen ersten Nachrichten jetzt von Vertrieb, Demo und Testphase statt von Mentoring und Praktikum.",
      ],
    },
  },
  {
    version: '0.224.3-beta',
    date: '2026-09-29',
    time: '21:00',
    highlights: {
      en: [
        "Reminder and notification e-mails from a Marketing CRM workspace now open the Marketing CRM.",
      ],
      tr: [
        "Bir Marketing CRM çalışma alanından gelen hatırlatma ve bildirim e-postaları artık Marketing CRM'i açıyor.",
      ],
      de: [
        "Erinnerungs- und Benachrichtigungs-E-Mails aus einem Arbeitsbereich des Marketing-CRM öffnen jetzt das Marketing-CRM.",
      ],
    },
  },
  {
    version: '0.224.2-beta',
    date: '2026-09-29',
    time: '20:55',
    highlights: {
      en: [
        "Invitations and password e-mails from a Marketing CRM workspace now open the Marketing CRM, not the internship app.",
      ],
      tr: [
        "Bir Marketing CRM çalışma alanından gelen davet ve şifre e-postaları artık staj uygulamasını değil Marketing CRM'i açıyor.",
      ],
      de: [
        "Einladungen und Passwort-E-Mails aus einem Arbeitsbereich des Marketing-CRM öffnen jetzt das Marketing-CRM statt der Praktikums-App.",
      ],
    },
  },
  {
    version: '0.224.1-beta',
    date: '2026-09-29',
    time: '20:25',
    commit: 'bebf7fd',
    highlights: {
      en: [
        "Fixed the message composer jumping above the visible screen on mobile Safari when the keyboard opens.",
      ],
      tr: [
        "Mobil Safari'de klavye açıldığında mesaj yazma kutusunun ekranın görünür alanının üstünde kalması sorunu giderildi.",
      ],
      de: [
        "Behoben: Das Nachrichtenfeld sprang auf mobilem Safari beim Öffnen der Tastatur aus dem sichtbaren Bereich.",
      ],
    },
  },
  {
    version: '0.224.0-beta',
    date: '2026-09-29',
    time: '20:23',
    highlights: {
      en: [
        "To-dos can now have a due date. Late ones are marked “Overdue” — in words, not just in red — and a counter shows how many; a to-do due today is not late. Undated to-dos sit at the end of the list.",
        "Mentors and admins can see one list of everything their people are carrying, on the same to-dos page.",
      ],
      tr: [
        "Yapılacaklara artık bitiş tarihi verilebiliyor. Geciken maddeler “Gecikti” yazısıyla — yalnızca renkle değil — işaretleniyor ve kaç tane olduğu sayılıyor; bugün biten bir madde gecikmiş sayılmıyor. Tarihsiz maddeler listenin sonunda duruyor.",
        "Mentorlar ve yöneticiler sorumlu oldukları kişilerin tüm yapacağını aynı sayfada tek listede görebiliyor.",
      ],
      de: [
        "Aufgaben können jetzt ein Fälligkeitsdatum haben. Überfällige werden als „Überfällig“ ausgewiesen — als Text, nicht nur in Rot — und gezählt; heute fällig heißt nicht zu spät. Aufgaben ohne Datum stehen am Ende der Liste.",
        "Mentorinnen, Mentoren und Admins sehen auf derselben Seite eine Liste mit allem, was ihre Leute offen haben.",
      ],
    },
  },
  {
    version: '0.223.3-beta',
    date: '2026-09-29',
    time: '19:51',
    commit: '55cc9d9',
    highlights: {
      en: [
        "When a trial ends on its own, the record's stage history now shows the move, made by \"System\", and its time in the new stage starts from that day.",
      ],
      tr: [
        "Bir deneme süresi kendiliğinden bittiğinde kaydın aşama geçmişi artık bu hareketi \"Sistem\" tarafından yapılmış olarak gösteriyor; yeni aşamadaki süre de o günden başlıyor.",
      ],
      de: [
        "Endet eine Testphase von selbst, zeigt der Phasenverlauf des Datensatzes den Wechsel jetzt mit „System“ als Urheber, und die Zeit in der neuen Phase zählt ab diesem Tag.",
      ],
    },
  },
  {
    version: '0.223.1-beta',
    date: '2026-09-29',
    time: '19:39',
    commit: '3914a75',
    highlights: {
      en: [
        "The system settings form waits until your saved values have loaded before it lets you edit or save, so a quick change is no longer lost and cannot reset other settings to their defaults.",
      ],
      tr: [
        "Sistem ayarları formu, kayıtlı değerler yüklenmeden düzenlemeye ya da kaydetmeye izin vermiyor: hızlı yapılan bir değişiklik artık kaybolmuyor ve diğer ayarları varsayılana döndüremiyor.",
      ],
      de: [
        "Das Formular für die Systemeinstellungen lässt Bearbeiten und Speichern erst zu, wenn Ihre gespeicherten Werte geladen sind. Eine schnelle Änderung geht so nicht mehr verloren und kann andere Einstellungen nicht auf die Standardwerte zurücksetzen.",
      ],
    },
  },
  {
    version: '0.223.0-beta',
    date: '2026-09-29',
    time: '19:23',
    commit: '48f063c',
    highlights: {
      en: [
        "Admins can now download everything stored about one company as a single JSON file, from the new download button on each company card. Each download is recorded in the activity log.",
      ],
      tr: [
        "Yöneticiler artık bir şirkete ait tüm kayıtları, her şirket kartındaki yeni indirme düğmesiyle tek bir JSON dosyası olarak indirebiliyor. Her indirme etkinlik kaydına yazılıyor.",
      ],
      de: [
        "Admins können jetzt alle zu einem Unternehmen gespeicherten Daten als eine einzige JSON-Datei herunterladen – über die neue Download-Schaltfläche auf jeder Unternehmenskarte. Jeder Download wird im Aktivitätsprotokoll erfasst.",
      ],
    },
  },
  {
    version: '0.222.3-beta',
    date: '2026-09-29',
    time: '19:10',
    commit: '4e27e4b',
    highlights: {
      en: [
        "Erasing a person's account now also removes them from the company records they appear on: their name, e-mail address and phone number are cleared from the company enquiry they sent and from the company's contact details. The company itself and its history are kept, and records belonging to other organisations are never changed.",
      ],
      tr: [
        "Bir kişinin hesabını silmek artık onu yer aldığı firma kayıtlarından da çıkarıyor: adı, e-posta adresi ve telefon numarası gönderdiği firma başvurusundan ve firmanın iletişim bilgilerinden temizleniyor. Firmanın kendisi ve geçmişi korunuyor; başka kuruluşlara ait kayıtlar hiçbir zaman değiştirilmiyor.",
      ],
      de: [
        "Wird das Konto einer Person gelöscht, wird sie jetzt auch aus den Unternehmensdatensätzen entfernt, in denen sie vorkommt: Name, E-Mail-Adresse und Telefonnummer werden aus der von ihr gesendeten Unternehmensanfrage und aus den Kontaktdaten des Unternehmens gelöscht. Das Unternehmen selbst und seine Historie bleiben erhalten, und Datensätze anderer Organisationen werden nie verändert.",
      ],
    },
  },
  {
    version: '0.222.1-beta',
    date: '2026-09-29',
    time: '19:09',
    commit: 'a80a8c8',
    highlights: {
      en: [
        "On a phone, a chat fills the screen again: the conversation no longer runs past the bottom edge, and the message box stays in view without scrolling the page.",
      ],
      tr: [
        "Telefonda sohbet yeniden ekranı tam dolduruyor: konuşma artık ekranın altından taşmıyor, mesaj yazma kutusu sayfayı kaydırmadan görünür kalıyor.",
      ],
      de: [
        "Auf dem Smartphone füllt ein Chat wieder genau den Bildschirm: Die Unterhaltung ragt nicht mehr über den unteren Rand hinaus, und das Eingabefeld bleibt ohne Scrollen der Seite sichtbar.",
      ],
    },
  },
  {
    version: '0.222.0-beta',
    date: '2026-09-29',
    time: '17:25',
    commit: '85acf70',
    highlights: {
      en: [
        "Sales reps of a marketing organisation now have their own workspace: sign in and you see your attention list (expired trials, trials without an end date, overdue follow-ups), your leads, your board and your accounts — only your own — and you can log a call or meeting straight from a lead, where your reminders now open it directly. Admin settings, user management, invitations, imports and deletions stay with admins.",
      ],
      tr: [
        "Pazarlama organizasyonlarının satış temsilcileri artık kendi çalışma alanına sahip: giriş yaptığınızda ilgi bekleyen listenizi (süresi dolan denemeler, bitiş tarihi olmayan denemeler, geciken takipler), müşteri adaylarınızı, panonuzu ve hesaplarınızı görürsünüz — yalnızca kendinizinkileri — ve bir görüşmeyi ya da toplantıyı doğrudan müşteri adayının sayfasından kaydedebilirsiniz; hatırlatmalarınız da artık doğrudan o sayfayı açar. Yönetim ayarları, kullanıcı yönetimi, davetler, içe aktarmalar ve silmeler yöneticilerde kalır.",
      ],
      de: [
        "Vertriebsmitarbeiter einer Marketing-Organisation haben jetzt einen eigenen Arbeitsbereich: Nach der Anmeldung sehen Sie Ihre Aufmerksamkeitsliste (abgelaufene Testphasen, Testphasen ohne Enddatum, überfällige Follow-ups), Ihre Leads, Ihr Board und Ihre Accounts — nur Ihre eigenen — und Sie erfassen ein Gespräch oder Meeting direkt am Lead, den Ihre Erinnerungen jetzt auch direkt öffnen. Admin-Einstellungen, Benutzerverwaltung, Einladungen, Importe und Löschungen bleiben bei den Admins.",
      ],
    },
  },
  {
    version: '0.221.0-beta',
    date: '2026-09-29',
    time: '16:29',
    highlights: {
      en: [
        "Every trial now shows when it ends — on the record and on its board card, with the days left. The owner or an admin can extend it right there; an extended trial that had already run out goes back to \"trial running\", and reminders already sent are not sent again. A running trial without an end date is flagged in red so it gets one.",
      ],
      tr: [
        "Her deneme artık ne zaman bittiğini gösteriyor — kayıtta ve pano kartında, kalan gün sayısıyla. Kaydın sahibi ya da bir yönetici bitişi oradan uzatabilir; süresi dolmuş bir deneme uzatılınca yeniden \"deneme sürüyor\" aşamasına döner ve gönderilmiş hatırlatmalar tekrar gönderilmez. Bitiş tarihi olmayan bir deneme kırmızıyla işaretlenir, böylece tarihi girilir.",
      ],
      de: [
        "Jede Testphase zeigt jetzt, wann sie endet — am Datensatz und auf seiner Board-Karte, mit den verbleibenden Tagen. Der Verantwortliche oder ein Admin kann sie direkt dort verlängern; eine bereits abgelaufene Testphase kehrt dabei zu „Testphase läuft“ zurück, und bereits verschickte Erinnerungen gehen nicht noch einmal raus. Eine laufende Testphase ohne Enddatum wird rot markiert, damit sie eines bekommt.",
      ],
    },
  },
  {
    version: '0.220.0-beta',
    date: '2026-09-29',
    time: '16:29',
    highlights: {
      en: [
        "The marketing website now has a demo request form. Each request lands in your own organization with its campaign source and consent record, and goes straight onto the pipeline of the default lead owner you pick in Settings — or waits, marked unowned, under Demo requests until an admin adds it.",
      ],
      tr: [
        "Pazarlama web sitesinde artık bir demo talep formu var. Her talep, geldiği kampanya ve onay kaydıyla birlikte kendi kuruluşunuza düşer; Ayarlar’da seçtiğiniz varsayılan aday sahibinin hattına doğrudan eklenir — ya da bir yönetici ekleyene kadar Demo talepleri’nde sahipsiz olarak bekler.",
      ],
      de: [
        "Die Marketing-Website hat jetzt ein Formular für Demo-Anfragen. Jede Anfrage landet mit Kampagnenquelle und Einwilligungsnachweis in Ihrer eigenen Organisation und geht direkt in die Pipeline der Standard-Zuständigkeit, die Sie in den Einstellungen wählen — oder wartet unter Demo-Anfragen als „ohne Zuständige“, bis ein Admin sie übernimmt.",
      ],
    },
  },
  {
    version: '0.219.0-beta',
    date: '2026-09-29',
    time: '16:29',
    highlights: {
      en: [
        "Every company now has its own page: open it from the company list to see the account, the contact person, every record in the pipeline with its stage, owner, trial and next step, and the latest interactions — and record the id the account has in your own product.",
      ],
      tr: [
        "Her şirketin artık kendi sayfası var: şirket listesinden açın; hesabı, muhatap kişiyi, pipeline’daki her kaydı aşaması, sahibi, denemesi ve sonraki adımıyla, son etkileşimleri görün — ve hesabın kendi ürününüzdeki kimliğini kaydedin.",
      ],
      de: [
        "Jedes Unternehmen hat jetzt eine eigene Seite: Öffnen Sie sie aus der Unternehmensliste und sehen Sie den Account, die Ansprechperson, jeden Datensatz in der Pipeline mit Phase, Verantwortlichem, Testphase und nächstem Schritt sowie die letzten Interaktionen — und hinterlegen Sie die ID, die der Account in Ihrem eigenen Produkt trägt.",
      ],
    },
  },
  {
    version: '0.218.0-beta',
    date: '2026-09-29',
    time: '08:32',
    commit: '2faf45f',
    highlights: {
      en: [
        "Moving an account into \"Trial running\" now sets its trial dates automatically — by default a 30-day trial, adjustable under Settings — so the trial reminders and the automatic move to \"Trial expired\" work for every account. A trial that leaves the stage and comes back keeps its original end date.",
      ],
      tr: [
        "Bir hesabı \"Deneme sürüyor\" aşamasına taşımak artık deneme tarihlerini otomatik olarak belirliyor — varsayılan 30 gün, Ayarlar'dan değiştirilebilir — böylece deneme hatırlatmaları ve \"Deneme süresi doldu\" aşamasına otomatik geçiş her hesap için çalışıyor. Aşamadan çıkıp geri dönen bir deneme ilk bitiş tarihini koruyor.",
      ],
      de: [
        "Wird ein Account nach \"Testphase läuft\" verschoben, werden die Testdaten jetzt automatisch gesetzt — standardmäßig 30 Tage, in den Einstellungen anpassbar —, sodass die Testphasen-Erinnerungen und der automatische Wechsel nach \"Testphase abgelaufen\" für jeden Account funktionieren. Eine Testphase, die die Phase verlässt und zurückkehrt, behält ihr ursprüngliches Enddatum.",
      ],
    },
  },
  {
    version: '0.217.1-beta',
    date: '2026-09-29',
    time: '08:32',
    commit: '2faf45f',
    highlights: {
      en: [
        "Organizations on the same installation no longer see each other's people or companies: user and candidate lists, the company list and every record opened by link now show only your own organization's data.",
      ],
      tr: [
        "Aynı kurulumdaki organizasyonlar artık birbirlerinin kişilerini ve firmalarını görmüyor: kullanıcı ve aday listeleri, firma listesi ve bağlantıyla açılan her kayıt yalnızca kendi organizasyonunuzun verisini gösteriyor.",
      ],
      de: [
        "Organisationen auf derselben Installation sehen die Personen und Firmen der jeweils anderen nicht mehr: Benutzer- und Kandidatenlisten, die Firmenliste und jeder per Link geöffnete Datensatz zeigen nur noch die Daten Ihrer eigenen Organisation.",
      ],
    },
  },
  {
    version: '0.217.0-beta',
    date: '2026-09-29',
    time: '08:32',
    commit: '2faf45f',
    highlights: {
      en: [
        "Write the next step and a follow-up date on any record. On that day you get one reminder in the app and by e-mail; from the next day the record shows in your needs-attention list as \"Follow-up overdue\" until you move or clear the date. Changing the stage never touches it, and the account list can now be sorted by the next follow-up.",
      ],
      tr: [
        "Her kayda sonraki adımı ve bir takip tarihini yazabilirsiniz. O gün uygulama içinde ve e-postayla tek bir hatırlatma alırsınız; ertesi günden itibaren kayıt, tarihi ileri alana ya da silene kadar dikkat listenizde \"Takip tarihi geçti\" olarak görünür. Aşama değişikliği bu tarihe dokunmaz ve hesap listesi artık en yakın takip tarihine göre sıralanabiliyor.",
      ],
      de: [
        "Tragen Sie an jedem Datensatz den nächsten Schritt und eine Wiedervorlage ein. An diesem Tag erhalten Sie eine Erinnerung in der App und per E-Mail; ab dem Folgetag erscheint der Datensatz in Ihrer Aufmerksamkeitsliste als „Wiedervorlage überfällig“, bis Sie das Datum verschieben oder entfernen. Ein Stufenwechsel ändert es nie, und die Kontenliste lässt sich jetzt nach der nächsten Wiedervorlage sortieren.",
      ],
    },
  },
  {
    version: '0.216.0-beta',
    date: '2026-09-29',
    time: '08:32',
    commit: '2faf45f',
    highlights: {
      en: [
        "Marketing organisations can now add a single lead straight from the Companies page with \"New lead / account\" — for a lead from a call, a trade fair or LinkedIn. The lead appears on the board in your first stage right away, and an account that already exists (same VAT ID, or same name and country) is not created a second time: you are offered the existing one instead.",
      ],
      tr: [
        "Pazarlama organizasyonları artık Şirketler sayfasındaki \"Yeni lead / hesap\" ile tek bir lead'i doğrudan ekleyebiliyor — telefondan, fuardan ya da LinkedIn'den gelen bir lead için. Lead hemen panoda ilk aşamanızda görünüyor; zaten var olan bir hesap (aynı VAT numarası ya da aynı ad ve ülke) ikinci kez açılmıyor, bunun yerine mevcut hesap öneriliyor.",
      ],
      de: [
        "Marketing-Organisationen können jetzt über „Neuer Lead / Account“ auf der Unternehmensseite einen einzelnen Lead direkt anlegen — für einen Lead aus einem Anruf, von einer Messe oder aus LinkedIn. Der Lead erscheint sofort in Ihrer ersten Phase auf dem Board, und ein bereits vorhandener Account (gleiche USt-IdNr. oder gleicher Name und gleiches Land) wird nicht doppelt angelegt: Stattdessen wird Ihnen der vorhandene angeboten.",
      ],
    },
  },
  {
    version: '0.215.2-beta',
    date: '2026-09-29',
    time: '00:32',
    commit: '43337a8',
    highlights: {
      en: [
        "A newsletter issue held back by this month's broadcast quota now says so in the newsletter history, with the numbers and the date the meter resets, and still goes out by itself once the quota allows.",
      ],
      tr: [
        "Bu ayın yayın kotası yüzünden bekleyen bir bülten sayısı artık bülten geçmişinde bunu rakamlarla ve sayacın sıfırlanacağı tarihle gösteriyor; kota izin verdiğinde yine kendiliğinden gönderiliyor.",
      ],
      de: [
        "Eine Newsletter-Ausgabe, die wegen des monatlichen Versandkontingents zurückgehalten wird, zeigt das jetzt im Newsletter-Verlauf an – mit den Zahlen und dem Datum, an dem der Zähler zurückgesetzt wird. Sobald das Kontingent es erlaubt, wird sie weiterhin automatisch versendet.",
      ],
    },
  },
  {
    version: '0.215.0-beta',
    date: '2026-09-29',
    time: '00:15',
    commit: '6ff1cbe',
    highlights: {
      en: [
        "Opening a company on the Companies page is now recorded in the admin activity log, so admins can see who opened which company and when. Repeated opens by the same person within a few minutes are recorded once. Browsing the company list is not recorded.",
      ],
      tr: [
        "Şirketler sayfasında bir şirketin açılması artık yönetici etkinlik kaydına yazılıyor; böylece yöneticiler hangi şirketi kimin ne zaman açtığını görebiliyor. Aynı kişinin birkaç dakika içindeki tekrarlı açılışları tek kez kaydediliyor. Şirket listesine göz atmak kaydedilmiyor.",
      ],
      de: [
        "Das Öffnen eines Unternehmens auf der Seite „Unternehmen“ wird jetzt im Admin-Aktivitätsprotokoll erfasst, sodass Admins sehen, wer welches Unternehmen wann geöffnet hat. Wiederholtes Öffnen durch dieselbe Person innerhalb weniger Minuten wird einmal erfasst. Das Durchblättern der Unternehmensliste wird nicht erfasst.",
      ],
    },
  },
  {
    version: '0.214.4-beta',
    date: '2026-09-28',
    time: '22:50',
    highlights: {
      en: [
        "The marketing site no longer shows pages that belong to the internship product — the company placement pitch, the mentor application and the internship changelog.",
      ],
      tr: [
        "Pazarlama sitesi artık staj ürününe ait sayfaları göstermiyor — firma yerleştirme sayfası, mentor başvurusu ve staj ürününün sürüm notları.",
      ],
      de: [
        "Die Marketing-Website zeigt keine Seiten des Praktikumsprodukts mehr — weder die Seite zur Vermittlung an Unternehmen noch die Mentorenbewerbung oder die Versionshinweise des Praktikumsprodukts.",
      ],
    },
  },
  {
    version: '0.214.3-beta',
    date: '2026-09-23',
    time: '20:18',
    highlights: {
      en: [
        "The marketing product now lives at its own address. The old address redirects there, and because a sign-in is tied to one address you will be asked to sign in again on the new one.",
      ],
      tr: [
        "Pazarlama ürünü artık kendi adresinde. Eski adres oraya yönlendiriyor; oturum adrese bağlı olduğu için yeni adreste bir kez daha giriş yapmanız istenecek.",
      ],
      de: [
        "Das Marketing-Produkt ist jetzt unter einer eigenen Adresse erreichbar. Die alte Adresse leitet dorthin weiter; da eine Anmeldung an eine Adresse gebunden ist, müssen Sie sich dort einmal neu anmelden.",
      ],
    },
  },
  {
    version: '0.214.0-beta',
    date: '2026-09-23',
    time: '20:05',
    commit: '4e9f0a0',
    highlights: {
      en: [
        "The company list can now be sorted by name, by when a company was added, by the last stage movement on its records, or by how long its records have been sitting in a stage. Companies that have never moved are listed last rather than at the top.",
        "Search and paging on the company list now happen on the server, so searching finds companies on every page instead of only the ones currently on screen.",
        "Deleting a company now asks in the app rather than in a browser pop-up, and says exactly what goes with it and what stays behind without a company link.",
      ],
      tr: [
        "Şirket listesi artık ada göre, eklenme tarihine göre, kayıtlarındaki son aşama hareketine göre veya kayıtlarının aşamada ne kadardır beklediğine göre sıralanabiliyor. Hiç hareket etmemiş şirketler en üstte değil, en sonda listeleniyor.",
        "Şirket listesinde arama ve sayfalama artık sunucuda yapılıyor; arama yalnızca ekrandaki şirketleri değil, tüm sayfalardaki şirketleri buluyor.",
        "Şirket silme artık tarayıcı uyarısı yerine uygulama içinde soruluyor ve neyin birlikte silineceğini, neyin kalıp şirket bağını kaybedeceğini tek tek söylüyor.",
      ],
      de: [
        "Die Unternehmensliste lässt sich jetzt nach Name, nach Hinzufügedatum, nach der letzten Phasenbewegung ihrer Datensätze oder danach sortieren, wie lange diese schon in einer Phase liegen. Unternehmen ohne jede Bewegung stehen am Ende der Liste statt oben.",
        "Suche und Blättern in der Unternehmensliste laufen jetzt auf dem Server: Die Suche findet Unternehmen auf allen Seiten, nicht nur die gerade angezeigten.",
        "Das Löschen eines Unternehmens wird jetzt in der Anwendung bestätigt statt im Browser-Dialog — samt genauer Angabe, was mitgelöscht wird und was ohne Unternehmensverknüpfung erhalten bleibt.",
      ],
    },
  },
  {
    version: '0.213.0-beta',
    date: '2026-09-23',
    time: '20:03',
    commit: '177c071',
    highlights: {
      en: [
        "The analytics page has a new Cohorts card: conversion grouped by the month a record entered the pipeline, so a deal that closes months later counts towards the month it arrived and no month can read above 100%.",
        "Next to it, retention after your won stage — of the records won in a month, how many had left 1, 3, 6 and 12 months later. A period that has not finished yet shows a dash instead of 0%, because a cohort won last month has had no chance to leave.",
      ],
      tr: [
        "Analitik sayfasına yeni bir Kohortlar kartı eklendi: dönüşüm, kaydın pipeline'a girdiği aya göre gruplandı. Aylar sonra kapanan bir anlaşma geldiği aya yazılıyor, böylece hiçbir ayın oranı %100'ün üzerine çıkmıyor.",
        "Yanında, kazanılan aşamanızdan sonrası için elde tutma: bir ayda kazanılan kayıtların 1, 3, 6 ve 12 ay sonra kaçının ayrılmış olduğu. Henüz dolmamış bir dönem %0 yerine tire gösteriyor — geçen ay kazanılan bir kohortun ayrılmaya fırsatı olmamıştır.",
      ],
      de: [
        "Die Analyseseite hat eine neue Kohorten-Karte: die Konversion wird nach dem Monat gruppiert, in dem ein Datensatz in die Pipeline eingetreten ist. Ein Abschluss Monate später zählt zum Monat des Eintritts, sodass keine Quote über 100% liegen kann.",
        "Daneben die Bindung nach Ihrer Gewonnen-Stufe: von den in einem Monat gewonnenen Datensätzen, wie viele nach 1, 3, 6 und 12 Monaten abgewandert waren. Ein noch laufender Zeitraum zeigt einen Strich statt 0% — eine im Vormonat gewonnene Kohorte hatte noch keine Gelegenheit zu gehen.",
      ],
    },
  },
  {
    version: '0.212.0-beta',
    date: '2026-09-23',
    time: '20:03',
    commit: '56bb0cd',
    highlights: {
      en: [
        "Trial reminders now go out on their own: the owner of an account hears seven days, three days and one last time on the day the trial ends — once per mark, never twice.",
        "A trial that has run out no longer sits on the board as a running one. It moves to \"Trial expired\" by itself, unless somebody already moved it, and shows up in the owner's \"Needs attention\" list until they decide what happens next.",
      ],
      tr: [
        "Deneme hatırlatmaları artık kendi başına gidiyor: hesabın sahibi bitişe yedi gün, üç gün ve son gün kala haber alıyor — her eşik için bir kez, asla iki kez.",
        "Süresi dolan bir deneme panoda artık \"sürüyor\" gibi durmuyor. Kimse elle taşımadıysa kendiliğinden \"Deneme süresi doldu\" aşamasına geçiyor ve karar verilene kadar sahibinin \"Dikkat gerekiyor\" listesinde görünüyor.",
      ],
      de: [
        "Testphasen-Erinnerungen laufen jetzt eigenständig: Die Inhaberin oder der Inhaber eines Kontos hört sieben Tage, drei Tage und ein letztes Mal am Endtag davon — je Stufe einmal, nie zweimal.",
        "Eine abgelaufene Testphase steht nicht länger als laufende auf dem Board. Sie wechselt von selbst zu \"Testphase abgelaufen\", sofern sie niemand schon bewegt hat, und erscheint bis zur Entscheidung in der Liste \"Braucht Aufmerksamkeit\".",
      ],
    },
  },
  {
    version: '0.211.0-beta',
    date: '2026-09-23',
    time: '20:03',
    commit: '629c77e',
    highlights: {
      en: [
        "On the marketing site, the feature catalogue now lists only what the marketing product actually does — no mentors, evaluations, placements or intern projects.",
        "The marketing site says plainly that its pricing is not published yet instead of showing the internship price list, and the project showcase is no longer a mix of both products.",
        "A wrong URL on the marketing site now shows a 404 page that offers only the marketing product's own pages, instead of the mentor application and a sign-up button that site does not accept.",
      ],
      tr: [
        "Pazarlama sitesinde özellik kataloğu artık yalnızca pazarlama ürününün gerçekten yaptıklarını listeliyor — mentor, değerlendirme, yerleştirme ve stajyer projeleri yok.",
        "Pazarlama sitesi, staj fiyat listesini göstermek yerine fiyatlandırmasının henüz yayınlanmadığını açıkça söylüyor; proje vitrini de artık iki ürünün karışımı değil.",
        "Pazarlama sitesinde hatalı bir adres artık yalnızca pazarlama ürününün kendi sayfalarını öneren bir 404 sayfası gösteriyor; mentor başvurusu ve o sitenin kabul etmediği kayıt butonu yok.",
      ],
      de: [
        "Auf der Marketing-Seite listet der Funktionskatalog jetzt nur noch das, was das Marketing-Produkt wirklich kann — keine Mentor:innen, Bewertungen, Vermittlungen oder Praktikumsprojekte.",
        "Die Marketing-Seite sagt klar, dass ihre Preise noch nicht veröffentlicht sind, statt die Praktikums-Preisliste zu zeigen, und die Projektgalerie mischt die beiden Produkte nicht mehr.",
        "Eine falsche Adresse auf der Marketing-Seite zeigt jetzt eine 404-Seite, die nur noch die eigenen Seiten des Marketing-Produkts anbietet — ohne Mentor-Bewerbung und ohne Registrieren-Button, den diese Seite gar nicht akzeptiert.",
      ],
    },
  },
  {
    version: '0.210.0-beta',
    date: '2026-09-23',
    time: '20:03',
    commit: 'ba5a668',
    highlights: {
      en: [
        "Marketing teams can now see which source each lead came from and how many of them closed — on the analytics page, with the pipeline's own \"won\" stage counted instead of a fixed one.",
      ],
      tr: [
        "Pazarlama ekipleri artık her müşteri adayının hangi kaynaktan geldiğini ve kaçının kazanıldığını analitik sayfasında görebiliyor — sabit bir aşama yerine hattın kendi \"kazanıldı\" aşaması sayılıyor.",
      ],
      de: [
        "Marketing-Teams sehen jetzt auf der Analytik-Seite, aus welcher Quelle jeder Lead kam und wie viele davon gewonnen wurden — gezählt wird die eigene \"Gewonnen\"-Phase der Pipeline statt einer festen.",
      ],
    },
  },
  {
    version: '0.209.0-beta',
    date: '2026-09-23',
    time: '20:02',
    commit: '40450d4',
    highlights: {
      en: [
        "Candidates: a \"My candidates\" toggle filters the list to the people you own, works together with every other filter, and stays in the URL so you can share the view.",
        "Candidates: tick several people and hand them all to another owner in one go — the result says how many were actually reassigned.",
      ],
      tr: [
        "Adaylar: \"Bana atananlar\" düğmesi listeyi sizin kayıtlarınıza indiriyor, diğer filtrelerle birlikte çalışıyor ve adres çubuğunda kaldığı için görünümü paylaşabiliyorsunuz.",
        "Adaylar: birden fazla kişiyi seçip tek seferde başka bir sahibe devredebilirsiniz — sonuç kaç kaydın gerçekten yeniden atandığını söylüyor.",
      ],
      de: [
        "Kandidaten: Der Schalter \"Meine Kandidaten\" filtert die Liste auf Ihre eigenen Datensätze, wirkt zusammen mit allen anderen Filtern und bleibt in der URL, sodass Sie die Ansicht teilen können.",
        "Kandidaten: Mehrere Personen auswählen und in einem Schritt einer anderen zuständigen Person übergeben — das Ergebnis nennt die Zahl der tatsächlich neu zugewiesenen Datensätze.",
      ],
    },
  },
  {
    version: '0.208.1-beta',
    date: '2026-09-23',
    time: '11:53',
    commit: '9f01234',
    highlights: {
      en: [
        "Analytics ranges now include the day they end on. Picking a range that finishes today shows today's relations, interactions and meetings instead of stopping at midnight.",
      ],
      tr: [
        "Analiz tarih aralıkları artık bittiği günü de kapsıyor. Bugünle biten bir aralık seçtiğinde bugünün eşleştirmeleri, etkileşimleri ve görüşmeleri de görünüyor — gece yarısında kesilmiyor.",
      ],
      de: [
        "Analyse-Zeiträume schließen jetzt den Tag ein, an dem sie enden. Ein Zeitraum bis heute zeigt auch die heutigen Mentorenbeziehungen, Interaktionen und Termine, statt um Mitternacht abzuschneiden.",
      ],
    },
  },
  {
    version: '0.208.0-beta',
    date: '2026-09-22',
    time: '15:05',
    highlights: {
      en: [
        "An account list kept in a spreadsheet can now be imported: companies, their VAT id, country and primary contact, and where each one sits in the funnel. It previews before it writes, and running the same file twice changes nothing.",
      ],
      tr: [
        "Elektronik tabloda tutulan müşteri listesi artık içe aktarılabiliyor: firmalar, vergi numarası, ülke ve birincil muhatap ile her birinin funnel'daki yeri. Yazmadan önce önizleme veriyor; aynı dosyayı ikinci kez çalıştırmak hiçbir şeyi değiştirmiyor.",
      ],
      de: [
        "Eine in einer Tabelle gepflegte Kundenliste lässt sich jetzt importieren: Firmen mit USt-IdNr., Land und Ansprechpartner sowie ihre Position im Funnel. Der Lauf zeigt erst eine Vorschau, und dieselbe Datei ein zweites Mal einzulesen ändert nichts.",
      ],
    },
  },
  {
    version: '0.207.0-beta',
    date: '2026-09-22',
    time: '14:50',
    commit: 'c9802f9',
    highlights: {
      en: [
        "A marketing pipeline now has trial stages: an account can sit in \"Trial running\" and move to \"Trial expired\" while somebody decides what happens next.",
      ],
      tr: [
        "Pazarlama hattına deneme aşamaları eklendi: bir hesap \"Deneme sürüyor\" aşamasında bekleyebiliyor, sonrasında karar verilene kadar \"Deneme süresi doldu\" aşamasına geçiyor.",
      ],
      de: [
        "Die Marketing-Pipeline hat jetzt Testphasen-Stufen: Ein Konto kann in \"Testphase läuft\" stehen und wechselt danach zu \"Testphase abgelaufen\", bis jemand entscheidet, wie es weitergeht.",
      ],
    },
  },
  {
    version: '0.206.1-beta',
    date: '2026-09-22',
    time: '14:50',
    commit: '69365c1',
    highlights: {
      en: [
        "A marketing organisation's company list and stage board — including their dialogs and hover cards — now speak its own language: accounts, leads and deals instead of mentorships, mentees and internships.",
      ],
      tr: [
        "Pazarlama organizasyonunun firma listesi ve aşama panosu — açtıkları pencereler ve kart önizlemeleri dahil — artık kendi dilini konuşuyor: mentorluk, mentee ve staj yerine müşteri hesabı, müşteri adayı ve fırsat.",
      ],
      de: [
        "Unternehmensliste und Phasen-Board einer Marketing-Organisation — samt ihrer Dialoge und Hover-Karten — sprechen jetzt ihre eigene Sprache: Accounts, Leads und Deals statt Mentorings, Mentees und Praktika.",
      ],
    },
  },
  {
    version: '0.206.0-beta',
    date: '2026-09-22',
    time: '14:50',
    commit: '5698e2d',
    highlights: {
      en: [
        "The analytics page now shows a marketing organisation only the cards that apply to it: the pipeline funnel, stage conversion, ageing and drop-off reasons. Mentor workload, mentor capacity, RSVP acceptance, the sign-up funnel and project cards are no longer shown where there are no mentors or projects.",
        "The headline conversion tile is labelled with your own final stage — for example \"Won rate\" — and counts against it, instead of assuming a stage called \"Hired\".",
      ],
      tr: [
        "Analitik sayfası bir pazarlama organizasyonuna artık yalnızca ona uyan kartları gösteriyor: pipeline hunisi, aşama dönüşümü, yaşlanma ve düşüş nedenleri. Mentor yükü, mentor kapasitesi, RSVP kabul oranı, kayıt hunisi ve proje kartları mentor ya da proje olmayan yerde artık görünmüyor.",
        "Manşet dönüşüm kutusu kendi son aşamanızın adıyla etiketleniyor — örneğin \"Kazanıldı oranı\" — ve ona göre sayıyor; \"İşe alındı\" diye bir aşama olduğunu varsaymıyor.",
      ],
      de: [
        "Die Analyseseite zeigt einer Marketing-Organisation jetzt nur die Karten, die zu ihr passen: Pipeline-Funnel, Stufenkonversion, Verweildauer und Abbruchgründe. Mentorenauslastung, Mentorenkapazität, Zusagequote, Registrierungs-Funnel und Projektkarten erscheinen nicht mehr, wo es keine Mentoren oder Projekte gibt.",
        "Die Kennzahl zur Konversion trägt den Namen Ihrer eigenen letzten Stufe — zum Beispiel „Gewonnen-Quote“ — und zählt gegen sie, statt eine Stufe namens „Eingestellt“ vorauszusetzen.",
      ],
    },
  },
  {
    version: '0.205.5-beta',
    date: '2026-09-22',
    time: '14:50',
    commit: '6f76b8b',
    highlights: {
      en: [
        "Company records are now visible only to the roles that need them: admins see all, a company account sees its own record, a mentor sees the companies of their own relations. Mentee and partner-source accounts can no longer list companies.",
      ],
      tr: [
        "Firma kayıtları artık yalnızca ihtiyacı olan rollere görünür: admin tümünü, şirket hesabı kendi kaydını, mentor kendi ilişkilerindeki firmaları görür. Menti ve kaynak hesapları firma listesini artık okuyamaz.",
      ],
      de: [
        "Unternehmensdatensätze sehen jetzt nur noch die Rollen, die sie brauchen: Admins alle, ein Unternehmenskonto den eigenen Eintrag, Mentoren die Unternehmen ihrer eigenen Beziehungen. Mentee- und Quellen-Konten können die Unternehmensliste nicht mehr lesen.",
      ],
    },
  },
  {
    version: '0.205.4-beta',
    date: '2026-09-22',
    time: '10:27',
    commit: 'ab2bdfc',
    highlights: {
      en: [
        "Organizations whose plan does not include the projects module can no longer start a video call from a project group chat.",
      ],
      tr: [
        "Planında proje modülü bulunmayan kuruluşlar artık proje grup sohbetinden görüntülü görüşme başlatamıyor.",
      ],
      de: [
        "Organisationen, deren Tarif das Projektmodul nicht enthält, können keinen Videoanruf mehr aus einem Projekt-Gruppenchat starten.",
      ],
    },
  },
  {
    version: '0.205.3-beta',
    date: '2026-09-22',
    time: '10:16',
    commit: '9083b49',
    highlights: {
      en: [
        "When a project is deleted, its group chat is now fully closed: nobody can read it, post to it, or start a video call in it.",
      ],
      tr: [
        "Bir proje silindiğinde grup sohbeti artık tamamen kapanıyor: kimse okuyamıyor, yazamıyor ve içinde görüntülü görüşme başlatamıyor.",
      ],
      de: [
        "Wenn ein Projekt gelöscht wird, ist sein Gruppenchat jetzt vollständig geschlossen: Niemand kann ihn lesen, darin schreiben oder einen Videoanruf darin starten.",
      ],
    },
  },
  {
    version: '0.205.2-beta',
    date: '2026-09-22',
    time: '09:59',
    highlights: {
      en: [
        "The marketing product's own domain shows the marketing landing page again.",
      ],
      tr: [
        "Pazarlama ürününün kendi alan adı yeniden pazarlama açılış sayfasını gösteriyor.",
      ],
      de: [
        "Die eigene Domain des Marketing-Produkts zeigt wieder die Marketing-Startseite.",
      ],
    },
  },
  {
    version: '0.205.1-beta',
    date: '2026-09-22',
    time: '05:48',
    commit: '4c2eb8b',
    highlights: {
      en: [
        "Fixed the per-stage wait-time settings on a phone: stage names no longer get cut down to a couple of characters.",
      ],
      tr: [
        "Telefonda aşama başına bekleme süresi ayarları düzeltildi: aşama adları artık birkaç harfe sıkışmıyor.",
      ],
      de: [
        "Die Service-Level-Einstellungen je Phase auf dem Handy repariert: Phasennamen werden nicht mehr auf ein paar Zeichen zusammengequetscht.",
      ],
    },
  },
  {
    version: '0.205.0-beta',
    date: '2026-09-21',
    time: '22:32',
    highlights: {
      en: [
        "The marketing product now has its own look — a magenta accent, its own mark and its own app icon — and Magenta is a new accent anyone can pick in Account.",
      ],
      tr: [
        "Pazarlama ürünü artık kendi görünümüne sahip — macenta vurgu rengi, kendi işareti ve kendi uygulama simgesi; Macenta ayrıca Hesap'ta herkesin seçebileceği yeni bir vurgu rengi.",
      ],
      de: [
        "Das Marketing-Produkt hat jetzt einen eigenen Auftritt — Magenta-Akzent, ein eigenes Zeichen und ein eigenes App-Symbol; Magenta ist außerdem eine neue Akzentfarbe, die jeder im Konto wählen kann.",
      ],
    },
  },
  {
    version: '0.204.2-beta',
    date: '2026-09-21',
    time: '19:58',
    commit: 'eb79038',
    highlights: {
      en: [
        "Signing out — or being sent back to sign-in — on the marketing site now keeps you on the marketing site instead of jumping to the internship one.",
      ],
      tr: [
        "Pazarlama sitesinde çıkış yapınca — ya da giriş sayfasına yönlendirilince — artık pazarlama sitesinde kalıyorsunuz; staj sitesine atlamıyor.",
      ],
      de: [
        "Wer sich auf der Marketing-Seite abmeldet — oder zur Anmeldung zurückgeschickt wird — bleibt jetzt auf der Marketing-Seite statt zur Praktikums-Seite zu springen.",
      ],
    },
  },
  {
    version: '0.204.1-beta',
    date: '2026-09-21',
    time: '19:35',
    commit: '51d6592',
    highlights: {
      en: [
        "A recurring meeting whose project has been deleted can now only be cancelled or edited by the mentor who set it up, or by an administrator.",
      ],
      tr: [
        "Projesi silinmiş bir tekrarlayan toplantıyı artık yalnızca onu kuran mentor ya da bir yönetici iptal edebilir veya düzenleyebilir.",
      ],
      de: [
        "Ein wiederkehrendes Meeting, dessen Projekt gelöscht wurde, kann jetzt nur noch von der Person, die es angelegt hat, oder von einer Administration abgesagt oder bearbeitet werden.",
      ],
    },
  },
  {
    version: '0.204.0-beta',
    date: '2026-09-21',
    time: '10:28',
    commit: 'c81382a',
    highlights: {
      en: [
        "Interview request declines now include a clear reason, visible to the company on the request card and in its notification.",
      ],
      tr: [
        "Mülakat talebi reddedildiğinde gerekçe artık şirketin talep kartında ve bildiriminde açıkça gösteriliyor.",
      ],
      de: [
        "Bei abgelehnten Interviewanfragen sieht das Unternehmen den Grund jetzt auf der Anfragekarte und in der Benachrichtigung.",
      ],
    },
  },
  {
    version: '0.203.2-beta',
    date: '2026-09-15',
    time: '22:46',
    commit: '1da2aa6',
    highlights: {
      en: [
        "On the marketing product the header, sign-in and registration pages now speak marketing, the primary button is Sign in, and self-serve sign-up is refused — accounts are created by invitation.",
      ],
      tr: [
        "Pazarlama ürününde başlık, giriş ve kayıt sayfaları artık pazarlama dilinde; ana buton Giriş yap; self-servis kayıt reddediliyor — hesaplar davetle açılıyor.",
      ],
      de: [
        "Im Marketing-Produkt sprechen Kopfzeile, Anmelde- und Registrierungsseite jetzt Marketing, der Hauptbutton ist Anmelden, und die Selbstregistrierung wird abgelehnt — Konten werden per Einladung angelegt.",
      ],
    },
  },
  {
    version: '0.203.0-beta',
    date: '2026-09-15',
    time: '19:57',
    commit: '70f6016',
    highlights: {
      en: [
        "The marketing product now has its own landing page: a lean page about leads, accounts and deals, without the mentoring sections that only make sense for the internship product.",
      ],
      tr: [
        "Pazarlama ürününün artık kendi landing sayfası var: müşteri adayları, firmalar ve anlaşmalar üzerine yalın bir sayfa — yalnızca staj ürününde anlamlı olan mentorluk bölümleri olmadan.",
      ],
      de: [
        "Das Marketing-Produkt hat jetzt eine eigene Landingpage: eine schlanke Seite über Leads, Accounts und Deals — ohne die Mentoring-Abschnitte, die nur im Praktikums-Produkt Sinn ergeben.",
      ],
    },
  },
  {
    version: '0.202.5-beta',
    date: '2026-09-15',
    time: '19:45',
    commit: '5d1ae5f',
    highlights: {
      en: [
        "Marketing tenants now see only the modules that belong to a marketing CRM — projects, goal templates, cohorts, success stories and the company-enquiry inbox are gone from their menu — and the menu no longer changes between pages.",
      ],
      tr: [
        "Pazarlama kiracıları artık yalnızca bir pazarlama CRM'ine ait modülleri görüyor — projeler, hedef şablonları, kohortlar, başarı hikâyeleri ve firma talepleri menüden kalktı — ve menü sayfadan sayfaya değişmiyor.",
      ],
      de: [
        "Marketing-Mandanten sehen jetzt nur noch die Module eines Marketing-CRM — Projekte, Zielvorlagen, Kohorten, Erfolgsgeschichten und der Unternehmensanfragen-Eingang sind aus dem Menü verschwunden — und das Menü wechselt nicht mehr zwischen Seiten.",
      ],
    },
  },
  {
    version: '0.202.1-beta',
    date: '2026-09-15',
    time: '08:18',
    commit: 'e8c72e7',
    highlights: {
      en: [
        "On the offers screen, searching while a quick filter is active now searches inside that filter instead of quietly dropping it and showing offers from outside it.",
        "Typing into the search box immediately after picking a filter no longer loses what you typed.",
      ],
      tr: [
        "Teklifler ekranında bir hızlı filtre açıkken arama yapmak artık filtreyi sessizce düşürüp dışındaki teklifleri göstermiyor; aramayı o filtrenin içinde yapıyor.",
        "Filtreyi seçer seçmez arama kutusuna yazdığınızda yazdığınız artık kaybolmuyor.",
      ],
      de: [
        "Eine Suche bei aktivem Schnellfilter sucht jetzt innerhalb dieses Filters, statt ihn stillschweigend zu verwerfen und Angebote von außerhalb anzuzeigen.",
        "Wer direkt nach dem Wählen eines Filters ins Suchfeld tippt, verliert das Getippte nicht mehr.",
      ],
    },
  },
  {
    version: '0.202.0-beta',
    date: '2026-09-14',
    time: '08:42',
    highlights: {
      en: [
        "Marketing tenants now see marketing terminology throughout — leads, reps and deals on the dashboard and checklist, and the marketing product name in the wordmark and browser tab — instead of internship wording.",
      ],
      tr: [
        "Pazarlama kiracıları artık her yerde pazarlama terminolojisi görüyor — panoda ve kontrol listesinde müşteri adayları, temsilciler ve fırsatlar; wordmark ve tarayıcı sekmesinde pazarlama ürün adı — staj terimleri yerine.",
      ],
      de: [
        "Marketing-Mandanten sehen jetzt durchgängig Marketing-Terminologie — Leads, Mitarbeiter und Deals im Dashboard und in der Checkliste sowie den Marketing-Produktnamen im Wortzeichen und Browser-Tab — statt Praktikums-Begriffe.",
      ],
    },
  },
  {
    version: '0.201.9-beta',
    date: '2026-09-14',
    time: '07:18',
    commit: '36993a5',
    highlights: {
      en: [
        "Choosing a timezone on the account page immediately after opening it no longer gets undone a moment later — the picker waits until your current setting has loaded.",
      ],
      tr: [
        "Hesap sayfasını açar açmaz saat dilimi seçtiğinizde seçiminiz artık bir an sonra geri alınmıyor; seçim kutusu mevcut ayarınız yüklenene kadar bekliyor.",
      ],
      de: [
        "Eine Zeitzone, die direkt nach dem Öffnen der Kontoseite gewählt wird, wird nicht mehr kurz darauf zurückgesetzt — die Auswahl wartet, bis Ihre aktuelle Einstellung geladen ist.",
      ],
    },
  },
  {
    version: '0.201.7-beta',
    date: '2026-09-14',
    time: '06:27',
    commit: 'e884d40',
    highlights: {
      en: [
        "The newsletter composer, the projects page footer and the API explorer no longer run off the side of the screen on a phone in German.",
      ],
      tr: [
        "Bülten oluşturma ekranı, projeler sayfasının alt bilgisi ve API gezgini telefonda Almanca görünümde artık ekranın dışına taşmıyor.",
      ],
      de: [
        "Der Newsletter-Editor, die Fußzeile der Projektseite und der API-Explorer laufen auf dem Handy in deutscher Sprache nicht mehr über den Bildschirmrand hinaus.",
      ],
    },
  },
  {
    version: '0.201.6-beta',
    date: '2026-09-14',
    time: '06:19',
    commit: '8c30b3b',
    highlights: {
      en: [
        "Long text in a project name, goal title, meeting topic, document title, organisation setting or profile field is now refused by the form with a clear message instead of failing with a server error after you press save.",
      ],
      tr: [
        "Proje adı, hedef başlığı, toplantı konusu, belge başlığı, kuruluş ayarları ve profil alanlarına uzun metin girildiğinde artık kaydettikten sonra sunucu hatası almıyorsunuz; form bunu baştan ve açık bir mesajla reddediyor.",
      ],
      de: [
        "Zu langer Text in einem Projektnamen, Zieltitel, Meeting-Thema, Dokumenttitel, in den Organisationseinstellungen oder in Profilfeldern wird jetzt direkt im Formular mit einer klaren Meldung abgelehnt, statt nach dem Speichern in einem Serverfehler zu enden.",
      ],
    },
  },
  {
    version: '0.201.3-beta',
    date: '2026-09-14',
    time: '04:23',
    highlights: {
      en: [
        "If you renamed your pipeline stages, the cohort comparison, source conversion, programme benchmark, admin conversion rate and mentor analytics now count your own final stage — they used to report zero placements no matter how many people you had placed.",
        "Time-to-hire in the cohort report is measured to your own final stage too, so it is no longer permanently blank for a renamed pipeline.",
        "These reports now name the stage they counted, using the name you gave it. If you use the built-in stages, the wording is exactly as before.",
      ],
      tr: [
        "Aşamalarınızı yeniden adlandırdıysanız kohort karşılaştırması, kaynak dönüşümü, program kıyaslaması, yönetici dönüşüm oranı ve mentor analitiği artık sizin kendi son aşamanızı sayıyor — eskiden kaç kişiyi yerleştirmiş olursanız olun sıfır gösteriyorlardı.",
        "Kohort raporundaki işe alım süresi de kendi son aşamanıza göre ölçülüyor; yeniden adlandırılmış bir hatta artık kalıcı olarak boş kalmıyor.",
        "Bu raporlar saydıkları aşamayı, sizin verdiğiniz adla söylüyor. Yerleşik aşamaları kullanıyorsanız metin eskisiyle birebir aynı.",
      ],
      de: [
        "Wenn Sie Ihre Pipeline-Phasen umbenannt haben, zählen Kohortenvergleich, Quellen-Conversion, Programm-Benchmark, die Conversion-Quote im Admin-Bereich und die Mentoren-Analysen jetzt Ihre eigene Endphase — bisher meldeten sie null Vermittlungen, egal wie viele Sie vermittelt hatten.",
        "Auch die Dauer bis zur Einstellung im Kohortenbericht wird an Ihrer eigenen Endphase gemessen und bleibt bei einer umbenannten Pipeline nicht mehr dauerhaft leer.",
        "Die Berichte benennen jetzt die Phase, die sie gezählt haben — mit dem Namen, den Sie ihr gegeben haben. Bei den eingebauten Phasen bleibt die Beschriftung exakt wie zuvor.",
      ],
    },
  },
  {
    version: '0.201.0-beta',
    date: '2026-09-14',
    time: '04:19',
    commit: 'f33c9ed',
    highlights: {
      en: [
        "Turning on two-factor authentication now gives you ten recovery codes. Keep them somewhere safe — if you ever lose your authenticator app, one of them signs you in.",
        "Each code works exactly once, the codes are shown only when they are created, and your account page always tells you how many are left and lets you generate a new set.",
        "Signing in with a recovery code sends you a notification straight away, so you find out immediately if it was not you.",
      ],
      tr: [
        "İki faktörlü doğrulamayı açtığında artık on kurtarma kodu veriliyor. Güvenli bir yere sakla — doğrulayıcı uygulamanı kaybedersen bunlardan biri seni içeri alır.",
        "Her kod yalnızca bir kez çalışır, kodlar sadece üretildikleri anda gösterilir ve hesap sayfan kaç kod kaldığını her zaman söyler, istediğinde yeni bir set üretir.",
        "Kurtarma koduyla giriş yapıldığında sana hemen bildirim gider; bu sen değilsen anında haberin olur.",
      ],
      de: [
        "Wenn du die Zwei-Faktor-Authentifizierung aktivierst, bekommst du jetzt zehn Wiederherstellungscodes. Bewahre sie sicher auf — falls du deine Authenticator-App verlierst, bringt dich einer davon hinein.",
        "Jeder Code funktioniert genau einmal, die Codes werden nur bei ihrer Erstellung angezeigt, und deine Kontoseite zeigt immer, wie viele noch übrig sind, und erzeugt auf Wunsch einen neuen Satz.",
        "Eine Anmeldung mit einem Wiederherstellungscode löst sofort eine Benachrichtigung aus, damit du es umgehend erfährst, wenn das nicht du warst.",
      ],
    },
  },
  {
    version: '0.200.0-beta',
    date: '2026-09-14',
    time: '04:14',
    commit: 'c0a5e5e',
    highlights: {
      en: [
        "Your plan's project allowance is now actually enforced when a project is created — Free plans get 3, Pro 25, Enterprise unlimited.",
        "Hitting it refuses only the new project and says how many you are using out of how many; everything you already have keeps working, and archiving or upgrading frees room.",
      ],
      tr: [
        "Planınızdaki proje hakkı artık proje oluştururken gerçekten uygulanıyor — Free 3, Pro 25, Enterprise sınırsız.",
        "Sınıra gelindiğinde yalnızca yeni proje reddediliyor ve kaç haktan kaçını kullandığınız yazılıyor; mevcut projeleriniz olduğu gibi çalışmaya devam ediyor, arşivlemek ya da planı yükseltmek yer açıyor.",
      ],
      de: [
        "Das Projektkontingent Ihres Tarifs wird beim Anlegen jetzt tatsächlich durchgesetzt — Free 3, Pro 25, Enterprise unbegrenzt.",
        "Wird es erreicht, scheitert nur das neue Projekt, mit der Angabe wie viele von wie vielen belegt sind; bestehende Projekte bleiben unberührt, und Archivieren oder ein höherer Tarif schafft Platz.",
      ],
    },
  },
  {
    version: '0.198.0-beta',
    date: '2026-09-14',
    time: '03:40',
    commit: '55d37bf',
    highlights: {
      en: [
        "Lost your authenticator and your recovery codes? An administrator can now reset two-factor authentication for you, and you are told by e-mail who did it.",
      ],
      tr: [
        "Doğrulayıcı uygulamanı ve kurtarma kodlarını kaybettiysen artık bir yönetici iki adımlı doğrulamanı sıfırlayabiliyor; bunu kimin yaptığı sana e-postayla bildiriliyor.",
      ],
      de: [
        "Authenticator und Wiederherstellungscodes verloren? Eine Administration kann die Zwei-Faktor-Authentifizierung jetzt zurücksetzen — und du erfährst per E-Mail, wer es war.",
      ],
    },
  },
  {
    version: '0.197.4-beta',
    date: '2026-09-14',
    time: '03:30',
    highlights: {
      en: [
        "A marketing organization that hasn't set a custom brand now shows its own name in the header instead of \"Internship CRM\".",
      ],
      tr: [
        "Özel marka belirlememiş bir pazarlama organizasyonu artık başlıkta \"Internship CRM\" yerine kendi adını gösteriyor.",
      ],
      de: [
        "Eine Marketing-Organisation ohne eigene Marke zeigt jetzt ihren eigenen Namen in der Kopfzeile statt \"Internship CRM\".",
      ],
    },
  },
  {
    version: '0.197.3-beta',
    date: '2026-09-14',
    time: '03:27',
    commit: 'f8146d1',
    highlights: {
      en: [
        "Fixed: on a shared device, pages the app had stored for offline use could be shown to the next person signing in. The app now stores only public files, and signing out clears everything it stored.",
        "The offline page and the \"install app\" prompt now also work before you sign in.",
      ],
      tr: [
        "Düzeltildi: paylaşılan bir cihazda uygulamanın çevrimdışı kullanım için sakladığı sayfalar, sonra giriş yapan kişiye gösterilebiliyordu. Uygulama artık yalnızca herkese açık dosyaları saklıyor ve çıkış yapıldığında sakladığı her şeyi siliyor.",
        "Çevrimdışı sayfası ve \"uygulamayı yükle\" önerisi artık giriş yapmadan önce de çalışıyor.",
      ],
      de: [
        "Behoben: Auf einem gemeinsam genutzten Gerät konnten für die Offline-Nutzung gespeicherte Seiten der nächsten anmeldenden Person angezeigt werden. Die App speichert jetzt nur noch öffentliche Dateien, und beim Abmelden wird alles Gespeicherte gelöscht.",
        "Die Offline-Seite und der Hinweis \"App installieren\" funktionieren jetzt auch schon vor der Anmeldung.",
      ],
    },
  },
  {
    version: '0.197.1-beta',
    date: '2026-09-14',
    time: '03:14',
    commit: 'a75cd07',
    highlights: {
      en: [
        "A project's contributor-terms setting is now the programme's decision on the server too, not just in the form — a mentee-created project always keeps the platform default.",
        "A project owner whose membership row predates the member list is no longer locked out of their own roster.",
        "Editing one project and then clicking the pencil on another no longer carries the first project's values over.",
      ],
      tr: [
        "Bir projenin katkı sözleşmesi ayarı artık yalnızca formda değil sunucuda da programın kararı — mentee'nin açtığı proje her zaman platform varsayılanını korur.",
        "Üye listesinden eski olan sahiplik kaydına sahip proje sahipleri artık kendi ekip listesinden dışlanmıyor.",
        "Bir projeyi düzenlerken başka bir projenin kalemine basmak artık ilk projenin değerlerini taşımıyor.",
      ],
      de: [
        "Die Contributor-Terms-Einstellung eines Projekts entscheidet das Programm jetzt auch serverseitig, nicht nur im Formular — ein von einem Mentee angelegtes Projekt behält immer die Plattform-Vorgabe.",
        "Projekt-Eigentümer, deren Eigentum nur über den alten Zeiger hinterlegt ist, werden nicht mehr aus ihrer eigenen Mitgliederliste ausgesperrt.",
        "Wer ein Projekt bearbeitet und dann auf den Stift eines anderen klickt, überträgt nicht mehr die Werte des ersten Projekts.",
      ],
    },
  },
  {
    version: '0.197.0-beta',
    date: '2026-09-11',
    time: '17:54',
    commit: '7e319d7',
    highlights: {
      en: [
        "Visiting the marketing address now shows a marketing landing page — its own headline and pitch — while the internship address is unchanged.",
      ],
      tr: [
        "Pazarlama adresini ziyaret etmek artık pazarlama landing sayfasını gösteriyor — kendi başlığı ve sunumuyla — staj adresi ise değişmedi.",
      ],
      de: [
        "Der Besuch der Marketing-Adresse zeigt jetzt eine Marketing-Landingpage — mit eigener Überschrift und eigenem Pitch — während die Praktikums-Adresse unverändert bleibt.",
      ],
    },
  },
  {
    version: '0.195.0-beta',
    date: '2026-09-11',
    time: '13:17',
    commit: '79a773e',
    highlights: {
      en: [
        "A marketing organization now sees marketing wording — its candidate list reads \"Leads\" — while nothing changes for internship organizations.",
      ],
      tr: [
        "Bir pazarlama organizasyonu artık pazarlama diliyle görüyor — aday listesi \"Fırsatlar\" yazıyor — staj organizasyonlarında hiçbir şey değişmiyor.",
      ],
      de: [
        "Eine Marketing-Organisation sieht jetzt Marketing-Begriffe — ihre Kandidatenliste heißt \"Leads\" — während sich für Praktikums-Organisationen nichts ändert.",
      ],
    },
  },
  {
    version: '0.190.0-beta',
    date: '2026-09-09',
    time: '21:43',
    highlights: {
      en: [
        "Organizations can now require single sign-on: with it on, nobody in the tenant can sign in with a password, reset one, set one from an invitation or change one — the identity provider is the only way in.",
        "Turning it on ends the organization's existing sessions immediately and forgets every remembered device, so nobody stays signed in on yesterday's password.",
        "It cannot be switched on until at least one administrator holds a break-glass exemption, so an identity-provider outage can never lock an organization out of its own account.",
        "Someone whose organization requires single sign-on is now told exactly that on the sign-in page, with a link to continue, instead of being told their password is wrong.",
      ],
      tr: [
        "Organizasyonlar artık tek oturum açmayı zorunlu kılabiliyor: açıldığında kiracıdaki hiç kimse parolayla giremiyor, parola sıfırlayamıyor, davetle parola belirleyemiyor ve parola değiştiremiyor — tek yol kimlik sağlayıcı.",
        "Zorunluluk açıldığı anda organizasyonun mevcut oturumları sona eriyor ve hatırlanan tüm cihazlar unutuluyor; kimse dünkü parolasıyla giriş yapmış kalmıyor.",
        "En az bir yönetici acil durum muafiyeti almadan açılamıyor; böylece kimlik sağlayıcıdaki bir kesinti bir organizasyonu kendi hesabından tamamen dışarıda bırakamıyor.",
        "Kurumu tek oturum açmayı zorunlu kılan bir kullanıcıya giriş sayfasında \"parolan hatalı\" yerine tam olarak bu söyleniyor ve devam bağlantısı gösteriliyor.",
      ],
      de: [
        "Organisationen können jetzt Single Sign-on verlangen: ist es aktiv, kann sich niemand im Mandanten per Passwort anmelden, ein Passwort zurücksetzen, per Einladung eines vergeben oder es ändern — der Identitätsanbieter ist der einzige Weg hinein.",
        "Beim Einschalten enden die bestehenden Sitzungen der Organisation sofort und alle gemerkten Geräte werden vergessen, sodass niemand mit dem Passwort von gestern angemeldet bleibt.",
        "Es lässt sich erst einschalten, wenn mindestens eine Administratorin oder ein Administrator eine Notfall-Ausnahme hat — so kann ein Ausfall des Identitätsanbieters eine Organisation nie vollständig aus ihrem eigenen Konto aussperren.",
        "Wer in einer Organisation mit erzwungenem Single Sign-on ist, liest auf der Anmeldeseite jetzt genau das — mit Link zum Fortfahren — statt der Meldung, das Passwort sei falsch.",
      ],
    },
  },
  {
    version: '0.189.0-beta',
    date: '2026-09-09',
    time: '21:35',
    commit: 'b7563de',
    highlights: {
      en: [
        "Group meetings and recurring calls now use the same video room as one-on-one calls, so a team call no longer gets cut off after a few minutes.",
        "If a call does have to run on the free public room, the meeting panel says so before anyone joins — and offers to open the same room in a browser tab, where there is no time limit.",
        "Admins can see this month's video usage on the integrations page: how many participants have joined a call, out of the monthly allowance. No names are stored.",
      ],
      tr: [
        "Grup toplantıları ve tekrarlayan görüşmeler artık birebir görüşmelerle aynı video odasını kullanıyor; ekip görüşmesi birkaç dakika sonra kesilmiyor.",
        "Bir görüşme yine de ücretsiz herkese açık odada çalışmak zorunda kalırsa, görüşme paneli bunu kimse katılmadan önce söylüyor ve aynı odayı süre sınırı olmayan bir tarayıcı sekmesinde açmayı öneriyor.",
        "Yöneticiler bu ayın video kullanımını entegrasyonlar sayfasında görebiliyor: aylık kotanın ne kadarına karşılık kaç katılımcı görüşmeye katıldı. Hiçbir isim saklanmıyor.",
      ],
      de: [
        "Gruppenbesprechungen und wiederkehrende Gespräche nutzen jetzt denselben Videoraum wie Einzelgespräche — ein Teamgespräch wird nicht mehr nach wenigen Minuten getrennt.",
        "Muss ein Gespräch doch im freien öffentlichen Raum stattfinden, sagt das Besprechungsfenster das, bevor jemand beitritt, und bietet an, denselben Raum in einem Browser-Tab ohne Zeitlimit zu öffnen.",
        "Administratorinnen sehen die Videonutzung des Monats auf der Integrationsseite: wie viele Teilnehmende an einem Gespräch teilgenommen haben, gemessen am monatlichen Kontingent. Es werden keine Namen gespeichert.",
      ],
    },
  },
  {
    version: '0.188.0-beta',
    date: '2026-09-09',
    time: '21:35',
    highlights: {
      en: [
        "A meeting can now be rescheduled, cancelled or deleted instead of being abandoned at the wrong time — a cancelled meeting disappears from the dashboard, the calendar, the subscription feed and the reminder e-mails, and is withdrawn from the calendars it was mirrored to.",
        "Moving a meeting sends the reminder again for the new time, remembers the time it moved from, and asks the invitee to answer again — an acceptance of the old time does not count for the new one.",
        "Deleting a meeting keeps what was written in it: the notes taken and the interaction log entry stay.",
        "Only the person who called the meeting, the mentee's mentor or an administrator may change it; a mentee replies to an invitation rather than moving it.",
      ],
      tr: [
        "Bir toplantı artık yanlış saatte bırakılmak yerine ertelenebiliyor, iptal edilebiliyor ya da silinebiliyor — iptal edilen toplantı panodan, takvimden, abonelik akışından ve hatırlatma e-postalarından düşer ve yansıtıldığı takvimlerden geri çekilir.",
        "Toplantı taşındığında hatırlatma yeni saat için yeniden gönderilir, eski saat kayda geçer ve davetliden yeniden yanıt istenir — eski saate verilen 'katılıyorum' yenisi için sayılmaz.",
        "Toplantıyı silmek, içinde yazılanları silmez: alınan notlar ve etkileşim kaydı yerinde kalır.",
        "Toplantıyı yalnızca onu planlayan kişi, mentee'nin mentoru veya bir yönetici değiştirebilir; mentee toplantıyı taşımaz, davete yanıt verir.",
      ],
      de: [
        "Ein Meeting lässt sich jetzt verschieben, absagen oder löschen, statt zur falschen Zeit stehen zu bleiben — ein abgesagtes Meeting verschwindet aus dem Dashboard, dem Kalender, dem Abonnement-Feed und den Erinnerungs-E-Mails und wird aus den Kalendern zurückgezogen, in die es gespiegelt wurde.",
        "Beim Verschieben wird die Erinnerung für die neue Zeit erneut verschickt, die alte Zeit bleibt festgehalten, und die Zusage wird neu erfragt — eine Zusage zur alten Zeit gilt nicht für die neue.",
        "Das Löschen eines Meetings löscht nicht, was darin geschrieben wurde: Notizen und der Eintrag im Interaktionsprotokoll bleiben erhalten.",
        "Ändern darf ein Meeting nur, wer es angesetzt hat, die Mentorin oder der Mentor des Mentees oder eine Administratorin; ein Mentee antwortet auf die Einladung, statt sie zu verschieben.",
      ],
    },
  },
  {
    version: '0.187.1-beta',
    date: '2026-09-09',
    time: '13:24',
    commit: 'ccde937',
    highlights: {
      en: [
        "Every response now carries a request id, so a problem you report can be traced to the exact request in the server logs.",
      ],
      tr: [
        "Her yanıt artık bir istek kimliği taşıyor; bildirdiğiniz bir sorun sunucu kayıtlarında tam olarak o isteğe kadar izlenebiliyor.",
      ],
      de: [
        "Jede Antwort enthält jetzt eine Anfrage-ID, sodass ein gemeldetes Problem in den Server-Logs genau der betreffenden Anfrage zugeordnet werden kann.",
      ],
    },
  },
  {
    version: '0.187.0-beta',
    date: '2026-09-09',
    time: '13:20',
    commit: '717d151',
    highlights: {
      en: [
        "A company enquiry can now be turned into a real company account with one button. Admin → Company enquiries has a \"Convert to account\" action that creates the company and emails the contact an invitation to set up their own login — the details are prefilled from the enquiry and editable first.",
        "Nobody sets a password for somebody else: the invited contact chooses their own, and if the invitation email cannot be sent the screen says so instead of reporting success.",
        "Converting the same enquiry twice is refused and tells you which company it already became, and a converted enquiry stays in the list with a link to that company.",
        "If the contact already has an invitation waiting, converting again is refused and names the company that invitation is for — so two enquiries from the same person cannot quietly become two companies.",
      ],
      tr: [
        "Bir firma talebi artık tek düğmeyle gerçek bir firma hesabına dönüşüyor. Yönetici → Firma talepleri ekranındaki \"Hesaba dönüştür\" işlemi firmayı oluşturuyor ve ilgili kişiye kendi girişini kurması için davet e-postası gönderiyor; bilgiler talepten dolu geliyor ve göndermeden önce düzeltilebiliyor.",
        "Kimse bir başkası adına şifre belirlemiyor: davet edilen kişi şifresini kendisi seçiyor, davet e-postası gönderilemediyse ekran başarı yazmak yerine bunu açıkça söylüyor.",
        "Aynı talebi ikinci kez dönüştürmek reddediliyor ve hangi firmaya dönüştüğü söyleniyor; dönüştürülmüş talep listede kalıyor ve o firmaya bağlantı veriyor.",
        "İlgili kişiye zaten bekleyen bir davet varsa yeniden dönüştürmek reddediliyor ve davetin hangi firma için olduğu söyleniyor — böylece aynı kişiden gelen iki talep sessizce iki firmaya dönüşmüyor.",
      ],
      de: [
        "Eine Unternehmensanfrage wird jetzt mit einem Klick zu einem echten Unternehmenskonto. Unter Admin → Unternehmensanfragen legt die Aktion \"In Konto umwandeln\" das Unternehmen an und schickt der Kontaktperson eine Einladung, mit der sie ihren Zugang selbst einrichtet — die Angaben sind aus der Anfrage vorbelegt und vorher änderbar.",
        "Niemand setzt ein Passwort für jemand anderen: die eingeladene Person wählt es selbst, und wenn die Einladungsmail nicht versandt werden konnte, sagt der Bildschirm das statt Erfolg zu melden.",
        "Dieselbe Anfrage ein zweites Mal umzuwandeln wird abgelehnt und nennt das bereits angelegte Unternehmen; eine umgewandelte Anfrage bleibt in der Liste und verlinkt darauf.",
        "Wartet für die Kontaktperson schon eine Einladung, wird eine erneute Umwandlung abgelehnt und das Unternehmen genannt, für das die Einladung gilt — zwei Anfragen derselben Person werden so nicht unbemerkt zu zwei Unternehmen.",
      ],
    },
  },
  {
    version: '0.186.0-beta',
    date: '2026-09-09',
    time: '12:57',
    commit: 'e642f20',
    highlights: {
      en: [
        "Announcement e-mails and newsletters now share a monthly recipient allowance per organization, shown on both composers as \"used X of Y this month\".",
        "A broadcast that would cross the allowance is refused in full — never delivered by half. What you wrote is kept as a draft rather than left queued, so nothing goes out later behind your back, and the message says how many recipients are left and when the meter resets.",
        "One-to-one messages, notifications, invitations, password resets and meeting reminders are never counted and keep working even when the allowance is used up.",
      ],
      tr: [
        "Duyuru e-postaları ve bültenler artık kuruluş başına aylık bir alıcı hakkını paylaşıyor; her iki oluşturma ekranında bu ay kaç alıcının kullanıldığı yazıyor.",
        "Hakkı aşacak bir toplu gönderim yarısı gitmiş halde bırakılmaz, tümüyle reddedilir. Yazdığınız içerik kuyrukta bekletilmez, taslak olarak saklanır — böylece haberiniz olmadan sonradan gönderilmez — ve kaç alıcı kaldığı ile sayacın ne zaman sıfırlanacağı yazılır.",
        "Birebir mesajlar, bildirimler, davetler, şifre sıfırlama ve toplantı hatırlatmaları hiçbir zaman sayılmaz; hak tükendiğinde de çalışmaya devam eder.",
      ],
      de: [
        "Ankündigungs-E-Mails und Newsletter teilen sich jetzt ein monatliches Empfängerkontingent pro Organisation, das in beiden Editoren als \"X von Y in diesem Monat verbraucht\" erscheint.",
        "Eine Rundmail, die das Kontingent überschreiten würde, wird vollständig abgelehnt — nie zur Hälfte ausgeliefert. Der Entwurf bleibt erhalten statt in der Warteschlange zu stehen, sodass nichts unbemerkt später hinausgeht; genannt werden die restlichen Empfänger sowie der Zeitpunkt der Zurücksetzung.",
        "Einzelnachrichten, Benachrichtigungen, Einladungen, Passwort-Zurücksetzungen und Terminerinnerungen werden nie gezählt und funktionieren auch bei ausgeschöpftem Kontingent weiter.",
      ],
    },
  },
  {
    version: '0.181.0-beta',
    date: '2026-09-08',
    time: '08:11',
    commit: '2bc8f58',
    highlights: {
      en: [
        "You can change a mentee's mentor in one step: pick the new mentor and a reason. If nothing was logged under the pairing yet the mentor is simply corrected; otherwise it is handed over — closed as \"mentor changed\" rather than completed, and the new mentorship continues on the same pipeline stage.",
      ],
      tr: [
        "Bir mentee'nin mentörünü tek adımda değiştirebilirsin: yeni mentörü ve bir gerekçe seç. Eşleştirmeye henüz hiçbir şey işlenmemişse mentör yalnızca düzeltilir; işlenmişse devredilir — \"tamamlandı\" değil \"mentör değişti\" olarak kapanır ve yeni mentorluk aynı pipeline aşamasından devam eder.",
      ],
      de: [
        "Du kannst den Mentor eines Mentees in einem Schritt wechseln: neuen Mentor und Grund auswählen. Wurde zur Zuordnung noch nichts erfasst, wird der Mentor einfach korrigiert; andernfalls wird übergeben — geschlossen als „Mentor gewechselt“ statt als abgeschlossen, und das neue Mentoring führt dieselbe Pipeline-Stufe fort.",
      ],
    },
  },
  {
    version: '0.180.0-beta',
    date: '2026-09-07',
    time: '21:33',
    commit: '9a4b9e5',
    highlights: {
      en: [
        "Skills are now entered as separate chips: type one and press Enter, or paste a whole list — commas, semicolons and line breaks are all split for you, so a list copied out of your CV no longer arrives as one giant skill.",
        "The field tells you what it did and where it stops: how many skills you have of the 40 allowed, that a paste became N skills, and why an entry that reads like a sentence was not accepted (a skill can be up to 60 characters).",
        "Existing profiles are cleaned up automatically where the list can still be split; long candidate and mentor lists now stay readable on cards, with the full text on hover.",
      ],
      tr: [
        "Beceriler artık ayrı ayrı etiketler olarak giriliyor: birini yaz ve Enter'a bas ya da listenin tamamını yapıştır — virgül, noktalı virgül ve satır sonları senin için bölünür, böylece CV'den kopyalanan liste tek bir dev beceri olarak gelmez.",
        "Alan ne yaptığını ve nerede durduğunu söylüyor: izin verilen 40 becerinin kaçını kullandığın, yapıştırdığın metnin kaç beceriye bölündüğü ve cümleye benzeyen bir girdinin neden kabul edilmediği (bir beceri en fazla 60 karakter).",
        "Mevcut profiller, liste hâlâ bölünebiliyorsa otomatik olarak düzeltiliyor; uzun aday ve mentor listeleri kartlarda artık okunur kalıyor, tam metin ise imleçle görünüyor.",
      ],
      de: [
        "Skills werden jetzt als einzelne Chips erfasst: einen eintippen und Enter drücken — oder eine ganze Liste einfügen. Kommas, Semikolons und Zeilenumbrüche werden für dich getrennt, sodass eine aus dem Lebenslauf kopierte Liste nicht mehr als ein einziger riesiger Skill ankommt.",
        "Das Feld sagt, was es getan hat und wo es aufhört: wie viele der 40 erlaubten Skills belegt sind, in wie viele Skills ein Einfügen aufgeteilt wurde und warum ein Eintrag, der sich wie ein Satz liest, nicht übernommen wurde (ein Skill darf bis zu 60 Zeichen haben).",
        "Bestehende Profile werden automatisch bereinigt, soweit die Liste noch trennbar ist; lange Kandidaten- und Mentorenlisten bleiben auf Karten lesbar, der vollständige Text erscheint beim Überfahren.",
      ],
    },
  },
  {
    version: '0.179.0-beta',
    date: '2026-09-07',
    time: '19:18',
    commit: '6db605a',
    highlights: {
      en: [
        "Pricing is now a page, not a conversation: interncrm.com/pricing lists every plan, band, admin-seat count, overage rate, add-on and published discount, in English, Turkish and German.",
        "The free core is stated as a structure rather than a promise — the only thing we meter is the active matched pair, so mentors and mentees cannot be billed, and the page names the nine capabilities that are never metered at any tier.",
        "Going over your band is deliberately cheaper per pair than the plan itself, and the page publishes the rule behind the rate instead of only the number — so you can check it rather than take our word for it.",
        "Pricing has its own entry in the site menu and the footer again, and the landing page's free-core band links straight to it.",
      ],
      tr: [
        "Fiyatlandırma artık bir sayfa, bir görüşme değil: interncrm.com/pricing tüm paketleri, bantları, yönetici koltuklarını, aşım ücretini, ek paketleri ve ilan edilmiş indirimleri İngilizce, Türkçe ve Almanca listeliyor.",
        "Ücretsiz çekirdek bir vaat değil bir yapı olarak yazıldı — ölçtüğümüz tek şey aktif eşleşmiş çift olduğu için mentor ve mentee faturalanamaz; sayfa hiçbir pakette ölçülmeyen dokuz yeteneği tek tek sayıyor.",
        "Bandı aşmak, çift başına bilinçli olarak paketin kendisinden daha ucuz; sayfa yalnızca rakamı değil ücretin arkasındaki kuralı da yayınlıyor — yani sözümüze güvenmek yerine hesabı kendiniz yapabilirsiniz.",
        "Fiyatlandırma yeniden site menüsünde ve alt bilgide kendi bağlantısına sahip; açılış sayfasındaki ücretsiz çekirdek şeridi de doğrudan oraya gidiyor.",
      ],
      de: [
        "Preise sind jetzt eine Seite und kein Gespräch: interncrm.com/pricing listet jeden Plan, jedes Band, die Admin-Plätze, die Überschreitungsgebühr, alle Zusatzpakete und die veröffentlichten Rabatte — auf Englisch, Türkisch und Deutsch.",
        "Der kostenlose Kern steht als Struktur da, nicht als Versprechen: abgerechnet wird ausschließlich das aktive zusammengeführte Paar, Mentoren und Mentees können also gar nicht abgerechnet werden — und die Seite benennt die neun Funktionen, die in keinem Plan abgerechnet werden.",
        "Ein Paar über dem Band ist bewusst günstiger als der Plan selbst, und die Seite veröffentlicht die Regel hinter der Gebühr statt nur die Zahl — Sie können sie also nachrechnen.",
        "Die Preise haben wieder einen eigenen Eintrag im Seitenmenü und in der Fußzeile, und das Band zum kostenlosen Kern auf der Startseite verlinkt direkt dorthin.",
      ],
    },
  },
  {
    version: '0.178.4-beta',
    date: '2026-09-07',
    time: '18:47',
    commit: '80d3292',
    highlights: {
      en: [
        "The \"View all interactions\" link on the mentor dashboard is now translated into Turkish and German, like the rest of the page.",
        "The mobile menu open and close buttons are announced in your own language by screen readers, on every page.",
      ],
      tr: [
        "Mentor panosundaki \"Tüm etkileşimleri gör\" bağlantısı artık sayfanın kalanı gibi Türkçe ve Almanca görünüyor.",
        "Mobil menüyü açma ve kapatma düğmeleri, her sayfada ekran okuyucular tarafından kendi dilinizde okunuyor.",
      ],
      de: [
        "Der Link \"Alle Interaktionen ansehen\" im Mentor-Dashboard ist jetzt wie der Rest der Seite auf Türkisch und Deutsch übersetzt.",
        "Die Schaltflächen zum Öffnen und Schließen des mobilen Menüs werden auf jeder Seite in deiner Sprache vorgelesen.",
      ],
    },
  },
  {
    version: '0.178.2-beta',
    date: '2026-09-07',
    time: '18:47',
    commit: '93708d2',
    highlights: {
      en: [
        "The board's column limit — the count that turns amber when candidates pile up in a stage — is now yours to set: one number for the whole board under Settings, or a different limit for each stage next to its service level.",
        "A stage can be exempted with a 0, and setting the board number to 0 switches the warnings off completely. A first-contact column is meant to be deep, and nothing about the warning ever blocked a move.",
        "If every column is over its limit the board now says so once, with a link to change it, instead of turning all thirteen columns amber — and a column's warning tells you which limit it passed.",
      ],
      tr: [
        "Panodaki sütun limiti — bir aşamada adaylar biriktiğinde turuncuya dönen sayaç — artık senin belirlediğin bir sayı: Ayarlar'dan pano için tek bir değer ya da her aşamanın hizmet seviyesinin yanında ona özel bir limit.",
        "Bir aşamayı 0 yazarak muaf tutabilirsin; pano sayısını 0 yapmak uyarıları tamamen kapatır. İlk temas sütununun derin olması normaldir ve bu uyarı hiçbir zaman bir kartın taşınmasını engellemedi.",
        "Her sütun limitinin üzerindeyse pano artık on üç sütunu birden turuncuya boyamak yerine bunu tek bir satırda söylüyor ve limiti değiştireceğin yere bağlantı veriyor — ayrıca bir sütunun uyarısı hangi limiti aştığını yazıyor.",
      ],
      de: [
        "Das Spaltenlimit des Boards — die Zahl, die bernsteinfarben wird, wenn sich Kandidaten in einer Phase stauen — legst du jetzt selbst fest: eine Zahl für das ganze Board in den Einstellungen oder ein eigenes Limit je Phase, direkt neben deren Service-Level.",
        "Eine Phase lässt sich mit einer 0 ausnehmen, und eine 0 als Board-Zahl schaltet die Warnungen vollständig ab. Eine Erstkontakt-Spalte darf tief sein, und die Warnung hat noch nie einen Phasenwechsel blockiert.",
        "Liegt jede Spalte über ihrem Limit, sagt das Board das jetzt einmal — mit einem Link zum Ändern — statt alle dreizehn Spalten bernsteinfarben zu färben. Und die Warnung einer Spalte nennt das Limit, das sie überschritten hat.",
      ],
    },
  },
  {
    version: '0.178.1-beta',
    date: '2026-09-07',
    time: '18:47',
    commit: '0859f0f',
    highlights: {
      en: [
        "The analytics screen no longer produces failed requests and console errors when the premium reporting tier is off, and says in one panel that cohort comparison, source conversion and the cross-program benchmark belong to that tier.",
      ],
      tr: [
        "Premium raporlama katmanı kapalıyken analitik ekranı artık başarısız istek ve konsol hatası üretmiyor; cohort karşılaştırması, kaynak dönüşümü ve programlar arası kıyaslamanın bu katmana dahil olduğunu tek bir panelde söylüyor.",
      ],
      de: [
        "Die Analytik-Seite erzeugt bei abgeschalteter Premium-Berichtsebene keine fehlgeschlagenen Anfragen und Konsolenfehler mehr und erklärt in einem einzigen Hinweis, dass Cohort-Vergleich, Quellen-Konversion und der programmübergreifende Benchmark zu dieser Ebene gehören.",
      ],
    },
  },
  {
    version: '0.178.0-beta',
    date: '2026-09-07',
    time: '13:39',
    commit: '316077b',
    highlights: {
      en: [
        "A release note can now carry a small screenshot, or a short clip, of the screen that changed.",
      ],
      tr: [
        "Sürüm notları artık değişen ekranın küçük bir görüntüsünü ya da kısa bir klibini taşıyabiliyor.",
      ],
      de: [
        "Eine Release-Notiz kann jetzt einen kleinen Screenshot oder einen kurzen Clip des geänderten Bildschirms zeigen.",
      ],
    },
    media: {
      poster: "release-media/release-note-media.png",
      alt: {
        en: "A release note on the release notes page, with a small framed screenshot under its highlight.",
        tr: "Sürüm notları sayfasındaki bir sürüm notu; öne çıkan maddesinin altında çerçeveli küçük bir ekran görüntüsü var.",
        de: "Eine Release-Notiz auf der Release-Notes-Seite, mit einem kleinen gerahmten Screenshot unter ihrem Highlight.",
      },
      width: 640,
      height: 246,
    },
  },
  {
    version: '0.177.1-beta',
    date: '2026-09-07',
    time: '13:36',
    commit: '197fd3c',
    highlights: {
      en: [
        "Green, amber and red buttons and unread-count badges are a shade darker, so their white labels now meet the contrast level WCAG AA requires — in bright sunlight too.",
        "The language tag on candidate cards was too faint to read in either light or dark mode and is now legible in both.",
        "The completed-stage check mark in your progress tracker is easier to make out.",
      ],
      tr: [
        "Yeşil, turuncu ve kırmızı düğmeler ile okunmamış sayaç rozetleri bir ton koyulaştı; üzerlerindeki beyaz yazılar artık WCAG AA'nın istediği kontrastı sağlıyor — güneş altında da.",
        "Aday kartlarındaki dil etiketi hem açık hem koyu temada okunamayacak kadar soluktu; artık ikisinde de okunuyor.",
        "İlerleme takipçinizde tamamlanan aşamayı gösteren onay işareti daha belirgin.",
      ],
      de: [
        "Grüne, orangefarbene und rote Schaltflächen sowie die Zähler für Ungelesenes sind eine Stufe dunkler — ihre weiße Schrift erreicht damit den von WCAG AA geforderten Kontrast, auch bei hellem Sonnenlicht.",
        "Die Sprachmarkierung auf Kandidatenkarten war im hellen wie im dunklen Modus zu blass und ist jetzt in beiden lesbar.",
        "Das Häkchen für abgeschlossene Phasen in der Fortschrittsanzeige ist deutlicher zu erkennen.",
      ],
    },
  },
  {
    version: '0.177.0-beta',
    date: '2026-09-07',
    time: '13:36',
    commit: '11b789a',
    highlights: {
      en: [
        "Links to the public demo now say which button you came from, so we can tell which one is worth keeping — and the click is only measured if you accepted analytics cookies.",
      ],
      tr: [
        "Herkese açık demoya giden bağlantılar artık hangi düğmeden geldiğinizi belirtiyor; böylece hangisinin işe yaradığını görebiliyoruz — tıklama yalnızca analiz çerezlerini kabul ettiyseniz ölçülüyor.",
      ],
      de: [
        "Links zur öffentlichen Demo geben jetzt an, von welcher Schaltfläche Sie kommen — so lässt sich erkennen, welche wirklich funktioniert; gemessen wird der Klick nur, wenn Sie Analyse-Cookies akzeptiert haben.",
      ],
    },
  },
  {
    version: '0.176.0-beta',
    date: '2026-09-07',
    time: '13:36',
    commit: '512b319',
    highlights: {
      en: [
        "Your mentee list has a search box: type part of a name, e-mail address or university to find someone instantly.",
        "Filter the mentee list by mentorship status (active or completed) and by pipeline stage, and save a filter combination you use often.",
        "The mentor board has the same search box — non-matching cards disappear and each column's count updates with them.",
        "Searching ignores accents, so \"Sahin\" finds \"Şahin\" and \"Muller\" finds \"Müller\".",
        "Dormant first contacts are still findable by name: if your search only matches someone the dormant filter is hiding, the screen offers to show them instead of claiming nobody matched.",
      ],
      tr: [
        "Mentee listenize arama kutusu eklendi: bir ismin, e-posta adresinin veya üniversitenin bir parçasını yazarak aradığınız kişiyi anında bulun.",
        "Mentee listesini mentorluk durumuna (aktif veya tamamlandı) ve pipeline aşamasına göre süzebilir, sık kullandığınız filtre bileşimini kaydedebilirsiniz.",
        "Mentor panosunda da aynı arama kutusu var — eşleşmeyen kartlar kaybolur ve sütun sayıları buna göre güncellenir.",
        "Arama Türkçe harfleri görmezden gelir: \"Sahin\" yazınca \"Şahin\", \"Isik\" yazınca \"Işık\" bulunur.",
        "Pasif ilk temaslar isimle hâlâ bulunabilir: aramanız yalnızca pasif filtresinin gizlediği birine uyuyorsa, ekran \"eşleşme yok\" demek yerine onu göstermeyi teklif eder.",
      ],
      de: [
        "Ihre Mentee-Liste hat ein Suchfeld: Geben Sie einen Teil eines Namens, einer E-Mail-Adresse oder einer Hochschule ein, um jemanden sofort zu finden.",
        "Filtern Sie die Mentee-Liste nach Mentoring-Status (aktiv oder abgeschlossen) und nach Pipeline-Phase — und speichern Sie eine Filterkombination, die Sie häufig nutzen.",
        "Das Mentor-Board hat dasselbe Suchfeld — nicht passende Karten verschwinden, und die Anzahl je Spalte wird mit ihnen aktualisiert.",
        "Die Suche ignoriert Akzente: \"Muller\" findet \"Müller\" und \"Sahin\" findet \"Şahin\".",
        "Inaktive Erstkontakte bleiben über die Namenssuche erreichbar: Wenn Ihre Suche nur auf jemanden passt, den der Inaktiv-Filter ausblendet, bietet der Bildschirm an, ihn anzuzeigen, statt zu behaupten, es gäbe keine Treffer.",
      ],
    },
  },
  {
    version: '0.175.1-beta',
    date: '2026-09-07',
    time: '13:36',
    commit: '1a6cdfe',
    highlights: {
      en: [
        "Admins can now see and change the monthly AI call limit on the system settings page — until now it could only be changed through the API. The limit counts calls across the whole installation, which the field explains.",
        "The per-organisation pipeline stage editor is fully translated into Turkish and German, including the paid-plan notice and its save and reset messages.",
        "The system settings page now says when a save failed instead of looking as if it had worked.",
      ],
      tr: [
        "Yöneticiler aylık AI çağrı sınırını artık sistem ayarları sayfasından görebiliyor ve değiştirebiliyor — bugüne kadar yalnızca API üzerinden değiştirilebiliyordu. Sınırın kurulumun tamamı için sayıldığı da alanın açıklamasında yazıyor.",
        "Organizasyon bazlı pipeline aşama editörü, ücretli plan uyarısı ile kaydetme ve sıfırlama mesajları dahil olmak üzere tamamen Türkçe ve Almanca.",
        "Sistem ayarları sayfası, kaydetme başarısız olduğunda bunu artık söylüyor — eskiden kaydedilmiş gibi görünüyordu.",
      ],
      de: [
        "Administratoren können das monatliche KI-Aufrufkontingent jetzt auf der Seite mit den Systemeinstellungen sehen und ändern — bisher war das nur über die API möglich. Dass das Kontingent für die gesamte Installation gilt, erklärt das Feld selbst.",
        "Der Editor für die Pipeline-Phasen einer Organisation ist vollständig auf Türkisch und Deutsch verfügbar, samt Hinweis zum kostenpflichtigen Plan sowie den Speicher- und Zurücksetzen-Meldungen.",
        "Die Seite mit den Systemeinstellungen sagt jetzt, wenn ein Speichern fehlgeschlagen ist, statt erfolgreich zu wirken.",
      ],
    },
  },
  {
    version: '0.175.0-beta',
    date: '2026-09-07',
    time: '13:32',
    commit: '1b01d02',
    highlights: {
      en: [
        "If a mentorship is not working for you, you can now ask the programme team for a different mentor straight from your portal — pick a reason, add a note if you want, and your current mentorship keeps running normally until the team decides.",
        "Your current mentor is never shown your reason or your note. Once a new mentor is in place they are simply told the mentorship has ended.",
        "Admins see re-match requests at the top of the mentorship request queue, with the current mentor and the stated reason, and can filter to just those — plus a running count of how many mentorships ended in a re-match.",
      ],
      tr: [
        "Bir mentorluk sana uymuyorsa artık portalından doğrudan program ekibinden farklı bir mentor isteyebilirsin — bir sebep seç, istersen not ekle; ekip karar verene kadar mevcut mentorluğun normal şekilde devam eder.",
        "Mevcut mentoruna gerekçen de notun da hiçbir zaman gösterilmez. Yeni mentor atandığında ona yalnızca mentorluğun sona erdiği bildirilir.",
        "Yöneticiler yeniden eşleşme taleplerini mentorluk talep kuyruğunun en üstünde, mevcut mentor ve belirtilen sebeple birlikte görür, yalnızca onları filtreleyebilir ve kaç mentorluğun yeniden eşleşmeyle bittiğini takip edebilir.",
      ],
      de: [
        "Wenn ein Mentoring für dich nicht funktioniert, kannst du jetzt direkt aus deinem Portal einen anderen Mentor beim Programmteam anfragen — Grund wählen, optional eine Notiz ergänzen; dein aktuelles Mentoring läuft bis zur Entscheidung ganz normal weiter.",
        "Deinem aktuellen Mentor werden weder dein Grund noch deine Notiz gezeigt. Sobald ein neuer Mentor feststeht, erfährt er lediglich, dass das Mentoring beendet ist.",
        "Admins sehen Neu-Matching-Anfragen ganz oben in der Warteschlange — mit aktuellem Mentor und angegebenem Grund —, können danach filtern und sehen, wie viele Mentorings mit einem Neu-Matching endeten.",
      ],
    },
  },
  {
    version: '0.173.0-beta',
    date: '2026-09-07',
    time: '12:04',
    highlights: {
      en: [
        "Pricing now has its own entry in the site menu — on desktop and on a phone — and in the footer, so the price is one click from any public page.",
        "The landing page carries a dedicated free-core band: mentors and mentees stay free, with no card and no seat count, and it links straight to the pricing details.",
      ],
      tr: [
        "Fiyatlandırma artık site menüsünde — masaüstünde ve telefonda — ve alt bilgide kendi bağlantısına sahip; böylece fiyat her genel sayfadan bir tık uzakta.",
        "Açılış sayfasına ayrı bir \"ücretsiz çekirdek\" şeridi eklendi: mentor ve mentee tarafı ücretsiz kalıyor, kart ve koltuk sayısı yok; şerit doğrudan fiyat ayrıntılarına bağlanıyor.",
      ],
      de: [
        "Die Preise haben jetzt einen eigenen Eintrag im Seitenmenü — am Desktop und am Telefon — und in der Fußzeile, sodass der Preis von jeder öffentlichen Seite einen Klick entfernt ist.",
        "Die Startseite trägt ein eigenes Band zum kostenlosen Kern: Mentoren und Mentees bleiben kostenlos, ohne Karte und ohne Platzzählung, und es verlinkt direkt auf die Preisdetails.",
      ],
    },
  },
  {
    version: '0.172.3-beta',
    date: '2026-09-07',
    time: '12:04',
    commit: '5774cad',
    highlights: {
      en: [
        "The career newsletter now carries your organisation's name, logo and accent colour, like every other e-mail the app sends. Readers who belong to no organisation keep the standard look.",
        "The white-label card under Organizations no longer claims branding is waiting to be switched on — it says where your branding actually appears, and the one place it does not yet.",
      ],
      tr: [
        "Kariyer bülteni artık uygulamanın gönderdiği diğer tüm e-postalar gibi kurumunuzun adını, logosunu ve vurgu rengini taşıyor. Hiçbir kuruma bağlı olmayan okuyucular standart görünümü almayı sürdürüyor.",
        "Organizasyonlar sayfasındaki beyaz etiket kartı artık markanın devreye alınmayı beklediğini söylemiyor; markanızın gerçekte nerede göründüğünü ve henüz görünmediği tek yeri yazıyor.",
      ],
      de: [
        "Der Karriere-Newsletter trägt jetzt Namen, Logo und Akzentfarbe eurer Organisation — wie jede andere E-Mail der App. Leser ohne Organisation behalten das Standard-Erscheinungsbild.",
        "Die White-Label-Karte unter Organisationen behauptet nicht länger, das Branding warte noch auf die Freischaltung: Sie nennt, wo euer Branding tatsächlich erscheint, und die eine Stelle, wo noch nicht.",
      ],
    },
  },
  {
    version: '0.172.2-beta',
    date: '2026-09-07',
    time: '11:44',
    commit: '5047513',
    highlights: {
      en: [
        "When an assignment is refused, the reason is shown — including which plan limit you hit and that upgrading lifts it.",
      ],
      tr: [
        "Bir atama reddedildiğinde gerekçesi gösteriliyor — hangi plan sınırına takıldığınız ve planı yükseltmenin bunu açtığı dahil.",
      ],
      de: [
        "Wird eine Zuweisung abgelehnt, wird der Grund angezeigt — auch, welche Plangrenze erreicht ist und dass ein Upgrade sie aufhebt.",
      ],
    },
  },
  {
    version: '0.172.1-beta',
    date: '2026-09-07',
    time: '11:04',
    commit: '0e74340',
    highlights: {
      en: [
        "A candidate can no longer end up with two mentors at once by accident: an invitation link that pre-selects a candidate who already has a mentor now creates nothing instead of quietly adding a second mentorship, and it no longer tells the candidate they were connected to someone they were not.",
        "Merging two records for the same person is refused when each one has a different active mentor — it names both mentors and asks you to close one of the two mentorships first, rather than silently deciding for you which mentor is the real one.",
        "Assignment refusals are now shown in your own language instead of an English message from the server, and admins can check whether any candidate already ended up with more than one active mentor.",
      ],
      tr: [
        "Bir aday artık kazara aynı anda iki mentöre sahip olamıyor: zaten mentörü olan bir adayı ön-seçen bir davet bağlantısı, sessizce ikinci bir mentorluk eklemek yerine hiçbir şey oluşturmuyor ve adaya bağlanmadığı biriyle bağlandığını söylemiyor.",
        "Aynı kişiye ait iki kaydın birleştirilmesi, her birinin farklı bir aktif mentörü varsa reddediliyor — hangi mentörün gerçek olduğuna sizin yerinize karar vermek yerine iki mentörün adını veriyor ve önce mentorluklardan birini kapatmanızı istiyor.",
        "Atama ret mesajları artık sunucudan gelen İngilizce metin yerine kendi dilinizde gösteriliyor ve yöneticiler herhangi bir adayın birden fazla aktif mentöre sahip olup olmadığını kontrol edebiliyor.",
      ],
      de: [
        "Ein Kandidat kann nicht mehr versehentlich zwei Mentoren gleichzeitig haben: Ein Einladungslink, der einen Kandidaten mit bereits vorhandenem Mentor vorauswählt, legt jetzt nichts an, statt still eine zweite Mentorschaft hinzuzufügen — und teilt dem Kandidaten nicht mehr mit, er sei mit jemandem verbunden, mit dem er es nicht ist.",
        "Das Zusammenführen zweier Datensätze derselben Person wird abgelehnt, wenn beide einen unterschiedlichen aktiven Mentor haben — es nennt beide Mentoren und bittet dich, zuerst eine der beiden Mentorschaften zu schließen, statt still für dich zu entscheiden, welcher Mentor der richtige ist.",
        "Ablehnungen bei der Zuweisung erscheinen jetzt in deiner Sprache statt als englische Servermeldung, und Admins können prüfen, ob ein Kandidat doch mehr als einen aktiven Mentor bekommen hat.",
      ],
    },
  },
  {
    version: '0.171.0-beta',
    date: '2026-09-07',
    time: '10:38',
    commit: '5c07895',
    highlights: {
      en: [
        "Your account page now lists every browser that receives push notifications — \"Chrome on Android\", when it was added and when it was last seen — with the one you are using marked.",
        "You can revoke a single browser instead of turning notifications off everywhere.",
        "A browser can also drop off the list on its own when its subscription expires, and the page says so rather than pretending you revoked it.",
        "If push notifications are switched off on the server, the browsers you granted are still listed so you can revoke them — the page says nothing is being delivered instead of showing you an empty screen.",
      ],
      tr: [
        "Hesap sayfan artık anlık bildirim alan her tarayıcıyı listeliyor — \"Chrome on Android\", ne zaman eklendiği ve en son ne zaman görüldüğü — kullandığın tarayıcı işaretli olarak.",
        "Bildirimleri her yerde kapatmak yerine tek bir tarayıcıyı kaldırabilirsin.",
        "Bir tarayıcının aboneliği kendiliğinden de sona erebilir; sayfa bunu, sen kaldırmışsın gibi göstermek yerine olduğu gibi söylüyor.",
        "Sunucuda anlık bildirim kapalıysa izin verdiğin tarayıcılar yine de listelenir ve kaldırılabilir — sayfa boş bir ekran göstermek yerine gönderim yapılmadığını söyler.",
      ],
      de: [
        "Deine Kontoseite listet jetzt jeden Browser auf, der Push-Benachrichtigungen erhält — \"Chrome on Android\", wann er hinzugefügt und wann er zuletzt gesehen wurde — der gerade genutzte ist markiert.",
        "Du kannst einen einzelnen Browser widerrufen, statt Benachrichtigungen überall abzuschalten.",
        "Ein Browser kann auch von selbst aus der Liste verschwinden, wenn sein Abonnement abläuft — die Seite sagt das, statt einen Widerruf durch dich vorzutäuschen.",
        "Sind Push-Benachrichtigungen auf dem Server abgeschaltet, werden die von dir freigegebenen Browser trotzdem aufgelistet und lassen sich widerrufen — die Seite sagt, dass nichts zugestellt wird, statt eine leere Ansicht zu zeigen.",
      ],
    },
  },
  {
    version: '0.170.0-beta',
    date: '2026-09-07',
    time: '10:27',
    commit: '94911c0',
    highlights: {
      en: [
        "Programme costs and placement value can now be recorded, and the ROI figures show every step of the calculation.",
      ],
      tr: [
        "Program maliyetleri ve yerleştirme değeri artık kaydedilebiliyor; yatırım getirisi rakamları hesabın her adımını gösteriyor.",
      ],
      de: [
        "Programmkosten und Vermittlungswert lassen sich jetzt erfassen, und die ROI-Zahlen zeigen jeden Rechenschritt.",
      ],
    },
  },
  {
    version: '0.169.1-beta',
    date: '2026-09-07',
    time: '10:04',
    commit: 'dd8993e',
    highlights: {
      en: [
        "Messages you exchange in the app now count as contact: a mentee you have been messaging is no longer flagged \"No recent contact\", and the mentee card's \"last contact\" counts from your last message as well as from a logged interaction.",
        "The daily reminder email and the weekly digest use the same rule, so they no longer chase you about mentees you are already talking to.",
        "Group chats are treated as the broadcasts they are: another person's group message is not contact with you — but a mentee posting in a group themselves counts, because it shows they are still there.",
      ],
      tr: [
        "Uygulama içindeki yazışmalar artık temas sayılıyor: mesajlaştığınız bir mentee'ye artık \"Yakın zamanda temas yok\" denmiyor ve mentee kartındaki \"son temas\", etkileşim kaydı kadar son mesajınızdan da sayılıyor.",
        "Günlük hatırlatma e-postası ve haftalık özet aynı kuralı kullanıyor; hâlihazırda konuştuğunuz mentee'ler için sizi artık sıkıştırmıyorlar.",
        "Grup sohbetleri olduğu gibi, yani bir yayın olarak değerlendiriliyor: başkasının grup mesajı sizinle temas değildir — ama mentee'nin gruba kendi yazdığı mesaj sayılır, çünkü orada olduğunu gösterir.",
      ],
      de: [
        "Nachrichten in der App zählen jetzt als Kontakt: Ein Mentee, mit dem Sie geschrieben haben, wird nicht mehr mit \"Kein Kontakt in letzter Zeit\" markiert, und der \"letzte Kontakt\" auf der Mentee-Karte zählt auch ab Ihrer letzten Nachricht, nicht nur ab einem erfassten Kontakt.",
        "Die tägliche Erinnerungs-E-Mail und die Wochenübersicht verwenden dieselbe Regel und mahnen Sie deshalb nicht mehr zu Mentees, mit denen Sie ohnehin im Gespräch sind.",
        "Gruppenchats werden als das behandelt, was sie sind — eine Rundnachricht: Die Gruppennachricht einer anderen Person ist kein Kontakt mit Ihnen. Schreibt ein Mentee selbst in eine Gruppe, zählt das dagegen, denn es zeigt, dass er noch da ist.",
      ],
    },
  },
  {
    version: '0.169.0-beta',
    date: '2026-09-07',
    time: '08:10',
    commit: 'd88c140',
    highlights: {
      en: [
        "Mentees can start their own project from the portal and fully manage it — they own what they create, and the project starts private.",
        "Whoever owns a project can now manage it, whatever their role: the member list, the project to-dos and every field are the owner's.",
      ],
      tr: [
        "Mentee'ler portaldan kendi projesini başlatıp baştan sona yönetebiliyor — açtığı projenin sahibi kendisi olur ve proje gizli başlar.",
        "Bir projenin sahibi, rolü ne olursa olsun onu yönetiyor: üye listesi, proje yapılacakları ve tüm alanlar sahibin.",
      ],
      de: [
        "Mentees starten ihr eigenes Projekt jetzt selbst im Portal und verwalten es vollständig — wer es anlegt, besitzt es, und das Projekt startet privat.",
        "Wer ein Projekt besitzt, verwaltet es auch — unabhängig von der Rolle: Mitgliederliste, To-dos und alle Felder gehören dem Owner.",
      ],
    },
  },
  {
    version: '0.168.3-beta',
    date: '2026-09-07',
    time: '07:06',
    commit: '316ebda',
    highlights: {
      en: [
        "Pipeline stage names are shown in your own language again, even for organizations whose stages were saved through the stage editor.",
        "A mentor's profile now has the same \"send a message\" and \"view as this user\" shortcuts as a candidate's.",
      ],
      tr: [
        "Pipeline aşama adları yeniden kendi dilinizde görünüyor — aşama düzenleyicisinden kaydedilmiş kurumlarda da.",
        "Mentor profilinden doğrudan mesaj gönderebilir ve o kullanıcı gibi girebilirsiniz.",
      ],
      de: [
        "Pipeline-Phasennamen erscheinen wieder in deiner eigenen Sprache — auch bei Organisationen, deren Phasen über den Phasen-Editor gespeichert wurden.",
        "Das Mentor-Profil bietet nun die gleichen Verknüpfungen \"Nachricht senden\" und \"Als dieser Nutzer ansehen\" wie ein Kandidatenprofil.",
      ],
    },
  },
  {
    version: '0.168.1-beta',
    date: '2026-09-07',
    time: '04:50',
    commit: '85f9d40',
    highlights: {
      en: [
        "Applications that a mentor declined no longer linger as accounts nobody owns: they are marked as orphan applicants on the candidate list and can be filtered out of it.",
        "The data-retention page now lists every orphan applicant account with the date it applied, who declined it and how many days remain before it is anonymised automatically — so you can always see what will be removed before anything is.",
        "Each of those rows can be erased on the spot, or rescued by sending the applicant a set-password link if the decline was a mistake — while that link is live the account is held back from the automatic clean-up, and the row says so.",
      ],
      tr: [
        "Mentorun reddettiği başvurular artık sahipsiz hesap olarak ortalıkta kalmıyor: aday listesinde \"sahipsiz başvuru\" olarak işaretleniyor ve tek tuşla süzülebiliyor.",
        "Veri saklama sayfası her sahipsiz başvuru hesabını başvuru tarihi, reddeden mentor ve otomatik anonimleştirmeye kaç gün kaldığıyla listeliyor — yani hiçbir şey silinmeden önce neyin silineceğini görebiliyorsunuz.",
        "Bu satırlardaki hesabı oradan hemen silebilir ya da karar yanlışsa başvurana şifre belirleme bağlantısı göndererek kurtarabilirsiniz — bağlantı geçerli olduğu sürece hesap otomatik temizliğe girmez ve satır bunu söyler.",
      ],
      de: [
        "Von Mentoren abgelehnte Bewerbungen bleiben nicht länger als herrenlose Konten zurück: In der Kandidatenliste sind sie als verwaiste Bewerbungen gekennzeichnet und lassen sich gezielt herausfiltern.",
        "Die Aufbewahrungsseite listet jetzt jedes verwaiste Bewerberkonto mit Bewerbungsdatum, ablehnendem Mentor und den verbleibenden Tagen bis zur automatischen Anonymisierung — Sie sehen also immer vorher, was entfernt wird.",
        "Jede dieser Zeilen lässt sich direkt löschen — oder retten, indem Sie der Bewerberin oder dem Bewerber einen Link zum Passwort-Setzen schicken, falls die Ablehnung ein Fehler war; solange dieser Link gültig ist, bleibt das Konto von der automatischen Bereinigung ausgenommen, und die Zeile weist darauf hin.",
      ],
    },
  },
  {
    version: '0.168.0-beta',
    date: '2026-09-07',
    time: '04:50',
    commit: '1530ff2',
    highlights: {
      en: [
        "Your account page now has an \"Account access history\": if support staff ever signed in to your account to help with a problem, you can see who it was, when, how long they stayed and why.",
        "The list is permanent and read-only — nobody, not even an administrator, can remove a line from it, and when it is long enough to be paged it tells you how many entries there are in total.",
        "When nobody has ever entered your account, the card says so plainly.",
        "A visit that has not been closed yet is described as exactly that — the card never tells you a session ended when it may still be going on.",
      ],
      tr: [
        "Hesap sayfana \"Hesap erişim geçmişi\" eklendi: destek ekibinden biri bir sorununu çözmek için hesabına giriş yaptıysa kimin girdiğini, ne zaman, ne kadar süreyle ve hangi gerekçeyle girdiğini görebilirsin.",
        "Liste kalıcı ve salt okunur — yöneticiler dahil hiç kimse bu listeden bir satır silemez; liste sayfalanacak kadar uzunsa toplamda kaç kayıt olduğunu da söyler.",
        "Hesabına hiç kimse girmemişse kart bunu açıkça söylüyor.",
        "Henüz kapatılmamış bir ziyaret tam olarak öyle anlatılır — kart, sürüyor olabilecek bir oturum için \"sona erdi\" demez.",
      ],
      de: [
        "Deine Kontoseite hat jetzt einen \"Zugriffsverlauf\": Wenn sich Support-Mitarbeitende jemals in deinem Konto angemeldet haben, um ein Problem zu lösen, siehst du, wer das war, wann, wie lange und warum.",
        "Die Liste ist dauerhaft und schreibgeschützt — niemand, auch keine Administratorin und kein Administrator, kann eine Zeile daraus entfernen; ist sie lang genug für eine Seitenaufteilung, nennt sie zusätzlich die Gesamtzahl der Einträge.",
        "Hat noch nie jemand dein Konto betreten, sagt die Karte das klar und deutlich.",
        "Ein Besuch, der noch nicht beendet wurde, wird genau so beschrieben — die Karte behauptet nie, eine Sitzung sei beendet, wenn sie noch laufen könnte.",
      ],
    },
  },
  {
    version: '0.167.3-beta',
    date: '2026-09-07',
    time: '04:36',
    commit: '06a7279',
    highlights: {
      en: [
        "Long company names, addresses, industries, logo URLs and to-do titles now stop at the field's limit with a clear message, instead of failing with \"Internal server error\" — or, when adding a to-do, failing with no message at all.",
      ],
      tr: [
        "Uzun şirket adları, adresler, sektörler, logo adresleri ve yapılacak başlıkları artık \"Internal server error\" ile düşmek yerine alanın sınırında anlaşılır bir uyarıyla duruyor — yapılacak eklerken hiçbir şey söylemeden başarısız olma durumu da bitti.",
      ],
      de: [
        "Lange Firmennamen, Adressen, Branchen, Logo-Adressen und Aufgabentitel stoppen jetzt mit einem verständlichen Hinweis an der Feldgrenze, statt mit „Internal server error“ zu scheitern — und beim Hinzufügen einer Aufgabe scheitert nichts mehr kommentarlos.",
      ],
    },
  },
  {
    version: '0.167.2-beta',
    date: '2026-09-07',
    time: '04:35',
    commit: '1777d3b',
    highlights: {
      en: [
        "Setting a candidate to the stage they are already in no longer writes a history entry — and no longer restarts their \"days in stage\" counter.",
      ],
      tr: [
        "Bir adayı zaten bulunduğu aşamaya almak artık geçmişe kayıt düşmüyor ve \"aşamada geçen gün\" sayacını yeniden başlatmıyor.",
      ],
      de: [
        "Wird eine Kandidatin auf die Stufe gesetzt, in der sie bereits ist, entsteht kein Verlaufseintrag mehr — und der Zähler \"Tage in der Stufe\" beginnt nicht von vorn.",
      ],
    },
  },
  {
    version: '0.167.0-beta',
    date: '2026-09-07',
    time: '04:35',
    commit: '0313c22',
    highlights: {
      en: [
        "Notifications no longer pile up forever: read ones older than the retention window are removed each night, while unread ones — and anything from the last 30 days — always stay.",
        "Administrators can set how long the notification history is kept, in days, on the settings page (0 keeps it forever).",
        "The notifications page now has a search box that filters your history as you type.",
        "The notification search now explains what it can search — notifications that carry their own text, such as announcements — instead of silently returning nothing.",
      ],
      tr: [
        "Bildirimler artık sonsuza kadar birikmiyor: saklama süresinden eski olan okunmuş bildirimler her gece siliniyor; okunmamış olanlar ve son 30 güne ait olanlar her hâlükârda kalıyor.",
        "Yöneticiler bildirim geçmişinin kaç gün saklanacağını ayarlar sayfasından belirleyebiliyor (0 girilirse hiç silinmiyor).",
        "Bildirimler sayfasına, yazdıkça geçmişi süzen bir arama kutusu eklendi.",
        "Bildirim araması artık neyi arayabildiğini açıklıyor: kendi metnini taşıyan bildirimleri, örneğin duyuruları — sessizce boş sonuç dönmek yerine.",
      ],
      de: [
        "Benachrichtigungen sammeln sich nicht mehr endlos an: gelesene Benachrichtigungen, die älter als die Aufbewahrungsfrist sind, werden jede Nacht gelöscht — ungelesene und alles aus den letzten 30 Tagen bleiben immer erhalten.",
        "Administratoren legen auf der Einstellungsseite fest, wie viele Tage der Benachrichtigungsverlauf aufbewahrt wird (0 bewahrt ihn dauerhaft auf).",
        "Die Benachrichtigungsseite hat jetzt ein Suchfeld, das den Verlauf beim Tippen filtert.",
        "Die Benachrichtigungssuche erklärt jetzt, was sie durchsuchen kann — Benachrichtigungen mit eigenem Text, etwa Ankündigungen — statt kommentarlos nichts zurückzugeben.",
      ],
    },
  },
  {
    version: '0.166.0-beta',
    date: '2026-09-07',
    time: '02:44',
    commit: '3e888c0',
    highlights: {
      en: [
        "Mentor board cards now show how long each mentee has been in their current stage, and turn red when the stage is past its deadline.",
        "The same clock appears on your mentee list and on a mentee's detail page.",
        "Hired candidates, finished mentorships and people you have agreed to write to later never show as late.",
        "Mentees can see how long they have been at their current stage, what comes next, and — when there is one — the date their mentor is working towards.",
      ],
      tr: [
        "Mentor panosundaki kartlar artık her mentee'nin mevcut aşamada kaç gündür beklediğini gösteriyor; aşamanın son tarihi geçtiğinde kırmızıya dönüyor.",
        "Aynı sayaç mentee listende ve mentee detay sayfasında da var.",
        "İşe alınanlar, tamamlanmış mentorluklar ve \"sonra yazacağız\" dediğiniz kişiler hiçbir zaman gecikmiş görünmüyor.",
        "Mentee'ler bulundukları aşamada kaç gündür olduklarını, sırada ne olduğunu ve varsa mentörlerinin hedeflediği tarihi görebiliyor.",
      ],
      de: [
        "Karten auf dem Mentor-Board zeigen jetzt, wie lange ein Mentee schon in seiner aktuellen Phase ist — rot, sobald die Frist der Phase abgelaufen ist.",
        "Dieselbe Anzeige gibt es in deiner Mentee-Liste und auf der Detailseite eines Mentees.",
        "Eingestellte Kandidaten, abgeschlossene Mentorings und Personen, die ihr bewusst später wieder anschreibt, gelten nie als überfällig.",
        "Mentees sehen, seit wann sie in ihrer aktuellen Phase sind, was als Nächstes kommt und — falls vorhanden — bis wann ihr Mentor den nächsten Schritt plant.",
      ],
    },
  },
  {
    version: '0.165.0-beta',
    date: '2026-09-07',
    time: '02:24',
    commit: '3cdc4b1',
    highlights: {
      en: [
        "Candidate and mentee detail screens now carry a Timeline panel: stage moves, interactions, meetings, goals, weekly reports and offers in one chronological list instead of four places to look.",
        "Filter the timeline by type, and load older entries a page at a time — the panel tells you when you have reached the beginning of the history.",
        "Mentees see their own timeline without the mentor's private notes or unsent offers.",
      ],
      tr: [
        "Aday ve mentee detay ekranlarına Zaman çizelgesi paneli eklendi: aşama geçişleri, görüşmeler, toplantılar, hedefler, haftalık raporlar ve teklifler dört ayrı yer yerine tek bir kronolojik listede.",
        "Zaman çizelgesini türe göre filtreleyebilir, daha eski kayıtları sayfa sayfa yükleyebilirsin — geçmişin başına ulaştığında panel bunu açıkça söylüyor.",
        "Mentee'ler kendi zaman çizelgelerini mentörün özel notları ve gönderilmemiş teklifler olmadan görür.",
      ],
      de: [
        "Die Detailseiten für Kandidaten und Mentees haben jetzt eine Zeitleiste: Phasenwechsel, Interaktionen, Meetings, Ziele, Wochenberichte und Angebote in einem chronologischen Verlauf statt an vier Stellen.",
        "Die Zeitleiste lässt sich nach Art filtern und seitenweise weiter in die Vergangenheit laden — das Panel sagt dir, wenn du den Anfang des Verlaufs erreicht hast.",
        "Mentees sehen ihren eigenen Verlauf ohne die privaten Notizen des Mentors und ohne unversendete Angebote.",
      ],
    },
  },
  {
    version: '0.163.0-beta',
    date: '2026-09-07',
    time: '01:32',
    commit: 'aa257b2',
    highlights: {
      en: [
        "Each organisation can now hold its own settings — 2FA policy, data retention, AI quota — falling back to the platform defaults for anything it has not set.",
      ],
      tr: [
        "Her kuruluş artık kendi ayarlarını tutabiliyor — 2FA politikası, veri saklama süresi, AI kotası — ve kendi belirlemediği her ayar için platform varsayılanına düşüyor.",
      ],
      de: [
        "Jede Organisation kann jetzt eigene Einstellungen führen — 2FA-Richtlinie, Aufbewahrungsdauer, KI-Kontingent — und fällt für alles Übrige auf die Plattform-Standards zurück.",
      ],
    },
  },
  {
    version: '0.161.2-beta',
    date: '2026-09-07',
    time: '01:32',
    commit: '5e5cb40',
    highlights: {
      en: [
        "API keys are now checked on every request: an expired or revoked key is refused, and a key is refused outright when it lacks the scope an endpoint requires instead of quietly returning an empty result.",
        "The public API returns only the data of the organisation the key belongs to.",
        "Each key now has its own request allowance, so one integration's traffic no longer uses up another's.",
      ],
      tr: [
        "API anahtarları artık her istekte denetleniyor: süresi dolmuş veya iptal edilmiş anahtar reddediliyor, uç noktanın istediği kapsama sahip olmayan anahtar da sessizce boş sonuç almak yerine doğrudan geri çevriliyor.",
        "Herkese açık API yalnızca anahtarın ait olduğu organizasyonun verisini döndürüyor.",
        "Her anahtarın kendi istek hakkı var; bir entegrasyonun trafiği artık bir diğerinin hakkını tüketmiyor.",
      ],
      de: [
        "API-Schlüssel werden jetzt bei jeder Anfrage geprüft: Ein abgelaufener oder widerrufener Schlüssel wird abgewiesen, und ein Schlüssel ohne die vom Endpunkt geforderte Berechtigung wird ebenfalls abgewiesen, statt stillschweigend ein leeres Ergebnis zu liefern.",
        "Die öffentliche API liefert nur noch Daten der Organisation, zu der der Schlüssel gehört.",
        "Jeder Schlüssel hat jetzt sein eigenes Anfragekontingent, sodass der Verkehr einer Integration nicht mehr das Kontingent einer anderen aufbraucht.",
      ],
    },
  },
  {
    version: '0.161.1-beta',
    date: '2026-09-06',
    time: '22:27',
    commit: '94950ef',
    highlights: {
      en: [
        "Invitations, password resets, verification emails, meeting invites and reminders and the digest emails now arrive in your language, not only in English — dates and times included.",
        "When you invite someone you choose the language of the invitation — it defaults to yours, and a resend repeats it.",
      ],
      tr: [
        "Davetler, şifre sıfırlama, doğrulama e-postaları, toplantı davetleri ile hatırlatmaları ve özet e-postaları artık yalnızca İngilizce değil, tarih ve saatleriyle birlikte sizin dilinizde geliyor.",
        "Birini davet ederken davetin dilini siz seçiyorsunuz — varsayılan olarak sizinki gelir ve tekrar gönderimlerde aynı dil kullanılır.",
      ],
      de: [
        "Einladungen, Passwort-Zurücksetzungen, Bestätigungsmails, Termineinladungen und -erinnerungen sowie die Übersichts-Mails kommen jetzt in deiner Sprache statt nur auf Englisch – Datum und Uhrzeit inklusive.",
        "Beim Einladen wählst du die Sprache der Einladung — voreingestellt ist deine, und beim erneuten Senden wird sie wiederholt.",
      ],
    },
  },
  {
    version: '0.160.0-beta',
    date: '2026-09-06',
    time: '22:27',
    commit: '8f8e32f',
    highlights: {
      en: [
        "A page that fails now shows a translated, branded screen with a Try again button and a way back to your own dashboard — instead of a blank browser error.",
        "Slow pages fade in a placeholder shaped like the content, so the layout no longer jumps when it loads.",
      ],
      tr: [
        "Bir sayfa hata verdiğinde artık çevrilmiş, kendi tasarımımıza uygun bir ekran çıkıyor: \"Tekrar dene\" düğmesi ve kendi paneline dönüş yolu ile — boş bir tarayıcı hatası yerine.",
        "Yavaş açılan sayfalarda içeriğin şeklinde bir yer tutucu görünüyor, böylece sayfa yüklendiğinde yerinden oynamıyor.",
      ],
      de: [
        "Schlägt eine Seite fehl, erscheint jetzt ein übersetzter Bildschirm im gewohnten Design – mit „Erneut versuchen“ und einem Weg zurück zum eigenen Dashboard statt einer leeren Browser-Fehlermeldung.",
        "Langsame Seiten zeigen einen Platzhalter in der Form des Inhalts, sodass das Layout beim Laden nicht mehr springt.",
      ],
    },
  },
  {
    version: '0.159.2-beta',
    date: '2026-09-06',
    time: '22:27',
    commit: '9d6d006',
    highlights: {
      en: [
        "If your organisation renamed or replaced the pipeline stages, a newly assigned mentee now appears in your first stage instead of a stage your board does not have.",
        "Mentees left on the old default stage that your pipeline does not contain are moved to your first stage, and the move is recorded in their status history. Anyone you have already moved through the pipeline stays exactly where you put them.",
      ],
      tr: [
        "Kuruluşunuz hat aşamalarını yeniden adlandırdıysa veya değiştirdiyse, yeni eşleştirilen bir danışan artık panonuzda olmayan bir aşamada değil, kendi ilk aşamanızda görünüyor.",
        "Hattınızda bulunmayan eski varsayılan aşamada kalmış danışanlar ilk aşamanıza taşınır ve bu taşıma durum geçmişlerine kaydedilir. Hat boyunca kendi elinizle ilerlettiğiniz kişiler bıraktığınız aşamada kalır.",
      ],
      de: [
        "Wenn Ihre Organisation die Pipeline-Stufen umbenannt oder ersetzt hat, erscheint ein neu zugewiesener Mentee jetzt in Ihrer ersten Stufe statt in einer Stufe, die es auf Ihrem Board gar nicht gibt.",
        "Mentees, die auf der alten Standardstufe zurückblieben, die es in Ihrer Pipeline nicht gibt, werden in Ihre erste Stufe verschoben — die Verschiebung wird in ihrem Statusverlauf festgehalten. Wen Sie selbst bereits weitergeschoben haben, der bleibt genau dort, wo Sie ihn hingestellt haben.",
      ],
    },
  },
  {
    version: '0.159.0-beta',
    date: '2026-09-06',
    time: '20:21',
    commit: '84249ef',
    highlights: {
      en: [
        "Mentor directory cards and mentor profiles now have a \"Request this mentor\" button that takes you straight to the request form with that mentor already selected.",
      ],
      tr: [
        "Mentor dizini kartlarına ve mentor profillerine \"Bu mentoru iste\" düğmesi eklendi: seni doğrudan, o mentorun önceden seçili olduğu talep formuna götürür.",
      ],
      de: [
        "Mentorenkarten im Verzeichnis und Mentorenprofile haben jetzt die Schaltfläche \"Diesen Mentor anfragen\" — sie führt direkt zum Anfrageformular, in dem dieser Mentor bereits ausgewählt ist.",
      ],
    },
  },
  {
    version: '0.158.6-beta',
    date: '2026-09-06',
    time: '20:19',
    commit: 'f19687a',
    highlights: {
      en: [
        "Saving a review note on a mentor application no longer erases the rejection reason — notes and reasons are now two separate fields, and both are shown in the review screen with the note marked as internal. Applications rejected before the split show their stored text under a label that does not claim to know whether it is the reason or a note, because for those rows the CRM genuinely cannot tell.",
      ],
      tr: [
        "Bir mentor başvurusuna inceleme notu kaydetmek artık ret nedenini silmiyor — not ve ret nedeni ayrı iki alan oldu; ikisi de inceleme ekranında görünüyor ve not \"dahili\" olarak işaretleniyor. Ayrımdan önce reddedilen başvurularda saklanan metin, ret nedeni mi yoksa not mu olduğunu iddia etmeyen bir başlık altında gösteriliyor; çünkü o kayıtlarda CRM bunu gerçekten ayırt edemiyor.",
      ],
      de: [
        "Eine Prüfnotiz zu einer Mentor-Bewerbung löscht den Ablehnungsgrund nicht mehr — Notiz und Grund sind jetzt zwei getrennte Felder, beide werden in der Prüfansicht angezeigt und die Notiz ist als intern gekennzeichnet. Bei Bewerbungen, die vor der Trennung abgelehnt wurden, erscheint der gespeicherte Text unter einer Bezeichnung, die offenlässt, ob es der Grund oder eine Notiz ist — das CRM kann das dort nicht unterscheiden.",
      ],
    },
  },
  {
    version: '0.158.5-beta',
    date: '2026-09-06',
    time: '20:18',
    commit: 'f64b99e',
    highlights: {
      en: [
        "The offline screen, the public demo link and the API documentation now point at interncrm.com instead of the retired crm.ersah.in address.",
      ],
      tr: [
        "Çevrimdışı ekranı, herkese açık demo bağlantısı ve API dokümantasyonu artık kullanımdan kaldırılan crm.ersah.in yerine interncrm.com adresini gösteriyor.",
      ],
      de: [
        "Die Offline-Seite, der Link zur öffentlichen Demo und die API-Dokumentation verweisen jetzt auf interncrm.com statt auf die stillgelegte Adresse crm.ersah.in.",
      ],
    },
  },
  {
    version: '0.158.4-beta',
    date: '2026-09-06',
    time: '19:55',
    commit: '6c19d77',
    highlights: {
      en: [
        "Dates and times now follow the language you picked in the app, so a Turkish or German interface no longer shows dates in US format.",
        "Proposed interview times say which timezone they are in, and use the timezone saved on your profile.",
        "Times are shown on a 24-hour clock everywhere, so the same appointment no longer reads 16:30 on one screen and 4:30 PM on the next.",
      ],
      tr: [
        "Tarih ve saatler artık uygulamada seçtiğiniz dile göre gösteriliyor; Türkçe arayüzde tarihler ABD biçiminde görünmüyor.",
        "Önerilen mülakat saatleri hangi saat diliminde olduklarını yazıyor ve profilinizde kayıtlı saat dilimini kullanıyor.",
        "Saatler her ekranda 24 saat biçiminde gösteriliyor; aynı randevu bir yerde 16:30, başka bir yerde 4:30 PM görünmüyor.",
      ],
      de: [
        "Datums- und Zeitangaben richten sich jetzt nach der in der App gewählten Sprache — eine deutsche Oberfläche zeigt keine US-Datumsformate mehr.",
        "Vorgeschlagene Interviewtermine nennen ihre Zeitzone und verwenden die in Ihrem Profil gespeicherte Zeitzone.",
        "Uhrzeiten erscheinen überall im 24-Stunden-Format – derselbe Termin steht nicht mehr auf einem Bildschirm als 16:30 und auf dem nächsten als 4:30 PM.",
      ],
    },
  },
  {
    version: '0.158.3-beta',
    date: '2026-09-06',
    time: '19:55',
    commit: '8ad2fe7',
    highlights: {
      en: [
        "A delete or contact log that the server rejects now shows a red error in your own language instead of a green \"done\" — and the list is refreshed to match what the server actually kept.",
      ],
      tr: [
        "Sunucunun reddettiği bir silme veya iletişim kaydı artık yeşil \"tamam\" yerine kendi dilinizde kırmızı bir hata gösteriyor; liste de sunucuda gerçekten duran kayıtlara göre yenileniyor.",
      ],
      de: [
        "Wird ein Löschen oder ein Kontakteintrag vom Server abgelehnt, erscheint jetzt ein roter Fehler in deiner Sprache statt einer grünen Erfolgsmeldung – und die Liste wird auf den tatsächlichen Stand des Servers aktualisiert.",
      ],
    },
  },
  {
    version: '0.158.2-beta',
    date: '2026-09-06',
    time: '19:54',
    commit: 'b05f633',
    highlights: {
      en: [
        "Mentors can now log a phone call or a WhatsApp conversation — the interaction type menu offers all five channels, fully translated.",
      ],
      tr: [
        "Mentorlar artık telefon görüşmesi ve WhatsApp yazışması da kaydedebiliyor — etkileşim türü menüsü beş kanalın hepsini, tamamen Türkçe olarak sunuyor.",
      ],
      de: [
        "Mentorinnen und Mentoren können jetzt auch Anrufe und WhatsApp-Gespräche protokollieren — das Menü für den Interaktionstyp bietet alle fünf Kanäle, vollständig übersetzt.",
      ],
    },
  },
  {
    version: '0.157.4-beta',
    date: '2026-09-06',
    time: '18:53',
    commit: 'ec4a4d5',
    highlights: {
      en: [
        "Mentees can now see interaction subjects in their interaction history and recent journey activity.",
      ],
      tr: [
        "Mentee'ler artık etkileşim geçmişinde ve yolculuktaki son etkinliklerde etkileşim başlıklarını görebilir.",
      ],
      de: [
        "Mentees sehen jetzt die Betreffzeilen von Interaktionen im Verlauf und in den neuesten Aktivitäten ihrer Journey.",
      ],
    },
  },
  {
    version: '0.157.3-beta',
    date: '2026-09-06',
    time: '18:53',
    commit: 'cd33f4c',
    highlights: {
      en: [
        "White-label branding and SAML single sign-on can now only be configured on a plan that includes them — and a downgrade no longer risks your saved settings: they are kept, simply become inactive until you upgrade again, and you can still remove them at any time.",
      ],
      tr: [
        "White-label markalama ve SAML tek oturum açma artık yalnızca bu özellikleri içeren planlarda yapılandırılabiliyor; plan düşerse kayıtlı ayarlarınız silinmiyor, yalnızca pasifleşiyor ve yükseltmede geri geliyor — istediğiniz zaman da kaldırabiliyorsunuz.",
      ],
      de: [
        "White-Label-Branding und SAML-Single-Sign-on lassen sich jetzt nur noch in Plänen konfigurieren, die sie enthalten — und eine Herabstufung löscht nichts: Die gespeicherten Einstellungen bleiben erhalten, sind nur inaktiv, bis Sie wieder hochstufen, und lassen sich jederzeit entfernen.",
      ],
    },
  },
  {
    version: '0.157.2-beta',
    date: '2026-09-06',
    time: '18:50',
    commit: 'be6e469',
    highlights: {
      en: [
        "Grey secondary text — inbox previews, timestamps, card details and status lines — is darker and now readable at the contrast level WCAG AA requires.",
        "Green and amber status text on the admin settings page is darker for the same reason.",
        "The small person icon in each inbox row is easier to hit on a touchscreen.",
      ],
      tr: [
        "Gri ikincil yazılar — gelen kutusu önizlemeleri, zaman damgaları, kart ayrıntıları ve durum satırları — koyulaştırıldı; artık WCAG AA'nın istediği kontrast seviyesinde okunuyor.",
        "Yönetici ayarları sayfasındaki yeşil ve turuncu durum yazıları da aynı nedenle koyulaştırıldı.",
        "Gelen kutusundaki küçük kişi simgesine dokunmatik ekranda dokunmak kolaylaştı.",
      ],
      de: [
        "Grauer Sekundärtext — Posteingangs-Vorschauen, Zeitstempel, Kartendetails und Statuszeilen — ist dunkler und erreicht jetzt den von WCAG AA geforderten Kontrast.",
        "Die grünen und orangefarbenen Statustexte auf der Administrator-Einstellungsseite sind aus demselben Grund dunkler.",
        "Das kleine Personensymbol in jeder Posteingangszeile lässt sich auf dem Touchscreen leichter treffen.",
      ],
    },
  },
  {
    version: '0.157.1-beta',
    date: '2026-09-06',
    time: '18:46',
    commit: '62fc60e',
    highlights: {
      en: [
        "The mentor directory now says how many mentors it is showing out of how many exist — and warns you when a search could not cover the whole list, instead of quietly leaving mentors out.",
      ],
      tr: [
        "Mentor dizini artık kaç mentordan kaçını gösterdiğini söylüyor — ve bir arama listenin tamamını kapsayamadığında mentorları sessizce dışarıda bırakmak yerine seni uyarıyor.",
      ],
      de: [
        "Das Mentorenverzeichnis zeigt jetzt, wie viele von wie vielen Mentoren angezeigt werden — und warnt dich, wenn eine Suche nicht die ganze Liste erfassen konnte, statt Mentoren stillschweigend wegzulassen.",
      ],
    },
  },
  {
    version: '0.157.0-beta',
    date: '2026-09-06',
    time: '18:46',
    commit: '424e0b8',
    highlights: {
      en: [
        "Your account settings now show a \"Connected calendars\" card that tells you which calendar account is connected, when it last synced, and warns you with a Reconnect button when the connection has stopped working.",
        "The card no longer claims a calendar is healthy when the installation has switched that provider off, and a disconnect that fails now says so instead of pretending it worked.",
      ],
      tr: [
        "Hesap ayarlarında artık \"Bağlı takvimler\" kartı var: hangi takvim hesabının bağlı olduğunu, en son ne zaman eşitlendiğini gösteriyor ve bağlantı çalışmayı bıraktığında \"Yeniden bağlan\" düğmesiyle seni uyarıyor.",
        "Kurulumda ilgili sağlayıcı kapatıldığında kart artık takvimi \"çalışıyor\" gibi göstermiyor; başarısız olan bir bağlantı kaldırma işlemi de olmuş gibi davranmak yerine durumu açıkça söylüyor.",
      ],
      de: [
        "In den Kontoeinstellungen gibt es jetzt die Karte \"Verbundene Kalender\": Sie zeigt, welches Kalenderkonto verbunden ist und wann zuletzt synchronisiert wurde — und warnt mit einer Schaltfläche \"Erneut verbinden\", sobald die Verbindung nicht mehr funktioniert.",
        "Die Karte behauptet nicht mehr, ein Kalender sei in Ordnung, wenn der Anbieter in dieser Installation abgeschaltet ist — und ein fehlgeschlagenes Trennen wird als solches gemeldet, statt als erledigt zu gelten.",
      ],
    },
  },
  {
    version: '0.156.25-beta',
    date: '2026-09-06',
    time: '18:39',
    commit: '07631c4',
    highlights: {
      en: [
        "The \"Try the live demo\" links work again — they pointed at the old demo address after the server move.",
      ],
      tr: [
        "\"Canlı demoyu deneyin\" bağlantıları yeniden çalışıyor — sunucu taşındıktan sonra eski demo adresini gösteriyorlardı.",
      ],
      de: [
        "Die \"Live-Demo testen\"-Links funktionieren wieder — sie zeigten nach dem Serverumzug noch auf die alte Demo-Adresse.",
      ],
    },
  },
  {
    version: '0.156.0-beta',
    date: '2026-09-03',
    time: '21:55',
    commit: '3e61fa3',
    highlights: {
      en: [
        "Screen readers now announce saved settings, search result counts and character limits.",
        "The board and the calendar fit a 320px screen and 400% zoom without scrolling sideways.",
      ],
      tr: [
        "Ekran okuyucular artık kaydedilen ayarları, arama sonuç sayısını ve karakter sınırını sesli bildiriyor.",
        "Pano ve takvim, 320 piksellik ekranda ve %400 yakınlaştırmada yana kaydırma gerektirmiyor.",
      ],
      de: [
        "Screenreader melden jetzt gespeicherte Einstellungen, die Zahl der Suchtreffer und das Zeichenlimit.",
        "Board und Kalender passen auf einen 320-Pixel-Bildschirm und in 400 % Zoom, ohne seitwärts zu scrollen.",
      ],
    },
  },
  {
    version: '0.155.0-beta',
    date: '2026-09-03',
    time: '21:44',
    commit: '5acdb75',
    highlights: {
      en: [
        "Admins get a connector health board on Integrations: e-mail, webhooks, Google Calendar, SSO and the inbound receivers each report healthy, degraded, failing or not configured — with an SSO certificate warning a month before it expires.",
      ],
      tr: [
        "Yöneticiler Entegrasyonlar sayfasında bir bağlayıcı sağlığı panosu görüyor: e-posta, webhook’lar, Google Takvim, SSO ve gelen alıcıların her biri sağlıklı, kısmen bozuk, arızalı ya da yapılandırılmadı olarak bildiriliyor — SSO sertifikası için süresi dolmadan bir ay önce uyarı veriliyor.",
      ],
      de: [
        "Admins erhalten auf der Integrationsseite ein Konnektor-Zustandsboard: E-Mail, Webhooks, Google Kalender, SSO und die eingehenden Empfänger melden jeweils gesund, beeinträchtigt, fehlerhaft oder nicht konfiguriert — inklusive Warnung einen Monat vor Ablauf des SSO-Zertifikats.",
      ],
    },
  },
  {
    version: '0.154.0-beta',
    date: '2026-09-03',
    time: '21:02',
    highlights: {
      en: [
        "Admins can now sign a user out of every device and remembered browser instantly, without deactivating their account.",
        "Accounts locked by too many failed sign-in attempts stay locked across restarts, show a \"Locked\" badge in the user list, and can be unlocked by an admin.",
      ],
      tr: [
        "Yöneticiler artık bir kullanıcıyı hesabını kapatmadan, tüm cihazlardan ve hatırlanan tarayıcılardan anında çıkarabiliyor.",
        "Çok sayıda başarısız giriş denemesi yüzünden kilitlenen hesaplar yeniden başlatmalardan sonra da kilitli kalıyor, kullanıcı listesinde \"Kilitli\" rozetiyle görünüyor ve bir yönetici tarafından açılabiliyor.",
      ],
      de: [
        "Administratoren können Benutzer jetzt sofort auf allen Geräten und in allen gemerkten Browsern abmelden, ohne das Konto zu deaktivieren.",
        "Nach zu vielen fehlgeschlagenen Anmeldeversuchen gesperrte Konten bleiben auch nach einem Neustart gesperrt, zeigen in der Benutzerliste ein \"Gesperrt\"-Abzeichen und können von einem Administrator entsperrt werden.",
      ],
    },
  },
  {
    version: '0.153.0-beta',
    date: '2026-09-03',
    time: '20:47',
    commit: '0586a1b',
    highlights: {
      en: [
        "A half-written message now waits for you: it survives closing the tab and comes back when you reopen the conversation, and disappears once you send it.",
        "You can see when the other person is writing a reply — shown live above the message box and never stored anywhere.",
        "Saved replies: admins keep a pool of standard messages in all three languages, and one click drops the right wording into your message box.",
      ],
      tr: [
        "Yarım kalan mesaj artık sizi bekliyor: sekmeyi kapatsanız da kaybolmuyor, sohbeti tekrar açtığınızda yerinde duruyor ve gönderdiğinizde siliniyor.",
        "Karşı taraf yanıt yazarken bunu görebiliyorsunuz — mesaj kutusunun üzerinde anlık olarak görünür ve hiçbir yere kaydedilmez.",
        "Hazır yanıtlar: yöneticiler üç dilde standart mesaj havuzu tutuyor, tek tıkla doğru dildeki metin mesaj kutunuza düşüyor.",
      ],
      de: [
        "Eine halb geschriebene Nachricht bleibt jetzt erhalten: Sie übersteht das Schließen des Tabs, ist beim erneuten Öffnen des Gesprächs wieder da und verschwindet nach dem Senden.",
        "Du siehst, wenn die andere Person eine Antwort schreibt — live über dem Nachrichtenfeld und ohne irgendwo gespeichert zu werden.",
        "Gespeicherte Antworten: Admins pflegen einen Pool von Standardnachrichten in allen drei Sprachen, und ein Klick setzt den passenden Text in dein Nachrichtenfeld.",
      ],
    },
  },
  {
    version: '0.152.1-beta',
    date: '2026-09-03',
    time: '20:46',
    commit: '23b57f9',
    highlights: {
      en: [
        "The language and theme pickers in account settings now have proper names for screen readers, and are easier to tap on a phone.",
      ],
      tr: [
        "Hesap ayarlarındaki dil ve tema seçicileri artık ekran okuyucular için doğru adlara sahip ve telefonda daha kolay dokunuluyor.",
      ],
      de: [
        "Die Sprach- und Themenauswahl in den Kontoeinstellungen hat jetzt korrekte Namen für Screenreader und lässt sich auf dem Handy leichter antippen.",
      ],
    },
  },
  {
    version: '0.152.0-beta',
    date: '2026-09-03',
    time: '20:46',
    highlights: {
      en: [
        "New public trust centre at /trust: who can receive your data and why, what protects it, where it is hosted — and, in the same list, what is not true yet.",
      ],
      tr: [
        "/trust adresinde yeni güven merkezi: verinizi kim alabilir ve neden, onu ne koruyor, nerede barındırılıyor — ve aynı listede, henüz doğru olmayanlar.",
      ],
      de: [
        "Neues öffentliches Trust Center unter /trust: wer eure Daten erhalten kann und warum, was sie schützt, wo sie liegen — und in derselben Liste, was noch nicht zutrifft.",
      ],
    },
  },
  {
    version: '0.151.0-beta',
    date: '2026-09-03',
    time: '14:41',
    highlights: {
      en: [
        "API keys now have a lifecycle: pick what a key may read, give it an expiry date, and see who created each key. Revoking a key keeps it in the list so the audit trail stays intact.",
      ],
      tr: [
        "API anahtarlarının artık bir yaşam döngüsü var: anahtarın neyi okuyabileceğini seçin, bir bitiş tarihi verin ve her anahtarı kimin oluşturduğunu görün. İptal edilen anahtar listede kalır, böylece denetim kaydı bozulmaz.",
      ],
      de: [
        "API-Schlüssel haben jetzt einen Lebenszyklus: Sie legen fest, was ein Schlüssel lesen darf, vergeben ein Ablaufdatum und sehen, wer ihn erstellt hat. Ein widerrufener Schlüssel bleibt in der Liste, damit das Audit-Protokoll vollständig bleibt.",
      ],
    },
  },
  {
    version: '0.150.0-beta',
    date: '2026-09-03',
    time: '14:35',
    commit: '46a1515',
    highlights: {
      en: [
        "Invite a whole programme at once: paste a list of addresses, check the row-by-row preview, and send every invitation with one click.",
      ],
      tr: [
        "Tüm programı tek seferde davet et: adres listesini yapıştır, satır satır önizlemeyi kontrol et ve bütün davetleri tek tıkla gönder.",
      ],
      de: [
        "Ein ganzes Programm auf einmal einladen: Adressliste einfügen, die Vorschau Zeile für Zeile prüfen und alle Einladungen mit einem Klick senden.",
      ],
    },
  },
  {
    version: '0.149.0-beta',
    date: '2026-09-03',
    time: '14:30',
    commit: 'ca559a6',
    highlights: {
      en: [
        "Follow new releases without an account: the \"What's new\" page now has an RSS feed you can subscribe to or pipe into Slack or Discord.",
      ],
      tr: [
        "Yeni sürümleri hesap açmadan takip edin: \"Yenilikler\" sayfasının artık abone olabileceğiniz ya da Slack/Discord'a bağlayabileceğiniz bir RSS akışı var.",
      ],
      de: [
        "Neue Releases ohne Konto verfolgen: Die Seite \"Neuigkeiten\" hat jetzt einen RSS-Feed, den du abonnieren oder in Slack oder Discord einbinden kannst.",
      ],
    },
  },
  {
    version: '0.148.2-beta',
    date: '2026-09-03',
    time: '14:30',
    commit: 'ebbc3f3',
    highlights: {
      en: [
        "Mentee detail page: the profile and stage history now sit in a side column, so the working panels use the full width instead of leaving the right third of a wide screen empty.",
      ],
      tr: [
        "Mentee detay sayfası: profil ve aşama geçmişi artık yan sütunda duruyor; çalışma panelleri geniş ekranda sağ üçte biri boş bırakmak yerine tüm genişliği kullanıyor.",
      ],
      de: [
        "Mentee-Detailseite: Profil und Phasenverlauf stehen jetzt in einer Seitenspalte, sodass die Arbeitsbereiche die volle Breite nutzen statt das rechte Drittel breiter Bildschirme leer zu lassen.",
      ],
    },
  },
  {
    version: '0.148.1-beta',
    date: '2026-09-03',
    time: '14:29',
    commit: '17be013',
    highlights: {
      en: [
        "Analytics: the \"time in stage\" card no longer contradicts the pipeline funnel — it now shows how many stage transitions were measured and how many distinct candidates they came from, with a hint explaining the difference.",
      ],
      tr: [
        "Analitik: \"Aşamada geçen süre\" kartı artık huni ile çelişmiyor — kaç aşama geçişinin ölçüldüğünü ve bunların kaç ayrı adaydan geldiğini, farkı açıklayan bir ipucuyla birlikte gösteriyor.",
      ],
      de: [
        "Analytics: Die Karte \"Zeit in Phase\" widerspricht dem Funnel nicht mehr — sie zeigt jetzt, wie viele Phasenübergänge gemessen wurden und von wie vielen verschiedenen Kandidaten sie stammen, mit einem erklärenden Hinweis.",
      ],
    },
  },
  {
    version: '0.148.0-beta',
    date: '2026-09-03',
    time: '14:26',
    commit: '984c4c7',
    highlights: {
      en: [
        "Meeting invitations now arrive with a calendar file attached — one click to put the meeting in Google Calendar, Outlook or Apple Calendar.",
        "The calendar subscription now carries everything the app shows: recurring project calls, project meetings and stage deadlines, not just one-to-one meetings — and mentors and admins can get their own subscription link from their calendar page.",
      ],
      tr: [
        "Toplantı davetleri artık takvim dosyası ekiyle geliyor — tek tıkla Google Takvim, Outlook veya Apple Takvim'e ekleniyor.",
        "Takvim aboneliği artık uygulamadaki her şeyi taşıyor: yalnızca birebir toplantılar değil, düzenli proje görüşmeleri, proje toplantıları ve aşama son tarihleri de. Mentör ve adminler de kendi abonelik bağlantılarını takvim sayfasından alabiliyor.",
      ],
      de: [
        "Meeting-Einladungen kommen jetzt mit einer Kalenderdatei — ein Klick, und das Meeting steht in Google Kalender, Outlook oder Apple Kalender.",
        "Das Kalender-Abo enthält jetzt alles, was die App zeigt: nicht nur Einzelmeetings, sondern auch wiederkehrende Projekt-Calls, Projektmeetings und Phasenfristen. Auch Mentor:innen und Admins bekommen ihren Abo-Link auf ihrer Kalenderseite.",
      ],
    },
  },
  {
    version: '0.147.0-beta',
    date: '2026-09-03',
    time: '14:26',
    commit: 'c99ae06',
    highlights: {
      en: [
        "Mentor suggestions are now recorded: you can dismiss one with a reason and see the next-best match, and the analytics page reports how often your suggestions are taken — overall, by position in the list, and over the last six months.",
      ],
      tr: [
        "Mentör önerileri artık kayda geçiyor: bir öneriyi gerekçesiyle kapatıp sıradaki en iyi eşleşmeyi görebiliyorsunuz; analiz sayfası da önerilerin ne sıklıkla kabul edildiğini genel olarak, listedeki sıraya göre ve son altı ay boyunca raporluyor.",
      ],
      de: [
        "Mentorvorschläge werden jetzt erfasst: Sie können einen Vorschlag mit Begründung verwerfen und sehen dann den nächstbesten Treffer; die Analyseseite zeigt, wie oft Ihre Vorschläge übernommen werden — insgesamt, nach Position in der Liste und über die letzten sechs Monate.",
      ],
    },
  },
  {
    version: '0.146.0-beta',
    date: '2026-09-03',
    time: '14:25',
    commit: 'cbc134a',
    highlights: {
      en: [
        "The app now follows your system accessibility settings: with \"reduce motion\" on, panels, menus and auto-scrolls arrive instantly instead of sliding; with increased contrast on, faint borders and grey helper text get stronger; and in Windows High Contrast mode the keyboard focus ring stays visible while the colour picker keeps its real colours.",
      ],
      tr: [
        "Uygulama artık işletim sistemindeki erişilebilirlik tercihlerinizi izliyor: \"hareketi azalt\" açıkken paneller, menüler ve otomatik kaydırmalar kayarak değil anında geliyor, yüksek kontrast açıkken soluk çizgiler ve gri yardımcı metinler belirginleşiyor, Windows Yüksek Kontrast modunda ise klavye odak çerçevesi görünür kalıyor ve renk seçici gerçek renklerini koruyor.",
      ],
      de: [
        "Die App richtet sich jetzt nach den Barrierefreiheits-Einstellungen Ihres Systems: Bei „Bewegung reduzieren“ erscheinen Panels, Menüs und automatische Sprünge sofort statt hereinzugleiten, bei erhöhtem Kontrast werden blasse Linien und graue Hilfetexte kräftiger, und im Windows-Modus für hohen Kontrast bleibt der Tastaturfokus sichtbar, während die Farbauswahl ihre echten Farben behält.",
      ],
    },
  },
  {
    version: '0.145.9-beta',
    date: '2026-09-03',
    time: '09:37',
    commit: 'f0d8295',
    highlights: {
      en: [
        "The feature catalogue now documents multi-tenant organisations, product-applied per-tenant branding, and enterprise SSO where SAML sign-in is live while OIDC sign-in is not yet wired.",
      ],
      tr: [
        "Özellik kataloğu artık çok kiracılı organizasyonları, ürün geneline uygulanan kurum bazlı markalamayı ve SAML girişinin canlı, OIDC girişinin ise henüz bağlı olmadığı kurumsal SSO durumunu içeriyor.",
      ],
      de: [
        "Der Funktionskatalog dokumentiert jetzt mandantenfähige Organisationen, produktweit angewandtes Mandanten-Branding und den Enterprise-SSO-Stand, bei dem SAML-Login live ist, OIDC-Login aber noch nicht angebunden ist.",
      ],
    },
  },
  {
    version: '0.145.8-beta',
    date: '2026-09-03',
    time: '09:33',
    commit: '8b46f92',
    highlights: {
      en: [
        "Organization settings, including single sign-on, can now only be changed by a super admin — a regular admin manages their own organization and nothing else.",
      ],
      tr: [
        "Organizasyon ayarları, tekli oturum açma dahil, artık yalnızca süper yönetici tarafından değiştirilebilir; normal yönetici sadece kendi organizasyonunu yönetir.",
      ],
      de: [
        "Organisationseinstellungen einschließlich Single Sign-on können jetzt nur noch von einem Super-Admin geändert werden — ein normaler Admin verwaltet ausschließlich die eigene Organisation.",
      ],
    },
  },
  {
    version: '0.145.7-beta',
    date: '2026-09-03',
    time: '09:32',
    commit: 'f61235a',
    highlights: {
      en: [
        "Deleting or anonymising an account now also erases the messages, attachments, support conversations and notes attached to it — not just the profile.",
      ],
      tr: [
        "Bir hesabı silmek ya da anonimleştirmek artık yalnızca profili değil, hesaba bağlı mesajları, ekleri, destek konuşmalarını ve notları da temizliyor.",
      ],
      de: [
        "Beim Löschen oder Anonymisieren eines Kontos werden jetzt auch die zugehörigen Nachrichten, Anhänge, Support-Unterhaltungen und Notizen gelöscht — nicht nur das Profil.",
      ],
    },
  },
  {
    version: '0.145.6-beta',
    date: '2026-09-03',
    time: '09:32',
    commit: 'ab18147',
    highlights: {
      en: [
        "Screen readers now announce the self-registration and two-factor dropdowns in admin settings, and the person icon in your inbox.",
        "The admin pipeline board's stage rows can be scrolled with the keyboard.",
      ],
      tr: [
        "Yönetici ayarlarındaki kendi kendine kayıt ve iki adımlı doğrulama seçim kutuları ile gelen kutusundaki kişi simgesi artık ekran okuyucular tarafından seslendiriliyor.",
        "Yönetici pipeline panosundaki aşama satırları artık klavyeyle kaydırılabiliyor.",
      ],
      de: [
        "Screenreader lesen jetzt die Auswahlfelder für Selbstregistrierung und Zwei-Faktor in den Admin-Einstellungen sowie das Personensymbol im Posteingang vor.",
        "Die Stufenzeilen der Admin-Pipeline-Tafel lassen sich per Tastatur scrollen.",
      ],
    },
  },
  {
    version: '0.145.5-beta',
    date: '2026-09-03',
    time: '08:17',
    commit: 'e988f77',
    highlights: {
      en: [
        "Global search is now readable in dark mode and fully keyboard-operable: arrow keys, Home/End, Enter and Escape, with the number of hits announced to screen readers and a clear message when nothing matches.",
      ],
      tr: [
        "Genel arama artık koyu temada okunabiliyor ve tamamen klavyeyle kullanılabiliyor: yön tuşları, Home/End, Enter ve Escape; sonuç sayısı ekran okuyuculara duyuruluyor ve eşleşme yoksa net bir mesaj gösteriliyor.",
      ],
      de: [
        "Die globale Suche ist jetzt im Dark Mode lesbar und vollständig per Tastatur bedienbar: Pfeiltasten, Home/End, Enter und Escape, mit Ansage der Trefferzahl für Screenreader und einer klaren Meldung, wenn es keine Treffer gibt.",
      ],
    },
  },
  {
    version: '0.145.4-beta',
    date: '2026-09-03',
    time: '08:12',
    commit: 'a982010',
    highlights: {
      en: [
        "Search engines can now find the public pages: the site serves a robots.txt and a sitemap listing every page a visitor can open, while preview and demo copies stay out of search results.",
      ],
      tr: [
        "Arama motorları artık genel sayfaları bulabiliyor: site bir robots.txt ve ziyaretçiye açık tüm sayfaları içeren bir site haritası yayınlıyor; önizleme ve demo kopyaları arama sonuçlarına girmiyor.",
      ],
      de: [
        "Suchmaschinen finden jetzt die öffentlichen Seiten: Die Website liefert eine robots.txt und eine Sitemap mit allen für Besucher zugänglichen Seiten, während Vorschau- und Demo-Kopien aus den Suchergebnissen bleiben.",
      ],
    },
  },
  {
    version: '0.145.2-beta',
    date: '2026-09-03',
    time: '08:09',
    commit: 'a7272b4',
    highlights: {
      en: [
        "Deactivating or erasing an account now signs that person out immediately, on every device, instead of letting their open session run out on its own.",
      ],
      tr: [
        "Bir hesabı pasifleştirmek veya silmek artık o kişiyi tüm cihazlarda anında oturumdan düşürüyor; açık oturumun kendiliğinden sona ermesi beklenmiyor.",
      ],
      de: [
        "Ein Konto zu deaktivieren oder zu löschen meldet die Person jetzt sofort auf allen Geräten ab, statt die offene Sitzung von selbst auslaufen zu lassen.",
      ],
    },
  },
  {
    version: '0.145.1-beta',
    date: '2026-09-03',
    time: '08:08',
    commit: 'bf96f70',
    highlights: {
      en: [
        "Enterprise SSO now refuses OIDC instead of silently saving a configuration that would lock a tenant out — SAML is the supported provider, OIDC is marked coming soon.",
      ],
      tr: [
        "Kurumsal SSO artık OIDC'yi sessizce kaydedip kiracıyı girişten kilitlemek yerine reddediyor — desteklenen sağlayıcı SAML, OIDC \"yakında\" olarak işaretlendi.",
      ],
      de: [
        "Enterprise-SSO lehnt OIDC jetzt ab, statt eine Konfiguration zu speichern, die einen Mandanten aussperrt — unterstützt wird SAML, OIDC ist als \"demnächst\" markiert.",
      ],
    },
  },
  {
    version: '0.145.0-beta',
    date: '2026-09-03',
    time: '08:07',
    commit: 'a720d96',
    highlights: {
      en: [
        "A mistyped score no longer means deleting the evaluation: its author can correct it for 7 days, and the correction is recorded in the audit log.",
        "An interview panel closed too early can be reopened — blind scoring applies again immediately, so nobody who has not submitted sees the other scorecards.",
      ],
      tr: [
        "Yanlış girilmiş bir puan için değerlendirmeyi silmek gerekmiyor: yazarı 7 gün boyunca düzeltebilir ve düzeltme denetim kaydına yazılır.",
        "Erken kapatılmış bir mülakat paneli yeniden açılabiliyor — kör değerlendirme anında yeniden geçerli olur, kendi puanını göndermemiş kimse diğer scorecard'ları görmez.",
      ],
      de: [
        "Eine vertippte Note heißt nicht mehr, die Bewertung zu löschen: Die Verfasserin oder der Verfasser kann sie 7 Tage lang korrigieren, und die Korrektur landet im Prüfprotokoll.",
        "Ein zu früh geschlossenes Interview-Panel lässt sich wieder öffnen — die verdeckte Bewertung gilt sofort wieder, wer nicht abgegeben hat, sieht die anderen Scorecards nicht.",
      ],
    },
  },
  {
    version: '0.144.1-beta',
    date: '2026-09-03',
    time: '08:07',
    commit: 'fc5d64f',
    highlights: {
      en: [
        "The \"ask your mentor for a meeting\" link no longer appears for a mentee with no mentor or an archived mentorship, and the no-mentor message now mentions requesting a mentor yourself.",
      ],
      tr: [
        "Mentörü olmayan ya da mentorluğu arşivlenmiş bir mentee artık \"mentörüne toplantı sor\" bağlantısını görmüyor; mentör atanmadığında gösterilen mesaj artık kendi mentör talebini gönderebileceğini de belirtiyor.",
      ],
      de: [
        "Der Link \"Bitte deinen Mentor um ein Meeting\" erscheint nicht mehr für Mentees ohne Mentor oder mit archivierter Mentorship, und der Hinweis ohne Mentor weist jetzt auch darauf hin, dass eine Mentor-Anfrage gesendet werden kann.",
      ],
    },
  },
  {
    version: '0.144.0-beta',
    date: '2026-09-03',
    time: '08:05',
    commit: 'b998d9d',
    highlights: {
      en: [
        "Mentees can now read their own activity summary at /portal/insights — the same one their mentor and the programme team see. Time on site and visited pages appear only while activity tracking is on; with it off the page says so instead of showing zeros. No comparison to anyone else, and always free.",
      ],
      tr: [
        "Mentee'ler artık kendi etkinlik özetini /portal/insights adresinde okuyabiliyor — mentorunun ve program ekibinin gördüğü özetin aynısı. Sitede geçen süre ve gezilen sayfalar yalnızca etkinlik takibi açıkken görünüyor; kapalıysa sayfa sıfır göstermek yerine bunu açıkça söylüyor. Başkalarıyla kıyaslama yok ve her zaman ücretsiz.",
      ],
      de: [
        "Mentees können ihre eigene Aktivitätsübersicht jetzt unter /portal/insights lesen — dieselbe, die Mentor und Programmteam sehen. Verweildauer und besuchte Seiten erscheinen nur bei aktiviertem Aktivitäts-Tracking; ist es aus, sagt die Seite das statt Nullen zu zeigen. Kein Vergleich mit anderen, und immer kostenlos.",
      ],
    },
  },
  {
    version: '0.142.0-beta',
    date: '2026-09-03',
    time: '08:03',
    commit: '1a2a0be',
    highlights: {
      en: [
        "Admins get an Offers screen that answers what is still outstanding, what expires this week and what was declined — with saved views, filters and a nav badge for offers awaiting a decision.",
      ],
      tr: [
        "Yöneticiler için Teklifler ekranı: hangi teklifler hâlâ bekliyor, hangileri bu hafta doluyor, hangileri neden reddedildi — hazır görünümler, filtreler ve karar bekleyen teklifler için menüde bir sayaç.",
      ],
      de: [
        "Admins erhalten eine Angebote-Übersicht, die zeigt, was noch offen ist, was diese Woche abläuft und was abgelehnt wurde — mit gespeicherten Ansichten, Filtern und einem Navigations-Zähler für Angebote, die auf eine Entscheidung warten.",
      ],
    },
  },
  {
    version: '0.141.1-beta',
    date: '2026-09-03',
    time: '08:00',
    commit: 'ffc14fa',
    highlights: {
      en: [
        "When the database is briefly unavailable, the sign-in page now says so in plain language instead of showing an internal error message — and the server brings the database back automatically.",
      ],
      tr: [
        "Veritabanına geçici olarak ulaşılamadığında giriş sayfası artık teknik hata metni yerine anlaşılır bir mesaj gösteriyor; sunucu da veritabanını otomatik olarak yeniden ayağa kaldırıyor.",
      ],
      de: [
        "Wenn die Datenbank kurzzeitig nicht erreichbar ist, zeigt die Anmeldeseite jetzt eine verständliche Meldung statt einer internen Fehlermeldung — und der Server startet die Datenbank automatisch wieder.",
      ],
    },
  },
  {
    version: '0.141.0-beta',
    date: '2026-09-03',
    time: '07:59',
    highlights: {
      en: [
        "Enlarged images now open inside the app: close them with ✕, Escape, a tap outside or your phone's back button, and zoom or step through several images without leaving the page.",
      ],
      tr: [
        "Büyütülen resimler artık uygulamanın içinde açılıyor: ✕, Esc, dışarı dokunma veya telefonun geri tuşuyla kapatabilir; sayfadan çıkmadan yakınlaştırıp resimler arasında gezinebilirsiniz.",
      ],
      de: [
        "Vergrößerte Bilder öffnen sich jetzt in der App: schließen per ✕, Escape, Tippen daneben oder der Zurück-Taste des Telefons — inklusive Zoom und Blättern zwischen mehreren Bildern.",
      ],
    },
  },
  {
    version: '0.140.0-beta',
    date: '2026-09-03',
    time: '07:57',
    commit: 'f5a334b',
    highlights: {
      en: [
        "The get-started checklist now remembers where you are on the server: close it on one computer and it stays closed on the next.",
        "Admins get the full launch list — stages, service levels, documents, evaluation framework, invitations, company and first mentorship — with a short guide behind every step.",
      ],
      tr: [
        "Başlangıç kontrol listesi artık nerede kaldığını sunucuda hatırlıyor: bir bilgisayarda kapattığında diğerinde de kapalı kalıyor.",
        "Yöneticiler tam başlatma listesini görüyor — aşamalar, hizmet seviyeleri, belgeler, değerlendirme çerçevesi, davetler, şirket ve ilk mentorluk — ve her adımın arkasında kısa bir rehber var.",
      ],
      de: [
        "Die Einstiegs-Checkliste merkt sich deinen Stand jetzt serverseitig: Einmal ausgeblendet, bleibt sie es auch auf dem nächsten Rechner.",
        "Admins sehen die vollständige Startliste — Stufen, Service-Level, Dokumente, Bewertungsrahmen, Einladungen, Unternehmen und erstes Mentoring — mit einer kurzen Anleitung hinter jedem Schritt.",
      ],
    },
  },
  {
    version: '0.139.0-beta',
    date: '2026-09-03',
    time: '07:47',
    commit: '1522801',
    highlights: {
      en: [
        "Press ⌘K (Ctrl+K) anywhere to jump to a page, find a person or company, or run a quick action — and ? to see every keyboard shortcut.",
      ],
      tr: [
        "Herhangi bir yerde ⌘K (Ctrl+K) ile bir sayfaya atla, kişi veya şirket bul, hızlı bir eylem çalıştır; ? tuşu tüm klavye kısayollarını gösterir.",
      ],
      de: [
        "Mit ⌘K (Strg+K) überall zu einer Seite springen, Personen oder Unternehmen finden und Aktionen starten — mit ? erscheint die Liste aller Tastenkürzel.",
      ],
    },
  },
  {
    version: '0.138.0-beta',
    date: '2026-09-03',
    time: '07:25',
    commit: 'f00d27a',
    highlights: {
      en: [
        "A public accessibility statement at /accessibility says which standard we meet (WCAG 2.2 AA, partially), how we check it, what is still broken, and where to report a barrier.",
      ],
      tr: [
        "/accessibility adresindeki herkese açık erişilebilirlik beyanı hangi standardı karşıladığımızı (WCAG 2.2 AA, kısmen), bunu nasıl denetlediğimizi, neyin hâlâ bozuk olduğunu ve bir engeli nereye bildireceğinizi anlatıyor.",
      ],
      de: [
        "Eine öffentliche Barrierefreiheits-Erklärung unter /accessibility nennt den erfüllten Standard (WCAG 2.2 AA, teilweise), wie wir das prüfen, was noch nicht funktioniert und wohin man eine Barriere meldet.",
      ],
    },
  },
  {
    version: '0.137.1-beta',
    date: '2026-09-03',
    time: '07:15',
    commit: '09428f8',
    highlights: {
      en: [
        "Public and semi-public write endpoints now have protection against automated request bursts.",
      ],
      tr: [
        "Herkese açık ve yarı açık yazma uç noktaları artık otomatik istek yoğunluğuna karşı korunuyor.",
      ],
      de: [
        "Öffentliche und halböffentliche Schreib-Endpunkte sind jetzt gegen automatisierte Anfrage-Spitzen geschützt.",
      ],
    },
  },
  {
    version: '0.137.0-beta',
    date: '2026-09-03',
    time: '07:15',
    commit: '6fdc485',
    highlights: {
      en: [
        "A new AI page explains which features use AI, what is sent, what is never sent and how to switch it off — and everything a model wrote now carries a ✨ marker.",
      ],
      tr: [
        "Yeni yapay zekâ sayfası hangi özelliklerin yapay zekâ kullandığını, neyin gönderildiğini, neyin asla gönderilmediğini ve nasıl kapatılacağını anlatıyor; bir modelin yazdığı her metin artık ✨ işareti taşıyor.",
      ],
      de: [
        "Eine neue KI-Seite erklärt, welche Funktionen KI nutzen, was gesendet wird, was nie gesendet wird und wie man sie abschaltet — und alles, was ein Modell geschrieben hat, trägt jetzt eine ✨-Markierung.",
      ],
    },
  },
  {
    version: '0.136.0-beta',
    date: '2026-09-03',
    time: '07:12',
    commit: '34c221f',
    highlights: {
      en: [
        "Webhooks can now be edited, paused and test-pinged: change a subscription's URL or events without losing its signing secret, and send yourself a signed test event to prove your verification works.",
      ],
      tr: [
        "Webhook’lar artık düzenlenebilir, duraklatılabilir ve test edilebilir: bir aboneliğin adresini ya da olaylarını imza anahtarını kaybetmeden değiştir, doğrulamanın çalıştığını kanıtlamak için kendine imzalı bir test olayı gönder.",
      ],
      de: [
        "Webhooks lassen sich jetzt bearbeiten, pausieren und testen: URL oder Ereignisse einer Subscription ändern, ohne das Signatur-Secret zu verlieren, und ein signiertes Testereignis senden, um die eigene Prüfung zu verifizieren.",
      ],
    },
  },
  {
    version: '0.135.0-beta',
    date: '2026-09-02',
    time: '16:07',
    commit: '517148d',
    highlights: {
      en: [
        "The installed app now offers home-screen shortcuts to messages, to-dos and notifications, opens on an iOS launch screen instead of a blank page, and can receive a link shared from another app — nothing is saved until you confirm it. Tablets are no longer locked to portrait.",
      ],
      tr: [
        "Kurulu uygulama artık ana ekrandan mesajlar, yapılacaklar ve bildirimler için kısayol sunuyor, iOS'ta boş ekran yerine açılış ekranıyla başlıyor ve başka bir uygulamadan paylaşılan bağlantıyı alabiliyor — siz onaylamadan hiçbir şey kaydedilmiyor. Tabletler artık dikey moda kilitli değil.",
      ],
      de: [
        "Die installierte App bietet jetzt Startbildschirm-Kurzbefehle für Nachrichten, To-dos und Benachrichtigungen, startet unter iOS mit einem Launch-Screen statt einer leeren Seite und nimmt aus anderen Apps geteilte Links entgegen — gespeichert wird erst nach deiner Bestätigung. Tablets sind nicht mehr aufs Hochformat festgelegt.",
      ],
    },
  },
  {
    version: '0.134.0-beta',
    date: '2026-09-02',
    time: '16:07',
    commit: '09a84fa',
    highlights: {
      en: [
        "A new invitation board shows who was invited, who opened the link and who actually joined — with filters, per-status counts, CSV export, and bulk re-invite, revoke or delete.",
      ],
      tr: [
        "Yeni davet panosu kimin davet edildiğini, kimin bağlantıyı açtığını ve kimin gerçekten katıldığını gösteriyor — filtreler, durum sayaçları, CSV dışa aktarım ve toplu yeniden davet, iptal veya silme ile birlikte.",
      ],
      de: [
        "Eine neue Einladungsübersicht zeigt, wer eingeladen wurde, wer den Link geöffnet hat und wer wirklich beigetreten ist — mit Filtern, Statuszählern, CSV-Export sowie Sammelaktionen zum erneuten Einladen, Widerrufen oder Löschen.",
      ],
    },
  },
  {
    version: '0.133.0-beta',
    date: '2026-09-02',
    time: '15:38',
    commit: 'c88bf50',
    highlights: {
      en: [
        "The theme button now cycles System → Light → Dark, so you can hand the theme back to your device — and it follows a live system switch.",
        "New compact density option tightens tables and lists without shrinking any button.",
      ],
      tr: [
        "Tema düğmesi artık Sistem → Açık → Koyu sırasıyla dönüyor; temayı cihazına geri bırakabilir, sistem değiştiğinde anında takip edebilirsin.",
        "Yeni \"sık\" yoğunluk seçeneği, hiçbir düğmeyi küçültmeden tabloları ve listeleri sıkıştırıyor.",
      ],
      de: [
        "Die Theme-Schaltfläche wechselt jetzt System → Hell → Dunkel — du kannst das Theme wieder deinem Gerät überlassen, und ein Systemwechsel wird sofort übernommen.",
        "Neue kompakte Dichte verdichtet Tabellen und Listen, ohne Schaltflächen zu verkleinern.",
      ],
    },
  },
  {
    version: '0.132.0-beta',
    date: '2026-09-02',
    time: '15:37',
    commit: 'f1a43fb',
    highlights: {
      en: [
        "Empty screens now explain what they are for and offer the next step that fits your role — an admin is asked to invite people, a mentor is told their mentees appear once an admin assigns them.",
      ],
      tr: [
        "Boş ekranlar artık ne işe yaradıklarını anlatıyor ve rolüne uygun bir sonraki adımı sunuyor — yöneticiye \"insanları davet et\", mentora \"bir yönetici mentee atadığında burada görünecekler\".",
      ],
      de: [
        "Leere Bildschirme erklären jetzt, wofür sie da sind, und bieten den nächsten Schritt passend zur Rolle — Admins werden gebeten, Leute einzuladen, Mentoren erfahren, dass ihre Mentees nach der Zuweisung durch einen Admin erscheinen.",
      ],
    },
  },
  {
    version: '0.131.1-beta',
    date: '2026-09-02',
    time: '15:36',
    commit: 'ded54e3',
    highlights: {
      en: [
        "Global search can now be driven entirely from the keyboard, is announced properly by screen readers, says when there are no results, and is readable in dark mode.",
      ],
      tr: [
        "Genel arama artık tamamen klavyeyle kullanılabiliyor, ekran okuyucular tarafından doğru okunuyor, sonuç bulunamadığında bunu söylüyor ve koyu modda okunaklı.",
      ],
      de: [
        "Die globale Suche lässt sich jetzt vollständig per Tastatur bedienen, wird von Screenreadern korrekt angesagt, meldet fehlende Treffer und ist im Dunkelmodus lesbar.",
      ],
    },
  },
  {
    version: '0.131.0-beta',
    date: '2026-09-02',
    time: '10:43',
    commit: '03f6add',
    highlights: {
      en: [
        "Mentor analytics: pick a date range, export your mentees to Excel and print the page as a report.",
      ],
      tr: [
        "Mentor analitiği: tarih aralığı seç, mentee'lerini Excel'e aktar ve sayfayı rapor olarak yazdır.",
      ],
      de: [
        "Mentor-Analysen: Zeitraum wählen, Mentees nach Excel exportieren und die Seite als Bericht drucken.",
      ],
    },
  },
  {
    version: '0.130.1-beta',
    date: '2026-09-02',
    time: '10:41',
    commit: '045bdba',
    highlights: {
      en: [
        "The mentee interactions page (`/portal/interactions`) is now fully localized in English, Turkish and German.",
      ],
      tr: [
        "Mentee etkileşimler sayfası (`/portal/interactions`) artık İngilizce, Türkçe ve Almanca dillerinde tam olarak yerelleştirildi.",
      ],
      de: [
        "Die Mentee-Interaktionsseite (`/portal/interactions`) ist jetzt vollständig in Englisch, Türkisch und Deutsch lokalisiert.",
      ],
    },
  },
  {
    version: '0.130.0-beta',
    date: '2026-09-02',
    time: '10:40',
    commit: '8090266',
    highlights: {
      en: [
        "The app now follows your system settings for reduced motion, higher contrast and Windows High Contrast mode: animations stop, borders and secondary text get stronger, and the keyboard focus ring stays visible.",
      ],
      tr: [
        "Uygulama artık işletim sisteminizin hareketi azaltma, yüksek kontrast ve Windows Yüksek Kontrast ayarlarına uyuyor: animasyonlar duruyor, kenarlıklar ve ikincil metinler belirginleşiyor, klavye odak halkası görünür kalıyor.",
      ],
      de: [
        "Die App folgt jetzt Ihren Systemeinstellungen für reduzierte Bewegung, höheren Kontrast und den Windows-Modus für hohen Kontrast: Animationen stoppen, Rahmen und sekundärer Text werden kräftiger, und der Tastaturfokus bleibt sichtbar.",
      ],
    },
  },
  {
    version: '0.129.0-beta',
    date: '2026-09-02',
    time: '10:39',
    commit: 'f652a07',
    highlights: {
      en: [
        "Enterprise SSO: hand your identity team one metadata URL instead of copying identifiers by hand — the tenant's Entity ID, ACS URL and metadata URL are now shown with copy buttons.",
      ],
      tr: [
        "Kurumsal SSO: kimlik ekibine artık tek bir metadata adresi verebilirsin — kiracının Entity ID, ACS ve metadata adresleri kopyalama düğmeleriyle görünüyor.",
      ],
      de: [
        "Enterprise SSO: Ihr Identity-Team erhält jetzt eine Metadaten-URL statt handkopierter Werte — Entity ID, ACS-URL und Metadaten-URL des Mandanten stehen mit Kopierbuttons bereit.",
      ],
    },
  },
  {
    version: '0.128.2-beta',
    date: '2026-08-30',
    time: '07:11',
    commit: 'bb2fef7',
    highlights: {
      en: [
        "Chasing someone who never replies no longer puts them back on your \"Needs attention\" list for another two weeks — the clock now runs from their first unanswered message.",
      ],
      tr: [
        "Hiç yanıt vermeyen birini tekrar dürtmek onu iki hafta daha \"Dikkat gerektiriyor\" listene geri döndürmüyor; sayaç artık cevapsız kalan ilk mesajdan işliyor.",
      ],
      de: [
        "Wer nie antwortet, landet durch eine weitere Nachricht nicht erneut für zwei Wochen in \"Braucht Aufmerksamkeit\" — die Frist läuft jetzt ab der ersten unbeantworteten Nachricht.",
      ],
    },
  },
  {
    version: '0.128.1-beta',
    date: '2026-08-29',
    time: '22:39',
    commit: '9f4b626',
    highlights: {
      en: [
        "Mentees you contacted through the in-app messenger — rather than by logging an interaction — now correctly drop out of \"Needs attention\" when they never reply.",
      ],
      tr: [
        "Etkileşim kaydı girmek yerine uygulama içi mesajla ulaştığın mentee'ler de, hiç yanıt vermediklerinde artık doğru şekilde \"Dikkat gerektiriyor\" listesinden düşüyor.",
      ],
      de: [
        "Mentees, die du über den In-App-Messenger statt über einen Interaktionseintrag kontaktiert hast, verschwinden jetzt korrekt aus \"Braucht Aufmerksamkeit\", wenn sie nie antworten.",
      ],
    },
  },
  {
    version: '0.128.0-beta',
    date: '2026-08-29',
    time: '20:49',
    commit: '6efdc24',
    highlights: {
      en: [
        "Applicants who were messaged and never replied are now marked dormant and asked twice by e-mail whether they are still interested — then left alone. Your mentee list hides them behind a toggle.",
      ],
      tr: [
        "Mesaj gönderilip hiç yanıt vermeyen adaylar artık \"Pasif\" olarak işaretleniyor ve kendilerine iki kez \"hâlâ ilgileniyor musun?\" e-postası gidiyor; sonrasında rahat bırakılıyorlar. Mentee listende tek tıkla gizlenip gösteriliyorlar.",
      ],
      de: [
        "Angeschriebene Bewerber ohne Antwort werden jetzt als inaktiv markiert und zweimal per E-Mail gefragt, ob noch Interesse besteht — danach bleiben sie in Ruhe. In der Mentee-Liste sind sie per Klick ein- und ausblendbar.",
      ],
    },
  },
  {
    version: '0.127.0-beta',
    date: '2026-08-29',
    time: '15:44',
    commit: '1ac0a50',
    highlights: {
      en: [
        "People who signed up, were messaged once and never replied no longer fill up your \"Needs attention\" list — they come back the moment they reply.",
      ],
      tr: [
        "Kaydolup mesaja hiç yanıt vermeyen kişiler artık \"Dikkat gerektiriyor\" listeni doldurmuyor; yanıt verdikleri anda listeye geri geliyorlar.",
      ],
      de: [
        "Wer sich registriert, angeschrieben wurde und nie geantwortet hat, füllt die Liste \"Braucht Aufmerksamkeit\" nicht mehr — sobald eine Antwort kommt, ist der Eintrag wieder da.",
      ],
    },
  },
  {
    version: '0.126.0-beta',
    date: '2026-08-28',
    time: '10:01',
    commit: '053857d',
    highlights: {
      en: [
        "A \"Keep me signed in\" box on the sign-in page. Tick it and this device signs you back in by itself when your session expires — for up to 30 days, without your password. Every remembered device is listed on your account page and can be dropped with one click, and signing out (or changing your password) forgets them all.",
      ],
      tr: [
        "Giriş sayfasında \"Beni hatırla\" kutusu. İşaretlediğinde oturumun sona erdiğinde bu cihaz seni parolasız, 30 güne kadar kendisi geri alır. Hatırlanan her cihaz hesap sayfanda listelenir ve tek tıkla kaldırılır; çıkış yapmak (veya parolanı değiştirmek) hepsini unutturur.",
      ],
      de: [
        "Ein Kästchen „Angemeldet bleiben“ auf der Anmeldeseite. Aktiviert meldet dieses Gerät dich nach Ablauf der Sitzung bis zu 30 Tage lang ohne Passwort wieder an. Jedes gespeicherte Gerät steht auf deiner Kontoseite und lässt sich mit einem Klick entfernen; beim Abmelden (oder Passwortwechsel) werden alle vergessen.",
      ],
    },
  },
  {
    version: '0.125.1-beta',
    date: '2026-08-28',
    time: '07:18',
    commit: '7c8abb7',
    highlights: {
      en: [
        "The mentor dashboard no longer says \"no open goal\" for a mentee who has open to-dos — items from the shared list count as open work.",
      ],
      tr: [
        "Mentor panosu, açık yapılacakları olan bir mentee için artık \"açık hedef yok\" demiyor — ortak listeden gelen maddeler de açık iş sayılıyor.",
      ],
      de: [
        "Das Mentor-Dashboard meldet \"kein offenes Ziel\" nicht mehr für Mentees mit offenen Aufgaben — Einträge aus der gemeinsamen Liste zählen als offene Arbeit.",
      ],
    },
  },
  {
    version: '0.125.0-beta',
    date: '2026-08-28',
    time: '07:04',
    commit: '0cbe2c9',
    highlights: {
      en: [
        "Meetings you hold are now added to the interaction log by themselves — no more re-typing what the app already scheduled.",
      ],
      tr: [
        "Yaptığınız toplantılar etkileşim kaydına kendiliğinden ekleniyor — uygulamanın zaten planladığı toplantıyı tekrar yazmanıza gerek yok.",
      ],
      de: [
        "Stattgefundene Meetings landen jetzt automatisch im Interaktionsprotokoll — kein erneutes Eintippen dessen, was die App ohnehin geplant hat.",
      ],
    },
  },
  {
    version: '0.124.3-beta',
    date: '2026-08-27',
    time: '17:41',
    commit: 'acc4b75',
    highlights: {
      en: [
        "Portal navigation tabs now stay visible and in the same position on every portal page.",
      ],
      tr: [
        "Portal gezinme sekmeleri artık tüm portal sayfalarında görünür ve aynı konumda kalır.",
      ],
      de: [
        "Die Portal-Navigation bleibt jetzt auf allen Portalseiten sichtbar und an derselben Stelle.",
      ],
    },
  },
  {
    version: '0.124.2-beta',
    date: '2026-08-27',
    time: '17:40',
    commit: '866f832',
    highlights: {
      en: [
        "Selecting the current pipeline stage no longer adds a duplicate history entry, and existing no-op entries are hidden.",
      ],
      tr: [
        "Mevcut pipeline aşamasını yeniden seçmek artık yinelenen geçmiş kaydı oluşturmuyor; eski değişiklik içermeyen kayıtlar da gizleniyor.",
      ],
      de: [
        "Das erneute Auswählen der aktuellen Pipeline-Phase erzeugt keinen doppelten Verlaufseintrag mehr; bestehende Einträge ohne Änderung werden ausgeblendet.",
      ],
    },
  },
  {
    version: '0.124.1-beta',
    date: '2026-08-27',
    time: '16:43',
    commit: '75030fb',
    highlights: {
      en: [
        "Required skills now de-duplicate correctly for Turkish characters.",
      ],
      tr: [
        "Zorunlu yetkinlikler Türkçe karakterlerde artık doğru şekilde tekilleştiriliyor.",
      ],
      de: [
        "Erforderliche Kenntnisse werden bei türkischen Zeichen jetzt korrekt zusammengeführt.",
      ],
    },
  },
  {
    version: '0.124.0-beta',
    date: '2026-08-27',
    time: '11:45',
    highlights: {
      en: [
        "A new imprint page says who runs this service and how to reach them — linked from every page's footer, and named as the data controller in the privacy notice.",
      ],
      tr: [
        "Yeni künye sayfası bu hizmeti kimin işlettiğini ve kendisine nasıl ulaşılacağını söylüyor — her sayfanın altından linkli ve gizlilik metninde veri sorumlusu olarak adı geçiyor.",
      ],
      de: [
        "Eine neue Impressumsseite nennt den Betreiber dieses Dienstes und wie man ihn erreicht — aus der Fußzeile jeder Seite verlinkt und in der Datenschutzerklärung als Verantwortlicher benannt.",
      ],
    },
  },
  {
    version: '0.123.5-beta',
    date: '2026-08-27',
    time: '11:26',
    commit: 'abd78e1',
    highlights: {
      en: [
        "Helper text, empty states, loading messages, and profile prompts are now easier to read in light and dark mode.",
      ],
      tr: [
        "Yardımcı metinler, boş durumlar, yükleme mesajları ve profil uyarıları artık açık ve koyu modda daha kolay okunuyor.",
      ],
      de: [
        "Hilfstexte, Leerzustände, Ladehinweise und Profilaufforderungen sind im hellen und dunklen Modus jetzt besser lesbar.",
      ],
    },
  },
  {
    version: '0.123.4-beta',
    date: '2026-08-27',
    time: '11:02',
    commit: 'cc6af7c',
    highlights: {
      en: [
        "The evaluation type selector is now announced correctly by screen readers.",
      ],
      tr: [
        "Değerlendirme türü seçim alanı artık ekran okuyucular tarafından doğru okunur.",
      ],
      de: [
        "Das Auswahlfeld für den Bewertungstyp wird jetzt von Screenreadern korrekt angekündigt.",
      ],
    },
  },
  {
    version: '0.123.3-beta',
    date: '2026-08-27',
    time: '06:50',
    commit: '5997a24',
    highlights: {
      en: [
        "The upcoming stages on your journey card are readable now, in light and dark alike.",
      ],
      tr: [
        "Yolculuk kartındaki gelecek aşamalar artık hem açık hem koyu temada okunabiliyor.",
      ],
      de: [
        "Die kommenden Phasen auf deiner Journey-Karte sind jetzt in hellem wie dunklem Design lesbar.",
      ],
    },
  },
  {
    version: '0.123.2-beta',
    date: '2026-08-27',
    time: '01:41',
    commit: '38da361',
    highlights: {
      en: [
        "When your mentorship is completed, your portal now keeps the whole record — your mentor, company, stage history, goals and feedback — marked as completed, instead of resetting to \"no mentor assigned yet\". New questions, meeting requests and weekly reports are closed on a finished mentorship, and you can ask for a new mentor from the same screen.",
      ],
      tr: [
        "Mentorluğun tamamlandığında portalın artık tüm kaydını koruyor — mentörün, şirketin, aşama geçmişin, hedeflerin ve geri bildirimlerin \"tamamlandı\" etiketiyle duruyor; eskisi gibi \"henüz mentör atanmadı\" ekranına düşmüyor. Biten bir mentorlukta yeni soru, toplantı talebi ve haftalık rapor kapalı; aynı ekrandan yeni mentör talep edebilirsin.",
      ],
      de: [
        "Wenn dein Mentoring abgeschlossen ist, bleibt im Portal jetzt der gesamte Verlauf erhalten — Mentor, Unternehmen, Phasenverlauf, Ziele und Feedback, als abgeschlossen gekennzeichnet, statt auf \"noch kein Mentor zugewiesen\" zurückzufallen. Neue Fragen, Terminanfragen und Wochenberichte sind bei einem beendeten Mentoring geschlossen, und du kannst auf demselben Bildschirm einen neuen Mentor anfragen.",
      ],
    },
  },
  {
    version: '0.123.1-beta',
    date: '2026-08-27',
    time: '00:40',
    commit: 'd417b8e',
    highlights: {
      en: [
        "The graduation-year filter now has one selectable \"All Years\" option.",
      ],
      tr: [
        "Mezuniyet yılı filtresinde artık seçilebilir tek bir \"Tüm yıllar\" seçeneği var.",
      ],
      de: [
        "Der Abschlussjahr-Filter enthält jetzt genau eine auswählbare Option \"Alle Jahre\".",
      ],
    },
  },
  {
    version: '0.123.0-beta',
    date: '2026-08-26',
    time: '14:03',
    commit: 'a1586c7',
    highlights: {
      en: [
        "Every e-mail we send now belongs to one of twelve groups, each with its own switch — turn off the automated meeting reminders or the weekly round-ups and still get everything a person actually wrote you.",
        "Non-essential e-mail carries an unsubscribe link that works in one click, straight from your inbox: no login, no Save button, effective immediately. Sign-in and security notices always get through.",
      ],
      tr: [
        "Gönderdiğimiz her e-posta artık on iki gruptan birine ait ve her grubun kendi anahtarı var — otomatik toplantı hatırlatmalarını ya da haftalık özetleri kapatıp, bir insanın sana yazdığı her şeyi almaya devam edebilirsin.",
        "Zorunlu olmayan e-postaların altında tek tıkla çalışan bir kapatma bağlantısı var: giriş yok, kaydet düğmesi yok, anında geçerli. Giriş ve güvenlik bildirimleri her zaman ulaşır.",
      ],
      de: [
        "Jede E-Mail, die wir senden, gehört jetzt zu einer von zwölf Gruppen mit eigenem Schalter — schalte die automatischen Besprechungserinnerungen oder die Wochenübersichten ab und bekomme weiterhin alles, was dir ein Mensch geschrieben hat.",
        "Nicht zwingende E-Mails enthalten einen Abmeldelink, der mit einem Klick direkt aus dem Postfach funktioniert: ohne Anmeldung, ohne Speichern-Knopf, sofort wirksam. Anmelde- und Sicherheitshinweise kommen immer durch.",
      ],
    },
  },
  {
    version: '0.122.0-beta',
    date: '2026-08-26',
    time: '23:12',
    commit: 'd11ba53',
    highlights: {
      en: [
        "The release notes now list every change as its own version, with the date and time it went live and a link to the exact commit — instead of a single bundle per day.",
      ],
      tr: [
        "Sürüm notları artık her değişikliği kendi sürüm numarasıyla, yayına girdiği tarih-saat ve ilgili commit bağlantısıyla listeliyor; eskiden hepsi tek bir günlük paket olarak görünüyordu.",
      ],
      de: [
        "Die Release-Notes führen jede Änderung jetzt als eigene Version auf — mit Datum und Uhrzeit des Livegangs und einem Link auf den zugehörigen Commit, statt als ein Sammelpaket pro Tag.",
      ],
    },
  },
  {
    version: '0.121.0-beta',
    date: '2026-08-26',
    time: '17:31',
    commit: 'a8612c0',
    highlights: {
      en: [
        "A message you have read no longer keeps its unread notification — reading (or answering) a conversation now clears its bell row too.",
        "Messages arrive live while the inbox or a conversation is open, instead of up to a minute later.",
        "If you allow notifications, new messages can now reach your device even when the app is closed.",
      ],
      tr: [
        "Okuduğun bir mesajın okunmadı bildirimi artık kalmıyor — bir sohbeti okumak (ya da cevaplamak) zildeki satırını da kapatıyor.",
        "Gelen kutusu veya bir sohbet açıkken mesajlar bir dakikaya kadar gecikmek yerine anında düşüyor.",
        "Bildirimlere izin verirsen yeni mesajlar artık uygulama kapalıyken de cihazına ulaşıyor.",
      ],
      de: [
        "Eine gelesene Nachricht behält ihre Ungelesen-Benachrichtigung nicht mehr — wer eine Unterhaltung liest oder beantwortet, schließt damit auch ihren Eintrag in der Glocke.",
        "Nachrichten erscheinen live, solange der Posteingang oder eine Unterhaltung geöffnet ist, statt mit bis zu einer Minute Verzögerung.",
        "Wer Benachrichtigungen erlaubt, erreicht neue Nachrichten jetzt auch bei geschlossener App auf dem Gerät.",
      ],
    },
  },
  {
    version: '0.120.0-beta',
    date: '2026-08-26',
    time: '16:42',
    commit: 'bd4ccec',
    highlights: {
      en: [
        "Admins get an interactive API explorer: browse every endpoint, call it as yourself with no token, and mint an API key straight into the Authorize box.",
      ],
      tr: [
        "Yöneticiler için etkileşimli API gezgini: tüm uç noktaları incele, token olmadan kendi hesabınla çağır ve API anahtarını doğrudan Authorize kutusuna üret.",
      ],
      de: [
        "Für Admins gibt es einen interaktiven API-Explorer: alle Endpunkte durchsuchen, ohne Token als du selbst aufrufen und einen API-Schlüssel direkt in das Authorize-Feld erzeugen.",
      ],
    },
  },
  {
    version: '0.119.2-beta',
    date: '2026-08-26',
    time: '15:41',
    commit: 'd6d6bd2',
    highlights: {
      en: [
        "The mentee onboarding introduction now follows your selected language.",
      ],
      tr: [
        "Mentee onboarding giriş metni artık seçtiğiniz dilde gösteriliyor.",
      ],
      de: [
        "Die Einführung des Mentee-Onboardings wird jetzt in der ausgewählten Sprache angezeigt.",
      ],
    },
  },
  {
    version: '0.119.1-beta',
    date: '2026-08-26',
    time: '14:52',
    commit: 'fb61482',
    highlights: {
      en: [
        "Turning off the Messages notification category now also stops the in-app bell, not only the emails.",
      ],
      tr: [
        "Mesajlar bildirim kategorisini kapatmak artık yalnızca e-postaları değil, uygulama içi bildirimleri de susturuyor.",
      ],
      de: [
        "Das Abschalten der Kategorie „Nachrichten“ stoppt jetzt auch die In-App-Glocke, nicht nur die E-Mails.",
      ],
    },
  },
  {
    version: '0.119.0-beta',
    date: '2026-08-26',
    time: '16:54',
    commit: 'f44a4e6',
    highlights: {
      en: [
        "New career newsletter: short, emoji-led CV and interview issues, written once in English, Turkish and German and sent to each reader in their own language.",
        "Read every past issue in the archive, and unsubscribe from the newsletter in one press without losing messages or reminders.",
      ],
      tr: [
        "Yeni kariyer bülteni: CV ve mülakat ipuçlarını emojili kısa sayılar hâlinde ulaştırıyor; İngilizce, Türkçe ve Almanca bir kez yazılıyor, her okuyucuya kendi dilinde gidiyor.",
        "Geçmiş bütün sayılar arşivden okunabiliyor; bülten aboneliği tek dokunuşla bırakılabiliyor, mesajlar ve hatırlatmalar gelmeye devam ediyor.",
      ],
      de: [
        "Neuer Karriere-Newsletter: kurze Ausgaben mit Emoji-Tipps zu CV und Bewerbungsgesprächen — einmal auf Englisch, Türkisch und Deutsch geschrieben, an jede Leserin in ihrer Sprache verschickt.",
        "Alle früheren Ausgaben stehen im Archiv, und die Abmeldung gelingt mit einem Klick, ohne Nachrichten oder Erinnerungen zu verlieren.",
      ],
    },
  },
  {
    version: '0.118.4-beta',
    date: '2026-08-26',
    time: '14:27',
    commit: '00acb82',
    highlights: {
      en: [
        "When a set-password or invitation email cannot be delivered, the screen now says so instead of reporting it as sent.",
      ],
      tr: [
        "Parola belirleme ya da davet e-postası gönderilemediğinde ekran artık \"gönderildi\" demiyor, durumu olduğu gibi söylüyor.",
      ],
      de: [
        "Wenn eine Passwort- oder Einladungs-E-Mail nicht zugestellt werden kann, sagt der Bildschirm das jetzt, statt sie als gesendet zu melden.",
      ],
    },
  },
  {
    version: '0.118.2-beta',
    date: '2026-08-26',
    time: '14:14',
    commit: '2173cd7',
    highlights: {
      en: [
        "Talent-pool search now searches the whole pool, shows how many candidates matched, and pages through them.",
      ],
      tr: [
        "Yetenek havuzu araması artık havuzun tamamında arıyor, kaç aday eşleştiğini gösteriyor ve sayfalar arasında geziniyor.",
      ],
      de: [
        "Die Talentpool-Suche durchsucht jetzt den gesamten Pool, zeigt die Trefferzahl und blättert durch die Ergebnisse.",
      ],
    },
  },
  {
    version: '0.118.1-beta',
    date: '2026-08-26',
    time: '13:41',
    commit: '59ebadc',
    highlights: {
      en: [
        "Calendar dates and onboarding progress are easier to read in both light and dark themes.",
      ],
      tr: [
        "Takvim tarihleri ve onboarding ilerleme göstergesi artık açık ve koyu temalarda daha kolay okunuyor.",
      ],
      de: [
        "Kalenderdaten und der Onboarding-Fortschritt sind jetzt im hellen und dunklen Design besser lesbar.",
      ],
    },
  },
  {
    version: '0.118.0-beta',
    date: '2026-08-26',
    time: '12:46',
    commit: 'a7c65b8',
    highlights: {
      en: [
        "When requesting an interview, you can now add a note and suggest up to 5 time slots for the mentor to pick from.",
      ],
      tr: [
        "Mülakat talep ederken artık bir not ekleyebilir ve mentörün seçebileceği en fazla 5 saat önerebilirsiniz.",
      ],
      de: [
        "Bei einer Interviewanfrage kannst du jetzt eine Notiz hinzufügen und bis zu 5 Terminvorschläge machen, aus denen die Mentorin oder der Mentor wählen kann.",
      ],
    },
  },
  {
    version: '0.117.5-beta',
    date: '2026-08-26',
    time: '12:44',
    commit: '6981f37',
    highlights: {
      en: [
        "Offer requisitions can now be selected by title, with only open requisitions from the offer's company available.",
      ],
      tr: [
        "Teklif iş talepleri artık başlığa göre seçilebilir ve yalnızca teklif şirketinin açık iş talepleri gösterilir.",
      ],
      de: [
        "Stellenanforderungen für Angebote können jetzt nach Titel ausgewählt werden; verfügbar sind nur offene Anforderungen des Angebotsunternehmens.",
      ],
    },
  },
  {
    version: '0.117.4-beta',
    date: '2026-08-26',
    time: '11:43',
    commit: 'b8c404c',
    highlights: {
      en: [
        "Premium match alerts now also cover roles opened as requisitions, not only positions added through the company form.",
      ],
      tr: [
        "Premium eşleşme uyarıları artık yalnızca şirket formundan eklenen pozisyonları değil, iş talebi olarak açılan rolleri de kapsıyor.",
      ],
      de: [
        "Premium-Treffer-Benachrichtigungen decken jetzt auch als Requisition eröffnete Rollen ab, nicht nur über das Firmenformular angelegte Positionen.",
      ],
    },
  },
  {
    version: '0.117.3-beta',
    date: '2026-08-26',
    time: '10:43',
    commit: '8f3313f',
    highlights: {
      en: [
        "Interaction history and mentor analytics now distinguish loading, errors and genuinely empty results, with a retry option when loading fails.",
      ],
      tr: [
        "Etkileşim geçmişi ve mentor analitiği artık yükleme, hata ve gerçek boş sonuçları ayrı gösteriyor; yükleme başarısız olursa yeniden deneme sunuyor.",
      ],
      de: [
        "Interaktionsverlauf und Mentor-Analysen unterscheiden jetzt zwischen Laden, Fehlern und tatsächlich leeren Ergebnissen und bieten bei Ladefehlern einen erneuten Versuch.",
      ],
    },
  },
  {
    version: '0.117.2-beta',
    date: '2026-08-26',
    time: '10:42',
    commit: 'dd17c87',
    highlights: {
      en: [
        "Candidate stage-history deletion errors are now shown instead of silently refreshing unchanged data.",
      ],
      tr: [
        "Aday aşama geçmişi silinemediğinde değişmemiş veriler sessizce yenilenmek yerine artık hata gösteriliyor.",
      ],
      de: [
        "Fehler beim Löschen des Kandidaten-Phasenverlaufs werden jetzt angezeigt, statt unveränderte Daten still neu zu laden.",
      ],
    },
  },
  {
    version: '0.117.1-beta',
    date: '2026-08-26',
    time: '10:39',
    commit: '31d150c',
    highlights: {
      en: [
        "The calendar no longer says \"nothing scheduled\" while it is still loading, and if events fail to load it says so with a retry button instead of showing an empty month.",
      ],
      tr: [
        "Takvim artık yüklenirken \"planlanmış bir şey yok\" demiyor; etkinlikler yüklenemezse boş bir ay göstermek yerine hatayı bildirip tekrar dene düğmesi sunuyor.",
      ],
      de: [
        "Der Kalender zeigt während des Ladens nicht mehr \"nichts geplant\", und wenn Termine nicht geladen werden können, wird das mit einer Wiederholen-Schaltfläche gemeldet statt ein leerer Monat angezeigt.",
      ],
    },
  },
  {
    version: '0.117.0-beta',
    date: '2026-08-26',
    time: '08:11',
    commit: '2df864e',
    highlights: {
      en: [
        "You can now invite people from outside the platform to a meeting — just type their email address. They get the same invitation with Yes/No buttons and can reply without an account, and you see who accepted.",
      ],
      tr: [
        "Artık toplantıya platform dışından kişileri de davet edebilirsin — e-posta adresini yazman yeterli. Aynı daveti Evet/Hayır butonlarıyla alırlar, hesap açmadan yanıtlayabilirler ve kimin kabul ettiğini görürsün.",
      ],
      de: [
        "Du kannst jetzt auch Personen außerhalb der Plattform zu einem Meeting einladen — einfach die E-Mail-Adresse eintippen. Sie erhalten dieselbe Einladung mit Ja/Nein-Buttons, können ohne Konto antworten, und du siehst, wer zugesagt hat.",
      ],
    },
  },
  {
    version: '0.116.0-beta',
    date: '2026-08-26',
    time: '07:39',
    commit: '5b4b898',
    highlights: {
      en: [
        "Ask for a meeting by picking one of your mentor's available hours instead of typing a time and hoping.",
      ],
      tr: [
        "Artık saat yazıp ummak yerine mentörünün müsait saatlerinden birini seçerek toplantı isteyebilirsin.",
      ],
      de: [
        "Frage ein Meeting an, indem du eine der freien Zeiten deiner Mentorin oder deines Mentors wählst, statt eine Zeit zu raten.",
      ],
    },
  },
  {
    version: '0.115.0-beta',
    date: '2026-08-25',
    time: '09:25',
    commit: 'b174c20',
    highlights: {
      en: [
        "Your availability now says which time zone the hours are in, and refuses a slot that overlaps one you already have.",
      ],
      tr: [
        "Müsaitlik ekranın artık saatlerin hangi zaman dilimine ait olduğunu yazıyor ve mevcut bir slotla çakışan aralığı kabul etmiyor.",
      ],
      de: [
        "Deine Verfügbarkeit nennt jetzt die Zeitzone der Stunden und lehnt einen Slot ab, der sich mit einem bestehenden überschneidet.",
      ],
    },
  },
  {
    version: '0.114.2-beta',
    date: '2026-08-25',
    time: '01:36',
    highlights: {
      en: [
        "The admin board now shows a customized pipeline's stages on desktop, not only on a phone.",
      ],
      tr: [
        "Yönetici panosu, özelleştirilmiş bir akışın aşamalarını artık yalnızca telefonda değil masaüstünde de gösteriyor.",
      ],
      de: [
        "Das Admin-Board zeigt die Phasen einer angepassten Pipeline jetzt auch am Desktop, nicht nur am Telefon.",
      ],
    },
  },
  {
    version: '0.114.1-beta',
    date: '2026-08-25',
    time: '01:36',
    highlights: {
      en: [
        "Dark mode is now covered by the automated accessibility checks, which found and fixed four low-contrast links and labels that were unreadable on dark backgrounds.",
      ],
      tr: [
        "Koyu mod artık otomatik erişilebilirlik denetimine dahil; koyu zeminde okunamayan dört düşük kontrastlı bağlantı ve etiket bu sayede bulunup düzeltildi.",
      ],
      de: [
        "Der Dunkelmodus wird jetzt von den automatischen Barrierefreiheitsprüfungen erfasst — dabei wurden vier kontrastschwache Links und Beschriftungen gefunden und behoben, die auf dunklem Grund unlesbar waren.",
      ],
    },
  },
  {
    version: '0.114.0-beta',
    date: '2026-08-24',
    time: '23:48',
    highlights: {
      en: [
        "Site owners can now connect Plausible, GA4 or PostHog for public-page analytics — off unless configured, and never loaded without the visitor's cookie consent.",
      ],
      tr: [
        "Site sahipleri artık herkese açık sayfa analitiği için Plausible, GA4 veya PostHog bağlayabiliyor — yapılandırılmadıkça kapalı ve ziyaretçinin çerez onayı olmadan hiç yüklenmiyor.",
      ],
      de: [
        "Betreiber können jetzt Plausible, GA4 oder PostHog für die Analyse öffentlicher Seiten anbinden — standardmäßig aus und ohne Cookie-Einwilligung der Besucher nie geladen.",
      ],
    },
  },
  {
    version: '0.113.0-beta',
    date: '2026-08-24',
    time: '23:03',
    highlights: {
      en: [
        "Candidates who are not placed this cycle can now be kept in a re-engagement pool with their consent — with an agreed date to talk again, and a one-click way out of it from any e-mail.",
      ],
      tr: [
        "Bu dönem yerleşemeyen adaylar artık kendi rızalarıyla yeniden etkileşim havuzunda tutulabiliyor — tekrar görüşme tarihiyle birlikte ve her e-postadan tek tıkla çıkma imkânıyla.",
      ],
      de: [
        "Kandidatinnen und Kandidaten, die in diesem Durchgang keinen Platz bekommen, können mit ihrer Einwilligung in einem Re-Engagement-Pool bleiben — mit vereinbartem Termin für ein erneutes Gespräch und einem Ein-Klick-Ausstieg aus jeder E-Mail.",
      ],
    },
  },
  {
    version: '0.112.0-beta',
    date: '2026-08-24',
    time: '22:42',
    highlights: {
      en: [
        "Admins can now manage tags: rename, recolour, merge duplicates together, or retire one — with the number of people affected shown before anything is deleted.",
      ],
      tr: [
        "Yöneticiler artık etiketleri yönetebiliyor: yeniden adlandırma, renk değiştirme, benzerleri birleştirme ya da kullanımdan kaldırma — silmeden önce kaç kişiyi etkilediği gösteriliyor.",
      ],
      de: [
        "Admins können Tags jetzt verwalten: umbenennen, einfärben, Dubletten zusammenführen oder ausmustern — vor dem Löschen wird angezeigt, wie viele Personen betroffen sind.",
      ],
    },
  },
  {
    version: '0.111.0-beta',
    date: '2026-08-24',
    time: '22:17',
    highlights: {
      en: [
        "You can now connect your own Google Calendar from your account settings — meetings you are part of show up there too, and disconnecting revokes the access again.",
      ],
      tr: [
        "Artık hesap ayarlarından kendi Google Takvimini bağlayabilirsin — katıldığın toplantılar orada da görünür, bağlantıyı kaldırdığında erişim geri alınır.",
      ],
      de: [
        "Du kannst jetzt in den Kontoeinstellungen deinen eigenen Google Kalender verbinden — Termine, an denen du teilnimmst, erscheinen auch dort, und beim Trennen wird der Zugriff wieder entzogen.",
      ],
    },
  },
  {
    version: '0.110.2-beta',
    date: '2026-08-24',
    time: '22:13',
    commit: 'c50bdb8',
    highlights: {
      en: [
        "Candidate graduation-year and source filters now have clear names for screen readers.",
      ],
      tr: [
        "Aday mezuniyet yılı ve kaynak filtreleri artık ekran okuyucular için anlaşılır adlara sahip.",
      ],
      de: [
        "Die Filter für Abschlussjahr und Quelle haben jetzt eindeutige Bezeichnungen für Screenreader.",
      ],
    },
  },
  {
    version: '0.110.1-beta',
    date: '2026-08-24',
    time: '21:47',
    commit: 'b0d36f4',
    highlights: {
      en: [
        "Deadline notifications now take mentors directly to the correct mentee page.",
      ],
      tr: [
        "Son tarih bildirimleri artık mentörleri doğrudan doğru mentee sayfasına yönlendiriyor.",
      ],
      de: [
        "Benachrichtigungen zu Fristen führen Mentoren jetzt direkt zur richtigen Mentee-Seite.",
      ],
    },
  },
  {
    version: '0.110.0-beta',
    date: '2026-08-24',
    time: '21:37',
    highlights: {
      en: [
        "Admins get a contributor-terms report: who has accepted, who is on an outdated version, who has not accepted at all — filterable and exportable to Excel.",
      ],
      tr: [
        "Yöneticiler için katkı şartları raporu: kim kabul etmiş, kim eski sürümde kalmış, kim hiç kabul etmemiş — filtrelenebilir ve Excel'e aktarılabilir.",
      ],
      de: [
        "Für Admins ein Bericht zu den Beitragsbedingungen: wer akzeptiert hat, wer auf einer veralteten Fassung steht, wer gar nicht akzeptiert hat — filterbar und nach Excel exportierbar.",
      ],
    },
  },
  {
    version: '0.109.0-beta',
    date: '2026-08-24',
    time: '21:07',
    highlights: {
      en: [
        "Projects can now carry their own contributor terms: members read and accept them once per project, and a project with no IP question can skip asking altogether.",
      ],
      tr: [
        "Projeler artık kendi katkı şartlarını taşıyabiliyor: üyeler proje başına bir kez okuyup kabul ediyor, IP sorusu olmayan bir proje ise hiç sormayabiliyor.",
      ],
      de: [
        "Projekte können jetzt eigene Beitragsbedingungen haben: Mitglieder lesen und akzeptieren sie einmal pro Projekt, und ein Projekt ohne IP-Frage fragt gar nicht erst.",
      ],
    },
  },
  {
    version: '0.108.0-beta',
    date: '2026-08-24',
    time: '20:56',
    highlights: {
      en: [
        "People's names are clickable almost everywhere now — click one for a card with who they are and a way to message them.",
        "Project owners can look up who is asking to join, and mentors can look up applicants, before deciding.",
      ],
      tr: [
        "Kişi isimleri artık neredeyse her yerde tıklanabilir — tıklayınca kim olduğunu gösteren ve mesaj göndermenizi sağlayan bir kart açılır.",
        "Proje sahipleri katılma talebi gönderenleri, mentörler ise başvuranları karar vermeden önce inceleyebilir.",
      ],
      de: [
        "Personennamen sind jetzt fast überall anklickbar — ein Klick öffnet eine Karte mit Kurzprofil und Nachrichten-Button.",
        "Projekt-Owner sehen, wer beitreten möchte, und Mentor:innen sehen Bewerbende — jeweils vor der Entscheidung.",
      ],
    },
  },
  {
    version: '0.107.3-beta',
    date: '2026-08-24',
    time: '20:53',
    highlights: {
      en: [
        "Dialogs are now fully keyboard-accessible: focus moves into the dialog when it opens, stays inside while you Tab through it, Escape closes it, and focus returns to the control you opened it from.",
      ],
      tr: [
        "İletişim kutuları artık klavyeyle tam erişilebilir: kutu açılınca odak içine geçiyor, Tab ile gezerken içeride kalıyor, Esc kapatıyor ve kapanınca odak kutuyu açtığınız düğmeye geri dönüyor.",
      ],
      de: [
        "Dialoge sind jetzt vollständig per Tastatur bedienbar: Der Fokus springt beim Öffnen hinein, bleibt beim Tabben darin, Escape schließt, und danach kehrt der Fokus zum auslösenden Element zurück.",
      ],
    },
  },
  {
    version: '0.107.2-beta',
    date: '2026-08-24',
    time: '20:46',
    commit: '4a87a47',
    highlights: {
      en: [
        "The meetings page no longer flashes \"no mentees assigned\" while it is still loading, and when something fails to load it says so with a retry button instead of pretending the list is empty.",
      ],
      tr: [
        "Toplantılar sayfası artık yüklenirken \"atanmış mentee yok\" yazısını bir an gösterip kaybolmuyor; bir şey yüklenemezse listeyi boş göstermek yerine hatayı bildirip tekrar dene düğmesi sunuyor.",
      ],
      de: [
        "Die Besprechungsseite zeigt beim Laden nicht mehr kurz \"keine Mentees zugewiesen\", und wenn etwas nicht geladen werden kann, wird das mit einer Wiederholen-Schaltfläche gemeldet, statt eine leere Liste vorzutäuschen.",
      ],
    },
  },
  {
    version: '0.107.1-beta',
    date: '2026-08-24',
    time: '20:43',
    commit: 'cb3fdb5',
    highlights: {
      en: [
        "Mobile controls are easier to tap: primary actions, icon buttons, candidate filters, tabs, inputs, selects, and related controls now provide at least 44×44 pixel touch areas without enlarging their visible icons.",
      ],
      tr: [
        "Mobil kontroller artık daha kolay kullanılabiliyor: ana aksiyonlar, ikon düğmeleri, aday filtreleri, sekmeler, giriş ve seçim alanları ile ilgili kontroller, görsel ikonları büyütmeden en az 44×44 piksellik dokunma alanı sunuyor.",
      ],
      de: [
        "Mobile Bedienelemente lassen sich leichter antippen: Hauptaktionen, Symbolschaltflächen, Kandidatenfilter, Tabs, Eingabe- und Auswahlfelder sowie zugehörige Steuerelemente bieten jetzt mindestens 44×44 Pixel große Touch-Flächen, ohne die sichtbaren Symbole zu vergrößern.",
      ],
    },
  },
  {
    version: '0.107.0-beta',
    date: '2026-08-24',
    time: '20:34',
    highlights: {
      en: [
        "Contributor terms now live in the app: read the text in force at /contributor-terms, accept it once with a single checkbox, and download or re-read what you accepted at any time.",
      ],
      tr: [
        "Katkı şartları artık uygulamanın içinde: yürürlükteki metni /contributor-terms adresinde oku, tek kutuyla bir kez kabul et, kabul ettiğini istediğin zaman indir ya da yeniden görüntüle.",
      ],
      de: [
        "Die Beitragsbedingungen sind jetzt in der App: den geltenden Text unter /contributor-terms lesen, einmal per Häkchen akzeptieren und das Akzeptierte jederzeit herunterladen oder nachlesen.",
      ],
    },
  },
  {
    version: '0.106.3-beta',
    date: '2026-08-24',
    time: '20:26',
    commit: 'd99e463',
    highlights: {
      en: [
        "Notification links now use consistent, role-appropriate destinations.",
      ],
      tr: [
        "Bildirim bağlantıları artık role uygun ve tutarlı hedefler kullanıyor.",
      ],
      de: [
        "Benachrichtigungslinks führen jetzt konsistent zu rollengerechten Zielen.",
      ],
    },
  },
  {
    version: '0.106.2-beta',
    date: '2026-08-24',
    time: '20:26',
    commit: '3958cba',
    highlights: {
      en: [
        "Notifications now open the correct page for your role and relationship context, including mentor, mentee, dual-role, meeting, and document-reminder flows.",
      ],
      tr: [
        "Bildirimler artık mentör, mentee, çift rollü kullanıcı, toplantı ve belge hatırlatma akışlarında rolünüze ve ilişki bağlamınıza uygun doğru sayfayı açar.",
      ],
      de: [
        "Benachrichtigungen öffnen jetzt die richtige Seite für Ihre Rolle und den jeweiligen Beziehungskontext, einschließlich Mentor-, Mentee-, Doppelrollen-, Meeting- und Dokumenterinnerungsabläufen.",
      ],
    },
  },
  {
    version: '0.106.1-beta',
    date: '2026-08-24',
    time: '20:26',
    commit: 'cd59f4b',
    highlights: {
      en: [
        "Admin and mentor pipeline boards now show left and right scroll hints when columns extend beyond the visible area; the hints update with the scroll position and support dark mode.",
      ],
      tr: [
        "Admin ve mentor pipeline board’larında sütunlar görünür alanın dışına taştığında sol ve sağ kaydırma ipuçları gösterilir; ipuçları kaydırma konumuna göre güncellenir ve dark mode’u destekler.",
      ],
      de: [
        "In den Pipeline-Boards für Admins und Mentoren zeigen nun Hinweise am linken und rechten Rand, wenn weitere Spalten außerhalb des sichtbaren Bereichs liegen; sie passen sich der Scrollposition an und unterstützen den Dark Mode.",
      ],
    },
  },
  {
    version: '0.106.0-beta',
    date: '2026-08-24',
    time: '20:25',
    commit: 'bea228b',
    highlights: {
      en: [
        "Mentors can now review all feedback received from their mentees in one place, including overall and criterion averages, recent trends, and individual comments. Only feedback received by the signed-in mentor is shown.",
      ],
      tr: [
        "Mentörler artık mentee’lerinden aldıkları tüm değerlendirmeleri tek ekranda; genel ve kriter ortalamaları, son dönem eğilimi ve tek tek yorumlarla birlikte görebilir. Yalnızca oturum açan mentöre gelen değerlendirmeler gösterilir.",
      ],
      de: [
        "Mentoren können jetzt alle Rückmeldungen ihrer Mentees an einem Ort sehen – einschließlich Gesamt- und Kriteriendurchschnitten, der jüngsten Entwicklung und einzelner Kommentare. Angezeigt wird nur Feedback für den angemeldeten Mentor.",
      ],
    },
  },
  {
    version: '0.105.8-beta',
    date: '2026-08-24',
    time: '19:45',
    commit: '77cbcd1',
    highlights: {
      en: [
        "The privacy notice now names the live-chat provider on the home page and exactly what it receives — your IP and what you type, only if you accept marketing cookies.",
      ],
      tr: [
        "Gizlilik bildirimi artık ana sayfadaki canlı sohbet sağlayıcısını ve ona tam olarak neyin gittiğini yazıyor: IP adresin ve yazdıkların, yalnızca pazarlama çerezlerini kabul edersen.",
      ],
      de: [
        "Die Datenschutzerklärung nennt jetzt den Live-Chat-Anbieter auf der Startseite und was er genau erhält — deine IP-Adresse und deine Eingaben, nur wenn du Marketing-Cookies zustimmst.",
      ],
    },
  },
  {
    version: '0.105.6-beta',
    date: '2026-08-24',
    time: '19:25',
    commit: '08dc49d',
    highlights: {
      en: [
        "The public demo now updates with every release instead of standing still — what you see there is what shipped.",
      ],
      tr: [
        "Herkese açık demo artık her sürümle birlikte güncelleniyor; orada gördüğünüz şey yayınlanan sürüm.",
      ],
      de: [
        "Die öffentliche Demo wird jetzt mit jedem Release aktualisiert — was dort zu sehen ist, ist der ausgelieferte Stand.",
      ],
    },
  },
  {
    version: '0.105.0-beta',
    date: '2026-08-24',
    time: '17:56',
    commit: 'c77a3c0',
    highlights: {
      en: [
        "Label candidates however your team actually thinks about them, then filter the list by any or all of those labels — and save that filter as a view. Mentors can tag their own mentees.",
      ],
      tr: [
        "Adayları ekibinizin gerçekten düşündüğü gibi etiketleyin, listeyi bu etiketlerin herhangi birine ya da hepsine göre süzün ve bu süzgeci görünüm olarak kaydedin. Mentorlar kendi mentee'lerini etiketleyebilir.",
      ],
      de: [
        "Versieh Kandidatinnen und Kandidaten mit euren eigenen Labels, filtere die Liste nach einem oder allen davon und speichere den Filter als Ansicht. Mentorinnen und Mentoren können ihre eigenen Mentees taggen.",
      ],
    },
  },
  {
    version: '0.103.0-beta',
    date: '2026-08-24',
    time: '15:44',
    commit: '5b124be',
    highlights: {
      en: [
        "Interviews can now be scored blind: with the setting on, an interviewer sees a candidate's work and a stable anonymous label instead of their name, photo and university, and only learns who it was after submitting their scores.",
      ],
      tr: [
        "Mülakatlar artık kör puanlanabiliyor: ayar açıkken görüşmeci, adayın adı, fotoğrafı ve üniversitesi yerine sabit bir anonim etiket görür ve kim olduğunu ancak puanlarını gönderdikten sonra öğrenir.",
      ],
      de: [
        "Interviews lassen sich jetzt blind bewerten: Ist die Einstellung aktiv, sieht die interviewende Person statt Name, Foto und Hochschule ein stabiles anonymes Kürzel — und erfährt erst nach Abgabe der Bewertung, um wen es ging.",
      ],
    },
  },
  {
    version: '0.102.0-beta',
    date: '2026-08-24',
    time: '15:15',
    commit: '0e35ece',
    highlights: {
      en: [
        "Set how long anyone may wait at each pipeline stage, and the deadline is applied automatically wherever a candidate is moved — so a stalled candidate now surfaces instead of quietly waiting. Counted in calendar days; a stage you leave empty simply has no rule.",
      ],
      tr: [
        "Her aşamada en fazla ne kadar beklenebileceğini bir kez tanımla; aday nereden taşınırsa taşınsın son tarih otomatik uygulanır — böylece takılan aday sessizce beklemek yerine görünür olur. Takvim günü sayılır; boş bıraktığın aşamanın kuralı yoktur.",
      ],
      de: [
        "Lege einmal fest, wie lange jemand in einer Phase warten darf — die Frist wird überall automatisch gesetzt, wo Kandidat:innen verschoben werden, sodass Steckengebliebene sichtbar werden statt still zu warten. Gezählt in Kalendertagen; eine leer gelassene Phase hat keine Regel.",
      ],
    },
  },
  {
    version: '0.101.1-beta',
    date: '2026-08-24',
    time: '14:35',
    commit: '17bf246',
    highlights: {
      en: [
        "Phone layouts fixed: mentor, activity-log and mentee rows no longer squeeze the name and e-mail away, and the beta badge is no longer clipped.",
      ],
      tr: [
        "Telefon görünümü düzeltildi: mentor, aktivite günlüğü ve mentee satırları artık isim ile e-postayı sıkıştırmıyor, beta rozeti de kırpılmıyor.",
      ],
      de: [
        "Telefon-Layouts korrigiert: In Mentor-, Aktivitäts- und Mentee-Zeilen werden Name und E-Mail nicht mehr zusammengedrückt, und das Beta-Abzeichen wird nicht mehr abgeschnitten.",
      ],
    },
  },
  {
    version: '0.101.0-beta',
    date: '2026-08-24',
    time: '14:34',
    commit: 'ed29227',
    highlights: {
      en: [
        "Analytics now shows the two numbers HR reports upward: conversion between stages — with the biggest drop-off flagged — and time-to-hire, stated together with the population it was measured over rather than as a bare average. Mentor capacity sits alongside, using the same availability rule as the assignment screen.",
      ],
      tr: [
        "Analitikte artık İK’nın yönetime sunduğu iki sayı var: aşamalar arası dönüşüm — en yüksek kayıp noktası işaretli — ve time-to-hire, çıplak bir ortalama olarak değil hangi popülasyon üzerinden ölçüldüğüyle birlikte. Yanında mentör kapasitesi, atama ekranının kullandığı uygunluk kuralının aynısıyla.",
      ],
      de: [
        "Die Analytics zeigt jetzt die beiden Zahlen, die HR nach oben berichtet: die Konversion zwischen den Phasen — mit markiertem größtem Verlust — und die Time-to-Hire, angegeben samt der Population, über die gemessen wurde, statt als nackter Durchschnitt. Daneben die Mentor-Kapazität, nach derselben Verfügbarkeitsregel wie im Zuweisungsdialog.",
      ],
    },
  },
  {
    version: '0.100.0-beta',
    date: '2026-08-24',
    time: '14:01',
    commit: 'cff9f16',
    highlights: {
      en: [
        "Interviews can now be scored on a shared rubric instead of a free-text note: each interviewer scores blind, and the panel only sees each other once everyone has submitted — with the criteria they disagreed on flagged for the calibration conversation.",
      ],
      tr: [
        "Mülakatlar artık serbest metin not yerine ortak bir rubrikle puanlanabiliyor: her görüşmeci kör puanlıyor ve panel, ancak herkes gönderdikten sonra birbirini görüyor — üzerinde anlaşamadıkları kriterler kalibrasyon konuşması için işaretlenmiş halde.",
      ],
      de: [
        "Interviews lassen sich jetzt anhand einer gemeinsamen Rubrik bewerten statt in Freitext: Alle bewerten blind, und das Panel sieht einander erst, wenn alle abgegeben haben — mit den Kriterien, bei denen es uneinig war, für das Kalibrierungsgespräch markiert.",
      ],
    },
  },
  {
    version: '0.99.0-beta',
    date: '2026-08-24',
    time: '13:29',
    commit: 'fb7e7ab',
    highlights: {
      en: [
        "A \"no\" now comes with an answer: candidates see where they stand and what they can do next, mentors get a ready-to-edit message instead of a blank page, and finding an internship elsewhere is treated as the good news it is.",
      ],
      tr: [
        "Artık \"hayır\" da bir cevapla geliyor: adaylar durumlarını ve bundan sonra ne yapabileceklerini görüyor, mentörler boş sayfa yerine düzenlemeye hazır bir mesaj alıyor ve başka yerde staj bulmak hak ettiği gibi iyi haber olarak karşılanıyor.",
      ],
      de: [
        "Ein \"Nein\" kommt jetzt mit einer Antwort: Kandidat:innen sehen, wo sie stehen und was sie als Nächstes tun können, Mentor:innen bekommen eine fertige Nachricht zum Bearbeiten statt einer leeren Seite, und ein Praktikum anderswo gilt als das, was es ist — eine gute Nachricht.",
      ],
    },
  },
  {
    version: '0.98.0-beta',
    date: '2026-08-24',
    time: '13:29',
    commit: 'fb7e7ab',
    highlights: {
      en: [
        "Organisations can now define their own evaluation criteria — add, reorder or retire them from Settings, in all three languages, without a code change. Nothing changes for anyone who keeps the built-in criteria, and past evaluations keep the labels they were written with.",
      ],
      tr: [
        "Kurumlar artık kendi değerlendirme kriterlerini tanımlayabiliyor — Ayarlar’dan üç dilde ekle, sırala ya da emekliye ayır; kod değişikliği gerekmiyor. Yerleşik kriterlerle devam edenler için hiçbir şey değişmiyor ve geçmiş değerlendirmeler yazıldıkları etiketleri koruyor.",
      ],
      de: [
        "Organisationen können jetzt eigene Bewertungskriterien definieren — in den Einstellungen hinzufügen, sortieren oder stilllegen, in allen drei Sprachen, ohne Codeänderung. Wer die eingebauten Kriterien behält, merkt keinen Unterschied, und frühere Bewertungen behalten die Labels, mit denen sie geschrieben wurden.",
      ],
    },
  },
  {
    version: '0.97.0-beta',
    date: '2026-08-24',
    time: '12:44',
    commit: 'a974a49',
    highlights: {
      en: [
        "Invite someone without knowing their email: leave the address empty and share the link yourself. Whoever registers with it becomes your mentee automatically — and mentors now have their own invite page.",
      ],
      tr: [
        "Birini e-postasını bilmeden davet et: adresi boş bırak, bağlantıyı kendin paylaş. Bağlantıyla kaydolan kişi otomatik olarak senin mentee’n olur — mentörlerin artık kendi davet sayfası da var.",
      ],
      de: [
        "Lade jemanden ein, ohne die E-Mail-Adresse zu kennen: Feld leer lassen und den Link selbst weitergeben. Wer sich damit registriert, wird automatisch dein Mentee — und Mentor:innen haben jetzt eine eigene Einladungsseite.",
      ],
    },
  },
  {
    version: '0.96.0-beta',
    date: '2026-08-24',
    time: '12:28',
    commit: '8ede0a7',
    highlights: {
      en: [
        "\"Referred by\" and \"Source\" are now one field — pick the person or the source who brought a candidate in, and add a new source right there without leaving the screen.",
      ],
      tr: [
        "\"Getiren kişi\" ile \"Kaynak\" tek alan oldu — adayı kim getirdiyse onu seç, listede yoksa yeni kaynağı ekrandan çıkmadan hemen ekle.",
      ],
      de: [
        "„Geworben von“ und „Quelle“ sind jetzt ein Feld — wähle die Person oder die Quelle, die eine Kandidatin gebracht hat, und lege eine neue Quelle direkt dort an.",
      ],
    },
  },
  {
    version: '0.95.0-beta',
    date: '2026-08-24',
    time: '10:54',
    commit: 'c12bf9b',
    highlights: {
      en: [
        "Admins can now see the signup funnel at a glance — how many people registered, verified and became active in the last 7 and 30 days — with a warning that points at e-mail delivery when verification suddenly drops.",
      ],
      tr: [
        "Yöneticiler artık kayıt hunisini tek bakışta görüyor — son 7 ve 30 günde kaç kişi kaydoldu, doğruladı ve aktifleşti — doğrulama ani düşerse e-posta teslimatını işaret eden bir uyarıyla birlikte.",
      ],
      de: [
        "Admins sehen den Registrierungs-Funnel jetzt auf einen Blick — wie viele sich in den letzten 7 und 30 Tagen registriert, verifiziert und aktiviert haben — mit einer Warnung, die auf die E-Mail-Zustellung verweist, wenn die Verifizierung einbricht.",
      ],
    },
  },
  {
    version: '0.94.0-beta',
    date: '2026-08-24',
    time: '06:44',
    commit: '55c8ed4',
    highlights: {
      en: [
        "Public profiles became proof: your public projects with your role and completed-task count, and — with both sides' consent — your mentor's published evaluation average and an approved quote.",
      ],
      tr: [
        "Herkese açık profiller kanıta dönüştü: rolün ve tamamlanan görev sayınla herkese açık projelerin, ve — iki tarafın rızasıyla — mentorunun yayınlanmış değerlendirme ortalaması ile onaylı bir alıntı.",
      ],
      de: [
        "Öffentliche Profile wurden zum Beleg: deine öffentlichen Projekte mit Rolle und Zahl abgeschlossener Aufgaben, und — mit Einwilligung beider Seiten — der veröffentlichte Bewertungsdurchschnitt deines Mentors samt freigegebenem Zitat.",
      ],
    },
  },
  {
    version: '0.93.0-beta',
    date: '2026-08-24',
    time: '06:26',
    commit: '9cf5146',
    highlights: {
      en: [
        "The landing hero now shows real, live numbers — active mentors, open projects and candidates waiting for a mentor — computed from the database and hidden entirely when there is nothing to show.",
      ],
      tr: [
        "Landing hero artık gerçek, canlı sayılar gösteriyor — aktif mentorlar, açık projeler ve mentor bekleyen adaylar — veritabanından hesaplanıyor ve gösterecek bir şey yokken tamamen gizleniyor.",
      ],
      de: [
        "Der Landing-Hero zeigt jetzt echte, live berechnete Zahlen — aktive Mentoren, offene Projekte und wartende Kandidaten — aus der Datenbank berechnet und komplett ausgeblendet, wenn es nichts zu zeigen gibt.",
      ],
    },
  },
  {
    version: '0.92.0-beta',
    date: '2026-08-24',
    time: '06:14',
    commit: 'd6f897d',
    highlights: {
      en: [
        "Success stories, done right: a real evaluation excerpt can be published only with both sides' consent and the author's approval of the exact wording — shown with initials by default, withdrawable at any time, gone immediately.",
      ],
      tr: [
        "Başarı hikâyeleri, doğru şekilde: gerçek bir değerlendirme alıntısı yalnızca iki tarafın rızası ve yazarın birebir metin onayıyla yayınlanır — varsayılan olarak baş harflerle gösterilir, istenildiği an geri alınır, anında yayından düşer.",
      ],
      de: [
        "Erfolgsgeschichten, richtig gemacht: Ein echter Bewertungsauszug wird nur mit Einwilligung beider Seiten und Freigabe des exakten Wortlauts veröffentlicht — standardmäßig mit Initialen, jederzeit widerrufbar und sofort entfernt.",
      ],
    },
  },
  {
    version: '0.91.1-beta',
    date: '2026-08-24',
    time: '04:59',
    commit: '3c726b0',
    highlights: {
      en: [
        "The landing page now says who builds InternshipCRM and why — a named founder with a public profile link, in the transparency section and the footer.",
      ],
      tr: [
        "Landing sayfası artık InternshipCRM’i kimin, neden yaptığını söylüyor — şeffaflık bölümünde ve footer’da, herkese açık profil bağlantısıyla isimli kurucu.",
      ],
      de: [
        "Die Landing-Seite sagt jetzt, wer InternshipCRM baut und warum — ein namentlich genannter Gründer mit öffentlichem Profil-Link, im Transparenzbereich und im Footer.",
      ],
    },
  },
  {
    version: '0.91.0-beta',
    date: '2026-08-23',
    time: '20:24',
    commit: '3236bac',
    highlights: {
      en: [
        "Mentors are protected from unbounded commitment: set your own capacity and your application link closes itself when full; every application now waits for your accept or decline, and applicants hear back either way.",
      ],
      tr: [
        "Mentorlar sınırsız bağlanmaktan korunuyor: kontenjanını kendin belirle, dolunca başvuru bağlantın kendini kapatır; her başvuru artık kabul/ret kararını bekler ve başvuran her iki durumda da haber alır.",
      ],
      de: [
        "Mentoren sind vor unbegrenzter Bindung geschützt: Lege deine eigene Kapazität fest und dein Bewerbungslink schließt sich, wenn er voll ist; jede Bewerbung wartet nun auf dein Annehmen oder Ablehnen, und Bewerber erfahren es in beiden Fällen.",
      ],
    },
  },
  {
    version: '0.90.0-beta',
    date: '2026-08-23',
    time: '20:08',
    commit: 'd993a39',
    highlights: {
      en: [
        "Mentees can finally see their meetings in the app: an upcoming-meetings card on the portal with join link, one-click RSVP and calendar download, plus a full calendar page with a personal feed you can subscribe to from Google/Outlook/Apple Calendar.",
      ],
      tr: [
        "Mentee'ler toplantılarını artık uygulamada görüyor: portalda katıl linki, tek tıkla RSVP ve takvim indirme içeren yaklaşan toplantılar kartı; ayrıca Google/Outlook/Apple Takvim'den abone olunabilen kişisel akış bağlantısıyla tam bir takvim sayfası.",
      ],
      de: [
        "Mentees sehen ihre Meetings endlich in der App: eine Karte mit anstehenden Meetings im Portal mit Beitrittslink, Ein-Klick-RSVP und Kalender-Download, dazu eine vollständige Kalenderseite mit persönlichem Feed zum Abonnieren in Google/Outlook/Apple Kalender.",
      ],
    },
  },
  {
    version: '0.89.0-beta',
    date: '2026-08-23',
    time: '19:53',
    commit: '401e29f',
    highlights: {
      en: [
        "Mentees are now notified in-app when a mentor logs an interaction, schedules a meeting, assigns a goal or writes an evaluation — and mentors when a mentee completes a goal or evaluates them. Stage changes notify from every screen, and companies' interest reaches consenting candidates without revealing the company. All of it can be switched off per category under Account.",
      ],
      tr: [
        "Mentor bir etkileşim kaydı girdiğinde, toplantı planladığında, hedef atadığında veya değerlendirme yazdığında mentee artık uygulama içinde bildirim alıyor — mentee hedef tamamlayınca veya değerlendirme yazınca da mentor. Aşama değişimi hangi ekrandan yapılırsa yapılsın bildiriyor; firma ilgisi, rıza veren adaylara firma kimliği gizli kalarak ulaşıyor. Hepsi Hesap sayfasından kategori bazında kapatılabiliyor.",
      ],
      de: [
        "Mentees werden jetzt in der App benachrichtigt, wenn ihr Mentor eine Interaktion protokolliert, ein Meeting plant, ein Ziel zuweist oder eine Bewertung schreibt — und Mentoren, wenn ein Mentee ein Ziel abschließt oder sie bewertet. Phasenwechsel benachrichtigen von jedem Screen aus, und Unternehmensinteresse erreicht einwilligende Kandidaten ohne Preisgabe des Unternehmens. Alles ist unter Konto pro Kategorie abschaltbar.",
      ],
    },
  },
  {
    version: '0.88.0-beta',
    date: '2026-08-23',
    time: '19:06',
    commit: '02f15d1',
    highlights: {
      en: [
        "Email delivery problems no longer stay silent: the settings page shows the last successful delivery and failures since, and admins are alerted when sending keeps failing.",
      ],
      tr: [
        "E-posta gönderim sorunları artık sessiz kalmıyor: ayarlar sayfası son başarılı gönderimi ve o zamandan beri olan hataları gösteriyor; gönderim sürekli başarısız olursa yöneticiler uyarılıyor.",
      ],
      de: [
        "E-Mail-Zustellprobleme bleiben nicht mehr unbemerkt: Die Einstellungsseite zeigt die letzte erfolgreiche Zustellung und die Fehler seitdem; Admins werden gewarnt, wenn der Versand wiederholt fehlschlägt.",
      ],
    },
  },
  {
    version: '0.87.0-beta',
    date: '2026-08-23',
    time: '17:52',
    commit: '9fd52ec',
    highlights: {
      en: [
        "Mentees can now browse a mentor directory — only mentors who explicitly opted in are listed, and contact details are never shown.",
        "When requesting a mentor, mentees can state a subject area, mentoring languages and an optional preferred mentor; admins see these hints in the approval queue, nothing is auto-assigned.",
      ],
      tr: [
        "Mentee'ler artık bir mentor dizinine göz atabiliyor — yalnızca açıkça onay veren mentorlar listeleniyor ve iletişim bilgileri asla gösterilmiyor.",
        "Mentor talep ederken mentee'ler alan, mentorluk dili ve isteğe bağlı tercih edilen mentor belirtebiliyor; yöneticiler bu ipuçlarını onay kuyruğunda görüyor, hiçbir şey otomatik atanmıyor.",
      ],
      de: [
        "Mentees können jetzt ein Mentorenverzeichnis durchsuchen — gelistet sind nur Mentoren, die ausdrücklich zugestimmt haben, Kontaktdaten werden nie angezeigt.",
        "Bei der Mentor-Anfrage können Mentees Fachgebiet, Mentoring-Sprachen und optional einen Wunsch-Mentor angeben; Admins sehen diese Hinweise in der Warteschlange, nichts wird automatisch zugewiesen.",
      ],
    },
  },
  {
    version: '0.86.1-beta',
    date: '2026-08-23',
    time: '16:46',
    commit: '5e38009',
    highlights: {
      en: [
        "Invited company users see their candidates immediately after registering — previously the portal could stay empty until the next deployment.",
      ],
      tr: [
        "Davet edilen şirket kullanıcıları kayıttan hemen sonra adaylarını görüyor — önceden portal bir sonraki dağıtıma kadar boş kalabiliyordu.",
      ],
      de: [
        "Eingeladene Unternehmensnutzer sehen ihre Kandidaten sofort nach der Registrierung — zuvor konnte das Portal bis zum nächsten Deployment leer bleiben.",
      ],
    },
  },
  {
    version: '0.86.0-beta',
    date: '2026-08-23',
    time: '12:25',
    commit: '559ea7d',
    highlights: {
      en: [
        "Release notes now appear the moment a change goes live: the version number and the what's-new page update with every deployment instead of waiting for a manual bookkeeping step.",
      ],
      tr: [
        "Sürüm notları artık bir değişiklik yayına girdiği anda görünüyor: sürüm numarası ve yenilikler sayfası, elle yapılan bir kayıt adımını beklemek yerine her dağıtımla birlikte güncelleniyor.",
      ],
      de: [
        "Versionshinweise erscheinen jetzt in dem Moment, in dem eine Änderung live geht: Versionsnummer und Neuigkeiten-Seite aktualisieren sich mit jedem Deployment, statt auf einen manuellen Pflegeschritt zu warten.",
      ],
    },
  },
  {
    version: '0.85.0-beta',
    date: '2026-08-23',
    highlights: {
      en: [
        'The mentee portal is no longer one endless page: the dashboard is now a short overview, and your journey, goals & feedback, and questions & requests each have their own tab — on the phone the dashboard shrank to roughly a third of its old height.',
        'Every tab is a real page with its own link, so you can bookmark or share exactly the section you mean and the back button behaves.',
      ],
      tr: [
        'Mentee portalı artık uçsuz bucaksız tek bir sayfa değil: pano kısa bir genel bakışa dönüştü; sürecin, hedefler ve geri bildirim, sorular ve talepler artık kendi sekmelerinde — telefonda pano eski yüksekliğinin yaklaşık üçte birine indi.',
        'Her sekme kendi bağlantısı olan gerçek bir sayfa; tam olarak kastettiğin bölümü yer imine ekleyebilir veya paylaşabilirsin, geri tuşu da beklediğin gibi çalışır.',
      ],
      de: [
        'Das Mentee-Portal ist keine endlose Einzelseite mehr: Das Dashboard ist jetzt ein kurzer Überblick, und dein Weg, Ziele & Feedback sowie Fragen & Anfragen haben eigene Tabs — auf dem Handy schrumpfte das Dashboard auf rund ein Drittel der alten Höhe.',
        'Jeder Tab ist eine echte Seite mit eigenem Link: Du kannst genau den gemeinten Abschnitt als Lesezeichen speichern oder teilen, und die Zurück-Taste verhält sich wie erwartet.',
      ],
    },
  },
  {
    version: '0.84.1-beta',
    date: '2026-08-23',
    highlights: {
      en: [
        'Merging duplicate candidate records now completes cleanly: the merge no longer reports an error after it already succeeded, the audit trail records every merge, and the merged profile keeps a working CV and photo.',
      ],
      tr: [
        'Mükerrer aday kayıtlarını birleştirme artık temiz tamamlanıyor: birleştirme başarıyla bittiği hâlde hata göstermiyor, her birleştirme denetim kaydına geçiyor ve birleşen profilin özgeçmişi ile fotoğrafı çalışır durumda kalıyor.',
      ],
      de: [
        'Das Zusammenführen doppelter Kandidatendatensätze läuft jetzt sauber durch: Es meldet keinen Fehler mehr, nachdem es bereits erfolgreich war, jede Zusammenführung landet im Prüfprotokoll, und das zusammengeführte Profil behält funktionierenden Lebenslauf und Foto.',
      ],
    },
  },
  {
    version: '0.84.0-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'Duplicate candidate records are now caught and mergeable: the admin panel gained a Duplicates screen that finds records that look like the same person (matching name — Turkish characters handled —, phone or e-mail) and lets an admin merge them into one, moving every interaction, message, document, goal, evaluation and stage history along.',
        'Wherever a candidate can be created — mentor entry, CSV import, applications and sign-ups — the system now warns about possible duplicates before a second record is born; nothing is ever merged automatically.',
      ],
      tr: [
        'Yinelenen aday kayıtları artık yakalanıyor ve birleştirilebiliyor: yönetici paneline, aynı kişi gibi görünen kayıtları (Türkçe karakterlere dayanıklı ad, telefon veya e-posta eşleşmesi) bulan bir Yinelenenler ekranı eklendi; yönetici iki kaydı tek kayda birleştirebiliyor — tüm etkileşimler, mesajlar, belgeler, hedefler, değerlendirmeler ve aşama geçmişi birlikte taşınıyor.',
        'Aday oluşturulabilen her yerde — mentor girişi, CSV içe aktarma, başvurular ve kayıtlar — sistem ikinci bir kayıt doğmadan önce olası yinelenenler için uyarıyor; hiçbir şey otomatik birleştirilmiyor.',
      ],
      de: [
        'Doppelte Kandidaten-Datensätze werden jetzt erkannt und lassen sich zusammenführen: Das Admin-Panel hat einen Duplikate-Bildschirm bekommen, der Einträge findet, die nach derselben Person aussehen (Name — türkische Zeichen inklusive —, Telefon oder E-Mail), und sie zu einem Datensatz vereint — mit allen Interaktionen, Nachrichten, Dokumenten, Zielen, Bewertungen und dem Phasenverlauf.',
        'Überall, wo ein Kandidat angelegt werden kann — Mentor-Eingabe, CSV-Import, Bewerbungen und Registrierungen — warnt das System jetzt vor möglichen Duplikaten, bevor ein zweiter Datensatz entsteht; zusammengeführt wird nie automatisch.',
      ],
    },
  },
  {
    version: '0.83.0-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'When assigning a mentor — directly, by approving a mentorship request, or by pre-linking one on an invite — admins now see each mentor’s current load right in the picker, and get a confirmation prompt if that mentor is full or not currently accepting new mentees. It’s only a heads-up: the assignment still goes through if you confirm.',
      ],
      tr: [
        'Bir mentor atarken — doğrudan, bir mentorluk talebini onaylayarak ya da bir davete önceden bağlayarak — adminler artık her mentörün mevcut yükünü seçicide görebiliyor; mentör doluysa veya şu anda yeni mentee almıyorsa bir onay istemi çıkıyor. Bu yalnızca bir bilgilendirme: onaylarsanız atama yine de gerçekleşiyor.',
      ],
      de: [
        'Bei der Zuweisung eines Mentors — direkt, durch Genehmigung einer Mentoring-Anfrage oder durch Vorverknüpfung bei einer Einladung — sehen Admins jetzt die aktuelle Auslastung jedes Mentors direkt in der Auswahl und erhalten eine Bestätigungsabfrage, wenn dieser Mentor ausgelastet ist oder aktuell keine neuen Mentees aufnimmt. Es ist nur ein Hinweis: Die Zuweisung erfolgt trotzdem, wenn du bestätigst.',
      ],
    },
  },
  {
    version: '0.82.0-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'Meeting over? Say so: while a meeting is running, any participant can mark it as over from the dashboard strip — it then disappears for everyone at once, instead of showing "in progress" for the rest of the assumed hour.',
        'The meeting strip can now show who is really in the video call ("2 in the call: …") when the video tenant’s live feed is connected — real names, live, not a guess.',
      ],
      tr: [
        'Toplantı bitti mi? Söyleyin: toplantı sürerken katılımcılardan herhangi biri panodaki şeritten toplantıyı bitti olarak işaretleyebilir — şerit varsayılan bir saatin geri kalanında "devam ediyor" göstermek yerine herkes için aynı anda kaybolur.',
        'Toplantı şeridi, görüntülü görüşme kiracısının canlı akışı bağlıysa görüşmede gerçekten kimlerin olduğunu da gösterebiliyor ("Görüşmede 2 kişi var: …") — tahmin değil, gerçek isimlerle canlı bilgi.',
      ],
      de: [
        'Treffen vorbei? Sag es: Während ein Treffen läuft, kann jede teilnehmende Person es über den Hinweis auf dem Dashboard als beendet markieren — der Hinweis verschwindet dann sofort für alle, statt für den Rest der angenommenen Stunde "läuft" anzuzeigen.',
        'Der Meeting-Hinweis kann jetzt zeigen, wer wirklich im Videoanruf ist („2 im Gespräch: …“), wenn der Live-Feed des Video-Tenants angebunden ist — echte Namen, live, keine Vermutung.',
      ],
    },
  },
  {
    version: '0.81.0-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'Video calls got smarter about hosting: one-on-one meetings run on our dedicated call service (no time limits in the embedded panel), while group meetings and recurring series use the free Jitsi server — so the paid allowance is spent only where it matters.',
        'If an embedded call ever fails to start, the meeting panel now offers "Continue in the free room": the same room on the free server, so everyone still meets in one place with no interruption.',
      ],
      tr: [
        'Görüntülü aramalarda akıllı yönlendirme: birebir görüşmeler özel arama servisimizde çalışıyor (gömülü panelde süre sınırı yok), grup toplantıları ve tekrarlayan seriler ise ücretsiz Jitsi sunucusunu kullanıyor — ücretli kota yalnızca gerektiği yerde harcanıyor.',
        'Gömülü bir arama başlatılamazsa toplantı paneli artık "Ücretsiz odada devam et" seçeneği sunuyor: aynı oda ücretsiz sunucuda da açılıyor, böylece herkes kesintisiz aynı görüşmede buluşuyor.',
      ],
      de: [
        'Videoanrufe werden jetzt klüger geroutet: Einzelgespräche laufen über unseren dedizierten Anrufdienst (ohne Zeitlimit im eingebetteten Panel), Gruppentermine und wiederkehrende Serien nutzen den freien Jitsi-Server — das bezahlte Kontingent wird nur dort verbraucht, wo es zählt.',
        'Falls ein eingebetteter Anruf nicht startet, bietet das Meeting-Panel jetzt „Im freien Raum fortfahren“: derselbe Raum auf dem freien Server, sodass alle ohne Unterbrechung im selben Gespräch landen.',
      ],
    },
  },
  {
    version: '0.80.1-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'Mentors can add their own mentees to their projects again: the member picker now lists a mentor\u2019s mentees, while other mentors\u2019 mentees stay out of reach — hidden from the picker and refused by the API.',
      ],
      tr: [
        'Mentörler kendi mentee\u2019lerini projelerine yeniden ekleyebiliyor: üye seçici artık mentörün kendi mentee\u2019lerini listeliyor; başka mentörlerin mentee\u2019leri ise erişim dışı — seçicide görünmüyor ve API tarafından reddediliyor.',
      ],
      de: [
        'Mentoren können ihre eigenen Mentees wieder zu ihren Projekten hinzufügen: Die Mitgliederauswahl listet jetzt die Mentees des Mentors, während die Mentees anderer Mentoren außer Reichweite bleiben — in der Auswahl verborgen und von der API abgelehnt.',
      ],
    },
  },
  {
    version: '0.80.0-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'Projects can now be owned by a mentee: when creating or transferring a project, "A mentee" is a choice of its own with a mentee picker — handy for personal and showcase projects that a mentee genuinely drives.',
      ],
      tr: [
        'Projelerin sahibi artık bir mentee olabilir: proje oluştururken veya devrederken "Bir mentee" ayrı bir seçenek ve mentee seçicisiyle geliyor — bir mentee\u2019nin gerçekten yürüttüğü kişisel ve vitrin projeleri için birebir.',
      ],
      de: [
        'Projekte können jetzt einem Mentee gehören: Beim Anlegen oder Übertragen eines Projekts ist "Ein Mentee" eine eigene Option mit Mentee-Auswahl — praktisch für persönliche und Showcase-Projekte, die ein Mentee wirklich selbst vorantreibt.',
      ],
    },
  },
  {
    version: '0.79.0-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'Notifications now speak your language: the bell and the notifications page show every notification in English, Turkish or German — whichever you use — instead of always English.',
        'Stage-change notifications now tell you which stage you moved from and to, rather than just saying your stage "was updated".',
      ],
      tr: [
        'Bildirimler artık sizin dilinizde: çan ve bildirimler sayfası her bildirimi hep İngilizce göstermek yerine kullandığınız dilde — Türkçe, İngilizce veya Almanca — gösteriyor.',
        'Aşama değişikliği bildirimleri artık yalnızca "güncellendi" demek yerine hangi aşamadan hangi aşamaya geçtiğinizi söylüyor.',
      ],
      de: [
        'Benachrichtigungen sprechen jetzt deine Sprache: Die Glocke und die Benachrichtigungsseite zeigen jede Benachrichtigung auf Deutsch, Türkisch oder Englisch — je nachdem, was du verwendest — statt immer auf Englisch.',
        'Benachrichtigungen zu Phasenwechseln sagen jetzt, von welcher Phase in welche du gewechselt bist, statt nur „wurde aktualisiert“.',
      ],
    },
  },
  {
    version: '0.78.0-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'Converting an account between mentor and mentee is now available right on the person\'s profile page too, not only in the users list.',
        'The converted person is no longer left guessing: they get an email in their own language explaining the change, and an in-app notification pointing at their new workspace greets them at their next sign-in.',
      ],
      tr: [
        'Bir hesabı mentor ile mentee arasında dönüştürme artık yalnızca kullanıcı listesinde değil, kişinin profil sayfasında da yapılabiliyor.',
        'Dönüştürülen kişi artık habersiz kalmıyor: değişikliği açıklayan bir e-postayı kendi dilinde alıyor ve bir sonraki girişinde onu yeni çalışma alanına yönlendiren bir uygulama içi bildirim karşılıyor.',
      ],
      de: [
        'Ein Konto zwischen Mentor und Mentee umzuwandeln geht jetzt auch direkt auf der Profilseite der Person, nicht nur in der Benutzerliste.',
        'Die umgewandelte Person bleibt nicht mehr im Unklaren: Sie erhält eine E-Mail in ihrer Sprache, die die Änderung erklärt, und bei der nächsten Anmeldung begrüßt sie eine In-App-Benachrichtigung, die auf ihren neuen Arbeitsbereich verweist.',
      ],
    },
  },
  {
    version: '0.77.0-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'Sharing your public profile link now looks great everywhere: on LinkedIn, WhatsApp, Slack or X the link unfurls into a branded card showing your name, role, location and top skills — instead of a bare URL.',
      ],
      tr: [
        'Herkese açık profil linkinizi paylaşmak artık her yerde iyi görünüyor: LinkedIn, WhatsApp, Slack veya X’te link, çıplak bir URL yerine adınızı, rolünüzü, konumunuzu ve öne çıkan becerilerinizi gösteren markalı bir karta dönüşüyor.',
      ],
      de: [
        'Das Teilen deines öffentlichen Profillinks sieht jetzt überall gut aus: Auf LinkedIn, WhatsApp, Slack oder X entfaltet sich der Link zu einer Karte mit Name, Rolle, Ort und Top-Skills — statt einer nackten URL.',
      ],
    },
  },
  {
    version: '0.76.0-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'Signing in to the live demo is now one click: the demo’s sign-in page shows the three shared accounts as buttons — pick Admin, Mentor or Mentee and you are in, no credentials to copy.',
      ],
      tr: [
        'Canlı demoya giriş artık tek tık: demonun giriş sayfası üç ortak hesabı buton olarak gösteriyor — Yönetici, Mentor veya Mentee’yi seçin, içeridesiniz; kopyalanacak şifre yok.',
      ],
      de: [
        'Die Anmeldung in der Live-Demo ist jetzt ein Klick: Die Anmeldeseite der Demo zeigt die drei gemeinsamen Konten als Buttons — Admin, Mentor oder Mentee wählen und du bist drin, ohne Zugangsdaten zu kopieren.',
      ],
    },
  },
  {
    version: '0.75.0-beta',
    date: '2026-08-19',
    highlights: {
      en: [
        'You can now try the product before signing up: the home page links to a public live demo with shared accounts and entirely made-up data. Click through the pipeline, log interactions, create projects — it resets twice a day.',
      ],
      tr: [
        'Artık kaydolmadan ürünü deneyebilirsiniz: ana sayfa, ortak hesaplar ve tamamen uydurma verilerle çalışan herkese açık canlı demoya bağlanıyor. Süreçte gezinin, görüşme kaydı girin, proje oluşturun — günde iki kez sıfırlanır.',
      ],
      de: [
        'Du kannst das Produkt jetzt vor der Registrierung ausprobieren: Die Startseite verlinkt auf eine öffentliche Live-Demo mit gemeinsamen Konten und vollständig erfundenen Daten. Klick dich durch die Pipeline, erfasse Interaktionen, lege Projekte an — zweimal täglich wird zurückgesetzt.',
      ],
    },
  },
  {
    version: '0.74.0-beta',
    date: '2026-08-18',
    highlights: {
      en: [
        'Admins can now convert an account between mentor and mentee right from the Users page — a long-time mentee who starts mentoring keeps their whole history instead of needing a fresh account. Existing mentorships are untouched, and the person is signed out everywhere so the new role takes effect at their next sign-in.',
      ],
      tr: [
        'Yöneticiler artık bir hesabı Kullanıcılar sayfasından mentor ile mentee arasında dönüştürebiliyor — mentorluğa başlayan eski bir mentee, yeni bir hesaba gerek kalmadan tüm geçmişini koruyor. Mevcut mentörlükler aynen kalıyor; kişi tüm cihazlardan çıkış yapıyor ve yeni rol bir sonraki girişinde devreye giriyor.',
      ],
      de: [
        'Admins können ein Konto jetzt direkt auf der Benutzerseite zwischen Mentor und Mentee umwandeln — wer als langjähriges Mentee zu mentorieren beginnt, behält die gesamte Historie statt ein neues Konto zu brauchen. Bestehende Mentorschaften bleiben unberührt; die Person wird überall abgemeldet und die neue Rolle gilt ab der nächsten Anmeldung.',
      ],
    },
  },
  {
    version: '0.73.0-beta',
    date: '2026-08-17',
    highlights: {
      en: [
        'Video calls inside the app no longer cut out after five minutes: meetings now run on our own Jitsi tenant, so a call can last as long as it needs to.',
        'You join with your name already filled in, and whoever started the meeting joins as its moderator. Guests still get the same link by email and can join from any browser, with no account and nothing to install.',
      ],
      tr: [
        'Uygulama içindeki görüntülü görüşmeler artık beş dakika sonra kesilmiyor: görüşmeler kendi Jitsi kiracımızda yürüyor, yani bir görüşme gerektiği kadar sürebiliyor.',
        'Görüşmeye adınız hazır girilmiş olarak katılıyorsunuz; görüşmeyi başlatan kişi moderatör oluyor. Davet edilenler yine aynı linki e-postayla alıyor ve hesap açmadan, hiçbir şey kurmadan her tarayıcıdan katılabiliyor.',
      ],
      de: [
        'Videoanrufe in der App brechen nicht mehr nach fünf Minuten ab: Besprechungen laufen jetzt auf unserem eigenen Jitsi-Tenant und dürfen so lange dauern, wie sie brauchen.',
        'Du nimmst mit bereits eingetragenem Namen teil, und wer die Besprechung gestartet hat, ist deren Moderator. Eingeladene erhalten weiterhin denselben Link per E-Mail und können ohne Konto und ohne Installation aus jedem Browser beitreten.',
      ],
    },
  },
  {
    version: '0.72.0-beta',
    date: '2026-08-14',
    highlights: {
      en: [
        'There is now a public demo you can hand to anyone: they sign in with a shared account and genuinely use the app — moving candidates through the pipeline, logging interactions, creating projects — on data that is entirely made up and resets twice a day.',
        'The demo cannot be broken by its visitors: shared passwords and emails cannot be changed, accounts cannot be erased, file uploads are off, and no email is ever delivered — you can still trigger the flows and see in the admin email log what would have been sent.',
      ],
      tr: [
        'Artık herkese verebileceğiniz herkese açık bir demo var: ortak bir hesapla giriş yapıp uygulamayı gerçekten kullanıyorlar — adayları süreçte ilerletmek, görüşme kaydı girmek, proje oluşturmak — tamamen uydurma ve günde iki kez sıfırlanan verilerle.',
        'Demoyu ziyaretçileri bozamaz: ortak şifreler ve e-postalar değiştirilemez, hesaplar silinemez, dosya yükleme kapalıdır ve hiçbir e-posta gönderilmez — akışları yine tetikleyebilir, yönetici e-posta kaydında nelerin gideceğini görebilirsiniz.',
      ],
      de: [
        'Es gibt jetzt eine öffentliche Demo, die Sie jedem geben können: Man meldet sich mit einem geteilten Konto an und nutzt die App wirklich — Kandidaten durch die Pipeline bewegen, Gespräche erfassen, Projekte anlegen — mit vollständig erfundenen Daten, die zweimal täglich zurückgesetzt werden.',
        'Besucher können die Demo nicht kaputt machen: geteilte Passwörter und E-Mail-Adressen lassen sich nicht ändern, Konten nicht löschen, Datei-Uploads sind aus, und es wird keine E-Mail zugestellt — die Abläufe lassen sich trotzdem auslösen, und das Admin-E-Mail-Protokoll zeigt, was gesendet worden wäre.',
      ],
    },
  },
  {
    version: '0.71.2-beta',
    date: '2026-08-14',
    highlights: {
      en: [
        'When the public project showcase is empty, it now suggests asking your mentor about projects you can join.',
      ],
      tr: [
        'Herkese açık proje vitrini boş olduğunda artık mentörüne katılabileceğin projeleri sorman öneriliyor.',
      ],
      de: [
        'Wenn das öffentliche Projekt-Schaufenster leer ist, wird dir jetzt empfohlen, deine Mentorin oder deinen Mentor nach Projekten zu fragen, denen du beitreten kannst.',
      ],
    },
  },
  {
    version: '0.71.0-beta',
    date: '2026-08-14',
    highlights: {
      en: [
        'Mentors can now say whether they are open to a new mentee right now — separate from how many they are willing to take in total, so you can pause new matches while on leave without changing your limit.',
      ],
      tr: [
        'Mentorlar artık şu anda yeni bir mentee alıp almayacaklarını belirtebiliyor — toplamda kaç kişi alabileceklerinden ayrı bir ayar; böylece izinde olduğunuzda limitinizi değiştirmeden yeni eşleşmeleri durdurabilirsiniz.',
      ],
      de: [
        'Mentor:innen können jetzt angeben, ob sie aktuell ein neues Mentee aufnehmen möchten — unabhängig davon, wie viele sie insgesamt begleiten wollen. So lassen sich neue Zuordnungen während einer Abwesenheit pausieren, ohne das Limit zu ändern.',
      ],
    },
  },
  {
    version: '0.70.0-beta',
    date: '2026-08-14',
    highlights: {
      en: ['Companies can now shortlist candidates for a specific requisition and request an interview. The program team or the candidate’s mentor reviews each request, and approved interviews can be scheduled through the existing meeting calendar.'],
      tr: ['Şirketler artık adayları belirli bir iş talebi için kısa listeye alabilir ve mülakat talep edebilir. Her talebi program ekibi veya adayın mentoru değerlendirir; onaylanan mülakatlar mevcut toplantı takvimi üzerinden planlanabilir.'],
      de: ['Unternehmen können Kandidaten jetzt für eine bestimmte Stellenanforderung auf die Shortlist setzen und ein Interview anfragen. Das Programmteam oder der Mentor des Kandidaten prüft die Anfrage; genehmigte Interviews lassen sich über den bestehenden Besprechungskalender planen.'],
    },
  },
  {
    version: '0.69.0-beta',
    date: '2026-08-14',
    highlights: {
      en: ['Admins and company teams can now manage structured hiring requisitions: define the role and required skills, track openings and filled positions, assign an owner, and move each request through its lifecycle.'],
      tr: ['Yöneticiler ve şirket ekipleri artık yapılandırılmış işe alım taleplerini yönetebilir: pozisyonu ve gerekli yetkinlikleri tanımlayabilir, kontenjan ile dolulukları izleyebilir, sorumlu atayabilir ve her talebin durumunu yönetebilir.'],
      de: ['Admins und Unternehmensteams können jetzt strukturierte Stellenanforderungen verwalten: Rolle und erforderliche Kenntnisse festlegen, offene und besetzte Stellen verfolgen, Verantwortliche zuweisen und den Status jeder Anforderung steuern.'],
    },
  },
  {
    version: '0.68.0-beta',
    date: '2026-08-14',
    highlights: {
      en: [
        'Admins and mentors can now generate an internship completion certificate or a reference letter for a mentee once their internship is done — pick English, Turkish or German, review and edit the text, then generate a PDF that carries your organization\'s name, logo and color.',
        'The mentee can download their certificate any time from their portal, right alongside their other documents — nobody else\'s certificate is visible to them.',
      ],
      tr: [
        'Yöneticiler ve mentörler artık bir mentee\'nin stajı tamamlandığında staj tamamlama belgesi veya referans mektubu oluşturabilir — İngilizce, Türkçe veya Almanca seçip metni gözden geçirip düzenleyebilir, ardından kurumunuzun adını, logosunu ve rengini taşıyan bir PDF oluşturabilirsiniz.',
        'Mentee kendi belgesini istediği zaman portalından, diğer belgelerinin yanında indirebilir — başka birinin belgesi kendisine görünmez.',
      ],
      de: [
        'Admins und Mentoren können jetzt, sobald ein Praktikum abgeschlossen ist, für die Mentee eine Praktikumsbescheinigung oder ein Referenzschreiben erstellen — Englisch, Türkisch oder Deutsch wählen, den Text prüfen und anpassen und dann ein PDF mit dem Namen, Logo und der Farbe deiner Organisation erzeugen.',
        'Die Mentee kann ihre Bescheinigung jederzeit im Portal herunterladen, direkt neben ihren anderen Dokumenten — die Bescheinigung anderer ist für sie nicht sichtbar.',
      ],
    },
  },
  {
    version: '0.67.0-beta',
    date: '2026-08-14',
    highlights: {
      en: [
        'You can now write one internship report each week from your portal, save it as a draft, submit it when it is ready and print your report history as an internship diary.',
        'Your mentor reviews each submitted report from your mentee page. They can approve it or request changes with a comment, and you receive the result in the app.',
        'If reports are missed for two completed weeks, the mentor attention list highlights it. A Friday reminder also arrives in your selected language; email reminders respect your notification preference and are never repeated in the same week.',
      ],
      tr: [
        'Artık portalından her hafta bir staj raporu yazabilir, taslak olarak saklayabilir, hazır olduğunda gönderebilir ve rapor geçmişini staj günlüğü olarak yazdırabilirsin.',
        'Mentörün gönderdiğin her raporu mentee sayfandan inceler. Raporu onaylayabilir veya yorumla değişiklik isteyebilir; sonucu uygulama içinde alırsın.',
        'Tamamlanmış iki haftanın raporu eksikse bu durum mentörün dikkat listesinde görünür. Cuma hatırlatması da seçtiğin dilde gelir; e-posta tercihin korunur ve aynı hafta ikinci kez hatırlatma gönderilmez.',
      ],
      de: [
        'Du kannst jetzt jede Woche einen Praktikumsbericht in deinem Portal schreiben, als Entwurf speichern, fertig einreichen und den Berichtsverlauf als Praktikumstagebuch drucken.',
        'Dein Mentor prüft jeden eingereichten Bericht auf deiner Mentee-Seite. Er kann ihn genehmigen oder mit einem Kommentar Änderungen anfordern; das Ergebnis erhältst du in der App.',
        'Fehlen Berichte für zwei abgeschlossene Wochen, erscheint dies in der Aufmerksamkeit-Liste des Mentors. Die Freitags-Erinnerung kommt in deiner gewählten Sprache; E-Mail-Einstellungen werden beachtet und in derselben Woche gibt es keine zweite Erinnerung.',
      ],
    },
  },
  {
    version: '0.66.0-beta',
    date: '2026-08-14',
    highlights: {
      en: [
        'Organizations can now define their own required documents for each role and pipeline stage. Admins can see who is missing what, while mentees see a clear “Missing documents” card only when they have something to upload.',
        'Document uploads can be matched to a requirement without changing the familiar upload, version history, template or access-control experience.',
        'People with outstanding mandatory documents receive at most one reminder for each item per week, in their selected language and according to their email preferences.',
      ],
      tr: [
        'Kurumlar artık her rol ve süreç aşaması için kendi zorunlu belgelerini tanımlayabilir. Yöneticiler kimin hangi belgesinin eksik olduğunu görür; menteeler ise yalnızca yüklemeleri gereken bir belge varsa açık bir “Eksik belgelerim” kartı görür.',
        'Belge yüklemeleri, alışılmış yükleme, sürüm geçmişi, şablon ve erişim kontrolü deneyimi değişmeden bir gereksinimle eşleştirilebilir.',
        'Zorunlu belgesi eksik olan kişiler, her belge için haftada en fazla bir kez, seçtikleri dilde ve e-posta tercihlerine uygun bir hatırlatma alır.',
      ],
      de: [
        'Organisationen können jetzt eigene Pflichtdokumente je Rolle und Pipeline-Phase festlegen. Admins sehen, wem welches Dokument fehlt; Mentees sehen die Karte „Fehlende Dokumente“ nur, wenn sie tatsächlich etwas hochladen müssen.',
        'Uploads lassen sich einer Anforderung zuordnen, ohne den vertrauten Ablauf für Uploads, Versionsverlauf, Vorlagen oder Zugriffsschutz zu verändern.',
        'Personen mit fehlenden Pflichtdokumenten erhalten pro Dokument höchstens eine Erinnerung je Woche — in ihrer gewählten Sprache und entsprechend ihren E-Mail-Einstellungen.',
      ],
    },
  },
  {
    version: '0.65.0-beta',
    date: '2026-08-14',
    highlights: {
      en: [
        'Moving a mentee to a stage like "Internship dropped" now asks why — pick from a short list of reasons (or add a note for "Other"), so the team can see patterns in why people drop off.',
        'Admin Analytics has a new "Drop-off reasons" breakdown by stage, and the Excel export now includes it too.',
      ],
      tr: [
        'Bir mentee’yi “Staj bırakıldı” gibi bir aşamaya taşırken artık neden sorulur — kısa bir listeden seçim yapabilir (ya da “Diğer” için not ekleyebilirsiniz), böylece ekip kayıpların nedenlerindeki örüntüleri görebilir.',
        'Admin Analitik sayfasına aşamaya göre yeni bir “Kayıp sebepleri” dökümü eklendi; Excel dışa aktarımı da bunu artık içeriyor.',
      ],
      de: [
        'Wenn ein Mentee in eine Phase wie „Praktikum abgebrochen“ verschoben wird, wird jetzt nach dem Grund gefragt — aus einer kurzen Liste auswählen (oder bei „Sonstiges“ eine Notiz hinzufügen), damit das Team Muster bei Abbrüchen erkennen kann.',
        'Die Admin-Analyse zeigt jetzt eine neue Aufschlüsselung „Abbruchgründe“ nach Phase, und der Excel-Export enthält sie ebenfalls.',
      ],
    },
  },
  {
    version: '0.64.0-beta',
    date: '2026-08-10',
    highlights: {
      en: [
        'Offer management: admins can now create, preview and send a job offer straight from a candidate\'s Mentorship card, with a clear history of every step.',
        'Mentees see their offer on the portal dashboard — position, company, start date, a countdown to the decision deadline, and (for their own offer) the compensation note — and can accept or decline it with one click, decline reasons included.',
        'Offers you don\'t act on in time are automatically marked expired, and everyone involved gets notified either way — sent, accepted, declined or expired.',
      ],
      tr: [
        'Teklif yönetimi: yöneticiler artık bir adayın Mentorluk kartından doğrudan bir iş teklifi oluşturup önizleyebilir ve gönderebilir; her adım geçmişte net şekilde görünür.',
        'Adaylar tekliflerini portal panolarında görür — pozisyon, şirket, başlangıç tarihi, karar süresine geri sayım ve (kendi teklifleriyse) ücret notu — ve tek tıkla kabul veya ret edebilir; ret nedenleri dahil.',
        'Zamanında karar verilmeyen teklifler otomatik olarak süresi doldu olarak işaretlenir ve ilgili herkes gönderildi, kabul, ret veya süre dolumu için bilgilendirilir.',
      ],
      de: [
        'Angebotsverwaltung: Admins können jetzt direkt von der Mentoring-Karte eines Kandidaten ein Jobangebot erstellen, in der Vorschau prüfen und senden — mit einer klaren Historie jedes Schritts.',
        'Kandidaten sehen ihr Angebot im Portal-Dashboard — Position, Unternehmen, Starttermin, ein Countdown bis zur Entscheidungsfrist und (bei ihrem eigenen Angebot) den Vergütungshinweis — und können es mit einem Klick annehmen oder ablehnen, inklusive Ablehnungsgründen.',
        'Nicht rechtzeitig beantwortete Angebote werden automatisch als abgelaufen markiert, und alle Beteiligten werden in jedem Fall benachrichtigt — gesendet, angenommen, abgelehnt oder abgelaufen.',
      ],
    },
  },
  {
    version: '0.63.2-beta',
    date: '2026-08-11',
    highlights: {
      en: ['The offline page now includes a direct link to https://crm.ersah.in so you can quickly return to the main site once your connection is back.'],
      tr: ['Çevrimdışı sayfasında artık https://crm.ersah.in bağlantısı var; bağlantın geri geldiğinde ana siteye hızlıca dönebilirsin.'],
      de: ['Die Offline-Seite enthält jetzt einen direkten Link zu https://crm.ersah.in, damit du nach der Wiederverbindung schnell zur Hauptseite zurückkommst.'],
    },
  },
  {
    version: '0.63.1-beta',
    date: '2026-08-09',
    highlights: {
      en: [
        'Links inside notification emails now stop working after 90 days. If you open an old email and the link has expired, sign in and the conversation is waiting for you.',
        'The unread summary email is lighter: reactions now live on the individual message notification, where the emoji clearly belongs to one message. This also keeps the summary out of spam folders.',
      ],
      tr: [
        'Bildirim e-postalarındaki bağlantılar artık 90 gün sonra geçerliliğini yitiriyor. Eski bir e-postayı açıp bağlantının süresi dolmuşsa, giriş yaptığınızda sohbet sizi bekliyor olacak.',
        'Okunmamış özet e-postası sadeleşti: tepki emojileri artık tek tek mesaj bildirimlerinde — emojinin hangi mesaja ait olduğu orada net. Bu aynı zamanda özetin spam klasörüne düşmesini de engelliyor.',
      ],
      de: [
        'Links in Benachrichtigungs-E-Mails verlieren nach 90 Tagen ihre Gültigkeit. Wenn du eine alte E-Mail öffnest und der Link abgelaufen ist, melde dich an — die Unterhaltung wartet dort auf dich.',
        'Die Zusammenfassung ungelesener Nachrichten ist schlanker: Reaktionen sitzen jetzt in der einzelnen Nachrichtenbenachrichtigung, wo das Emoji eindeutig zu einer Nachricht gehört. Das hält die Zusammenfassung außerdem aus dem Spam-Ordner.',
      ],
    },
  },
  {
    version: '0.63.0-beta',
    date: '2026-08-09',
    highlights: {
      en: [
        'You can now set your own timezone under Settings → Timezone, whatever your role, and change it whenever you move. Everything with a time on it — meeting invitations, reminders, emails — follows that setting.',
        'New accounts pick up the timezone of the browser they signed up in, so the very first emails already arrive on the right clock instead of the system default.',
        'When you schedule a meeting, you now see what the time you picked reads as on every invited person’s clock before you send the invite — one line per timezone, so a call across Istanbul, Berlin and London can be confirmed at a glance instead of over chat.',
        'The same preview appears when a mentee proposes a meeting time and when a project’s weekly slot is set, so nobody has to do the arithmetic in their head.',
        'Every email that mentions a time now says which timezone it is written in, with a small link to change yours if it is wrong. Where the other participants are on different clocks, their times are listed too.',
      ],
      tr: [
        'Artık rolünüz ne olursa olsun kendi saat diliminizi Ayarlar → Saat dilimi bölümünden seçebilir, taşındığınızda değiştirebilirsiniz. Saat içeren her şey — toplantı davetleri, hatırlatmalar, e-postalar — bu ayarı takip eder.',
        'Yeni hesaplar, kayıt oldukları tarayıcının saat dilimini alır; böylece ilk e-postalar bile sistem varsayılanı yerine doğru saatle gelir.',
        'Bir toplantı planlarken, seçtiğiniz saatin davet ettiğiniz her kişinin saatiyle ne anlama geldiğini daveti göndermeden önce görürsünüz — her saat dilimi için bir satır. Böylece İstanbul, Berlin ve Londra arasındaki bir görüşme sohbette değil, tek bakışta teyit edilir.',
        'Aynı önizleme, bir menteenin toplantı saati önerdiği yerde ve projenin haftalık toplantısı ayarlanırken de çıkar; kimsenin kafadan hesap yapması gerekmez.',
        'Saat içeren her e-posta artık hangi saat dilimine göre yazıldığını belirtiyor ve yanlışsa kendi diliminizi değiştirebileceğiniz küçük bir bağlantı veriyor. Diğer katılımcılar farklı saatlerdeyse onların saatleri de listeleniyor.',
      ],
      de: [
        'Du kannst deine Zeitzone jetzt unter Einstellungen → Zeitzone selbst festlegen — unabhängig von deiner Rolle — und sie ändern, wenn du umziehst. Alles mit einer Uhrzeit (Besprechungseinladungen, Erinnerungen, E-Mails) richtet sich danach.',
        'Neue Konten übernehmen die Zeitzone des Browsers, in dem sie angelegt wurden. So kommen schon die ersten E-Mails auf der richtigen Uhr an statt auf der Systemvorgabe.',
        'Beim Planen einer Besprechung siehst du vor dem Absenden, was die gewählte Zeit auf der Uhr jeder eingeladenen Person bedeutet — eine Zeile pro Zeitzone. Ein Termin über Istanbul, Berlin und London lässt sich damit auf einen Blick bestätigen statt im Chat.',
        'Dieselbe Vorschau erscheint, wenn ein Mentee eine Zeit vorschlägt und wenn der wöchentliche Projekttermin gesetzt wird — niemand muss mehr im Kopf umrechnen.',
        'Jede E-Mail mit einer Uhrzeit nennt jetzt die Zeitzone, in der sie geschrieben ist, mit einem kleinen Link, um deine zu korrigieren. Sind die anderen Teilnehmer auf anderen Uhren, stehen deren Zeiten ebenfalls dabei.',
      ],
    },
  },
  {
    version: '0.62.0-beta',
    date: '2026-08-09',
    highlights: {
      en: [
        'The user list now says why an account is inactive instead of just labelling it "Inactive": never confirmed their email, waiting for your approval, switched off by an admin, or a record with no sign-in at all. Each one tells you what to do about it.',
        'Accounts that never clicked their confirmation link now have a "Resend verification" button right in the list — you no longer have to wait for the person to come back and try signing in.',
        'When you write to someone who cannot sign in yet, the message box warns you before you type: they will not see it in the app, and if the record only has a placeholder address, no email reaches them either.',
        'Admin → Settings now shows a log of recent outgoing email, so you can tell "our mail never went out" apart from "they read it and did not reply".',
        'If you answer a message straight from your email, it now counts as read — that conversation (and everything before it) stops showing up in your unread summary. Before this, replying by email left everything looking unread and the same reminder kept arriving.',
        'Notification emails now carry the same five reactions as the app plus a "mark as read" link. One tap from your inbox leaves the reaction on that exact message and clears the conversation — no need to open the app at all.',
        'Email now goes out over two separate channels: the things a person is waiting for (sign-up confirmations, invitations, password resets, message notifications) travel the route optimised for reaching the inbox, while routine digests and reminders go the other way. The panel shows how much of the daily allowance each one is using, and which job is spending it.',
      ],
      tr: [
        'Kullanıcı listesi artık bir hesabın neden pasif olduğunu söylüyor; sadece "Pasif" demiyor: e-postasını hiç doğrulamadı, onayınızı bekliyor, bir yönetici kapattı ya da hiç girişi olmayan bir kayıt. Her biri ne yapmanız gerektiğini de belirtiyor.',
        'Doğrulama bağlantısına hiç tıklamamış hesaplar için listede artık "Doğrulamayı yeniden gönder" butonu var — kişinin geri dönüp giriş denemesini beklemeniz gerekmiyor.',
        'Henüz giriş yapamayan birine yazarken mesaj kutusu siz yazmadan önce uyarıyor: bu kişi mesajı uygulamada göremeyecek, kayıtta yalnızca yer tutucu bir adres varsa e-posta da ulaşmayacak.',
        'Yönetici → Ayarlar bölümünde artık son giden e-postaların kaydı görünüyor; böylece "mailimiz hiç gitmemiş" ile "okudu ama cevap vermedi" durumlarını ayırt edebiliyorsunuz.',
        'Bir mesaja doğrudan e-postadan cevap verdiğinizde artık okundu sayılıyor; o sohbet (ve öncesindeki her şey) okunmamış özetinde çıkmayı bırakıyor. Önceden e-postadan cevap verseniz bile her şey okunmamış görünüyor ve aynı hatırlatma gelip duruyordu.',
        'Bildirim e-postalarında artık uygulamadaki beş tepki emojisi ve bir "okundu işaretle" bağlantısı var. Gelen kutunuzdan tek dokunuşla tepkiniz tam o mesaja bırakılıyor ve sohbet temizleniyor — uygulamayı açmanıza hiç gerek kalmıyor.',
        'E-postalar artık iki ayrı kanaldan gidiyor: kişinin beklediği şeyler (kayıt onayı, davet, parola sıfırlama, mesaj bildirimi) gelen kutusuna ulaşmak için en iyi yoldan, rutin özet ve hatırlatmalar ise diğerinden. Panel, günlük hakkın ne kadarının kullanıldığını ve hangi işin harcadığını gösteriyor.',
      ],
      de: [
        'Die Benutzerliste sagt jetzt, *warum* ein Konto inaktiv ist, statt nur "Inaktiv": E-Mail nie bestätigt, wartet auf deine Freigabe, von einem Admin deaktiviert oder ein Datensatz ganz ohne Login. Zu jedem steht dabei, was zu tun ist.',
        'Konten, die den Bestätigungslink nie angeklickt haben, bekommen in der Liste einen Button "Bestätigung erneut senden" — du musst nicht mehr warten, bis die Person selbst einen Anmeldeversuch macht.',
        'Wenn du jemandem schreibst, der sich noch nicht anmelden kann, warnt das Nachrichtenfeld schon vor dem Tippen: Die Person sieht die Nachricht nicht in der App, und bei einer Platzhalter-Adresse erreicht sie auch keine E-Mail.',
        'Unter Administration → Einstellungen siehst du jetzt ein Protokoll der zuletzt versendeten E-Mails — so lässt sich "unsere Mail ging nie raus" von "gelesen, aber nicht geantwortet" unterscheiden.',
        'Wenn Sie direkt aus Ihrer E-Mail auf eine Nachricht antworten, gilt sie jetzt als gelesen — diese Unterhaltung (und alles davor) taucht in Ihrer Zusammenfassung nicht mehr auf. Bisher blieb beim Antworten per E-Mail alles ungelesen und dieselbe Erinnerung kam immer wieder.',
        'Benachrichtigungs-E-Mails enthalten jetzt dieselben fünf Reaktionen wie die App sowie einen Link "Als gelesen markieren". Ein Tippen aus dem Postfach setzt die Reaktion an genau diese Nachricht und räumt die Unterhaltung auf — die App muss dafür gar nicht geöffnet werden.',
        'E-Mails laufen jetzt über zwei getrennte Kanäle: Was jemand erwartet (Registrierungsbestätigung, Einladung, Passwort-Reset, Nachrichtenbenachrichtigung) nimmt den Weg, der am zuverlässigsten im Posteingang landet; routinemäßige Zusammenfassungen und Erinnerungen den anderen. Das Panel zeigt, wie viel des Tageskontingents verbraucht ist und welcher Job es verbraucht.',
      ],
    },
  },
  {
    version: '0.61.1-beta',
    date: '2026-08-09',
    highlights: {
      en: [
        'Opening the release notes, privacy or terms pages while signed in no longer shows a logged-out menu. You stay signed in and get a link straight back to your dashboard.',
      ],
      tr: [
        'Giriş yapmışken sürüm notları, gizlilik veya kullanım şartları sayfalarını açtığınızda menü artık çıkış yapmışsınız gibi görünmüyor. Oturumunuz açık kalıyor ve doğrudan panelinize dönen bir bağlantı çıkıyor.',
      ],
      de: [
        'Wenn du die Release-Notes, den Datenschutz oder die Nutzungsbedingungen im angemeldeten Zustand öffnest, erscheint kein abgemeldetes Menü mehr. Du bleibst angemeldet und bekommst einen direkten Link zurück zu deinem Bereich.',
      ],
    },
  },
  {
    version: '0.61.0-beta',
    date: '2026-08-09',
    highlights: {
      en: [
        'Every public page — the home page, features, for companies, the mentor application, the project showcase and the privacy, terms and code of conduct pages — now has the same header and footer instead of a different one on each.',
        'The logo takes you to the home page from anywhere, including the home page itself, where it was not a link before.',
        'The new footer links the pages to each other. If you arrive on the privacy notice from a search result you can now reach the rest of the site from it, and switch language or theme there.',
        'On a phone the navigation is now a menu. "Features" and "For companies" used to be hidden entirely at that width, with nothing to open in their place.',
        'Moving between these pages is quicker: they now load the part that changed instead of the whole page again.',
      ],
      tr: [
        'Herkese açık sayfaların hepsi — ana sayfa, özellikler, firmalar için, mentor başvurusu, proje vitrini ve gizlilik, kullanım şartları, davranış kuralları sayfaları — artık her birinde farklı olan değil, aynı üst ve alt bölümü kullanıyor.',
        'Logo her yerden ana sayfaya götürüyor; daha önce link olmayan ana sayfanın kendisinde de.',
        'Yeni alt bölüm sayfaları birbirine bağlıyor. Arama sonucundan gizlilik metnine düştüyseniz artık oradan sitenin geri kalanına geçebilir, dili veya temayı da değiştirebilirsiniz.',
        'Telefonda gezinme artık bir menü. "Özellikler" ve "Firmalar için" o genişlikte tamamen gizleniyordu ve yerine açılacak bir şey de yoktu.',
        'Bu sayfalar arasında geçiş daha hızlı: tüm sayfa yeniden değil, yalnızca değişen kısım yükleniyor.',
      ],
      de: [
        'Alle öffentlichen Seiten — Startseite, Funktionen, für Unternehmen, Mentor-Bewerbung, Projektschaufenster sowie Datenschutz, Nutzungsbedingungen und Verhaltenskodex — haben jetzt denselben Kopf- und Fußbereich statt auf jeder Seite einen anderen.',
        'Das Logo führt von überall zur Startseite, auch auf der Startseite selbst, wo es vorher kein Link war.',
        'Der neue Fußbereich verbindet die Seiten miteinander. Wer über eine Suchtreffer-Seite auf der Datenschutzerklärung landet, kommt von dort nun in den Rest der Website und kann Sprache oder Design wechseln.',
        'Auf dem Telefon ist die Navigation jetzt ein Menü. „Funktionen“ und „Für Unternehmen“ waren in dieser Breite komplett ausgeblendet, ohne Ersatz.',
        'Der Wechsel zwischen diesen Seiten geht schneller: Es wird nur noch der geänderte Teil geladen statt der ganzen Seite.',
      ],
    },
  },
  {
    version: '0.60.0-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'There is now a live chat on the home page. If you are looking around and have a question, ask it there instead of writing an email and waiting.',
        'It only appears once you accept marketing cookies — until then nothing is loaded from the chat provider at all. Because that choice now means something new, the cookie banner asks everyone once more.',
      ],
      tr: [
        'Ana sayfada artık canlı sohbet var. Sayfaya göz atarken bir sorunuz olursa e-posta yazıp beklemek yerine oradan sorabilirsiniz.',
        'Sohbet yalnızca pazarlama çerezlerini kabul ettiğinizde çıkıyor; o ana kadar sohbet sağlayıcısından hiçbir şey yüklenmiyor. Bu tercih artık yeni bir anlam taşıdığı için çerez bildirimi herkese bir kez daha soruyor.',
      ],
      de: [
        'Auf der Startseite gibt es jetzt einen Live-Chat. Wenn Sie sich umsehen und eine Frage haben, stellen Sie sie dort — statt eine E-Mail zu schreiben und zu warten.',
        'Er erscheint erst, wenn Sie Marketing-Cookies akzeptieren; bis dahin wird vom Chat-Anbieter überhaupt nichts geladen. Weil diese Entscheidung nun etwas Neues bedeutet, fragt der Cookie-Hinweis alle noch einmal.',
      ],
    },
  },
  {
    version: '0.59.0-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'Names now lead somewhere. Hover a person\u2019s name — or tap it on a phone — and a small card appears with who they are, where they are in the pipeline, their mentor and company, and the language they read, plus buttons to open their profile, message them or email them.',
        'Where clicking the name already does something else, such as ticking a recipient or opening a chat, the card sits on a small icon next to it instead, so nothing you were doing changes.',
      ],
      tr: [
        'İsimler artık bir yere götürüyor. Bir kişinin adının üzerine gelin — telefonda dokunun — küçük bir kart açılıyor: kim olduğu, süreçte nerede olduğu, mentoru ve şirketi, okuduğu dil; ayrıca profilini açma, mesaj gönderme ve e-posta düğmeleri.',
        'Ada tıklamanın zaten bir işi varsa (alıcı işaretlemek, sohbet açmak gibi) kart adın yanındaki küçük bir ikonda duruyor; yaptığınız hiçbir şey değişmiyor.',
      ],
      de: [
        'Namen führen jetzt irgendwohin. Fahren Sie über einen Namen — oder tippen Sie ihn auf dem Handy an — und eine kleine Karte erscheint: wer die Person ist, wo sie im Prozess steht, Mentor und Unternehmen, die gelesene Sprache, dazu Schaltflächen für Profil, Nachricht und E-Mail.',
        'Wo ein Klick auf den Namen bereits etwas anderes tut — einen Empfänger anhaken, einen Chat öffnen — sitzt die Karte stattdessen auf einem kleinen Symbol daneben; an Ihrem Ablauf ändert sich nichts.',
      ],
    },
  },
  {
    version: '0.58.0-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'Bulk emails to mentees can be written in several languages. Pick a ready-made template and all three languages are filled in at once — no more translating by hand before every send.',
        'Each mentee then receives the version in the language they chose. Anyone whose language you did not write gets the one you did, and the composer tells you upfront which languages you have covered.',
      ],
      tr: [
        'Mentee’lere toplu e-postalar birden çok dilde yazılabiliyor. Hazır bir şablon seçtiğinizde üç dil birden doluyor — her gönderimden önce elle çeviri yapmak yok.',
        'Her mentee e-postayı kendi seçtiği dilde alıyor. Dilini yazmadığınız kişiler yazdığınız sürümü alıyor ve besteci hangi dilleri kapsadığınızı baştan söylüyor.',
      ],
      de: [
        'Sammel-E-Mails an Mentees lassen sich in mehreren Sprachen verfassen. Wählen Sie eine fertige Vorlage, und alle drei Sprachen werden auf einmal ausgefüllt — kein Handübersetzen mehr vor jedem Versand.',
        'Jede Mentee erhält dann die Fassung in der selbst gewählten Sprache. Wessen Sprache Sie nicht geschrieben haben, bekommt die, die Sie geschrieben haben — und der Editor sagt Ihnen vorab, welche Sprachen Sie abgedeckt haben.',
      ],
    },
  },
  {
    version: '0.57.0-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'Announcements can be written in several languages at once. The composer has an EN / TR / DE tab with a dot showing which ones you have filled in — write one or write all three.',
        'Everyone then reads the announcement in their own language: on the dashboard, in the announcements archive, in the notification bell, and in the email (the message itself, not just the subject around it). If you did not write their language, they get the version you did write and are told so, instead of a message that looks like it was meant for someone else.',
      ],
      tr: [
        'Duyurular artık birden çok dilde yazılabiliyor. Yazma alanında EN / TR / DE sekmeleri var ve her sekmedeki nokta hangilerini doldurduğunuzu gösteriyor — bir dil de yazabilirsiniz, üçü de.',
        'Herkes duyuruyu kendi dilinde okuyor: panelde, duyuru arşivinde, bildirim zilinde ve e-postada (yalnızca konu değil, mesajın kendisi). Bir kişinin dilini yazmadıysanız yazdığınız sürümü görüyor ve bunun böyle olduğu kendisine söyleniyor — başkasına yazılmış gibi duran bir mesajla baş başa kalmıyor.',
      ],
      de: [
        'Ankündigungen lassen sich jetzt in mehreren Sprachen zugleich verfassen. Der Editor hat EN- / TR- / DE-Reiter, und ein Punkt zeigt, welche Sie schon ausgefüllt haben — schreiben Sie eine oder alle drei.',
        'Jede Person liest die Ankündigung dann in ihrer eigenen Sprache: im Dashboard, im Ankündigungsarchiv, in der Benachrichtigungsglocke und in der E-Mail (die Nachricht selbst, nicht nur der Betreff darum herum). Haben Sie ihre Sprache nicht geschrieben, bekommt sie die verfasste Fassung — mit einem Hinweis, statt einer Nachricht, die wirkt, als sei sie für jemand anderen gedacht.',
      ],
    },
  },
  {
    version: '0.56.1-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'Announcements can now be corrected or taken back. Editing one fixes it everywhere it landed — including the notification already sitting in each person\u2019s bell — and it is not sent again, so a typo fix does not ping everyone a second time. Deleting one removes it from the announcements page and from those notifications too.',
      ],
      tr: [
        'Duyurular artık düzeltilebiliyor ve geri alınabiliyor. Bir duyuruyu düzenlemek onu ulaştığı her yerde düzeltir — herkesin bildirim zilinde duran bildirim dâhil — ve yeniden gönderilmez, yani bir yazım hatasını düzeltmek kimseye ikinci kez bildirim çıkarmaz. Silmek ise duyuruyu hem duyurular sayfasından hem o bildirimlerden kaldırır.',
      ],
      de: [
        'Ankündigungen lassen sich jetzt korrigieren oder zurücknehmen. Eine Bearbeitung berichtigt sie überall dort, wo sie angekommen ist — auch in der Benachrichtigung, die bereits in der Glocke jeder Person liegt — und sie wird nicht erneut versendet, eine Tippfehler-Korrektur benachrichtigt also niemanden ein zweites Mal. Beim Löschen verschwindet sie von der Ankündigungsseite und aus diesen Benachrichtigungen.',
      ],
    },
  },
  {
    version: '0.56.0-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'You can now see which language someone reads before you write to them. A small EN / TR / DE chip sits next to their name on the candidate list, in a one-to-one chat header, and in the bulk email recipient list. A greyed-out chip means that person never picked a language and will get the app default.',
        'Sending one email to several people? The composer sums up the languages of everyone you have ticked, so you know what you are writing across before you start.',
      ],
      tr: [
        'Artık birine yazmadan önce hangi dili okuduğunu görebiliyorsunuz. Adının yanında küçük bir EN / TR / DE rozeti duruyor: aday listesinde, birebir sohbet başlığında ve toplu e-posta alıcı listesinde. Soluk bir rozet, o kişinin hiç dil seçmediğini ve uygulamanın varsayılanını alacağını gösterir.',
        'Birden çok kişiye tek e-posta mı? Besteci, işaretlediğiniz herkesin dillerini özetliyor; böylece yazmaya başlamadan önce hangi dillere hitap ettiğinizi biliyorsunuz.',
      ],
      de: [
        'Sie sehen jetzt, welche Sprache jemand liest, bevor Sie schreiben. Neben dem Namen steht ein kleines EN- / TR- / DE-Kürzel: in der Kandidatenliste, im Kopf eines Einzelchats und in der Empfängerliste des Sammel-E-Mail-Editors. Ein ausgegrautes Kürzel bedeutet, dass diese Person nie eine Sprache gewählt hat und die Standardsprache der App erhält.',
        'Eine E-Mail an mehrere Personen? Der Editor fasst die Sprachen aller Angehakten zusammen — so wissen Sie vorher, in welche Sprachen Sie hineinschreiben.',
      ],
    },
  },
  {
    version: '0.55.7-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'Announcements now start the day you join. A new account used to open onto everyone else\'s back catalogue — "the meeting has started", "re-point your git remote today" — messages written for the people who were there, which are confusing to read weeks later. You now see what was announced from your first day onward, on the dashboard card and in the announcements archive alike.',
      ],
      tr: [
        'Duyurular artık katıldığınız günden başlıyor. Yeni bir hesap, açıldığında herkesin geçmiş duyurularını görüyordu — "toplantı başladı", "bugün git remote adresinizi değiştirin" gibi, o an orada olanlara yazılmış ve haftalar sonra okununca kafa karıştıran mesajlar. Artık ilk gününüzden itibaren duyurulanları görüyorsunuz; hem panel kartında hem duyuru arşivinde.',
      ],
      de: [
        'Ankündigungen beginnen jetzt an dem Tag, an dem Sie dazukommen. Ein neues Konto öffnete sich bisher auf dem Archiv aller anderen — "das Meeting hat begonnen", "richtet heute euer Git-Remote neu aus" — Nachrichten für die, die damals dabei waren, und Wochen später verwirrend. Sie sehen nun, was ab Ihrem ersten Tag angekündigt wurde, auf der Dashboard-Karte wie im Ankündigungsarchiv.',
      ],
    },
  },
  {
    version: '0.55.6-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'A way back out of the project showcase. The page had no sidebar and no back link, so once you opened it the only way out was the browser\'s back button. There is now a back link above the title — it returns you to your own dashboard when you are signed in, and to the home page otherwise.',
      ],
      tr: [
        'Proje vitrininden geri dönüş. Sayfada ne kenar çubuğu ne de geri linki vardı; bir kez açtığınızda çıkmanın tek yolu tarayıcının geri tuşuydu. Artık başlığın üstünde bir geri linki var — oturum açtıysanız sizi kendi panelinize, açmadıysanız ana sayfaya götürüyor.',
      ],
      de: [
        'Ein Weg zurück aus dem Projekt-Showcase. Die Seite hatte weder Seitenleiste noch Zurück-Link — einmal geöffnet, blieb nur der Zurück-Button des Browsers. Über dem Titel steht jetzt ein Zurück-Link: angemeldet zurück zum eigenen Dashboard, sonst zur Startseite.',
      ],
    },
  },
  {
    version: '0.55.5-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'One chat per person. The same contact could appear twice in Messages — a chat opened from their mentee page and one opened from their profile card were two separate threads, each with half of what you had written. They are now a single conversation, with the whole history in order.',
        'Old links still work: a message notification, a digest email or a bookmark to the previous thread opens that one conversation. Mentees reach the same inbox as everyone else, so project chats and group chats are in the list too.',
      ],
      tr: [
        'Kişi başına tek sohbet. Aynı kişi Mesajlar’da iki kez görünebiliyordu — mentee sayfasından açtığınız sohbetle profil kartından açtığınız sohbet iki ayrı oturumdu ve yazdıklarınızın yarısı birinde, yarısı diğerindeydi. Artık tek bir konuşma var, tüm geçmiş sırasıyla orada.',
        'Eski bağlantılar çalışmaya devam ediyor: mesaj bildirimi, özet e-postası ya da eski sohbete kaydettiğiniz bir yer imi hep o tek konuşmayı açıyor. Mentee’ler de herkesle aynı gelen kutusunu kullanıyor; proje ve grup sohbetleri de listede.',
      ],
      de: [
        'Ein Chat pro Person. Dieselbe Person konnte zweimal in den Nachrichten auftauchen — ein über ihre Mentee-Seite geöffneter Chat und ein über ihre Profilkarte geöffneter waren zwei getrennte Verläufe, jeder mit der Hälfte des Geschriebenen. Daraus ist eine Unterhaltung geworden, mit dem vollständigen Verlauf in der richtigen Reihenfolge.',
        'Alte Links funktionieren weiter: eine Nachrichten-Benachrichtigung, eine Zusammenfassungs-E-Mail oder ein Lesezeichen auf den früheren Verlauf öffnen diese eine Unterhaltung. Mentees nutzen denselben Posteingang wie alle anderen — Projekt- und Gruppenchats stehen dort ebenfalls.',
      ],
    },
  },
  {
    version: '0.55.4-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'The goal-template pool on a project now has a "Select all" box above the list. Handing your whole shortlist to a new member is one click instead of twenty; tick it again to clear the selection, and a counter shows how many goals are about to go out.',
      ],
      tr: [
        'Projedeki hedef şablonları listesinin üstüne "Tümünü seç" kutusu eklendi. Kısa listenin tamamını yeni bir üyeye vermek yirmi tık yerine tek tık; tekrar tıklayınca seçim temizleniyor ve yanındaki sayaç kaç hedefin gideceğini gösteriyor.',
      ],
      de: [
        'Der Zielvorlagen-Pool eines Projekts hat jetzt ein „Alle auswählen“-Kästchen über der Liste. Die ganze Auswahl an ein neues Mitglied zu übergeben ist ein Klick statt zwanzig; ein erneuter Klick setzt die Auswahl zurück, und ein Zähler zeigt, wie viele Ziele rausgehen.',
      ],
    },
  },
  {
    version: '0.55.3-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'Fixed a sign-in failure that showed "Unexpected end of JSON input" and let no password through. Signing in now reads only what it needs from your account, so a stray value in a profile field can never cost you access again.',
        'If something does go wrong while signing in, you now get a plain "something went wrong, please try again" instead of an internal error message.',
      ],
      tr: [
        '"Unexpected end of JSON input" hatası veren ve hiçbir şifreyi kabul etmeyen giriş sorunu düzeltildi. Giriş artık hesabınızdan yalnızca ihtiyaç duyduğu alanları okuyor; profil alanlarınızdaki hatalı bir değer bir daha hesabınıza erişiminizi engellemeyecek.',
        'Girişte yine de bir şeyler ters giderse, iç hata mesajı yerine anlaşılır bir "bir şeyler ters gitti, lütfen tekrar dene" mesajı görüyorsunuz.',
      ],
      de: [
        'Ein Anmeldefehler ist behoben, der ‚Unexpected end of JSON input‘ anzeigte und kein Passwort mehr akzeptierte. Die Anmeldung liest jetzt nur noch, was sie wirklich braucht — ein fehlerhafter Wert in einem Profilfeld kann dich nie wieder aussperren.',
        'Geht bei der Anmeldung doch etwas schief, erscheint jetzt ein verständliches ‚Etwas ist schiefgelaufen, bitte versuche es erneut‘ statt einer internen Fehlermeldung.',
      ],
    },
  },
  {
    version: '0.55.2-beta',
    date: '2026-08-08',
    highlights: {
      en: [
        'If an admin switches your account off, the sign-in page now says so. It had started telling you your account was "waiting for a quick review" and that an email was on its way — for an account nobody was reviewing. Accounts that really are waiting for a review still get that message.',
      ],
      tr: [
        'Bir yönetici hesabınızı kapattıysa giriş sayfası artık bunu söylüyor. Bir süredir hesabınızın "kısa bir incelemeyi beklediğini" ve e-posta göndereceğimizi yazıyordu — oysa kimse o hesabı incelemiyordu. Gerçekten incelemeyi bekleyen hesaplar o mesajı görmeye devam ediyor.',
      ],
      de: [
        'Wenn ein Admin dein Konto abschaltet, sagt die Anmeldeseite das jetzt auch. Zuletzt stand dort, dein Konto warte „auf eine kurze Prüfung" und eine E-Mail sei unterwegs — bei einem Konto, das niemand prüfte. Konten, die wirklich auf eine Prüfung warten, sehen diese Meldung weiterhin.',
      ],
    },
  },
  {
    version: '0.55.0-beta',
    date: '2026-08-07',
    highlights: {
      en: [
        'A mentor can now be a mentee too. Helping someone doesn\'t mean you never need help yourself — if a mentor is given a mentor of their own, they get the mentee portal alongside their mentor pages.',
        'The "View as" switch at the bottom of the sidebar carries the third view: Admin, Mentor, Mentee — whichever ones apply to you. Nothing changes for anyone with only one of them.',
        'Admins can put anyone on either side of a mentorship. Both dropdowns now list mentors, mentees and admins, with the usual role first and a small role label on the rest. Nobody can be paired with themselves.',
      ],
      tr: [
        'Bir mentor artık aynı zamanda mentee olabiliyor. Birine yardım ediyor olmak, kendinizin hiç yardıma ihtiyacı olmadığı anlamına gelmiyor — bir mentöre kendi mentörü atandığında, mentor sayfalarının yanında mentee portalı da açılıyor.',
        'Kenar çubuğunun altındaki "Görünüm" düğmesi üçüncü görünümü de taşıyor: Yönetici, Mentor, Mentee — hangileri sizde varsa. Tek görünümü olanlar için hiçbir şey değişmiyor.',
        'Yöneticiler bir mentorluğun iki tarafına da herkesi koyabiliyor. Her iki liste de mentorları, mentee’leri ve yöneticileri gösteriyor; her listede beklenen rol başta, diğerlerinde küçük bir rol etiketi var. Kimse kendisiyle eşleştirilemiyor.',
      ],
      de: [
        'Ein Mentor kann jetzt auch Mentee sein. Wer andere unterstützt, braucht manchmal selbst Unterstützung — bekommt ein Mentor eine eigene Mentorin oder einen eigenen Mentor, steht ihm neben den Mentoren-Seiten auch das Mentee-Portal offen.',
        'Der Schalter „Ansicht" unten in der Seitenleiste trägt die dritte Ansicht mit: Admin, Mentor, Mentee — je nachdem, welche für dich gelten. Für alle mit nur einer Ansicht ändert sich nichts.',
        'Admins können beide Seiten einer Mentorschaft frei besetzen. Beide Listen zeigen jetzt Mentor:innen, Mentees und Admins, die jeweils erwartete Rolle zuerst und bei den übrigen ein kleines Rollen-Label. Niemand lässt sich mit sich selbst verknüpfen.',
      ],
    },
  },
  {
    version: '0.54.0-beta',
    date: '2026-08-07',
    highlights: {
      en: [
        'Mentors: the sidebar now highlights the page you are on, so it is obvious where you are without reading the address bar.',
      ],
      tr: [
        'Mentorlar: kenar çubuğu artık bulunduğunuz sayfayı vurguluyor; adres çubuğuna bakmadan nerede olduğunuz belli oluyor.',
      ],
      de: [
        'Für Mentor:innen: Die Seitenleiste hebt jetzt die Seite hervor, auf der du gerade bist — ein Blick genügt, die Adresszeile brauchst du nicht.',
      ],
    },
  },
  {
    version: '0.53.0-beta',
    date: '2026-08-07',
    highlights: {
      en: [
        'Mentors can now have a public profile page, but only if they switch it on themselves: it shows expertise, languages, how many mentees they currently have and their capacity — never their phone number, and never the names of their mentees.',
        'Mentees see a "view profile" link next to their mentor — only when that mentor has actually made their profile public.',
      ],
      tr: [
        'Mentorların artık herkese açık bir profil sayfası olabiliyor, ama yalnızca kendileri açarsa: uzmanlık alanları, diller, şu anki mentee sayısı ve kapasite görünüyor — telefon numarası ve mentee isimleri asla görünmüyor.',
        'Menteeler, mentorlarının yanında “profili gör” bağlantısını görüyor — yalnızca o mentor profilini herkese açık yaptıysa.',
      ],
      de: [
        'Mentor:innen können jetzt eine öffentliche Profilseite haben, aber nur wenn sie sie selbst freischalten: Sie zeigt Fachgebiete, Sprachen, die aktuelle Zahl der Mentees und die Kapazität — nie die Telefonnummer und nie die Namen der Mentees.',
        'Mentees sehen neben ihrem Mentor einen Link „Profil ansehen“ — nur wenn dieser Mentor sein Profil tatsächlich öffentlich gemacht hat.',
      ],
    },
  },
  {
    version: '0.52.0-beta',
    date: '2026-08-07',
    highlights: {
      en: [
        'Mentors now have their own profile page: "My profile" in the sidebar lets you edit your name, photo, bio, city, links, skills, areas of expertise, how many mentees you can take on, and the languages you speak.',
        'The mentor profile only shows what applies to a mentor — no university, graduation year or CV upload, which belong to mentees.',
      ],
      tr: [
        'Mentorların artık kendi profil sayfası var: kenar çubuğundaki “Profilim” ile adınızı, fotoğrafınızı, biyografinizi, şehrinizi, bağlantılarınızı, yetkinliklerinizi, uzmanlık alanlarınızı, kaç mentee alabileceğinizi ve konuştuğunuz dilleri düzenleyebilirsiniz.',
        'Mentor profilinde yalnızca mentora uygun alanlar görünüyor — üniversite, mezuniyet yılı ve CV yükleme gibi menteeye ait alanlar yok.',
      ],
      de: [
        'Mentor:innen haben jetzt eine eigene Profilseite: Über „Mein Profil“ in der Seitenleiste lassen sich Name, Foto, Kurzprofil, Stadt, Links, Fähigkeiten, Fachgebiete, die Zahl möglicher Mentees und die gesprochenen Sprachen bearbeiten.',
        'Im Mentor-Profil erscheint nur, was zu einem Mentor passt — Universität, Abschlussjahr oder CV-Upload gehören zu Mentees und fehlen dort.',
      ],
    },
  },
  {
    version: '0.51.2-beta',
    date: '2026-08-07',
    highlights: {
      en: [
        'Mentors: the onboarding cards on your dashboard are compact now — they sit side by side on a wide screen instead of one under the other, so the rest of the dashboard stays in view.',
        'Each card folds away with the little arrow. Closed, it still shows the mentee\'s name, how far along they are (e.g. 2/6) and what to do next — and it stays the way you left it next time you come back.',
      ],
      tr: [
        'Mentorlar: panonuzdaki onboarding kartları artık daha derli toplu — geniş ekranda alt alta değil yan yana duruyor, böylece panonun geri kalanı da görünür kalıyor.',
        'Her kart küçük okla katlanıyor. Kapalıyken bile mentee’nin adını, nerede olduğunu (örneğin 2/6) ve sıradaki adımı gösteriyor — üstelik bıraktığınız gibi açılıyor.',
      ],
      de: [
        'Für Mentor:innen: Die Onboarding-Karten auf dem Dashboard sind jetzt kompakt — auf breiten Bildschirmen stehen sie nebeneinander statt untereinander, der Rest des Dashboards bleibt sichtbar.',
        'Jede Karte lässt sich über den kleinen Pfeil einklappen. Eingeklappt zeigt sie weiterhin den Namen, den Fortschritt (z. B. 2/6) und den nächsten Schritt — und bleibt so, wie du sie verlassen hast.',
      ],
    },
  },
  {
    version: '0.51.1-beta',
    date: '2026-08-07',
    highlights: {
      en: [
        'The home page said the product was written by a single person. That is no longer true — a small team works on it now, and the honesty note and the mentor FAQ say so.',
      ],
      tr: [
        'Ana sayfada ürünü tek kişinin yazdığı yazıyordu. Artık doğru değil — üzerinde küçük bir ekip çalışıyor; dürüstlük notu ve mentor SSS’i de böyle diyor.',
      ],
      de: [
        'Auf der Startseite stand, das Produkt werde von einer einzelnen Person geschrieben. Das stimmt nicht mehr — daran arbeitet jetzt ein kleines Team, und der Ehrlichkeits-Hinweis sowie die Mentor-FAQ sagen das auch.',
      ],
    },
  },
  {
    version: '0.51.0-beta',
    date: '2026-08-07',
    highlights: {
      en: [
        'Mentors: a "Send a message" button now sits right on the mentee page — and on every mentee card — so you can write to a mentee without going hunting in the messages inbox.',
        'Never messaged someone before? An empty chat now suggests a first message ("Hi …, welcome aboard!", an intro call, or asking about their goals). Tapping one fills the box with their name already in it, so you can edit before sending.',
      ],
      tr: [
        'Mentorlar: “Mesaj gönder” butonu artık doğrudan mentee sayfasında — ve her mentee kartında — yani mesaj listesinde kişi aramadan yazabilirsiniz.',
        'Daha önce hiç mesajlaşmadınız mı? Boş sohbet artık bir ilk mesaj öneriyor (“Merhaba …, hoş geldin!”, tanışma görüşmesi ya da hedeflerini sorma). Öneriye dokununca kutu, adı da yazılmış olarak dolar; göndermeden önce düzenleyebilirsiniz.',
      ],
      de: [
        'Für Mentor:innen: Die Schaltfläche „Nachricht senden“ steht jetzt direkt auf der Mentee-Seite — und auf jeder Mentee-Karte — du musst die Person nicht mehr im Postfach suchen.',
        'Noch nie geschrieben? Ein leerer Chat schlägt jetzt eine erste Nachricht vor („Hallo …, willkommen!“, ein Kennenlerngespräch oder die Frage nach den Zielen). Ein Tipp darauf füllt das Feld samt Name — vor dem Senden noch änderbar.',
      ],
    },
  },
  {
    version: '0.50.2-beta',
    date: '2026-08-07',
    highlights: {
      en: [
        'Admins: the sidebar now shows how many mentor applications are waiting for review, right next to "Mentor Applications" — no need to open the page to find out whether the queue has anything in it.',
      ],
      tr: [
        'Adminler: kenar çubuğu artık kaç mentor başvurusunun inceleme beklediğini “Mentor Başvuruları” yanında gösteriyor — kuyrukta bir şey var mı diye sayfayı açmaya gerek yok.',
      ],
      de: [
        'Für Admins: In der Seitenleiste steht jetzt direkt neben „Mentor-Bewerbungen“, wie viele Bewerbungen auf Prüfung warten — du musst die Seite nicht mehr öffnen, um zu sehen, ob etwas in der Warteschlange liegt.',
      ],
    },
  },
  {
    version: '0.50.1-beta',
    date: '2026-08-06',
    highlights: {
      en: [
        'Signing up no longer looks like it needs an invitation: the invitation-code box is tucked away, and only opens for people who actually arrived with a code.',
      ],
      tr: [
        'Kaydolmak artık davetiye gerektiriyormuş gibi görünmüyor: davet kodu kutusu katlandı ve yalnızca gerçekten kodla gelenler için açılıyor.',
      ],
      de: [
        'Die Registrierung sieht nicht mehr so aus, als bräuchte sie eine Einladung: Das Feld für den Einladungscode ist eingeklappt und öffnet sich nur für alle, die tatsächlich mit einem Code kommen.',
      ],
    },
  },
  {
    version: '0.50.0-beta',
    date: '2026-08-06',
    highlights: {
      en: [
        'Companies now have a page of their own at /for-companies: what they get, what the pilot means, and a short form to ask for a look. No account needed to ask.',
        'Every enquiry is kept, not just emailed — admins get it in their inbox and in a new “Company enquiries” list, where it can be marked as contacted or closed so nothing sits unanswered.',
        'The buttons on the home page now go where they say: mentors to the mentor application, companies to the company page.',
      ],
      tr: [
        'Firmaların artık kendi sayfası var: /for-companies. Ne aldıklarını, pilot dönemin ne demek olduğunu ve kısa bir talep formunu orada bulacaklar. Sormak için hesap gerekmiyor.',
        'Gelen her talep yalnızca e-postayla gitmiyor, kaydediliyor da — yöneticiler hem gelen kutusunda hem de yeni “Firma talepleri” listesinde görüyor; iletişime geçildi ya da kapatıldı diye işaretlenebiliyor, böylece hiçbir talep cevapsız kalmıyor.',
        'Ana sayfadaki düğmeler artık söyledikleri yere gidiyor: mentorlar mentor başvurusuna, firmalar firma sayfasına.',
      ],
      de: [
        'Unternehmen haben jetzt eine eigene Seite: /for-companies — was sie bekommen, was die Pilotphase bedeutet, und ein kurzes Formular für eine Anfrage. Dafür braucht es kein Konto.',
        'Jede Anfrage wird gespeichert und nicht nur gemailt — Admins sehen sie im Postfach und in der neuen Liste „Unternehmensanfragen“, wo sie als kontaktiert oder geschlossen markiert werden kann. So bleibt nichts unbeantwortet.',
        'Die Schaltflächen auf der Startseite führen jetzt dorthin, wo sie hinführen sollen: Mentoren zur Mentor-Bewerbung, Unternehmen zur Unternehmensseite.',
      ],
    },
  },
  {
    version: '0.49.2-beta',
    date: '2026-08-06',
    highlights: {
      en: [
        'A mentee you added by hand can now get a real account. Until now, adding someone without an e-mail address gave them a stand-in one and there was no way back: they could never sign in, no reset mail could reach them, and nobody could correct the address afterwards.',
        'On the mentee\'s page you now enter their real address and send them an activation link. It stays the same record — the interaction log, the stage history and the company link are all kept.',
        'The same button resends the link if the e-mail did not arrive, and shows you the link so you can pass it on yourself.',
        'Someone who has already set a password keeps control of their own address: only they can change it, from their account settings.',
      ],
      tr: [
        'Elle eklediğin bir mentee artık gerçek bir hesaba kavuşabiliyor. Şimdiye kadar e-posta adresi girmeden eklediğin kişiye geçici bir adres veriliyordu ve geri dönüşü yoktu: hiç giriş yapamıyor, sıfırlama e-postası kendisine ulaşamıyor ve adresi sonradan kimse düzeltemiyordu.',
        'Mentee sayfasında artık gerçek adresini yazıp ona aktivasyon bağlantısı gönderiyorsun. Kayıt aynı kayıt olarak kalıyor — etkileşim geçmişi, aşama geçmişi ve şirket bağlantısı korunuyor.',
        'E-posta ulaşmadıysa aynı buton bağlantıyı yeniden gönderiyor; bağlantıyı ekranda da gösteriyor, istersen kendin iletebiliyorsun.',
        'Parolasını çoktan belirlemiş biri kendi adresinin sahibi olmayı sürdürüyor: adresini yalnızca kendisi, hesap ayarlarından değiştirebiliyor.',
      ],
      de: [
        'Ein von Hand angelegter Mentee kann jetzt ein echtes Konto bekommen. Bisher erhielt jemand ohne E-Mail-Adresse eine Platzhalteradresse und es gab keinen Weg zurück: Anmelden war unmöglich, keine Zurücksetzen-Mail kam an, und die Adresse ließ sich nachträglich von niemandem korrigieren.',
        'Auf der Mentee-Seite trägst du nun die echte Adresse ein und schickst einen Aktivierungslink. Es bleibt derselbe Datensatz — Interaktionsprotokoll, Phasenhistorie und Firmenzuordnung bleiben erhalten.',
        'Derselbe Button schickt den Link erneut, falls die E-Mail nicht ankam, und zeigt ihn dir an, damit du ihn selbst weitergeben kannst.',
        'Wer bereits ein Passwort gesetzt hat, behält die Hoheit über die eigene Adresse: ändern kann sie nur die Person selbst, in den Kontoeinstellungen.',
      ],
    },
  },
  {
    version: '0.49.1-beta',
    date: '2026-08-06',
    highlights: {
      en: [
        'Mentors now get a short setup wizard the first time they open their dashboard: profile, expertise, capacity and availability, in four quick steps. Skip it any time — it only ever asks once.',
        'Maintenance only: delete (and "stop meeting") confirmations across the app now use a proper dialog instead of the browser\'s plain confirm popup — same question, same buttons, just easier to read and consistent everywhere. Nothing you can do has changed.',
      ],
      tr: [
        'Mentorlar artık panellerini ilk açtıklarında kısa bir kurulum sihirbazı görüyor: profil, uzmanlık, kapasite ve müsaitlik, dört hızlı adımda. İstediğin an atlayabilirsin — yalnızca bir kez sorulur.',
        'Yalnızca bakım: uygulamadaki silme (ve "toplantıyı durdur") onayları artık tarayıcının düz onay kutusu yerine düzgün bir pencere kullanıyor — aynı soru, aynı butonlar, sadece daha okunaklı ve her yerde tutarlı. Yapabildiklerinde bir değişiklik yok.',
      ],
      de: [
        'Mentoren sehen jetzt beim ersten Öffnen ihres Dashboards einen kurzen Einrichtungsassistenten: Profil, Expertise, Kapazität und Verfügbarkeit in vier schnellen Schritten. Jederzeit überspringbar — er fragt nur einmal.',
        'Nur Wartung: Lösch- (und „Treffen beenden“-)Bestätigungen verwenden jetzt in der ganzen App einen richtigen Dialog statt des einfachen Browser-Bestätigungsfensters — gleiche Frage, gleiche Buttons, nur besser lesbar und überall einheitlich. An deinen Möglichkeiten ändert sich nichts.',
      ],
    },
  },
  {
    version: '0.49.0-beta',
    date: '2026-08-06',
    highlights: {
      en: [
        'If you are on a project, you can now find it. "My projects" is in your sidebar, and your project also appears on your dashboard — before this, the only project list in the app was the public showcase, so a project that was not published simply did not show up anywhere for you.',
        'Your project list shows what you need at a glance: who runs it, whether it is still running, the technologies, how many interns are on it, and links straight to the repository, the demo and the board.',
        'Not on a project yet? The page points you to the showcase, where you can ask to join one.',
      ],
      tr: [
        'Bir projede yer alıyorsan artık onu bulabiliyorsun. “Projelerim” kenar çubuğunda; projen ayrıca panelinde de görünüyor. Bundan önce uygulamadaki tek proje listesi herkese açık vitrindi — yayınlanmamış bir proje sana hiçbir yerde görünmüyordu.',
        'Proje listen bir bakışta gerekeni gösteriyor: projeyi kim yürütüyor, hâlâ devam ediyor mu, hangi teknolojiler, kaç stajyer var — ve doğrudan repo, demo ve pano bağlantıları.',
        'Henüz bir projede değilsen sayfa seni vitrine yönlendiriyor; oradan bir projeye katılmak isteyebilirsin.',
      ],
      de: [
        'Wenn du in einem Projekt bist, findest du es jetzt auch. „Meine Projekte“ steht in deiner Seitenleiste, und dein Projekt erscheint zusätzlich auf deinem Dashboard — bisher war die einzige Projektliste in der App das öffentliche Schaufenster, ein nicht veröffentlichtes Projekt tauchte für dich also nirgends auf.',
        'Deine Projektliste zeigt auf einen Blick, was zählt: wer es leitet, ob es noch läuft, die Technologien, wie viele Praktikantinnen und Praktikanten dabei sind — und direkte Links zu Repository, Demo und Board.',
        'Noch in keinem Projekt? Die Seite führt dich zum Schaufenster, wo du um Aufnahme bitten kannst.',
      ],
    },
  },
  {
    version: '0.48.0-beta',
    date: '2026-08-06',
    highlights: {
      en: [
        'Your to-dos have a page of their own. Everything is in one place now: what your mentor asked for, what your projects need, the open project goals you can take, and anything you write for yourself — with an archive for the ones you have finished.',
        'A to-do that comes from the shared list is kept up to date centrally. Whoever maintains it can reword it once and it changes for everyone who has it, in each person’s own language — and if you switch your language, it follows you. You tick it off; you do not have to edit it.',
        'Removing a to-do from the shared list only means it will not be handed out again. The people who already have it keep it, exactly as it was given.',
        'The quick-pick list under a project stopped filling up with the to-dos you had just handed out. It now holds only what you put there on purpose, plus the shared list — the same wording no longer appears again and again, once per language.',
        'A mentor can now give someone a to-do without a project in between, by hand or from the shared list. What you write for yourself stays yours: it is not shown on your mentor’s view of your list.',
      ],
      tr: [
        'Yapılacaklar artık kendi sayfasında. Her şey tek yerde: mentorunun istedikleri, projelerinden gelenler, üstlenebileceğin sahipsiz proje hedefleri ve kendine yazdıkların — bitirdiklerin için de bir arşiv.',
        'Ortak listeden gelen bir madde tek yerden güncel tutuluyor. Metnini bir kez düzenlemek, o maddeyi alan herkeste — hem de her birinin kendi dilinde — güncelliyor; dilini değiştirdiğinde de seninle birlikte değişiyor. Sen yalnızca işaretliyorsun, düzenlemek zorunda değilsin.',
        'Ortak listeden bir maddeyi kaldırmak yalnızca “bundan sonra verilmeyecek” demek. Onu hâlihazırda almış olanlarda, verildiği gibi kalmaya devam ediyor.',
        'Projenin altındaki hızlı seçim listesi, az önce dağıttığın maddelerle dolmayı bıraktı. Artık yalnızca bilerek eklediklerin ve ortak liste var — aynı metin her dil için bir kez, üst üste gelmiyor.',
        'Mentor artık araya proje girmeden de birine yapılacak verebiliyor: elle ya da ortak listeden. Kendine yazdıkların sana ait kalıyor — mentorunun gördüğü listede görünmüyor.',
      ],
      de: [
        'Deine Aufgaben haben eine eigene Seite. Alles an einem Ort: was deine Mentorin oder dein Mentor erwartet, was deine Projekte brauchen, offene Projektziele, die du übernehmen kannst, und was du dir selbst notierst — mit einem Archiv für alles Erledigte.',
        'Eine Aufgabe aus der gemeinsamen Liste wird zentral gepflegt. Wer sie betreut, formuliert sie einmal neu, und sie ändert sich für alle, die sie haben — jeweils in deren Sprache; wechselst du die Sprache, kommt sie mit. Du hakst ab, du musst nichts bearbeiten.',
        'Eine Aufgabe aus der gemeinsamen Liste zu entfernen heißt nur: sie wird nicht mehr vergeben. Wer sie schon hat, behält sie genau so, wie sie gegeben wurde.',
        'Die Schnellauswahl unter einem Projekt füllt sich nicht mehr mit den Aufgaben, die du gerade verteilt hast. Dort steht jetzt nur, was du bewusst hinzugefügt hast, plus die gemeinsame Liste — derselbe Text erscheint nicht mehr immer wieder, einmal pro Sprache.',
        'Mentorinnen und Mentoren können eine Aufgabe jetzt auch ohne Projekt dazwischen vergeben: selbst geschrieben oder aus der gemeinsamen Liste. Was du dir selbst notierst, bleibt deins — es erscheint nicht in der Ansicht deines Mentors.',
      ],
    },
  },
  {
    version: '0.47.0-beta',
    date: '2026-08-06',
    highlights: {
      en: [
        'Mentor applications now go all the way: admins get a new "Mentor Applications" section to review, put on hold, approve or reject each one, and approving automatically sets up the mentor’s account (or upgrades their existing one) — no manual account creation needed. Applicants get an email at every step.',
        'A "Become a mentor" link is now on the homepage and sign-in page, so applying no longer requires knowing the direct link.',
      ],
      tr: [
        'Mentor başvuruları artık uçtan uca işliyor: adminler her başvuruyu incelemek, incelemeye almak, onaylamak veya reddetmek için yeni bir "Mentor Başvuruları" bölümü kazandı; onaylandığında mentörün hesabı otomatik kuruluyor (ya da mevcut hesabı yükseltiliyor) — elle hesap açmaya gerek kalmıyor. Başvuranlar her adımda e-posta alıyor.',
        'Ana sayfada ve giriş sayfasında artık bir "Mentör Ol" bağlantısı var — başvurmak için doğrudan linki bilmek gerekmiyor.',
      ],
      de: [
        'Mentor-Bewerbungen laufen jetzt durchgängig: Admins haben einen neuen Bereich „Mentor-Bewerbungen“, um jede Bewerbung zu prüfen, in Prüfung zu setzen, anzunehmen oder abzulehnen — bei Annahme wird das Mentor-Konto automatisch eingerichtet (oder ein bestehendes hochgestuft), ganz ohne manuelle Kontoerstellung. Bewerbende erhalten bei jedem Schritt eine E-Mail.',
        'Auf der Startseite und der Anmeldeseite gibt es jetzt einen Link „Mentor werden“ — man muss den direkten Link nicht mehr kennen, um sich zu bewerben.',
      ],
    },
  },
  {
    version: '0.46.0-beta',
    date: '2026-08-04',
    highlights: {
      en: [
        'You can now apply to become a mentor without an account: fill in the new "Apply as mentor" form and an admin reviews it. No account is created until it’s approved.',
      ],
      tr: [
        'Artık hesap açmadan mentör olmak için başvurabilirsin: yeni "Mentör olarak başvur" formunu doldur, bir yönetici inceleyecek. Onaylanana kadar hesap oluşturulmuyor.',
      ],
      de: [
        'Du kannst dich jetzt ohne Konto als Mentor bewerben: Fülle das neue Formular „Als Mentor bewerben“ aus, ein Admin prüft es. Ein Konto wird erst bei Genehmigung angelegt.',
      ],
    },
  },
  {
    version: '0.45.0-beta',
    date: '2026-08-06',
    highlights: {
      en: [
        'Stopping a project’s recurring meeting now really stops it. It used to leave weeks of copies sitting on everyone’s calendar, and moving it to another day left the old times behind — the meeting is now kept as a single rule, so it appears exactly where you set it and disappears the moment you cancel it.',
        'The recurring meeting shows up once, under its own name. It used to be listed once per team member, each entry carrying a person’s name instead of the meeting’s title.',
        'The time you pick is the time everyone sees. The recurring meeting is now saved together with your time zone, so a 09:00 call is no longer announced as 12:00 in the reminder email.',
        'The calendar is no longer month-only: switch between month, week, day and a plain “upcoming” list. On a phone it opens on the upcoming list, and tapping a day in the month view opens everything on it.',
      ],
      tr: [
        'Projenin düzenli toplantısını durdurmak artık gerçekten durduruyor. Eskiden haftalarca kopya herkesin takviminde kalıyordu, başka bir güne almak da eski saatleri geride bırakıyordu — toplantı artık tek bir kural olarak tutuluyor: tam ayarladığın yerde görünüyor, iptal ettiğin anda kayboluyor.',
        'Düzenli toplantı takvimde bir kez, kendi adıyla görünüyor. Eskiden her ekip üyesi için ayrı ayrı listeleniyor ve her kayıtta toplantının başlığı yerine bir kişinin adı yazıyordu.',
        'Seçtiğin saat, herkesin gördüğü saat. Düzenli toplantı artık senin saat diliminle birlikte kaydediliyor; 09:00’daki bir toplantı hatırlatma e-postasında 12:00 diye duyurulmuyor.',
        'Takvim artık sadece aylık değil: aylık, haftalık, günlük ve sade bir “yaklaşan” listesi arasında geçiş yapabiliyorsun. Telefonda yaklaşan listesiyle açılıyor, aylık görünümde bir güne dokununca o günün tamamı açılıyor.',
      ],
      de: [
        'Ein wiederkehrendes Projekt-Meeting zu beenden, beendet es jetzt wirklich. Früher blieben wochenlang Kopien in allen Kalendern stehen, und ein Verschieben ließ die alten Zeiten zurück — das Meeting wird nun als einzelne Regel geführt: Es erscheint genau dort, wo du es eingestellt hast, und verschwindet, sobald du es absagst.',
        'Das wiederkehrende Meeting erscheint einmal, unter seinem eigenen Namen. Früher stand es einmal pro Teammitglied da — jeweils mit dem Namen einer Person statt dem Titel des Meetings.',
        'Die Uhrzeit, die du wählst, ist die Uhrzeit, die alle sehen. Das wiederkehrende Meeting wird jetzt mit deiner Zeitzone gespeichert; ein Termin um 09:00 wird in der Erinnerungs-E-Mail nicht mehr als 12:00 angekündigt.',
        'Der Kalender ist nicht mehr nur monatlich: Wechsle zwischen Monat, Woche, Tag und einer schlichten „Demnächst“-Liste. Auf dem Handy öffnet er mit der Demnächst-Liste, und ein Tippen auf einen Tag in der Monatsansicht zeigt alles, was an ihm ansteht.',
      ],
    },
  },
  {
    version: '0.44.0-beta',
    date: '2026-08-06',
    highlights: {
      en: [
        'The home page has been rewritten. It now explains, in one place, why the three sides need each other: the mentee puts in the work, the mentor writes down what they saw, and the company decides by reading that record.',
        'There is a section for each of you — mentee, mentor and company — with what you actually get, what is still missing, and the answers to the questions people really ask.',
        'Nothing on the page promises something the product cannot do yet, and where a feature has a limit, the limit is written next to it.',
      ],
      tr: [
        'Ana sayfa baştan yazıldı. Üç tarafın birbirine neden ihtiyacı olduğunu tek yerde anlatıyor: mentee emeğini koyuyor, mentor gördüğünü yazıyor, firma da o kayda bakarak karar veriyor.',
        'Her biriniz için ayrı bir bölüm var — mentee, mentor ve firma — gerçekte ne aldığınız, neyin henüz eksik olduğu ve insanların gerçekten sorduğu soruların cevaplarıyla.',
        'Sayfada ürünün henüz yapamadığı hiçbir şey vaat edilmiyor; bir özelliğin sınırı varsa o sınır da yanında yazıyor.',
      ],
      de: [
        'Die Startseite wurde neu geschrieben. Sie erklärt an einer Stelle, warum die drei Seiten einander brauchen: der Mentee bringt die Arbeit ein, der Mentor schreibt auf, was er gesehen hat, und das Unternehmen entscheidet anhand dieser Aufzeichnung.',
        'Für jede Seite gibt es einen eigenen Abschnitt — Mentee, Mentor und Unternehmen — mit dem, was man wirklich bekommt, was noch fehlt und Antworten auf die Fragen, die tatsächlich gestellt werden.',
        'Nichts auf der Seite verspricht etwas, das das Produkt noch nicht kann; wo eine Funktion eine Grenze hat, steht die Grenze daneben.',
      ],
    },
  },
  {
    version: '0.43.0-beta',
    date: '2026-08-05',
    highlights: {
      en: [
        'Registering actually gets you in now. Sign up, click the link in the confirmation email, and your account is open — no waiting for someone to approve you.',
        'If you did get stuck before, the sign-in page no longer tells you your account was “deactivated” when it is simply waiting for a review — and it says so only when that is really the case.',
        'Admins who prefer to look at every sign-up first can switch open registration to “reviewed” under Settings.',
      ],
      tr: [
        'Kaydolmak artık gerçekten içeri alıyor. Kaydol, e-postandaki bağlantıya tıkla, hesabın açılıyor — kimsenin onaylamasını beklemiyorsun.',
        'Daha önce takıldıysan: giriş ekranı, aslında inceleme bekleyen bir hesap için artık “hesabın kapatıldı” demiyor; bunu yalnızca gerçekten öyleyse söylüyor.',
        'Her kaydı önce görmek isteyen yöneticiler, Ayarlar’dan açık kaydı “incelemeli”ye çevirebiliyor.',
      ],
      de: [
        'Eine Registrierung bringt dich jetzt wirklich hinein. Anmelden, den Link in der Bestätigungsmail anklicken — dein Konto ist offen, ganz ohne auf eine Freigabe zu warten.',
        'Falls du vorher festhingst: Die Anmeldeseite sagt nicht mehr „Konto deaktiviert“, wenn es lediglich auf eine Prüfung wartet — sie sagt es nur, wenn es wirklich so ist.',
        'Admins, die jede Anmeldung zuerst ansehen möchten, stellen die offene Registrierung in den Einstellungen auf „geprüft“ um.',
      ],
    },
  },
  {
    version: '0.42.2-beta',
    date: '2026-08-05',
    highlights: {
      en: [
        'Mentors now get a "Get started" checklist on their dashboard: fill in your bio, add your interests or skills, set how many mentees you can take on, and add an availability slot — each links straight to the right page, and the checklist disappears once you\'re done.',
      ],
      tr: [
        'Mentorlar artık kendi panelinde bir "Başlayalım" kontrol listesi görüyor: biyografini yaz, ilgi alanlarını veya yeteneklerini ekle, kaç mentee alabileceğini belirle ve bir müsaitlik aralığı ekle — her biri doğru sayfaya götürür, tamamlandığında liste kayboluyor.',
      ],
      de: [
        'Mentoren sehen jetzt eine "Loslegen"-Checkliste auf ihrem Dashboard: Bio ausfüllen, Interessen oder Skills hinzufügen, die Mentee-Kapazität festlegen und einen Verfügbarkeitszeitraum hinzufügen — jeder Punkt führt direkt zur richtigen Seite, und die Checkliste verschwindet, sobald alles erledigt ist.',
      ],
    },
  },
  {
    version: '0.42.1-beta',
    date: '2026-08-05',
    highlights: {
      en: [
        'Announcement emails and overdue stage-deadline reminders now arrive in the recipient\'s selected language (English, Turkish or German). If no supported language is saved, the email falls back to English.',
        'Want to become a mentor? Look for the new "Apply here" prompt on the landing page, the sign-in page and the registration page — it takes you straight to the mentor application, no invitation needed.',
      ],
      tr: [
        'Duyuru e-postaları ve gecikmiş aşama son tarihi hatırlatmaları artık alıcının seçtiği dilde (İngilizce, Türkçe veya Almanca) geliyor. Desteklenen bir dil kaydedilmemişse e-posta İngilizce olarak gönderiliyor.',
        'Mentor olmak mı istiyorsun? Ana sayfada, giriş sayfasında ve kayıt sayfasında yeni bir "Buradan başvur" bağlantısı seni davete gerek kalmadan doğrudan mentor başvurusuna götürüyor.',
      ],
      de: [
        'Ankündigungs-E-Mails und Erinnerungen an überfällige Phasenfristen kommen jetzt in der ausgewählten Sprache der empfangenden Person an (Englisch, Türkisch oder Deutsch). Ist keine unterstützte Sprache gespeichert, wird die E-Mail auf Englisch gesendet.',
        'Möchtest du Mentor werden? Auf der Startseite, der Anmeldeseite und der Registrierungsseite findest du jetzt den Hinweis "Hier bewerben" — er führt dich ohne Einladung direkt zur Mentor-Bewerbung.',
      ],
    },
  },
  {
    version: '0.42.0-beta',
    date: '2026-08-04',
    highlights: {
      en: [
        'Goal templates now have a home: Admin → Goal templates. Add a goal, reword one, delete what you don’t use, and see how often each has been handed out. Deleting a template never touches goals already given to someone.',
        'A template can be written in English, Turkish and German — and the member gets it in their own language. The screen also shows you which languages a goal is still missing.',
        'Inside a project you can still keep your own goal wordings: reword or remove the project’s own templates right there, while the shared ones are marked as admin-managed.',
      ],
      tr: [
        'Hedef şablonlarının artık bir yeri var: Admin → Hedef şablonları. Hedef ekle, sözünü değiştir, kullanmadığını sil, hangisinin kaç kez verildiğini gör. Bir şablonu silmek, daha önce birine verilmiş hedeflere dokunmaz.',
        'Bir şablonu İngilizce, Türkçe ve Almanca yazabiliyorsun — üye kendi dilinde alıyor. Ekran, bir hedefin hangi dillerinin eksik olduğunu da gösteriyor.',
        'Proje içinde kendi hedef metinlerin sende kalıyor: projenin kendi şablonlarını orada düzenleyip silebiliyorsun, ortak olanlar ise admin tarafından yönetildiği belli olacak şekilde işaretli.',
      ],
      de: [
        'Zielvorlagen haben jetzt einen Ort: Admin → Zielvorlagen. Ziel hinzufügen, umformulieren, Ungenutztes löschen und sehen, wie oft jedes vergeben wurde. Das Löschen einer Vorlage lässt bereits vergebene Ziele unberührt.',
        'Eine Vorlage kann auf Englisch, Türkisch und Deutsch geschrieben werden — das Mitglied erhält sie in seiner Sprache. Die Ansicht zeigt außerdem, welche Sprachen noch fehlen.',
        'Im Projekt bleiben eigene Formulierungen deine: die projekteigenen Vorlagen kannst du dort umschreiben oder löschen, die gemeinsamen sind als admin-verwaltet gekennzeichnet.',
      ],
    },
  },
  {
    version: '0.41.5-beta',
    date: '2026-08-04',
    highlights: {
      en: [
        'Fixed: "View CV" now opens the CV instead of quietly downloading it — a PDF opens in the browser’s viewer, which is what the link looked like it did all along. Word CVs still download, because no browser can show them.',
        'Fixed: on a phone, a long e-mail address no longer breaks the top of a mentee’s page — the name, the address and the stage selector stack instead of colliding, and the status badge stays on screen.',
      ],
      tr: [
        'Düzeltildi: "CV’yi gör" artık CV’yi açıyor, sessizce indirmiyor — PDF tarayıcının görüntüleyicisinde açılıyor, linkin baştan beri yaptığını sandığın şey. Word CV’leri indirilmeye devam ediyor, çünkü tarayıcılar onları gösteremiyor.',
        'Düzeltildi: telefonda uzun bir e-posta adresi mentee sayfasının üst kısmını bozmuyor — isim, adres ve aşama seçimi çakışmak yerine alt alta diziliyor, durum etiketi de ekranda kalıyor.',
      ],
      de: [
        'Behoben: „CV ansehen“ öffnet den Lebenslauf jetzt, statt ihn still herunterzuladen — ein PDF erscheint im Viewer des Browsers, so wie der Link es immer schon versprochen hat. Word-Dateien werden weiterhin heruntergeladen, weil kein Browser sie anzeigen kann.',
        'Behoben: Auf dem Handy zerlegt eine lange E-Mail-Adresse nicht mehr den Kopfbereich der Mentee-Seite — Name, Adresse und Phasen-Auswahl stapeln sich statt sich zu überlagern, und das Status-Label bleibt sichtbar.',
      ],
    },
  },
  {
    version: '0.41.4-beta',
    date: '2026-08-04',
    highlights: {
      en: [
        'A goal you give someone in a project is now shown on their profile instead of on the project page: they see it (and tick it off) on their own profile, and you see it on their page. The project page keeps the open goals anyone may claim.',
        'The goal template pool starts full: 20 ready-made internship goals — get the project running, find a bug, fix it, open a pull request, weekly progress note, update your CV, and so on — so you can hand a new mentee a sensible starter list on day one.',
      ],
      tr: [
        'Projede birine verdiğin hedef artık proje sayfasında değil, o kişinin profilinde görünüyor: kişi kendi profilinden görüp işaretliyor, sen de onun sayfasından takip ediyorsun. Proje sayfasında herkesin üstlenebileceği açık hedefler kalıyor.',
        'Hedef şablon havuzu artık dolu geliyor: 20 hazır staj hedefi — projeyi çalıştır, bir hata bul, düzelt, pull request aç, haftalık ilerleme notu, CV’ni güncelle gibi — yeni bir mentee’ye ilk günden mantıklı bir liste verebilirsin.',
      ],
      de: [
        'Ein Ziel, das du jemandem im Projekt gibst, erscheint jetzt in dessen Profil statt auf der Projektseite: die Person sieht und hakt es im eigenen Profil ab, du verfolgst es auf ihrer Seite. Auf der Projektseite bleiben die offenen Ziele, die sich jeder nehmen kann.',
        'Der Zielvorlagen-Pool ist von Anfang an gefüllt: 20 fertige Praktikumsziele — Projekt zum Laufen bringen, einen Bug finden, beheben, Pull Request öffnen, Wochenbericht, Lebenslauf aktualisieren und mehr — damit ein neues Mentee am ersten Tag eine sinnvolle Liste bekommt.',
      ],
    },
  },
  {
    version: '0.41.3-beta',
    date: '2026-08-04',
    highlights: {
      en: [
        'On your mentor dashboard, a mentee’s name is now a link — in the onboarding card, in your mentee list and in recent interactions — so you can open their page straight from the name.',
        'The onboarding checklist now says what its ticks mean: hover one and you learn whether the app ticked it by itself (because it saw the message, the meeting, the project or the pipeline move) or whether it is yours to tick.',
      ],
      tr: [
        'Mentor panelinde mentee’nin adı artık link — onboarding kartında, mentee listende ve son etkileşimlerde — böylece sayfasını doğrudan adından açabiliyorsun.',
        'Onboarding listesi artık işaretlerin ne demek olduğunu söylüyor: üzerine geldiğinde, uygulamanın kendisi mi işaretledi (mesajı, toplantıyı, projeyi ya da pipeline hareketini gördüğü için) yoksa işaretlemesi sana mı kaldı, anlıyorsun.',
      ],
      de: [
        'Im Mentor-Dashboard ist der Name eines Mentees jetzt ein Link — in der Onboarding-Karte, in der Mentee-Liste und in den letzten Interaktionen — du öffnest die Seite also direkt über den Namen.',
        'Die Onboarding-Liste erklärt ihre Häkchen: Beim Überfahren siehst du, ob die App selbst abgehakt hat (weil sie die Nachricht, den Termin, das Projekt oder den Pipeline-Schritt erkannt hat) oder ob das Häkchen von dir kommen muss.',
      ],
    },
  },
  {
    version: '0.41.2-beta',
    date: '2026-08-04',
    highlights: {
      en: [
        'Fixed: the "average days to hire" number on mentor and admin analytics could be thrown off by a manually corrected or imported hire date — it now ignores that one record instead of pulling the average down, and shows "—" if no valid record is left.',
      ],
      tr: [
        'Düzeltildi: mentor ve admin analitiğindeki "ortalama işe alım süresi" rakamı, elle düzeltilmiş ya da içe aktarılmış bir işe alım tarihinden ötürü yanlış çıkabiliyordu — artık o kaydı ortalamaya katmıyor, geçerli kayıt kalmazsa "—" gösteriyor.',
      ],
      de: [
        'Behoben: Die Kennzahl „durchschnittliche Tage bis zur Einstellung" in der Mentor- und Admin-Analyse konnte durch ein manuell korrigiertes oder importiertes Einstellungsdatum verfälscht werden — dieser Datensatz wird jetzt ausgeschlossen statt den Durchschnitt zu verzerren; bleibt kein gültiger Datensatz übrig, erscheint „—".',
      ],
    },
  },
  {
    version: '0.41.1-beta',
    date: '2026-08-04',
    highlights: {
      en: [
        'Behind-the-scenes groundwork for letting someone apply to become a mentor without an account first — admins will see these applications and a review screen next; nothing new to see on screen yet.',
      ],
      tr: [
        'Bir kişinin hesap açmadan mentör olmak için başvurabilmesi için perde arkası altyapı — bu başvuruları görecek admin ekranı bir sonraki adımda geliyor; ekranda henüz yeni bir şey yok.',
      ],
      de: [
        'Vorarbeit im Hintergrund, damit sich jemand ohne Konto als Mentor bewerben kann — die Admin-Ansicht für diese Bewerbungen folgt als Nächstes; auf dem Bildschirm ändert sich noch nichts.',
      ],
    },
  },
  {
    version: '0.41.0-beta',
    date: '2026-08-04',
    highlights: {
      en: [
        'Half an hour before a meeting, your dashboard says so — with the join link right there. It covers both kinds: a meeting booked with you, and your project’s recurring call (you see that one even if you have no mentorship attached to the project).',
        'While a meeting is running, a green "Join" appears in the top right of every page, so you can get in from wherever you happen to be. It disappears an hour after the start.',
      ],
      tr: [
        'Bir toplantıdan yarım saat önce panelin bunu söylüyor — katılım linki de orada. İki türü de kapsıyor: seninle ayarlanmış bir toplantı ve projenin düzenli görüşmesi (projeye bağlı bir mentorluğun olmasa da onu görürsün).',
        'Toplantı devam ederken her sayfanın sağ üstünde yeşil bir "Katıl" çıkıyor; nerede olursan ol oradan girebiliyorsun. Başlangıçtan bir saat sonra kayboluyor.',
      ],
      de: [
        'Eine halbe Stunde vor einem Treffen sagt dein Dashboard es dir — mit dem Teilnahmelink direkt daneben. Beide Arten sind abgedeckt: ein mit dir vereinbartes Treffen und der wiederkehrende Projekt-Call (den siehst du auch ohne Mentorschaft zum Projekt).',
        'Während ein Treffen läuft, erscheint oben rechts auf jeder Seite ein grünes „Teilnehmen“ — so kommst du von überall hinein. Eine Stunde nach dem Start verschwindet es.',
      ],
    },
  },
  {
    version: '0.40.10-beta',
    date: '2026-08-04',
    highlights: {
      en: [
        'The admin candidate list is now easier to use on a phone: each candidate appears in a compact card with their stage and mentor up front, while education, city and skills remain close at hand. Filters can be opened when needed, and the page no longer scrolls sideways at 375px.',
      ],
      tr: [
        'Yönetici aday listesi artık telefonda daha rahat kullanılıyor: her aday, aşaması ve mentoru önde olacak şekilde kompakt bir kartta gösteriliyor; eğitim, şehir ve yetkinlik bilgileri de hemen altında yer alıyor. Filtreler gerektiğinde açılabiliyor ve sayfa 375px genişlikte artık yatay kaymıyor.',
      ],
      de: [
        'Die Kandidatenliste für Admins ist jetzt auf dem Handy leichter nutzbar: Jede Person erscheint in einer kompakten Karte, in der Phase und Mentor zuerst sichtbar sind; Ausbildung, Ort und Skills stehen direkt darunter. Die Filter lassen sich bei Bedarf öffnen, und bei 375px scrollt die Seite nicht mehr seitwärts.',
      ],
    },
  },
  {
    version: '0.40.9-beta',
    date: '2026-08-03',
    highlights: {
      en: [
        'The notes window now opens together with the meeting, already tied to it — start a call and you can just begin typing. If you would rather it did not, there is a switch in your account settings (per device).',
        'What you wrote can become work: any line of a meeting note turns into a goal on that mentorship, or a task on that project, with one click. The line is ticked off in the note rather than removed, so the note still says what was said — and the same line cannot be turned into two tasks.',
      ],
      tr: [
        'Not penceresi artık görüşmeyle birlikte, ona bağlı olarak açılıyor — görüşmeyi başlat, doğrudan yazmaya geç. İstemiyorsan hesap ayarlarında bir anahtar var (cihaz başına).',
        'Yazdıkların işe dönüşebiliyor: bir görüşme notunun herhangi bir satırı tek tıkla o mentorlukta hedefe, o projede göreve dönüşüyor. Satır notta silinmiyor, işaretleniyor — not neyin konuşulduğunu söylemeye devam ediyor ve aynı satır iki kez göreve çevrilemiyor.',
      ],
      de: [
        'Das Notizfenster öffnet sich jetzt zusammen mit der Besprechung und ist ihr bereits zugeordnet — Gespräch starten und einfach lostippen. Wer das nicht möchte, findet in den Kontoeinstellungen einen Schalter (pro Gerät).',
        'Geschriebenes kann zu Arbeit werden: Jede Zeile einer Besprechungsnotiz wird mit einem Klick zu einem Ziel in dieser Mentorschaft oder zu einer Aufgabe in diesem Projekt. Die Zeile wird in der Notiz abgehakt statt entfernt — die Notiz sagt weiterhin, was gesagt wurde, und dieselbe Zeile lässt sich nicht zweimal umwandeln.',
      ],
    },
  },
  {
    version: '0.40.8-beta',
    date: '2026-08-03',
    highlights: {
      en: [
        'A small notes window you can open from your notes page. On Chrome and Edge it stays on top of everything — even other apps — so you can write during a call without hunting for the right tab. Other browsers get the same window, just not pinned on top, and it tells you so.',
        'It saves itself while you type, saves again when you close it, and keeps a copy on your device in case a save fails — so notes do not get lost.',
        'Notes taken during a meeting now remember which meeting they belong to, and show its name. Deleting the meeting never deletes the notes.',
      ],
      tr: [
        'Notlar sayfandan açabileceğin küçük bir not penceresi. Chrome ve Edge\'de her şeyin — diğer uygulamaların bile — üstünde duruyor; görüşme sırasında doğru sekmeyi aramadan yazabiliyorsun. Diğer tarayıcılarda aynı pencere açılıyor, sadece üstte sabitlenmiyor ve bunu sana söylüyor.',
        'Sen yazarken kendini kaydediyor, kapatırken bir daha kaydediyor ve kayıt başarısız olursa bir kopyayı cihazında tutuyor — notlar kaybolmuyor.',
        'Görüşme sırasında alınan notlar artık hangi görüşmeye ait olduklarını hatırlıyor ve adını gösteriyor. Görüşmeyi silmek notları asla silmiyor.',
      ],
      de: [
        'Ein kleines Notizfenster, das du auf deiner Notizseite öffnen kannst. In Chrome und Edge bleibt es über allem — auch über anderen Programmen — sodass du während eines Gesprächs schreiben kannst, ohne den richtigen Tab zu suchen. Andere Browser bekommen dasselbe Fenster, nur nicht im Vordergrund fixiert, und sagen dir das auch.',
        'Es speichert sich beim Tippen, speichert beim Schließen noch einmal und behält eine Kopie auf deinem Gerät, falls das Speichern fehlschlägt — so gehen Notizen nicht verloren.',
        'Während einer Besprechung erfasste Notizen merken sich jetzt, zu welcher sie gehören, und zeigen deren Namen. Das Löschen der Besprechung löscht die Notizen nie mit.',
      ],
    },
  },
  {
    version: '0.40.7-beta',
    date: '2026-08-03',
    highlights: {
      en: [
        'The same one-click meeting now works for a whole project team: a button on the project page, next to the weekly meeting. Everyone on the team gets the link — you no longer invite people one at a time.',
        'And from a group chat: start a call and the link is posted straight into the conversation, so anyone reading the thread can just tap it.',
        'Who may start one follows who runs the space: project owners and mentors for a team call, and any participant of a chat for a chat call.',
      ],
      tr: [
        'Aynı tek tıklık görüşme artık bütün bir proje ekibi için de var: proje sayfasında, haftalık toplantının yanında bir buton. Link ekipteki herkese gidiyor — kişileri tek tek davet etmene gerek kalmıyor.',
        'Grup sohbetinden de olur: görüşmeyi başlat, link doğrudan konuşmaya düşsün; sohbeti okuyan herkes tıklayıp katılsın.',
        'Kimin başlatabileceği, o alanı kimin yürüttüğüne göre: ekip görüşmesini proje sahipleri ve mentörler, sohbet görüşmesini o sohbetteki herkes başlatabiliyor.',
      ],
      de: [
        'Dieselbe Ein-Klick-Besprechung gibt es jetzt für ein ganzes Projektteam: eine Schaltfläche auf der Projektseite, neben der wöchentlichen Besprechung. Alle im Team bekommen den Link — niemand muss mehr einzeln eingeladen werden.',
        'Und aus einem Gruppenchat heraus: Besprechung starten, und der Link landet direkt im Gespräch, sodass alle Mitlesenden einfach darauf tippen können.',
        'Wer starten darf, richtet sich danach, wer den Raum führt: Projekt-Eigentümer und Mentoren für einen Teamanruf, und jede teilnehmende Person eines Chats für einen Chat-Anruf.',
      ],
    },
  },
  {
    version: '0.40.6-beta',
    date: '2026-08-03',
    highlights: {
      en: [
        'Start a meeting in one click, from wherever the person already is: a "Start meeting" button now sits on every mentee card, on the candidate page and on the meetings screen. You are asked one thing — what it is about — and that is it.',
        'The room then opens beside your work instead of stealing a tab: the invitee gets the link straight away by notification and email, the link is copied to your clipboard, and you can keep clicking around the app without dropping the call.',
        'On a phone the panel becomes a simple Join button, and a link we cannot show inside the app offers to open in a new tab instead of showing you an empty box.',
      ],
      tr: [
        'Görüşmeyi tek tıkla, kişinin zaten bulunduğu yerden başlat: artık her mentee kartında, aday sayfasında ve toplantılar ekranında bir "Görüşme başlat" butonu var. Sana tek bir şey soruluyor — konu ne — hepsi bu.',
        'Oda sekmeni çalmak yerine işinin yanında açılıyor: karşı taraf linki anında bildirim ve e-posta ile alıyor, link panona kopyalanıyor ve uygulamada gezinmeye devam etsen de görüşme düşmüyor.',
        'Telefonda panel sade bir "Katıl" butonuna dönüşüyor; uygulama içinde gösteremediğimiz bir link için boş kutu yerine yeni sekmede açma seçeneği çıkıyor.',
      ],
      de: [
        'Eine Besprechung mit einem Klick starten — dort, wo die Person ohnehin steht: Eine Schaltfläche „Besprechung starten“ gibt es jetzt auf jeder Mentee-Karte, auf der Kandidatenseite und im Besprechungsbereich. Gefragt wird nur eines: worum es geht.',
        'Der Raum öffnet sich dann neben deiner Arbeit, statt einen Tab zu belegen: Die eingeladene Person erhält den Link sofort per Benachrichtigung und E-Mail, der Link liegt in deiner Zwischenablage, und du kannst weiter in der App navigieren, ohne das Gespräch zu verlieren.',
        'Auf dem Handy wird das Panel zu einer einfachen „Teilnehmen“-Schaltfläche; einen Link, den wir nicht in der App anzeigen können, bieten wir zum Öffnen in einem neuen Tab an, statt ein leeres Feld zu zeigen.',
      ],
    },
  },
  {
    version: '0.40.5-beta',
    date: '2026-08-03',
    highlights: {
      en: [
        'Groundwork for starting a meeting on the spot: the server can now open a room and hand back the link in one step, instead of making the page look it up afterwards. A meeting can also belong to a whole project or a group chat, not just to one mentorship. Nothing new on screen yet — the buttons come next.',
      ],
      tr: [
        'Anında görüşme başlatmanın altyapısı: sunucu artık odayı açıp linki tek adımda geri veriyor, sayfanın sonradan aramasına gerek kalmıyor. Bir görüşme artık tek bir mentorluğa değil, bütün bir projeye ya da grup sohbetine de ait olabiliyor. Ekranda henüz yeni bir şey yok — butonlar sırada.',
      ],
      de: [
        'Grundlage für das sofortige Starten einer Besprechung: Der Server öffnet den Raum jetzt und gibt den Link in einem Schritt zurück, statt die Seite ihn nachträglich suchen zu lassen. Eine Besprechung kann außerdem zu einem ganzen Projekt oder einem Gruppenchat gehören, nicht nur zu einer Mentorschaft. Auf dem Bildschirm ist noch nichts Neues zu sehen — die Schaltflächen folgen.',
      ],
    },
  },
  {
    version: '0.40.4-beta',
    date: '2026-08-03',
    highlights: {
      en: [
        'Important fix: a meeting you scheduled was saved at the wrong time unless your clock happened to match UTC. Picking 16:30 in Germany created an 18:30 meeting — the time jumped forward by your own time-zone offset, and that wrong time is what the invitation and the reminder email told everyone. The time you pick is now the time that gets saved, wherever you are, summer time included.',
        'Meetings you give a date but no time to now sit on that date on the calendar for everyone, instead of slipping to the day before for anyone west of London.',
        'Meetings created before this fix keep their shifted time — please check any upcoming meeting you scheduled earlier and set it up again if the time is off.',
      ],
      tr: [
        'Önemli düzeltme: planladığın toplantı, saatin UTC ile aynı olmadığı her durumda yanlış saatte kaydediliyordu. Almanya\'da 16:30 seçmek 18:30\'luk bir toplantı oluşturuyordu — saat kendi saat dilimi farkın kadar ileri kayıyordu ve davet ile hatırlatma e-postası herkese bu yanlış saati söylüyordu. Artık seçtiğin saat, nerede olursan ol (yaz saati dahil) kaydedilen saat.',
        'Tarih verip saat vermediğin toplantılar artık takvimde herkes için o tarihte duruyor; Londra\'nın batısındakiler için bir gün öncesine kaymıyor.',
        'Bu düzeltmeden önce oluşturulan toplantıların saati kayık kalıyor — daha önce planladığın yaklaşan toplantıları kontrol et ve saati yanlışsa yeniden oluştur.',
      ],
      de: [
        'Wichtige Korrektur: Ein von dir geplantes Meeting wurde zur falschen Zeit gespeichert, sofern deine Uhr nicht ohnehin UTC entsprach. Wer in Deutschland 16:30 wählte, bekam ein Meeting um 18:30 — die Zeit sprang um deinen eigenen Zeitzonen-Versatz nach vorn, und genau diese falsche Zeit stand in der Einladung und in der Erinnerungs-E-Mail. Jetzt wird die Zeit gespeichert, die du auswählst — überall, Sommerzeit inklusive.',
        'Meetings mit Datum, aber ohne Uhrzeit liegen im Kalender nun für alle an diesem Datum, statt für alle westlich von London auf den Vortag zu rutschen.',
        'Vor dieser Korrektur erstellte Meetings behalten ihre verschobene Zeit — prüfe bitte deine bereits geplanten kommenden Meetings und lege sie bei falscher Zeit neu an.',
      ],
    },
  },
  {
    version: '0.40.3-beta',
    date: '2026-08-03',
    highlights: {
      en: [
        'Maintenance only: the new "who referred them" and project member pickers made three automated tests ambiguous, because an option in a dropdown is text like any other. Nothing changed on screen.',
      ],
      tr: [
        'Yalnızca bakım: yeni "getiren kişi" ve proje üye seçicileri, üç otomatik testi belirsiz hale getirmişti — açılır listedeki bir seçenek de sonuçta metin. Ekranda değişen bir şey yok.',
      ],
      de: [
        'Nur Wartung: Die neuen Auswahlfelder „wer hat sie geworben“ und für Projektmitglieder machten drei automatisierte Tests mehrdeutig — eine Option in einem Dropdown ist auch nur Text. Auf dem Bildschirm ändert sich nichts.',
      ],
    },
  },
  {
    version: '0.40.2-beta',
    date: '2026-08-02',
    highlights: {
      en: [
        'Setting up a recurring meeting used to email everyone once for every future occurrence — dozens of near-identical invitations from a single click. Now only the next meeting is announced; every one after that is covered by the reminder a day before and an hour before.',
        'Those reminders were also being sent twice to anyone who had both a mentorship and a project membership. One reminder now, to the whole project team.',
        'The project page shows the app header again, so on a phone you still see where you are and can get back to your dashboard.',
      ],
      tr: [
        'Düzenli toplantı tanımlayınca gelecekteki her tekrar için herkese ayrı e-posta gidiyordu — tek tıkla onlarca benzer davet. Artık sadece bir sonraki toplantı duyuruluyor; sonrakiler için bir gün önce ve bir saat önce gelen hatırlatma yeterli.',
        'Bu hatırlatmalar, hem mentorluğu hem proje üyeliği olan kişilere iki kez gidiyordu. Artık tek hatırlatma, projedeki herkese.',
        'Proje sayfasında uygulama başlığı yeniden görünüyor; mobilde nerede olduğunu görüyor ve panele geri dönebiliyorsun.',
      ],
      de: [
        'Beim Anlegen eines wiederkehrenden Treffens ging bisher für jeden künftigen Termin eine eigene E-Mail an alle — Dutzende fast identischer Einladungen mit einem Klick. Jetzt wird nur das nächste Treffen angekündigt; für alle weiteren genügen die Erinnerungen einen Tag und eine Stunde vorher.',
        'Diese Erinnerungen gingen außerdem doppelt an alle, die sowohl eine Mentorschaft als auch eine Projektmitgliedschaft haben. Jetzt eine Erinnerung, an das ganze Projektteam.',
        'Die Projektseite zeigt wieder die App-Kopfzeile — auf dem Handy siehst du also, wo du bist, und kommst zurück zu deinem Dashboard.',
      ],
    },
  },
  {
    version: '0.40.1-beta',
    date: '2026-08-02',
    highlights: {
      en: [
        'A project now has one screen instead of two. The card in the project list is a summary — who is on it, progress, links — and everything else (team, goals, the recurring meeting, join requests, adding people) is on the project page. If your account is both admin and mentor you reach that list from two places, which is why two half-views used to alternate.',
        'The phone layout of those screens was reworked: the old "add a task" box that shrank to a sliver is gone, and the goal, meeting and member forms now stack instead of squeezing into one row.',
      ],
      tr: [
        'Bir projenin artık iki değil tek ekranı var. Proje listesindeki kart bir özet — kimler var, ilerleme, linkler — geri kalan her şey (ekip, hedefler, düzenli toplantı, katılma talepleri, kişi ekleme) proje sayfasında. Hesabın hem admin hem mentörse o listeye iki yerden ulaşıyorsun; iki yarım görünümün dönüşümlü çıkmasının sebebi buydu.',
        'Bu ekranların mobil düzeni yenilendi: incecik kalan eski "görev ekle" kutusu kaldırıldı; hedef, toplantı ve üye formları tek satıra sıkışmak yerine alt alta diziliyor.',
      ],
      de: [
        'Ein Projekt hat jetzt einen Bildschirm statt zwei. Die Karte in der Projektliste ist eine Zusammenfassung — wer dabei ist, Fortschritt, Links — alles andere (Team, Ziele, wiederkehrendes Treffen, Beitrittsanfragen, Personen hinzufügen) liegt auf der Projektseite. Wer sowohl Admin als auch Mentor ist, erreicht diese Liste über zwei Wege; daher wechselten sich bisher zwei halbe Ansichten ab.',
        'Das Handy-Layout dieser Seiten wurde überarbeitet: Das alte, auf wenige Pixel geschrumpfte „Aufgabe hinzufügen“-Feld ist weg, und die Formulare für Ziele, Treffen und Mitglieder stapeln sich statt sich in eine Zeile zu quetschen.',
      ],
    },
  },
  {
    version: '0.40.0-beta',
    date: '2026-08-02',
    highlights: {
      en: [
        'A project now shows the people who are actually on it. The roster comes from the members you add, each with what they do (developer, tester, marketing), so the old "2 interns" line with two unrelated names is gone.',
        'If you work on a project, you see the project. Members — mentees included — get the team list, the goals and the recurring meeting instead of the anonymous visitor page, and a private project you were added to is no longer invisible to you.',
        'The recurring meeting has a home: an owner sets the days, the time and the link, everyone on the project reads it, and reminders go out a day before and an hour before — in the app, and by email unless you switched meeting emails off.',
        'Goals belong to someone. Your own goals are yours to tick off, an unclaimed project goal can be taken with one click, and a mentor can hand the standard starter goals to whoever joined last: every goal ever written on the project is kept as a template.',
        'Public projects accept join requests. Ask to join, say what you would like to do, and the project owner (or an admin) approves — which is also what adds you to the project and its group chat.',
        'Group chats say who is in the room, with each person\'s role on the project, and link back to the project.',
        'Shortcuts where you need them: message the project owner or open the group chat from the project, send a message from someone\'s profile, and — for admins — view the app as them from the same place.',
        'Invite links now connect people. An admin can pick the mentor a new mentee should be paired with (or the mentee for a new mentor) and a project to join; the connection exists the moment the person registers. Mentees, mentors and admins each also get a personal link to share with their circle, and whoever signs up through it is recorded as having come from them.',
        'Mentors get an onboarding checklist when someone new joins: say hello, book the kick-off, add them to a project, send the starter goals, move them along the pipeline. Steps the app can see tick themselves.',
      ],
      tr: [
        'Bir proje artık gerçekten içinde olan kişileri gösteriyor. Ekip, eklediğin üyelerden geliyor ve herkesin ne yaptığı (geliştirici, tester, pazarlama) yanında yazıyor; eski "2 stajyer" satırı ve alakasız iki isim tarih oldu.',
        'Bir projede çalışıyorsan projeyi görüyorsun. Üyeler — mentee’ler dahil — ziyaretçi görünümü yerine ekibi, hedefleri ve düzenli toplantıyı görüyor; eklendiğin özel bir proje artık sana kapalı değil.',
        'Düzenli toplantının yeri var: proje sahibi günleri, saati ve linki tanımlıyor, projedeki herkes bunu görüyor ve hatırlatmalar bir gün önce ve bir saat önce gidiyor — uygulama içinde, toplantı e-postalarını kapatmadıysan e-posta ile de.',
        'Hedefler artık bir kişiye ait. Kendi hedeflerini sen işaretliyorsun, sahipsiz bir proje hedefini tek tıkla üstlenebiliyorsun ve mentör, standart başlangıç hedeflerini en son katılan kişiye tek seferde gönderebiliyor: projede yazılmış her hedef şablon olarak saklanıyor.',
        'Açık projeler katılma talebi alıyor. Katılmak istediğini ve ne yapmak istediğini yazıyorsun; proje sahibi (ya da bir admin) onaylıyor — bu onay aynı zamanda seni projeye ve grup sohbetine ekliyor.',
        'Grup sohbetleri artık içinde kimlerin olduğunu, herkesin projedeki rolüyle gösteriyor ve projeye geri link veriyor.',
        'Kısayollar gerektiği yerde: projeden proje sahibine mesaj ya da grup sohbeti, bir kişinin profilinden mesaj gönderme ve adminler için aynı yerden "bu kullanıcı olarak görüntüle".',
        'Davet linkleri artık bağlantı kuruyor. Admin, yeni bir mentee’nin hangi mentöre bağlanacağını (ya da yeni bir mentörün hangi mentee’yi alacağını) ve katılacağı projeyi seçebiliyor; kişi kaydolduğu anda bağlantı kurulmuş oluyor. Ayrıca mentee, mentör ve adminlerin çevresine paylaşacağı kişisel bir linki var; o linkle gelen herkesin kaynağı o kişi olarak kaydediliyor.',
        'Yeni biri katıldığında mentöre bir onboarding listesi çıkıyor: merhaba de, tanışma toplantısını ayarla, projeye ekle, başlangıç hedeflerini gönder, pipeline’da ilerlet. Uygulamanın görebildiği adımlar kendiliğinden işaretleniyor.',
      ],
      de: [
        'Ein Projekt zeigt jetzt die Menschen, die wirklich daran arbeiten. Das Team kommt aus den Mitgliedern, die du hinzufügst — jeweils mit ihrer Aufgabe (Entwicklung, Test, Marketing). Die alte Zeile „2 Praktikanten“ mit zwei unbeteiligten Namen ist weg.',
        'Wer an einem Projekt arbeitet, sieht das Projekt. Mitglieder — auch Mentees — bekommen Team, Ziele und das wiederkehrende Treffen statt der Besucheransicht, und ein privates Projekt, zu dem du hinzugefügt wurdest, ist für dich nicht mehr unsichtbar.',
        'Das wiederkehrende Treffen hat einen Platz: Der Owner legt Tage, Zeit und Link fest, alle im Projekt sehen das, und Erinnerungen gehen einen Tag vorher und eine Stunde vorher raus — in der App und per E-Mail, sofern du Meeting-E-Mails nicht deaktiviert hast.',
        'Ziele gehören jemandem. Deine eigenen Ziele hakst du selbst ab, ein freies Projektziel kannst du mit einem Klick übernehmen, und eine Mentorin kann die Standard-Startziele an die zuletzt hinzugekommene Person schicken: Jedes je formulierte Ziel wird als Vorlage aufbewahrt.',
        'Öffentliche Projekte nehmen Beitrittsanfragen an. Du fragst an und sagst, was du machen möchtest; der Owner (oder eine Administratorin) gibt frei — und genau das fügt dich zum Projekt und seinem Gruppenchat hinzu.',
        'Gruppenchats zeigen, wer im Raum ist — mit der jeweiligen Rolle im Projekt — und verlinken zurück zum Projekt.',
        'Shortcuts da, wo man sie braucht: aus dem Projekt den Owner anschreiben oder den Gruppenchat öffnen, aus einem Profil eine Nachricht senden und — für Admins — von dort die App als diese Person ansehen.',
        'Einladungslinks verbinden jetzt. Eine Administratorin kann wählen, mit welchem Mentor ein neuer Mentee verbunden wird (oder mit welchem Mentee eine neue Mentorin) und welchem Projekt beigetreten wird; die Verbindung besteht mit der Registrierung. Mentees, Mentoren und Admins haben zusätzlich einen persönlichen Link fürs eigene Umfeld — wer sich darüber registriert, wird ihnen als Quelle zugeordnet.',
        'Mentoren bekommen eine Onboarding-Liste, wenn jemand Neues dazukommt: Hallo sagen, Kick-off buchen, zu einem Projekt hinzufügen, Startziele senden, in der Pipeline weiterbewegen. Was die App sehen kann, hakt sich selbst ab.',
      ],
    },
  },
  {
    version: '0.39.1-beta',
    date: '2026-08-02',
    highlights: {
      en: [
        'Two-factor authentication now belongs to the account holder alone. While an admin is viewing your account through "Login as", they can no longer turn 2FA on — which would have paired an authenticator app only they hold — nor turn it off, nor sign your devices out. Those cards are hidden during impersonation and the server refuses the changes even if the request is sent directly.',
        'This also fixes the audit trail: such a change used to be recorded under your name rather than the admin\'s. Admins who need to lock an account out still start a password reset for it from the user list, which is logged as their own action.',
      ],
      tr: [
        'İki faktörlü doğrulama artık yalnızca hesap sahibinin elinde. Bir yönetici "Kullanıcı olarak gir" ile hesabına baktığında 2FA\'yı açamaz (bu, yalnızca onun elindeki bir doğrulayıcı uygulamayı hesabına bağlardı), kapatamaz ve cihazlarından çıkış yaptıramaz. Bu kartlar kimliğe bürünme sırasında gizleniyor; istek doğrudan gönderilse bile sunucu reddediyor.',
        'Bu aynı zamanda denetim kaydını da düzeltiyor: böyle bir değişiklik önce yöneticinin değil senin adına kaydediliyordu. Bir hesabın erişimini kesmesi gereken yöneticiler bunu yine kullanıcı listesinden parola sıfırlama başlatarak yapıyor — o işlem kendi adlarına kaydediliyor.',
      ],
      de: [
        'Die Zwei-Faktor-Authentifizierung gehört jetzt allein dem Kontoinhaber. Solange eine Administratorin dein Konto per „Anmelden als“ ansieht, kann sie 2FA weder aktivieren — das hätte eine Authenticator-App eingerichtet, die nur sie besitzt — noch deaktivieren, noch deine Geräte abmelden. Diese Karten sind während der Identitätsübernahme ausgeblendet, und der Server lehnt die Änderungen auch bei direkt gesendeten Anfragen ab.',
        'Damit stimmt auch das Protokoll wieder: Eine solche Änderung wurde bisher unter deinem Namen statt unter dem der Administratorin festgehalten. Wer ein Konto aussperren muss, startet dafür weiterhin aus der Nutzerliste ein Passwort-Zurücksetzen — das wird als eigene Aktion protokolliert.',
      ],
    },
  },
  {
    version: '0.39.0-beta',
    date: '2026-08-02',
    highlights: {
      en: [
        'Admins can now delete a user account from the user list. Open Users, pick a row and choose "Erase account" — candidates can also be anonymized instead, which keeps their pipeline history but removes every personal detail. Deleting someone else\'s account no longer requires knowing their password: you confirm with your own, plus typing the account holder\'s exact name.',
        'Deletions are recorded with the name and role of the erased account and the admin who did it, so there is still a trace once the account itself is gone. Admin accounts cannot be erased this way — change the role first, or let the owner delete their own account.',
      ],
      tr: [
        'Yöneticiler artık bir kullanıcı hesabını kullanıcı listesinden silebiliyor. Kullanıcılar sayfasında ilgili satırdaki "Hesabı sil" seçeneğini kullan; adaylar için silme yerine anonimleştirme de var (süreç geçmişi kalır, kişisel bilgiler temizlenir). Başkasının hesabını silmek için onun parolasını bilmen gerekmiyor: kendi parolanla onaylıyorsun, ayrıca hesap sahibinin adını tam olarak yazıyorsun.',
        'Silme işlemleri; silinen hesabın adı, rolü ve işlemi yapan yönetici ile birlikte kaydediliyor — hesap gittikten sonra da bir iz kalıyor. Yönetici hesapları bu yolla silinemez; önce rolünü değiştir ya da hesap sahibi kendi hesabını silsin.',
      ],
      de: [
        'Administratoren können ein Benutzerkonto jetzt direkt aus der Nutzerliste löschen. Unter Benutzer in der jeweiligen Zeile „Konto löschen“ wählen — Kandidaten lassen sich alternativ anonymisieren: die Pipeline-Historie bleibt, alle persönlichen Angaben verschwinden. Für das Löschen eines fremden Kontos ist dessen Passwort nicht mehr nötig: du bestätigst mit deinem eigenen und tippst den genauen Namen des Kontoinhabers.',
        'Jede Löschung wird mit Name und Rolle des gelöschten Kontos sowie der ausführenden Administratorin protokolliert — es bleibt also eine Spur, wenn das Konto selbst weg ist. Admin-Konten lassen sich so nicht löschen: erst die Rolle ändern, oder der Inhaber löscht sein Konto selbst.',
      ],
    },
  },
  {
    version: '0.38.4-beta',
    date: '2026-08-02',
    highlights: {
      en: [
        'The account page no longer offers dead controls while you are viewing someone else\'s account as an admin. "Change e-mail", "Change password" and "Delete account" asked for the account holder\'s current password — which an admin cannot know, and which the server rejected in any case. Those cards are now hidden during impersonation, with a note explaining where account deletion belongs. In your own account nothing changes.',
      ],
      tr: [
        'Bir hesabı yönetici olarak görüntülerken hesap sayfası artık çalışmayan seçenekler göstermiyor. "E-postayı değiştir", "Parolayı değiştir" ve "Hesabı sil" hesap sahibinin mevcut parolasını istiyordu; yöneticinin bilemeyeceği ve sunucunun zaten kabul etmediği bir parola. Bu kartlar kimliğe bürünme sırasında artık gizli ve yerine hesap silmenin nereden yapılacağını anlatan bir not var. Kendi hesabında hiçbir şey değişmiyor.',
      ],
      de: [
        'Die Kontoseite zeigt keine funktionslosen Aktionen mehr, wenn du ein Konto als Admin ansiehst. „E-Mail ändern“, „Passwort ändern“ und „Konto löschen“ verlangten das aktuelle Passwort des Kontoinhabers — das ein Admin nicht kennen kann und das der Server ohnehin abgelehnt hat. Diese Karten sind während der Identitätsübernahme jetzt ausgeblendet, mit einem Hinweis, wo das Löschen eines Kontos hingehört. Im eigenen Konto ändert sich nichts.',
      ],
    },
  },
  {
    version: '0.38.3-beta',
    date: '2026-08-02',
    highlights: {
      en: [
        'The "You are viewing the app as …" bar now follows you everywhere. On Messages, Account, Notifications and Announcements it used to vanish, so an admin viewing someone else\'s account had no reminder of it — and no "Return to your account" link to get back. It is now a strip at the top of every screen that stays visible while you scroll.',
      ],
      tr: [
        '"Uygulamayı … olarak görüntülüyorsun" çubuğu artık her ekranda görünüyor. Mesajlar, Hesap, Bildirimler ve Duyurular sayfalarında kayboluyordu; başkasının hesabını görüntüleyen bir yönetici bunu hatırlatan bir uyarıyı da, "Kendi hesabına dön" bağlantısını da göremiyordu. Çubuk artık her ekranın en üstünde ve sayfayı kaydırırken de görünür kalıyor.',
      ],
      de: [
        'Die Leiste „Du siehst die App als …“ erscheint jetzt auf jedem Bildschirm. Unter Nachrichten, Konto, Benachrichtigungen und Ankündigungen verschwand sie bisher — eine Administratorin im Konto einer anderen Person sah weder den Hinweis noch den Link „Zu deinem Konto zurückkehren“. Die Leiste sitzt nun oben auf jedem Bildschirm und bleibt beim Scrollen sichtbar.',
      ],
    },
  },
  {
    version: '0.38.2-beta',
    date: '2026-08-02',
    highlights: {
      en: [
        'Meeting reminder emails now show the right time. A meeting at 09:00 in the app arrived as "07:00" in the email, because the times were written on the server\'s clock. Emails and notifications now use your own timezone and spell it out, e.g. "2 Aug 2026, 09:00 (GMT+2)". Nothing was ever scheduled at the wrong time — only the reminder text was misleading.',
        'Your timezone is picked up from your browser automatically if you never set one. Mentees can still choose it by hand under Profile, and a zone you chose yourself is never overwritten.',
      ],
      tr: [
        'Toplantı hatırlatma e-postalarındaki saat artık doğru. Uygulamada 09:00 görünen bir toplantı e-postada "07:00" olarak geliyordu, çünkü saatler sunucunun saatiyle yazılıyordu. E-postalar ve bildirimler artık sizin saat diliminizi kullanıyor ve bunu açıkça yazıyor: örneğin "2 Aug 2026, 09:00 (GMT+2)". Toplantılar hiçbir zaman yanlış saate kurulmadı — yalnızca hatırlatma metni yanıltıcıydı.',
        'Hiç seçmediyseniz saat diliminiz tarayıcınızdan otomatik olarak alınır. Mentee’ler Profil sayfasından elle de seçebilir; kendi seçtiğiniz saat dilimi hiçbir zaman üzerine yazılmaz.',
      ],
      de: [
        'Erinnerungs-E-Mails zu Terminen zeigen jetzt die richtige Uhrzeit. Ein Termin, den die App um 09:00 anzeigte, kam in der E-Mail als „07:00“ an, weil die Zeiten auf der Uhr des Servers geschrieben wurden. E-Mails und Benachrichtigungen verwenden nun Ihre eigene Zeitzone und nennen sie ausdrücklich, z. B. „2 Aug 2026, 09:00 (GMT+2)“. Kein Termin lag jemals falsch — nur der Erinnerungstext war irreführend.',
        'Ihre Zeitzone wird automatisch aus dem Browser übernommen, falls Sie nie eine gesetzt haben. Mentees können sie im Profil weiterhin selbst wählen; eine selbst gewählte Zone wird nie überschrieben.',
      ],
    },
  },
  {
    version: '0.38.1-beta',
    date: '2026-08-01',
    highlights: {
      en: [
        'Availability: the "Add" button now works for admins too. Adding a slot did save it, but the list underneath kept showing "Your slots (0)", so it looked like nothing happened. Any slots you added earlier were never lost — they are all visible again.',
      ],
      tr: [
        'Müsaitlik: "Ekle" düğmesi artık yöneticiler için de çalışıyor. Saat aslında kaydediliyordu, ama alttaki liste "Saatlerin (0)" göstermeye devam ettiği için hiçbir şey olmamış gibi görünüyordu. Daha önce eklediğiniz saatler kaybolmadı — hepsi yeniden görünüyor.',
      ],
      de: [
        'Verfügbarkeit: Die Schaltfläche „Hinzufügen“ funktioniert jetzt auch für Admins. Das Zeitfenster wurde zwar gespeichert, die Liste darunter zeigte aber weiterhin „Deine Zeitfenster (0)“ — es sah also aus, als passiere nichts. Früher angelegte Zeitfenster gingen nie verloren und sind wieder sichtbar.',
      ],
    },
  },
  {
    version: '0.38.0-beta',
    date: '2026-08-01',
    highlights: {
      en: [
        'An evaluation you added by mistake can now be deleted: click the trash icon on the entry in the evaluation list. You can only remove evaluations you wrote yourself — admins can remove any — so nobody can erase an evaluation written about them.',
      ],
      tr: [
        'Yanlışlıkla eklediğiniz bir değerlendirmeyi artık silebilirsiniz: değerlendirme listesindeki kaydın üzerindeki çöp kutusu simgesine tıklayın. Yalnızca kendi yazdığınız değerlendirmeleri silebilirsiniz (yöneticiler hepsini silebilir), böylece kimse hakkında yazılan bir değerlendirmeyi kaldıramaz.',
      ],
      de: [
        'Eine versehentlich eingetragene Bewertung lässt sich jetzt löschen: einfach auf das Papierkorb-Symbol beim Eintrag in der Bewertungsliste klicken. Löschen können Sie nur Ihre eigenen Bewertungen — Admins alle —, damit niemand eine Bewertung über sich selbst entfernen kann.',
      ],
    },
  },
  {
    version: '0.37.0-beta',
    date: '2026-08-01',
    highlights: {
      en: [
        'Admins who also mentor can now switch the whole app into the mentor view and back, from a new "View as" control at the bottom of the sidebar. Mentor view shows only the mentees you mentor yourself, without the org-wide admin pages — handy for actually working with your own mentees instead of reading the dense admin screens.',
        'The switch keeps your place: from the admin board you land on the mentor board, from the candidate list on your own mentees, and so on. Pages that exist only for admins take you to the mentor dashboard instead.',
      ],
      tr: [
        'Aynı zamanda mentorluk yapan yöneticiler artık uygulamayı tümüyle mentor görünümüne alıp geri dönebilir; kenar çubuğunun altındaki yeni "Görünüm" düğmesiyle. Mentor görünümü, kurum genelindeki yönetim sayfaları olmadan yalnızca kendi mentorluk yaptığınız mentee’leri gösterir — yoğun yönetim ekranlarıyla uğraşmak yerine kendi mentee’lerinizle çalışmak için pratik bir yol.',
        'Düğme bulunduğunuz yeri korur: yönetici panosundan mentor panosuna, aday listesinden kendi mentee’lerinize geçersiniz. Yalnızca yöneticilere özel sayfalarda ise mentor paneline yönlendirilirsiniz.',
      ],
      de: [
        'Admins, die selbst mentorieren, können die App jetzt komplett in die Mentoren-Ansicht umschalten und zurück — über das neue Feld „Ansicht“ unten in der Seitenleiste. Die Mentoren-Ansicht zeigt nur die Mentees, die Sie selbst betreuen, ohne die organisationsweiten Admin-Seiten.',
        'Der Umschalter behält Ihren Kontext: vom Admin-Board landen Sie auf dem Mentoren-Board, von der Kandidatenliste bei Ihren eigenen Mentees. Seiten, die es nur für Admins gibt, führen stattdessen zum Mentoren-Dashboard.',
      ],
    },
  },
  {
    version: '0.36.0-beta',
    date: '2026-08-01',
    highlights: {
      en: [
        'Mentors now have the same global search as admins, right in the header — find one of your mentees by name or email and jump straight to their profile.',
      ],
      tr: [
        'Mentorlar artık adminlerle aynı genel aramaya, üst menüden erişebiliyor — mentilerinden birini ad veya e-postayla bulup doğrudan profiline gidebilirsiniz.',
      ],
      de: [
        'Mentoren haben jetzt dieselbe globale Suche wie Admins, direkt in der Kopfzeile — finde einen deiner Mentees per Name oder E-Mail und springe direkt zu seinem Profil.',
      ],
    },
  },
  {
    version: '0.35.3-beta',
    date: '2026-08-01',
    highlights: {
      en: [
        'You can now paste an image straight into an announcement, just like in messages — take a screenshot, press paste in the message box, and it is attached. Choosing a file from disk still works as before.',
      ],
      tr: [
        'Artık duyuruya doğrudan görsel yapıştırabilirsiniz, tıpkı mesajlardaki gibi — ekran görüntüsünü alıp mesaj kutusunda yapıştırın, görsel eklenir. Dosya seçerek eklemek de eskisi gibi çalışıyor.',
      ],
      de: [
        'Sie können ein Bild jetzt direkt in eine Ankündigung einfügen, genau wie in Nachrichten — Screenshot machen, im Nachrichtenfeld einfügen, fertig. Eine Datei auszuwählen funktioniert weiterhin wie bisher.',
      ],
    },
  },
  {
    version: '0.35.2-beta',
    date: '2026-08-01',
    highlights: {
      en: [
        'Fixed the bottom edge of the message screens on a phone: the reply box (and the last row of your conversation list) could end up behind the system navigation bar, with no way to scroll it into view. The screen now ends exactly where the visible area ends.',
      ],
      tr: [
        'Telefonda mesaj ekranlarının alt kenarı düzeltildi: cevap kutusu (ve sohbet listesinin son satırı) sistemin gezinme çubuğunun arkasında kalabiliyordu ve kaydırarak görünür hâle getirmek mümkün olmuyordu. Ekran artık tam olarak görünür alanın bittiği yerde bitiyor.',
      ],
      de: [
        'Der untere Rand der Nachrichten-Bildschirme auf dem Handy ist korrigiert: Das Antwortfeld (und die letzte Zeile der Unterhaltungsliste) konnte hinter der System-Navigationsleiste liegen, ohne sich ins Bild scrollen zu lassen. Der Bildschirm endet jetzt genau dort, wo der sichtbare Bereich endet.',
      ],
    },
  },
  {
    version: '0.35.1-beta',
    date: '2026-08-01',
    highlights: {
      en: [
        'The talent pool now tells you whether it is still loading, your search has no matches, or no candidates have joined the pool yet. Empty searches also suggest changing or clearing the filters.',
        'Messages now fill the screen on a phone. A conversation used to be a long page you had to scroll down before you could even reach the reply box — now the message list is the only thing that scrolls, and the reply box stays where it is at the bottom of the screen.',
        'Every message screen also has a header on a phone: it shows who you are talking to, with a back arrow to your conversations and a home button — no more relying on the browser\'s back button to get out.',
        'When the on-screen keyboard opens, the reply box stays visible above it instead of disappearing behind it.',
      ],
      tr: [
        'Yetenek havuzu artık hâlâ yükleniyor mu, aramanızla eşleşen aday mı yok, yoksa havuza henüz hiç aday mı katılmamış açıkça gösteriyor. Sonuçsuz aramalarda filtreleri değiştirme veya temizleme önerisi de sunuluyor.',
        'Mesajlar telefonda artık ekranı tam kullanıyor. Bir sohbet, cevap kutusuna ulaşmak için önce aşağı kaydırmanız gereken uzun bir sayfaydı — artık yalnızca mesaj listesi kayıyor, cevap kutusu ekranın altında sabit duruyor.',
        'Her mesaj ekranında telefonda bir başlık çubuğu var: kiminle konuştuğunuzu gösteriyor, geri okuyla sohbetlerinize, ev butonuyla ana ekranınıza dönüyorsunuz — çıkmak için tarayıcının geri tuşuna ihtiyaç kalmadı.',
        'Ekran klavyesi açıldığında cevap kutusu klavyenin arkasında kaybolmuyor, üstünde görünür kalıyor.',
      ],
      de: [
        'Der Talentpool zeigt jetzt klar, ob er noch lädt, die Suche keine Treffer hat oder noch keine Kandidaten im Pool sind. Bei einer erfolglosen Suche wird außerdem empfohlen, die Filter zu ändern oder zu löschen.',
        'Nachrichten nutzen auf dem Handy jetzt den ganzen Bildschirm. Eine Unterhaltung war eine lange Seite, die man erst nach unten scrollen musste, um überhaupt das Antwortfeld zu erreichen — jetzt scrollt nur noch die Nachrichtenliste, und das Antwortfeld bleibt unten am Bildschirm stehen.',
        'Jeder Nachrichten-Bildschirm hat auf dem Handy außerdem eine Kopfzeile: Sie zeigt, mit wem du schreibst, mit einem Zurück-Pfeil zu deinen Unterhaltungen und einer Start-Schaltfläche — der Zurück-Button des Browsers ist nicht mehr der einzige Ausweg.',
        'Wenn die Bildschirmtastatur aufgeht, bleibt das Antwortfeld darüber sichtbar statt dahinter zu verschwinden.',
      ],
    },
  },
  {
    version: '0.35.0-beta',
    date: '2026-08-01',
    highlights: {
      en: [
        'Announcements can now include an image. When you write an announcement you can attach a picture (PNG, JPEG, WebP or GIF, up to 5 MB) and see it before publishing; everyone sees it with the announcement, and it is included in the email version too.',
      ],
      tr: [
        'Duyurulara artık görsel eklenebiliyor. Duyuru yazarken bir görsel ekleyip (PNG, JPEG, WebP veya GIF, en fazla 5 MB) yayınlamadan önce önizleyebilirsiniz; görsel duyuruyla birlikte herkese gösterilir ve e-posta ile gönderilen sürümde de yer alır.',
      ],
      de: [
        'Ankündigungen können jetzt ein Bild enthalten. Beim Schreiben einer Ankündigung lässt sich ein Bild anhängen (PNG, JPEG, WebP oder GIF, bis zu 5 MB) und vor dem Veröffentlichen ansehen; alle sehen es zusammen mit der Ankündigung, und in der E-Mail-Version ist es ebenfalls enthalten.',
      ],
    },
  },
  {
    version: '0.34.0-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'The pipeline board now works on a phone. Instead of scrolling 13 stage columns sideways, pick a stage and see its mentees as a list — and every card has a "Move to stage" menu, so you no longer need to drag a card (which never worked on touch) to change its stage. Dragging still works on a computer, and a stage change can be undone straight from the confirmation for a few seconds.',
        'The board is also keyboard-friendly: cards can be opened with the keyboard and stages changed without a mouse.',
        'On a phone, the cookie banner no longer covers the "Create Account" button at the bottom of the sign-up page — pages now scroll clear of any bar pinned to the bottom of the screen, so the button is always reachable without dismissing the banner first.',
        'The cookie banner is also more compact on small screens: it used to take up about 40% of the display on a phone.',
      ],
      tr: [
        'Pipeline board artık telefonda çalışıyor. 13 aşama kolonunu yana kaydırmak yerine bir aşama seçip o aşamadaki mentee\'leri liste hâlinde görüyorsunuz; ayrıca her kartta "Aşamaya taşı" menüsü var, yani aşamayı değiştirmek için kartı sürüklemeniz (ki dokunmatikte hiç çalışmıyordu) gerekmiyor. Bilgisayarda sürükleme aynen çalışmaya devam ediyor ve aşama değişikliğini onay bildiriminden birkaç saniye içinde geri alabiliyorsunuz.',
        'Board klavyeyle de kullanılabiliyor: kartlar klavyeyle açılabiliyor, aşamalar fare olmadan değiştirilebiliyor.',
        'Telefonda çerez bandı artık kayıt sayfasının altındaki "Hesap oluştur" butonunu kapatmıyor — sayfalar ekranın altına sabitlenen bantların üstüne kadar kaydırılabiliyor, yani butona ulaşmak için önce bandı kapatmanız gerekmiyor.',
        'Çerez bandı küçük ekranlarda daha derli toplu: eskiden telefonda ekranın yaklaşık %40\'ını kaplıyordu.',
      ],
      de: [
        'Das Pipeline-Board funktioniert jetzt auf dem Handy. Statt 13 Phasenspalten seitwärts zu scrollen, wählst du eine Phase und siehst ihre Mentees als Liste — außerdem hat jede Karte ein Menü „In Phase verschieben", du musst eine Karte also nicht mehr ziehen (was per Touch ohnehin nie funktionierte). Am Computer bleibt das Ziehen unverändert, und ein Phasenwechsel lässt sich für einige Sekunden direkt aus der Bestätigung zurücknehmen.',
        'Das Board ist auch mit der Tastatur bedienbar: Karten lassen sich per Tastatur öffnen und Phasen ohne Maus ändern.',
        'Auf dem Handy verdeckt das Cookie-Banner nicht mehr die Schaltfläche „Konto erstellen" am Ende der Registrierungsseite — Seiten lassen sich jetzt über jede am unteren Bildschirmrand fixierte Leiste hinaus scrollen, die Schaltfläche ist also immer erreichbar, ohne das Banner zuerst zu schließen.',
        'Das Cookie-Banner ist auf kleinen Bildschirmen außerdem kompakter: bisher nahm es auf dem Handy rund 40% der Anzeige ein.',
      ],
    },
  },
  {
    version: '0.33.0-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Replying by email now works even when you answer from a different address than the one on your account. If your work mail forwards to a personal inbox and you reply from there, your answer used to be dropped without a trace — it now lands in the thread as before, credited to you.',
      ],
      tr: [
        'E-postayla cevaplama artık hesabınızdaki adresten farklı bir adresten yanıtlasanız da çalışıyor. İş mailiniz kişisel bir kutuya yönleniyorsa ve oradan cevap veriyorsanız, cevabınız eskiden iz bırakmadan kayboluyordu — artık eskisi gibi thread\'e düşüyor ve size ait olarak görünüyor.',
      ],
      de: [
        'Antworten per E-Mail funktioniert jetzt auch, wenn du von einer anderen Adresse als der in deinem Konto antwortest. Wenn deine Arbeitsmail an ein privates Postfach weitergeleitet wird und du von dort antwortest, ging deine Antwort früher spurlos verloren — sie landet jetzt wie gewohnt im Thread und wird dir zugeordnet.',
      ],
    },
  },
  {
    version: '0.32.4-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'There is now a Code of Conduct, linked in the footer and available in English, Turkish and German. It sets out what respectful participation looks like for mentees, mentors, admins and company contacts — and what is not acceptable, including misuse of the access a role gives you to someone else’s profile, CV or contact details.',
        'It also explains how to report a problem: confidentially, to an administrator, on your own behalf or someone else’s — and reporting in good faith never counts against you.',
      ],
      tr: [
        'Artık bir Davranış Kuralları metni var; alt bilgiden erişilebiliyor ve İngilizce, Türkçe ve Almanca olarak sunuluyor. Mentee’ler, mentorlar, yöneticiler ve şirket yetkilileri için saygılı katılımın ne demek olduğunu — ve neyin kabul edilemez olduğunu, rolünüzün başkasının profiline, CV’sine veya iletişim bilgilerine verdiği erişimin kötüye kullanımı dâhil — açıkça yazıyor.',
        'Metin ayrıca bir sorunu nasıl bildireceğinizi anlatıyor: gizlilikle, bir yöneticiye, kendi adınıza ya da bir başkası adına. İyi niyetle yapılan bildirim asla aleyhinize kullanılmaz.',
      ],
      de: [
        'Es gibt jetzt einen Verhaltenskodex, verlinkt in der Fußzeile und verfügbar auf Englisch, Türkisch und Deutsch. Er beschreibt, wie respektvolle Teilnahme für Mentees, Mentoren, Admins und Unternehmenskontakte aussieht — und was nicht akzeptabel ist, einschließlich des Missbrauchs des Zugriffs, den eine Rolle auf Profile, Lebensläufe oder Kontaktdaten anderer gibt.',
        'Er erklärt außerdem, wie man ein Problem meldet: vertraulich, an eine Administratorin oder einen Administrator, für sich selbst oder stellvertretend für andere — eine Meldung in gutem Glauben wird Ihnen nie zum Nachteil ausgelegt.',
      ],
    },
  },
  {
    version: '0.32.3-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Messages: the "New chat" button is back. Since project group chats appeared in the inbox, everyone who was in a project saw no "New chat" option at all — so there was no way to start a private message with someone you share a project with. The people you can write to are listed again.',
      ],
      tr: [
        'Mesajlar: "Yeni sohbet" düğmesi geri geldi. Proje grup sohbetleri gelen kutusuna eklendiğinden beri bir projede yer alan herkes için "Yeni sohbet" seçeneği hiç görünmüyordu — yani aynı projede olduğunuz biriyle özel mesaj başlatmanın yolu yoktu. Yazabileceğiniz kişiler yeniden listeleniyor.',
      ],
      de: [
        'Nachrichten: Die Schaltfläche „Neuer Chat“ ist zurück. Seit die Projekt-Gruppenchats im Posteingang erscheinen, wurde sie allen, die in einem Projekt sind, gar nicht mehr angezeigt — eine private Nachricht an jemanden aus dem eigenen Projekt ließ sich also nicht mehr beginnen. Die möglichen Empfänger werden wieder aufgelistet.',
      ],
    },
  },
  {
    version: '0.32.2-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Uploads are now checked by their actual contents, not just the file type the browser claims. A file renamed to look like a PDF or an image is rejected.',
        'CVs, documents and file attachments now download instead of opening in the browser, and filenames with accented characters come through correctly.',
      ],
      tr: [
        'Yüklenen dosyalar artık yalnızca tarayıcının bildirdiği türe göre değil, gerçek içeriğine göre denetleniyor. PDF ya da resim gibi görünsün diye adı değiştirilmiş bir dosya reddediliyor.',
        'CV\'ler, belgeler ve dosya ekleri artık tarayıcıda açılmak yerine indiriliyor; Türkçe karakterli dosya adları da doğru geliyor.',
      ],
      de: [
        'Hochgeladene Dateien werden jetzt anhand ihres tatsächlichen Inhalts geprüft, nicht nur anhand des vom Browser gemeldeten Typs. Eine Datei, die nur so umbenannt wurde, dass sie wie ein PDF oder Bild aussieht, wird abgelehnt.',
        'Lebensläufe, Dokumente und Dateianhänge werden jetzt heruntergeladen statt im Browser geöffnet, und Dateinamen mit Umlauten kommen korrekt an.',
      ],
    },
  },
  {
    version: '0.32.1-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Security fix: a webhook could be pointed at the server\'s own internal network. Webhook addresses must now be public https endpoints, checked both when saved and each time one is sent.',
        'A slow or unresponsive webhook receiver or AI service can no longer hold the app up — outgoing requests now time out and are logged instead.',
      ],
      tr: [
        'Güvenlik düzeltmesi: bir webhook, sunucunun kendi iç ağına yönlendirilebiliyordu. Webhook adresleri artık genel erişime açık https uçları olmak zorunda ve hem kaydedilirken hem her gönderimde denetleniyor.',
        'Yavaş veya yanıt vermeyen bir webhook alıcısı ya da yapay zekâ servisi artık uygulamayı bekletemiyor — giden istekler zaman aşımına uğrayıp kayda geçiyor.',
      ],
      de: [
        'Sicherheitskorrektur: Ein Webhook konnte auf das interne Netz des Servers gerichtet werden. Webhook-Adressen müssen jetzt öffentliche https-Endpunkte sein und werden beim Speichern sowie bei jedem Versand geprüft.',
        'Ein langsamer oder nicht antwortender Webhook-Empfänger bzw. KI-Dienst kann die Anwendung nicht mehr aufhalten — ausgehende Anfragen laufen jetzt in ein Timeout und werden protokolliert.',
      ],
    },
  },
  {
    version: '0.32.0-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'When an administrator starts a password reset for your account, you are now notified, and the reset link is only ever sent to your own email address — it is no longer shown on the administrator\'s screen. Administrators also can no longer reset another administrator\'s password.',
        'The admin activity log now records where an action came from (IP address, with the browser shown on hover) and covers far more privileged actions: API keys, webhooks, invitations, activating or deactivating a user, organisation and source changes, and mentorship decisions.',
      ],
      tr: [
        'Bir yönetici hesabınız için parola sıfırlama başlattığında artık bilgilendiriliyorsunuz ve sıfırlama bağlantısı yalnızca kendi e-posta adresinize gidiyor — yöneticinin ekranında hiç görünmüyor. Yöneticiler ayrıca başka bir yöneticinin parolasını sıfırlayamıyor.',
        'Yönetici aktivite kaydı artık bir işlemin nereden yapıldığını da tutuyor (IP adresi, tarayıcı bilgisi üzerine gelince görünüyor) ve çok daha fazla ayrıcalıklı işlemi kapsıyor: API anahtarları, webhook\'lar, davetler, kullanıcı aktifleştirme/pasifleştirme, kurum ve kaynak değişiklikleri, mentorluk kararları.',
      ],
      de: [
        'Wenn eine Administratorin oder ein Administrator ein Zurücksetzen Ihres Passworts anstößt, werden Sie jetzt benachrichtigt, und der Link geht ausschließlich an Ihre eigene E-Mail-Adresse — er erscheint nicht mehr auf dem Bildschirm der Administration. Außerdem kann das Passwort anderer Administratoren nicht mehr zurückgesetzt werden.',
        'Das Admin-Aktivitätsprotokoll hält jetzt fest, woher eine Aktion kam (IP-Adresse, Browser beim Überfahren mit der Maus), und deckt deutlich mehr privilegierte Aktionen ab: API-Schlüssel, Webhooks, Einladungen, Aktivieren und Deaktivieren von Nutzern, Organisations- und Quellenänderungen sowie Mentoring-Entscheidungen.',
      ],
    },
  },
  {
    version: '0.31.4-beta',
    date: '2026-07-31',
    highlights: {
      en: ['Internal: rate-limit breaches are now recorded in the admin activity log.'],
      tr: ['Dahili: hız sınırı aşımları artık yönetici aktivite kaydına yazılıyor.'],
      de: ['Intern: Überschreitungen der Ratenbegrenzung werden jetzt im Admin-Aktivitätsprotokoll erfasst.'],
    },
  },
  {
    version: '0.31.3-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Two-factor authentication is meaningfully stronger: wrong authenticator codes are now limited to five attempts per 15 minutes, and each code works only once. Previously, someone who already had your password could try codes as fast as they liked. Codes from an authenticator app with a slightly off clock still work as before.',
      ],
      tr: [
        'İki adımlı doğrulama belirgin şekilde güçlendi: yanlış doğrulama kodları artık 15 dakikada beş denemeyle sınırlı ve her kod yalnızca bir kez çalışıyor. Önceden, parolanızı ele geçirmiş biri kodları istediği hızda deneyebiliyordu. Saati biraz şaşmış bir uygulamadan gelen kodlar eskisi gibi kabul edilmeye devam ediyor.',
      ],
      de: [
        'Die Zwei-Faktor-Anmeldung ist deutlich stärker: Falsche Codes sind jetzt auf fünf Versuche pro 15 Minuten begrenzt, und jeder Code funktioniert nur einmal. Bisher konnte jemand mit Ihrem Passwort Codes beliebig schnell durchprobieren. Codes aus einer App mit leicht abweichender Uhr werden weiterhin akzeptiert.',
      ],
    },
  },
  {
    version: '0.31.2-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Changing or resetting your password now signs you out everywhere, including the device you changed it on. If someone else was signed in as you, they are out as soon as you change it — previously their session stayed alive for up to 12 hours. You will be asked to sign in again straight after.',
        'Any password-reset link still sitting in your inbox stops working once you change your password.',
        'Sign-in and other password forms no longer risk putting your password into the page address if you submit before the page has finished loading.',
      ],
      tr: [
        'Parolanızı değiştirmek veya sıfırlamak artık sizi her yerden çıkış yaptırıyor — değişikliği yaptığınız cihaz dâhil. Başka biri sizin adınıza giriş yapmışsa, siz parolayı değiştirir değiştirmez düşüyor; önceden oturumu 12 saate kadar açık kalıyordu. Hemen ardından tekrar giriş yapmanız istenecek.',
        'Posta kutunuzda duran parola sıfırlama bağlantıları, parolanızı değiştirdiğiniz anda geçersiz oluyor.',
        'Giriş ve diğer parola formları, sayfa tam yüklenmeden gönderildiğinde parolanızı sayfa adresine yazma riskini artık taşımıyor.',
      ],
      de: [
        'Das Ändern oder Zurücksetzen des Passworts meldet Sie jetzt überall ab — auch auf dem Gerät, auf dem Sie es geändert haben. War jemand anderes als Sie angemeldet, ist diese Sitzung sofort beendet; bisher blieb sie bis zu 12 Stunden gültig. Direkt danach werden Sie zur erneuten Anmeldung gebeten.',
        'Noch im Postfach liegende Links zum Zurücksetzen des Passworts funktionieren nicht mehr, sobald Sie Ihr Passwort ändern.',
        'Anmelde- und andere Passwortformulare können Ihr Passwort nicht mehr in die Seitenadresse schreiben, wenn Sie absenden, bevor die Seite fertig geladen ist.',
      ],
    },
  },
  {
    version: '0.31.1-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Security fix: the limits that cap how often password-reset, registration and application forms can be submitted could be sidestepped by faking a network header. They now count real visitors again.',
      ],
      tr: [
        'Güvenlik düzeltmesi: parola sıfırlama, kayıt ve başvuru formlarının ne sıklıkta gönderilebileceğini sınırlayan kurallar, sahte bir ağ başlığıyla aşılabiliyordu. Artık gerçek ziyaretçileri sayıyorlar.',
      ],
      de: [
        'Sicherheitskorrektur: Die Limits dafür, wie oft Passwort-Zurücksetzung, Registrierung und Bewerbungsformulare abgeschickt werden können, ließen sich mit einem gefälschten Netzwerk-Header umgehen. Sie zählen jetzt wieder echte Besucher.',
      ],
    },
  },
  {
    version: '0.31.0-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'A mentor\'s access to a former mentee\'s CV and documents now ends six months after the mentorship is marked complete, instead of lasting indefinitely. Six months rather than immediately, so you can still write a reference or answer a follow-up. You always have access to your own CV, and admins are unaffected.',
        'The admin user list now loads one page at a time, with search and role filters handled by the server. Faster on large lists, and a single request no longer returns everyone\'s contact details.',
      ],
      tr: [
        'Bir mentorun eski mentisinin CV ve belgelerine erişimi artık süresiz değil: mentorluk tamamlandı olarak işaretlendikten altı ay sonra sona eriyor. Hemen değil altı ay, çünkü referans yazmak veya sonraki bir soruyu yanıtlamak hâlâ mümkün olmalı. Kendi CV\'nize erişiminiz her zaman açık; yöneticiler etkilenmiyor.',
        'Yönetici kullanıcı listesi artık sayfa sayfa yükleniyor; arama ve rol filtresi sunucuda çalışıyor. Uzun listelerde daha hızlı ve tek bir istek artık herkesin iletişim bilgisini döndürmüyor.',
      ],
      de: [
        'Der Zugriff eines Mentors auf Lebenslauf und Dokumente eines ehemaligen Mentees endet jetzt sechs Monate nach Abschluss des Mentorings statt unbegrenzt zu gelten. Sechs Monate statt sofort, damit ein Zeugnis oder eine Rückfrage weiterhin möglich bleibt. Auf den eigenen Lebenslauf haben Sie immer Zugriff, Admins sind nicht betroffen.',
        'Die Admin-Benutzerliste lädt jetzt seitenweise, Suche und Rollenfilter laufen auf dem Server. Schneller bei langen Listen — und eine einzelne Anfrage liefert nicht mehr die Kontaktdaten aller Nutzer.',
      ],
    },
  },
  {
    version: '0.30.3-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Security fix: referral-source accounts could see every project, including private ones. They now see the public showcase only, without member names.',
      ],
      tr: [
        'Güvenlik düzeltmesi: yönlendiren kurum hesapları özel olanlar dâhil tüm projeleri görebiliyordu. Artık yalnızca açık vitrini, üye isimleri olmadan görüyorlar.',
      ],
      de: [
        'Sicherheitskorrektur: Vermittlerkonten konnten alle Projekte sehen, auch private. Sie sehen jetzt nur noch die öffentliche Übersicht, ohne Mitgliedsnamen.',
      ],
    },
  },
  {
    version: '0.30.2-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Security fix: company and referral-source accounts could see mentorship relations and interaction notes that did not belong to them. Company accounts are now limited to their own company, and referral sources to the candidates they referred. Admin, mentor and mentee views are unchanged.',
      ],
      tr: [
        'Güvenlik düzeltmesi: şirket ve yönlendiren kurum hesapları kendilerine ait olmayan mentorluk ilişkilerini ve görüşme notlarını görebiliyordu. Şirket hesapları artık yalnızca kendi şirketiyle, yönlendiren kurumlar da yalnızca kendi yönlendirdikleri adaylarla sınırlı. Yönetici, mentor ve menti görünümleri değişmedi.',
      ],
      de: [
        'Sicherheitskorrektur: Unternehmens- und Vermittlerkonten konnten Mentoring-Beziehungen und Gesprächsnotizen sehen, die ihnen nicht gehörten. Unternehmenskonten sind jetzt auf das eigene Unternehmen beschränkt, Vermittler auf die von ihnen vermittelten Kandidaten. Ansichten für Admin, Mentor und Mentee bleiben unverändert.',
      ],
    },
  },
  {
    version: '0.30.1-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'The recipient counter on the targeted-email page (mentor and admin) now shows how many mentees are selected out of the total, e.g. "Recipients (3/10)", instead of just the selected count.',
      ],
      tr: [
        'Hedefli e-posta sayfasındaki (mentor ve admin) alıcı sayacı artık yalnızca seçilen sayıyı değil, toplam içinden kaçının seçildiğini gösteriyor, ör. "Alıcılar (3/10)".',
      ],
      de: [
        'Der Empfängerzähler auf der gezielten E-Mail-Seite (Mentor und Admin) zeigt jetzt, wie viele Mentees von der Gesamtzahl ausgewählt sind, z. B. „Empfänger (3/10)“, statt nur die ausgewählte Anzahl.',
      ],
    },
  },
  {
    version: '0.30.0-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Automatic reminders and digests are now actually being sent on schedule. Interaction reminders, stage-deadline reminders, meeting reminders (about an hour before), the weekly mentor digest, the daily activity digest and the hourly unread-message digest were all built but were never running by themselves — they only went out if an admin triggered them by hand.',
        'Your interaction reminder is now a single daily summary listing every mentee waiting for a log entry, instead of one separate email per mentee — and it respects your notification settings, so you can switch it off like any other email.',
        'Turning this on does not send you a backlog: messages and deadlines from before the change are treated as already handled, so you only hear about what happens from now on.',
      ],
      tr: [
        'Otomatik hatırlatmalar ve özetler artık gerçekten zamanında gönderiliyor. Etkileşim hatırlatmaları, aşama son tarih hatırlatmaları, toplantı hatırlatmaları (yaklaşık bir saat önce), haftalık mentor özeti, günlük aktivite özeti ve saatlik okunmamış mesaj özeti — hepsi yazılmıştı ama kendi başına hiç çalışmıyordu; yalnızca bir yönetici elle tetiklerse gidiyordu.',
        'Etkileşim hatırlatmanız artık her menti için ayrı e-posta yerine, kayıt bekleyen tüm mentileri listeleyen tek bir günlük özet — ve bildirim tercihlerinize uyuyor, yani diğer e-postalar gibi kapatabilirsiniz.',
        'Bunun açılması size birikmiş yığını göndermiyor: değişiklikten önceki mesaj ve son tarihler işlenmiş kabul ediliyor, yalnızca bundan sonra olanları duyuyorsunuz.',
      ],
      de: [
        'Automatische Erinnerungen und Zusammenfassungen werden jetzt wirklich planmäßig verschickt. Interaktions-Erinnerungen, Fristerinnerungen, Termin-Erinnerungen (etwa eine Stunde vorher), die wöchentliche Mentor-Zusammenfassung, die tägliche Aktivitätsübersicht und die stündliche Übersicht ungelesener Nachrichten waren alle gebaut, liefen aber nie von selbst — sie gingen nur raus, wenn ein Admin sie manuell auslöste.',
        'Deine Interaktions-Erinnerung ist jetzt eine einzige tägliche Zusammenfassung mit allen Mentees, die auf einen Eintrag warten, statt einer separaten E-Mail pro Mentee — und sie richtet sich nach deinen Benachrichtigungseinstellungen, du kannst sie also wie jede andere E-Mail abschalten.',
        'Das Einschalten schickt dir keinen Rückstand: Nachrichten und Fristen von vor der Änderung gelten als bereits erledigt, du hörst nur von allem, was ab jetzt passiert.',
      ],
    },
  },
  {
    version: '0.29.1-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'When you reply to a notification by email, the quoted copy of the earlier message is now trimmed more reliably — your reply appears in the thread as just what you typed, without your mail app\'s "…wrote:" line above the quote.',
      ],
      tr: [
        'Bir bildirime e-postayla cevap verdiğinizde, önceki mesajın alıntılanan kopyası artık daha güvenilir biçimde kırpılıyor — cevabınız thread\'de yalnızca yazdığınız kadarıyla, e-posta uygulamanızın alıntı üstüne koyduğu "…yazdı:" satırı olmadan görünüyor.',
      ],
      de: [
        'Wenn du per E-Mail auf eine Benachrichtigung antwortest, wird der zitierte Teil der vorherigen Nachricht jetzt zuverlässiger entfernt — deine Antwort erscheint im Thread nur mit dem, was du geschrieben hast, ohne die „…schrieb:“-Zeile deines Mailprogramms über dem Zitat.',
      ],
    },
  },
  {
    version: '0.29.0-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Replying to a message notification by email now works. Those emails have always invited you to "reply to this email", but nothing was picking the replies up on our side, so they never reached the conversation. Your reply now shows up in the thread within about a minute, marked as sent by email, and the other person is notified as usual. Quoted history from the email is trimmed off automatically.',
        'Reply-by-email works for mentor ↔ mentee conversations. Project group chats do not support it — replying to one of those notifications still will not post to the group, so use the app for those.',
      ],
      tr: [
        'Mesaj bildirimine e-postayla cevap vermek artık çalışıyor. Bu e-postalar hep "bu e-postayı yanıtlayın" diyordu ama bizim tarafta cevapları alan bir şey yoktu, dolayısıyla sohbete hiç ulaşmıyorlardı. Cevabınız artık bir dakika içinde thread\'de görünüyor, e-postayla gönderildiği belirtiliyor ve karşı tarafa her zamanki gibi bildirim gidiyor. E-postadaki alıntılanmış geçmiş otomatik olarak kırpılıyor.',
        'E-postayla cevaplama mentor ↔ menti sohbetleri için geçerli. Proje grup sohbetleri bunu desteklemiyor — o bildirimlere verilen cevaplar gruba düşmüyor, onlar için uygulamayı kullanın.',
      ],
      de: [
        'Auf eine Nachrichten-Benachrichtigung per E-Mail zu antworten funktioniert jetzt. Diese E-Mails haben immer dazu eingeladen, „auf diese E-Mail zu antworten“, aber auf unserer Seite hat niemand die Antworten abgeholt — sie kamen also nie im Gespräch an. Deine Antwort erscheint jetzt innerhalb einer Minute im Thread, als per E-Mail gesendet markiert, und die andere Person wird wie gewohnt benachrichtigt. Zitierter Verlauf aus der E-Mail wird automatisch entfernt.',
        'Antworten per E-Mail gilt für Mentor-↔-Mentee-Gespräche. Projekt-Gruppenchats unterstützen es nicht — eine Antwort auf eine solche Benachrichtigung landet weiterhin nicht in der Gruppe, nutze dafür die App.',
      ],
    },
  },
  {
    version: '0.28.4-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'Laid the groundwork for an upcoming short program-feedback survey — translation work only for now, nothing visible in the app yet.',
      ],
      tr: [
        'Yakında gelecek kısa bir program geri bildirim anketi için altyapı hazırlandı — şimdilik yalnızca çeviri çalışması, uygulamada henüz görünür bir şey yok.',
      ],
      de: [
        'Grundlage für eine bald kommende kurze Programm-Feedback-Umfrage gelegt — vorerst nur Übersetzungsarbeit, in der App noch nicht sichtbar.',
      ],
    },
  },
  {
    version: '0.28.3-beta',
    date: '2026-07-31',
    highlights: {
      en: [
        'A few dates that were quietly following your browser\'s language instead of the app\'s — the full analytics report\'s "generated on" date, the meeting date/time on the RSVP page, and the date on each interaction log entry in your portal — now display in your selected app language.',
      ],
      tr: [
        'Uygulamanın diline değil sessizce tarayıcınızın diline uyan birkaç tarih — tam analiz raporundaki "oluşturulma tarihi", RSVP sayfasındaki toplantı tarihi/saati ve portalınızdaki her etkileşim kaydının tarihi — artık seçtiğiniz uygulama dilinde gösteriliyor.',
      ],
      de: [
        'Ein paar Daten, die still der Sprache deines Browsers statt der App-Sprache folgten — das „erstellt am“-Datum im vollständigen Analysebericht, Termin-Datum/-Uhrzeit auf der RSVP-Seite und das Datum jedes Interaktionseintrags in deinem Portal — werden jetzt in deiner gewählten App-Sprache angezeigt.',
      ],
    },
  },
  {
    version: '0.28.2-beta',
    date: '2026-07-30',
    highlights: {
      en: [
        'A new Notifications page shows your full notification history, not just the last 20 in the bell — filter by read/unread or by type, page through older ones, and see exactly how many you have. Open it from the new "View all" link at the bottom of the bell dropdown.',
        'Your mentee/mentor dashboard now has an Announcements card with the latest updates from admins, and a page to browse the full history — separate from your personal notifications.',
        'Every project now has a shared group chat for its owners, mentors and mentees. Open Messages from the chat icon in the header, then choose the row marked "Project group" next to your project name. The group supports the same attachments, reactions and notification preferences as your other conversations, and membership updates automatically when people join or leave the project.',
        'When an admin assigns you a mentor directly, you now hear about it: both the mentee and the mentor get a notification in the app and an email. Previously this only happened when a mentee had requested a mentor themselves — a direct assignment was silent, so you had to notice it on your own next time you logged in.',
        'Emails your mentor sends to you from their dashboard now follow your notification settings — if you have switched off message emails, they no longer arrive. Your mentor still sees the message in your interaction history either way.',
        'Scheduled emails are more reliable: one address that fails no longer stops the rest of that batch from going out.',
      ],
      tr: [
        'Yeni Bildirimler sayfası, zil menüsündeki son 20 bildirimle sınırlı kalmadan tüm bildirim geçmişinizi gösterir — okundu/okunmadı veya türe göre filtreleyin, eski bildirimlerde sayfalar arasında gezin ve toplam kaç bildiriminiz olduğunu görün. Zil menüsünün altındaki yeni "Tümünü gör" bağlantısından açabilirsiniz.',
        'Menti/mentor panonuzda artık yöneticilerden gelen son güncellemeleri gösteren bir Duyurular kartı var, ayrıca tüm duyuru geçmişini görebileceğiniz — kişisel bildirimlerinizden ayrı — bir sayfa da eklendi.',
        'Artık her projenin owner, mentor ve mentee üyeleri için ortak bir grup sohbeti var. Üst menüdeki sohbet simgesinden Mesajlar’ı açıp proje adının yanında "Proje grubu" yazan satırı seç. Grup; diğer sohbetlerinle aynı dosya eki, tepki ve bildirim tercihlerini destekliyor, katılımcılar da projeye giren veya projeden ayrılan üyelere göre otomatik güncelleniyor.',
        'Bir yönetici size doğrudan mentor atadığında artık haberdar oluyorsunuz: hem menti hem de mentor uygulama içinde bildirim ve e-posta alıyor. Daha önce bu yalnızca menti kendisi mentor talebinde bulunduğunda oluyordu — doğrudan atama sessizdi, bir sonraki girişinizde kendiniz fark etmeniz gerekiyordu.',
        'Mentorunuzun panelinden size gönderdiği e-postalar artık bildirim tercihlerinize uyuyor — mesaj e-postalarını kapattıysanız artık gelmiyor. Mentorunuz mesajı her durumda etkileşim geçmişinizde görmeye devam ediyor.',
        'Zamanlanmış e-postalar daha güvenilir: başarısız olan tek bir adres artık o gruptaki diğer e-postaların gönderilmesini engellemiyor.',
      ],
      de: [
        'Dein Mentee-/Mentor-Dashboard hat jetzt eine Ankündigungen-Karte mit den neuesten Updates der Admins sowie eine Seite für den vollständigen Verlauf — getrennt von deinen persönlichen Benachrichtigungen.',
        'Eine neue Benachrichtigungen-Seite zeigt deinen kompletten Benachrichtigungsverlauf, nicht nur die letzten 20 in der Glocke — filtere nach gelesen/ungelesen oder nach Typ, blättere durch ältere Einträge und sieh genau, wie viele du hast. Öffne sie über den neuen Link "Alle anzeigen" am unteren Rand des Glocken-Menüs.',
        'Jedes Projekt hat jetzt einen gemeinsamen Gruppenchat für Owner, Mentoren und Mentees. Öffne Nachrichten über das Chat-Symbol in der Kopfzeile und wähle die mit „Projektgruppe“ gekennzeichnete Zeile neben deinem Projektnamen. Die Gruppe unterstützt dieselben Anhänge, Reaktionen und Benachrichtigungseinstellungen wie deine anderen Unterhaltungen; die Teilnehmer werden automatisch aktualisiert, wenn jemand dem Projekt beitritt oder es verlässt.',
        'Wenn ein Admin dir direkt einen Mentor zuweist, erfährst du das jetzt: Mentee und Mentor erhalten eine Benachrichtigung in der App und eine E-Mail. Bisher passierte das nur, wenn ein Mentee selbst einen Mentor angefragt hatte — eine direkte Zuweisung blieb stumm und musste beim nächsten Login selbst entdeckt werden.',
        'E-Mails, die dein Mentor dir aus seinem Dashboard schickt, richten sich jetzt nach deinen Benachrichtigungseinstellungen — hast du Nachrichten-E-Mails abgeschaltet, kommen sie nicht mehr an. Dein Mentor sieht die Nachricht in beiden Fällen weiterhin in deinem Interaktionsverlauf.',
        'Geplante E-Mails sind zuverlässiger: Eine fehlerhafte Adresse verhindert nicht mehr, dass der Rest des Stapels versendet wird.',
      ],
    },
  },
  {
    version: '0.28.1-beta',
    date: '2026-07-29',
    highlights: {
      en: [
        'Reliability fix in the data-isolation layer for multi-organization setups: a rare code path could run a database query without the organization filter attached. It is now guaranteed to be applied in every case. Single-organization installations are unaffected.',
      ],
      tr: [
        'Çoklu-kuruluş kurulumları için veri izolasyonu katmanında güvenilirlik düzeltmesi: nadir bir kod yolu, veritabanı sorgusunu kuruluş filtresi eklenmeden çalıştırabiliyordu. Artık filtrenin her durumda uygulanması garanti altında. Tek kuruluşlu kurulumlar bu durumdan etkilenmiyordu.',
      ],
      de: [
        'Zuverlässigkeitskorrektur in der Datenisolationsschicht für Installationen mit mehreren Organisationen: Ein seltener Codepfad konnte eine Datenbankabfrage ohne den Organisationsfilter ausführen. Der Filter wird jetzt garantiert in jedem Fall angewendet. Installationen mit nur einer Organisation waren nicht betroffen.',
      ],
    },
  },
  {
    version: '0.28.0-beta',
    date: '2026-07-28',
    highlights: {
      en: [
        'The Announcements box now has the live character counter too, and stops you at the 20 000-character limit as you type — instead of accepting a long message and then failing with an untranslated "Validation failed" after you pressed Broadcast.',
        'Long text now saves everywhere it said it would. Meeting notes, company descriptions and shortlist notes were being cut off by a database limit far smaller than the counter promised, so a normal paragraph could fail to save — in the case of a bulk mentor email, only after the email had already gone out. Every one of those fields now genuinely holds what the counter shows.',
        'Fixed a company description box that could not be typed into at all, and a counter that sat on top of the resize handle so a textarea could not be dragged bigger.',
      ],
      tr: [
        'Duyurular kutusunda da artık canlı karakter sayacı var ve yazarken 20 000 karakter sınırında sizi durduruyor — uzun bir mesajı kabul edip, siz Yayınla\'ya bastıktan sonra çevrilmemiş bir "Validation failed" hatasıyla başarısız olmak yerine.',
        'Uzun metinler artık söz verilen her yerde kaydediliyor. Görüşme notları, şirket açıklamaları ve kısa liste notları, sayacın belirttiğinden çok daha küçük bir veritabanı sınırına takılıyordu; yani normal uzunlukta bir paragraf kaydedilemiyordu — toplu mentor e-postasında ise ancak e-posta gönderildikten sonra. Bu alanların hepsi artık sayacın gösterdiği kadarını gerçekten tutuyor.',
        'Hiç yazı yazılamayan şirket açıklaması kutusu düzeltildi; ayrıca yeniden boyutlandırma tutamacının üstüne binen ve metin alanının büyütülmesini engelleyen sayaç sorunu giderildi.',
      ],
      de: [
        'Auch das Ankündigungsfeld hat jetzt den Live-Zeichenzähler und stoppt dich beim Tippen an der Grenze von 20 000 Zeichen — statt eine lange Nachricht anzunehmen und nach dem Senden mit einem unübersetzten „Validation failed" zu scheitern.',
        'Lange Texte werden jetzt überall dort gespeichert, wo es versprochen war. Gesprächsnotizen, Firmenbeschreibungen und Shortlist-Notizen liefen gegen ein Datenbanklimit, das weit kleiner war als der Zähler anzeigte — ein normaler Absatz konnte also nicht gespeichert werden, bei einer Mentor-Sammelmail sogar erst nachdem die E-Mail schon raus war. Alle diese Felder halten jetzt wirklich so viel, wie der Zähler anzeigt.',
        'Ein Firmenbeschreibungsfeld, in das man überhaupt nicht schreiben konnte, ist behoben — ebenso ein Zähler, der auf dem Anfasser zum Vergrößern lag, sodass sich das Textfeld nicht ziehen ließ.',
      ],
    },
  },
  {
    version: '0.27.0-beta',
    date: '2026-07-28',
    highlights: {
      en: [
        'You can now message anyone you share a project with — not just your mentor. Open Messages, pick "New chat", and choose a project team-mate to start a one-to-one conversation. It behaves exactly like your mentor chat: attachments, pasted images, reactions, editing and read receipts all work the same, and new conversations show up in the same inbox list.',
        'If you stop sharing a project with someone, your conversation with them stays readable — you keep the whole history, you just cannot send new messages in it.',
      ],
      tr: [
        'Artık yalnızca mentorunla değil, aynı projede olduğun herkesle mesajlaşabilirsin. Mesajlar\'ı açıp "Yeni sohbet"e dokun ve bir proje arkadaşını seçerek birebir sohbet başlat. Mentor sohbetinle tamamen aynı şekilde çalışıyor: dosya ekleri, yapıştırılan görseller, tepkiler, düzenleme ve okundu bilgisi aynı; yeni sohbetler de aynı gelen kutusu listesinde görünüyor.',
        'Biriyle aynı projede olmayı bıraktığınızda o sohbet okunabilir kalıyor — tüm geçmişi görmeye devam ediyorsun, yalnızca yeni mesaj gönderemiyorsun.',
      ],
      de: [
        'Du kannst jetzt allen schreiben, mit denen du ein Projekt teilst — nicht mehr nur deinem Mentor. Öffne Nachrichten, tippe auf "Neuer Chat" und wähle eine Person aus deinem Projektteam für eine Einzelunterhaltung. Sie verhält sich genau wie der Mentor-Chat: Anhänge, eingefügte Bilder, Reaktionen, Bearbeiten und Lesebestätigungen funktionieren identisch, und neue Unterhaltungen erscheinen in derselben Übersicht.',
        'Teilst du mit jemandem kein Projekt mehr, bleibt die Unterhaltung lesbar — der gesamte Verlauf bleibt erhalten, du kannst nur keine neuen Nachrichten mehr senden.',
      ],
    },
  },
  {
    version: '0.26.1-beta',
    date: '2026-07-28',
    highlights: {
      en: [
        'Meeting reminders now arrive about an hour before the meeting instead of a day ahead — and they go to everyone involved, mentor and mentee alike, not just the mentee. You always get the reminder in the app; the email version follows your notification settings, so you can switch it off and still see the reminder on your bell. Each meeting is only ever reminded once.',
      ],
      tr: [
        'Toplantı hatırlatmaları artık bir gün önce değil, toplantıdan yaklaşık bir saat önce geliyor — ve yalnızca mentiye değil, mentor ve menti dahil tüm katılımcılara gidiyor. Hatırlatmayı uygulama içinde her zaman alıyorsunuz; e-posta olarak gönderilmesi bildirim tercihlerinize bağlı, yani e-postayı kapatsanız bile hatırlatma bildirim zilinizde görünmeye devam ediyor. Her toplantı için hatırlatma yalnızca bir kez gönderiliyor.',
      ],
      de: [
        'Terminerinnerungen kommen jetzt etwa eine Stunde vor dem Termin statt einen Tag vorher — und sie gehen an alle Beteiligten, Mentor und Mentee, nicht nur an den Mentee. In der App erhältst du die Erinnerung immer; ob sie zusätzlich per E-Mail kommt, richtet sich nach deinen Benachrichtigungseinstellungen — schaltest du die E-Mail ab, erscheint die Erinnerung weiterhin in deiner Glocke. Pro Termin wird nur ein einziges Mal erinnert.',
      ],
    },
  },
  {
    version: '0.26.0-beta',
    date: '2026-07-28',
    highlights: {
      en: [
        'Important events now reach you by email, not just in the app: a mentorship request being approved or rejected, a new request landing in the admin queue, an enquiry from your public profile (you can reply straight to the sender), and meeting requests being sent, accepted or declined. Everything respects your notification settings, and there is a new "Mentorship updates" switch to turn just those off.',
        'Goals can be sorted newest-first or oldest-first, and completed goals move out of your active list into a new Archive tab — where they keep their completion date and can be reopened at any time.',
        'Support: admins can now attach files and images to their replies — a message on its own, files on their own, or both together. Images can be previewed and any file removed before sending, using the same file types and size limits as the rest of the support conversation.',
      ],
      tr: [
        'Önemli olaylar artık yalnızca uygulama içinde değil, e-posta ile de size ulaşıyor: mentorluk talebinizin onaylanması veya reddedilmesi, yönetici kuyruğuna yeni bir talep düşmesi, herkese açık profilinizden gelen bir başvuru (doğrudan gönderene yanıt verebilirsiniz) ve toplantı taleplerinin gönderilmesi, kabul edilmesi veya reddedilmesi. Tümü bildirim tercihlerinize saygı gösteriyor; sadece bunları kapatmak için yeni bir "Mentorluk güncellemeleri" anahtarı var.',
        'Hedefler yeniden eskiye veya eskiden yeniye sıralanabiliyor ve tamamlanan hedefler aktif listenizden çıkıp yeni Arşiv sekmesine taşınıyor — tamamlanma tarihlerini koruyorlar ve istediğiniz zaman yeniden açılabiliyorlar.',
        'Destek: yöneticiler artık yanıtlarına dosya ve görsel ekleyebiliyor — yalnızca mesaj, yalnızca dosya veya ikisi birlikte. Görseller gönderilmeden önce önizlenebiliyor ve eklenen dosyalar kaldırılabiliyor; destek konuşmasının geri kalanıyla aynı dosya türleri ve boyut limitleri geçerli.',
      ],
      de: [
        'Wichtige Ereignisse erreichen dich jetzt auch per E-Mail und nicht nur in der App: die Annahme oder Ablehnung einer Mentoring-Anfrage, eine neue Anfrage in der Admin-Warteschlange, eine Anfrage über dein öffentliches Profil (du kannst direkt dem Absender antworten) sowie gesendete, angenommene oder abgelehnte Terminanfragen. Alles berücksichtigt deine Benachrichtigungseinstellungen, und mit dem neuen Schalter "Mentoring-Updates" schaltest du genau diese ab.',
        'Ziele lassen sich nach neuesten oder ältesten sortieren, und abgeschlossene Ziele wandern aus der aktiven Liste in einen neuen Archiv-Tab — dort behalten sie ihr Abschlussdatum und können jederzeit wieder geöffnet werden.',
        'Support: Admins können ihren Antworten jetzt Dateien und Bilder anhängen — nur eine Nachricht, nur Dateien oder beides. Bilder lassen sich vor dem Senden in der Vorschau ansehen und angehängte Dateien entfernen; es gelten dieselben Dateitypen und Größenlimits wie im restlichen Support-Verlauf.',
      ],
    },
  },
  {
    version: '0.25.15-beta',
    date: '2026-07-28',
    highlights: {
      en: [
        'The projects list no longer flashes "(0)" while it is still loading — the project count now appears only once the data has arrived, so an empty list is never mistaken for a slow one.',
      ],
      tr: [
        'Projeler listesi yüklenirken artık "(0)" göstermiyor — proje sayısı yalnızca veriler geldikten sonra çıkıyor, böylece boş liste ile yavaş yüklenen liste karışmıyor.',
      ],
      de: [
        'Die Projektliste zeigt beim Laden nicht mehr "(0)" — die Projektanzahl erscheint erst, wenn die Daten geladen sind, sodass eine leere Liste nicht mit einer langsam ladenden verwechselt wird.',
      ],
    },
  },
  {
    version: '0.25.14-beta',
    date: '2026-07-24',
    highlights: {
      en: [
        'The Candidates list now hides deactivated candidates by default and keeps them in a separate Archive view — switch between Active and Archived with one click. Exports follow whichever view you\'re in, and you can bulk-reactivate archived candidates to move them back.',
      ],
      tr: [
        'Adaylar listesi artık devre dışı bırakılmış adayları varsayılan olarak gizliyor ve onları ayrı bir Arşiv görünümünde tutuyor — Aktif ve Arşiv arasında tek tıkla geçin. Dışa aktarma bulunduğunuz görünümü izler ve arşivdeki adayları toplu olarak yeniden etkinleştirip geri taşıyabilirsiniz.',
      ],
      de: [
        'Die Kandidatenliste blendet deaktivierte Kandidaten jetzt standardmäßig aus und hält sie in einer separaten Archiv-Ansicht — mit einem Klick zwischen Aktiv und Archiviert wechseln. Exporte folgen der aktuellen Ansicht, und du kannst archivierte Kandidaten per Sammelaktion wieder aktivieren.',
      ],
    },
  },
  {
    version: '0.25.13-beta',
    date: '2026-07-27',
    highlights: {
      en: [
        'Admins can now attach images or PDF files when replying to a support ticket — with the same preview and pre-send removal as the requester side. Replies can include text, an attachment, or both.',
      ],
      tr: [
        'Adminler artık bir destek talebine yanıt verirken görsel veya PDF dosyası ekleyebiliyor — talep sahibi tarafındaki gibi aynı önizleme ve gönderim öncesi kaldırma özellikleriyle. Yanıtlar metin, ek veya ikisini birden içerebilir.',
      ],
      de: [
        'Admins können jetzt beim Antworten auf ein Support-Ticket Bilder oder PDF-Dateien anhängen — mit derselben Vorschau und Entfernung vor dem Senden wie auf der Anfragerseite. Antworten können Text, einen Anhang oder beides enthalten.',
      ],
    },
  },
  {
    version: '0.25.12-beta',
    date: '2026-07-27',
    highlights: {
      en: [
        'Fixed the Projects page briefly showing "(0)" next to "All projects" while the list was still loading. Goals are easier to manage: sort them newest or oldest first, edit active goals inline, and open the collapsible archive whenever you need to view, reopen or delete completed goals.',
      ],
      tr: [
        'Projeler sayfasında liste henüz yüklenirken "Tüm projeler" yazısının yanında kısaca "(0)" görünmesi giderildi. Hedefleri yönetmek artık daha kolay: hedefleri yeniden eskiye veya eskiden yeniye sıralayın, aktif hedefleri yerinde düzenleyin ve tamamlanan hedefleri görüntülemek, yeniden açmak ya da silmek için daraltılabilir arşivi açın.',
      ],
      de: [
        'Behoben: Auf der Projekte-Seite zeigte "Alle Projekte" beim Laden kurzzeitig "(0)" an. Ziele lassen sich jetzt einfacher verwalten: Sortiere sie nach den neuesten oder ältesten zuerst, bearbeite aktive Ziele direkt und öffne das einklappbare Archiv, um abgeschlossene Ziele anzusehen, wieder zu öffnen oder zu löschen.',
      ],
    },
  },
  {
    version: '0.25.11-beta',
    date: '2026-07-24',
    highlights: {
      en: [
        'All text areas now show a live character counter — you can see how many characters you\'ve used and how many remain (e.g. "42 / 2 000"). The counter turns amber when you approach the limit and red when you\'re at it, so you never hit an unexpected cutoff.',
      ],
      tr: [
        'Tüm metin alanları artık canlı karakter sayacı gösteriyor — kaç karakter kullandığınızı ve kaç karakter kaldığını görebilirsiniz (ör. "42 / 2 000"). Sayaç limite yaklaştığınızda kehribar rengine, limite ulaştığınızda kırmızıya döner; böylece beklenmedik bir kesilmeyle karşılaşmazsınız.',
      ],
      de: [
        'Alle Textfelder zeigen jetzt einen Live-Zeichenzähler — du siehst, wie viele Zeichen du verwendet hast und wie viele noch übrig sind (z. B. „42 / 2 000"). Der Zähler wechselt zu Amber, wenn du dich dem Limit näherst, und zu Rot, wenn du es erreichst — damit du nie an einem unerwarteten Abschnitt scheiterst.',
      ],
    },
  },
  {
    version: '0.25.10-beta',
    date: '2026-07-23',
    highlights: {
      en: ['Recurring meetings now support automatic forward scheduling from a reusable series rule. Participants are derived from project members, duplicate future instances are prevented, and cancelling a series stops new auto-created meetings.'],
      tr: ['Tekrarlayan toplantılar artık seri kuralından ileri tarihli otomatik planlama yapıyor. Katılımcılar proje üyelerinden türetiliyor, yinelenen gelecek kayıtlar engelleniyor ve seri iptal edilince yeni otomatik toplantı üretimi duruyor.'],
      de: ['Wiederkehrende Meetings unterstützen jetzt die automatische Vorausplanung aus einer Serienregel. Teilnehmende werden aus Projektmitgliedern abgeleitet, doppelte zukünftige Einträge werden verhindert, und das Abbrechen einer Serie stoppt neue automatische Meetings.'],
    },
  },
  {
    version: '0.25.9-beta',
    date: '2026-07-23',
    highlights: {
      en: [
        'Foundation for recurring meetings: the database now tracks meeting series (recurrence rules). This is an internal schema update — the recurring-meeting scheduling UI is coming soon.',
        'Support conversations now match the rest of the messaging experience, and you can send text, attachments, or both.',
      ],
      tr: [
        'Tekrarlayan toplantılar için temel: veritabanı artık toplantı serilerini (tekrarlama kurallarını) takip ediyor. Bu dahili bir şema güncellemesidir — tekrarlayan toplantı planlama arayüzü çok yakında geliyor.',
        'Destek konuşmaları artık uygulamadaki diğer mesajlaşma deneyimiyle eşleşiyor; metin, ek veya ikisini birlikte gönderebilirsiniz.',
      ],
      de: [
        'Grundlage für wiederkehrende Meetings: Die Datenbank speichert jetzt Meeting-Serien (Wiederholungsregeln). Dies ist ein internes Schema-Update — die Benutzeroberfläche für wiederkehrende Meetings folgt bald.',
        'Support-Unterhaltungen entsprechen jetzt dem übrigen Nachrichtenerlebnis; du kannst Text, Anhänge oder beides senden.',
      ],
    },
  },
  {
    version: '0.25.8-beta',
    date: '2026-07-23',
    highlights: {
      en: ['Fixed: admins can now publish long announcements (release notes, articles). Longer messages were previously rejected with a "Validation failed" error.'],
      tr: ['Düzeltildi: yöneticiler artık uzun duyurular (sürüm notları, makaleler) yayınlayabiliyor. Daha uzun mesajlar önceden "Validation failed" hatasıyla reddediliyordu.'],
      de: ['Behoben: Admins können jetzt lange Ankündigungen (Release Notes, Artikel) veröffentlichen. Längere Nachrichten wurden zuvor mit einem „Validation failed“-Fehler abgelehnt.'],
    },
  },
  {
    version: '0.25.7-beta',
    date: '2026-07-23',
    highlights: {
      en: [
        'You can now attach PNG or JPEG images and PDF documents to support messages, preview images before sending, and remove files you no longer want to include.',
        'Fixed: when you schedule a meeting for several mentees at once, everyone now gets the same meeting link and joins one shared call — instead of each person getting a separate room.',
      ],
      tr: [
        'Artık destek mesajlarına PNG veya JPEG görselleri ve PDF belgeleri ekleyebilir, görselleri göndermeden önce önizleyebilir ve istemediğiniz dosyaları kaldırabilirsiniz.',
        'Düzeltildi: birden çok menteeye aynı anda toplantı planladığınızda artık herkese aynı toplantı linki gidiyor ve tek bir ortak görüşmede buluşuluyor — önceki gibi herkese ayrı oda oluşturulmuyor.',
      ],
      de: [
        'Du kannst jetzt PNG- oder JPEG-Bilder und PDF-Dokumente an Support-Nachrichten anhängen, Bilder vor dem Senden ansehen und nicht benötigte Dateien entfernen.',
        'Behoben: Wenn du ein Meeting für mehrere Mentees gleichzeitig planst, erhalten jetzt alle denselben Meeting-Link und treffen sich in einem gemeinsamen Call — statt dass jede Person einen eigenen Raum bekommt.',
      ],
    },
  },
  {
    version: '0.25.6-beta',
    date: '2026-07-23',
    highlights: {
      en: ['Customizable pipeline stages: an organization can now rename, reorder, recolor and define its own pipeline stages (Admin → Organizations → Edit stages), and they appear across the board, candidate filters, analytics and the mentee journey. Off by default — the standard stages are unchanged until a tenant customizes them.'],
      tr: ['Özelleştirilebilir pipeline aşamaları: bir organizasyon artık kendi aşamalarını yeniden adlandırabilir, sıralayabilir, renklendirebilir ve tanımlayabilir (Admin → Organizasyonlar → Aşamaları düzenle); bunlar board, aday filtreleri, analitik ve mentee sürecinde görünür. Varsayılan kapalı — bir kiracı özelleştirene kadar standart aşamalar değişmez.'],
      de: ['Anpassbare Pipeline-Phasen: Eine Organisation kann ihre Phasen jetzt umbenennen, neu anordnen, umfärben und eigene definieren (Admin → Organisationen → Phasen bearbeiten); sie erscheinen im Board, in Kandidatenfiltern, in der Analyse und im Mentee-Verlauf. Standardmäßig aus — die Standardphasen bleiben unverändert, bis ein Mandant sie anpasst.'],
    },
  },
  {
    version: '0.25.0-beta',
    date: '2026-07-22',
    highlights: {
      en: ['Enterprise single sign-on (SAML) is here: organizations can connect their own identity provider so their people sign in with corporate credentials — new users are created automatically on first login. Off by default; enable it per organization under Admin → Organizations.'],
      tr: ['Kurumsal tek oturum açma (SAML) geldi: organizasyonlar kendi kimlik sağlayıcılarını bağlayıp kullanıcıların kurumsal hesaplarıyla giriş yapmasını sağlayabilir — yeni kullanıcılar ilk girişte otomatik oluşturulur. Varsayılan kapalı; Admin → Organizasyonlar altından organizasyon bazında açılır.'],
      de: ['Enterprise Single Sign-on (SAML) ist da: Organisationen können ihren eigenen Identity Provider anbinden, damit sich ihre Leute mit Unternehmens-Anmeldedaten anmelden — neue Nutzer werden beim ersten Login automatisch angelegt. Standardmäßig aus; pro Organisation unter Admin → Organisationen aktivierbar.'],
    },
  },
  {
    version: '0.24.1-beta',
    date: '2026-07-22',
    highlights: {
      en: ['Invitation, password-reset and email-verification messages now carry your organization’s brand — its name, logo and accent color — when one is configured (unchanged for the default single-tenant setup).'],
      tr: ['Davet, parola sıfırlama ve e-posta doğrulama mesajları artık—yapılandırıldıysa—organizasyonunuzun markasını (adı, logosu ve vurgu rengi) taşıyor (varsayılan tek kiracılı kurulumda değişiklik yok).'],
      de: ['Einladungs-, Passwort-Reset- und E-Mail-Bestätigungsnachrichten tragen jetzt — sofern konfiguriert — die Marke deiner Organisation (Name, Logo und Akzentfarbe) (bei der standardmäßigen Einzelmandanten-Einrichtung unverändert).'],
    },
  },
  {
    version: '0.24.0-beta',
    date: '2026-07-22',
    highlights: {
      en: ['Behind the scenes: groundwork for hosting multiple organizations on one platform, with strict data separation between them. No change to how the app works today — it stays fully single-tenant until enabled.'],
      tr: ['Arka planda: tek platformda birden fazla organizasyonu barındırmak için altyapı hazırlığı yapıldı; aralarında katı veri ayrımı var. Bugünkü çalışma şekli değişmiyor — etkinleştirilene kadar tamamen tek kiracılı kalıyor.'],
      de: ['Im Hintergrund: Grundlage dafür, mehrere Organisationen auf einer Plattform zu hosten, mit strikter Datentrennung zwischen ihnen. Am heutigen Verhalten ändert sich nichts — die App bleibt vollständig einmandantenfähig, bis es aktiviert wird.'],
    },
  },
  {
    version: '0.23.3-beta',
    date: '2026-07-22',
    highlights: {
      en: [
        'Mentors now have a dedicated Analytics page — see your pipeline funnel, total interactions, active mentee count, and hired outcomes at a glance.',
        'Companies get their own Analytics page — view candidate stage distribution and interest signals (interested / shortlisted / pass) in one place.',
        'Admins can bulk-advance candidates: select multiple candidates and click "Advance stage" to move them all one pipeline step forward.',
        'Milestone celebrations: the mentee portal now shows a trophy banner at key career milestones — internship starting, in-progress, completed, hired, and employed.',
      ],
      tr: [
        'Mentörler artık ayrılmış bir Analitik sayfasına sahip — pipeline hunisi, toplam etkileşimler, aktif mentee sayısı ve işe alım sonuçlarını bir bakışta görün.',
        'Şirketler kendi Analitik sayfalarını alıyor — aday aşama dağılımını ve ilgi sinyallerini (ilgileniyor / kısa listeye aldı / geçti) tek yerden görün.',
        'Yöneticiler adayları toplu olarak ilerletebilir: birden fazla aday seçin ve "Aşamayı ilerlet" e tıklayarak hepsini bir adım öne taşıyın.',
        'Kilometre taşı kutlamaları: mentee portalı artık staj başlangıcı, devam, tamamlama, işe alındı ve iş bulundu gibi önemli kariyer aşamalarında kupa banner’ı gösteriyor.',
      ],
      de: [
        'Mentoren haben jetzt eine eigene Analyseseite — sehen Sie auf einen Blick Ihren Pipeline-Trichter, Gesamtinteraktionen, aktive Mentee-Anzahl und Einstellungsergebnisse.',
        'Unternehmen erhalten ihre eigene Analyseseite — Kandidaten-Stufenverteilung und Interessenssignale (interessiert / vorgemerkt / abgelehnt) an einem Ort.',
        'Admins können Kandidaten im Bulk-Verfahren voranschreiben: mehrere Kandidaten auswählen und auf „Stufe voranschreiten" klicken, um sie alle einen Schritt weiterzubringen.',
        'Meilenstein-Feiern: Das Mentee-Portal zeigt jetzt ein Pokal-Banner bei wichtigen Karriere-Meilensteinen — Praktikum beginnt, läuft, abgeschlossen, eingestellt und beschäftigt.',
      ],
    },
  },
  {
    version: '0.23.2-beta',
    date: '2026-07-22',
    highlights: {
      en: ['Emoji reactions can now be changed: tap your own reaction chip to open the picker and switch to a different emoji, or tap the same emoji again to remove it. Your current selection is highlighted in the picker.'],
      tr: ['Emoji tepkileri artık değiştirilebilir: kendi tepki chipine dokun, açılan seçiciden farklı bir emoji seç ya da aynı emojiye tekrar dokun ve kaldır. Seçtiğin emoji seçicide vurgulanır.'],
      de: ['Emoji-Reaktionen können jetzt geändert werden: Tippe auf deinen eigenen Reaktions-Chip, um den Picker zu öffnen und zu einem anderen Emoji zu wechseln, oder tippe erneut auf dasselbe Emoji, um es zu entfernen. Deine aktuelle Auswahl wird im Picker hervorgehoben.'],
    },
  },
  {
    version: '0.23.1-beta',
    date: '2026-07-22',
    highlights: {
      en: ['Message box polish: fixed the “Enter to send” switch overlapping its label, and pressing ↑ on an empty box now edits your last message.'],
      tr: ['Mesaj kutusu rötuşu: “Enter ile gönder” anahtarının etiketle çakışması düzeltildi; boş kutuda ↑ tuşuna basınca son mesajını düzenliyorsun.'],
      de: ['Feinschliff im Nachrichtenfeld: Der Schalter „Mit Enter senden“ überlappt sein Label nicht mehr, und ↑ im leeren Feld bearbeitet jetzt deine letzte Nachricht.'],
    },
  },
  {
    version: '0.23.0-beta',
    date: '2026-07-22',
    highlights: {
      en: ['You can now edit your own notes directly in the portal, then save or cancel your changes.'],
      tr: ['Artık portalda kendi notlarınızı doğrudan düzenleyebilir, ardından değişiklikleri kaydedebilir veya iptal edebilirsiniz.'],
      de: ['Du kannst deine eigenen Notizen jetzt direkt im Portal bearbeiten und die Änderungen anschließend speichern oder verwerfen.'],
    },
  },
  {
    version: '0.22.0-beta',
    date: '2026-07-21',
    highlights: {
      en: ['White-label: an organization’s own brand name and logo now appear in the app’s sidebar and top bar (set them under Admin → Organizations).'],
      tr: ['White-label: bir organizasyonun kendi marka adı ve logosu artık uygulamanın kenar çubuğunda ve üst barında görünüyor (Admin → Organizasyonlar’dan ayarla).'],
      de: ['White-Label: Der eigene Markenname und das Logo einer Organisation erscheinen jetzt in der Seitenleiste und der obersten Leiste der App (unter Admin → Organisationen einstellbar).'],
    },
  },
  {
    version: '0.21.0-beta',
    date: '2026-07-21',
    highlights: {
      en: ['New “Enter to send” toggle in the message box — turn it on to send with Enter (Shift+Enter for a new line), or leave it off to send with Shift+Enter. Your choice is remembered.'],
      tr: ['Mesaj kutusunda yeni “Enter ile gönder” anahtarı — açarsan Enter ile gönderirsin (Shift+Enter alt satır), kapalı bırakırsan Shift+Enter ile gönderirsin. Tercihin hatırlanır.'],
      de: ['Neuer Schalter „Mit Enter senden“ im Nachrichtenfeld — aktiviert sendest du mit Enter (Umschalt+Enter für neue Zeile), deaktiviert sendest du mit Umschalt+Enter. Deine Wahl wird gemerkt.'],
    },
  },
  {
    version: '0.20.0-beta',
    date: '2026-07-21',
    highlights: {
      en: ['If you miss messages, you now get a single hourly “unread messages” email summary instead of one email per message — and only if you haven’t opted out.'],
      tr: ['Mesajları kaçırırsan, artık her mesaj için ayrı e-posta yerine saatte bir tek “okunmamış mesajlar” özeti alıyorsun — ve yalnızca kapatmadıysan.'],
      de: ['Wenn du Nachrichten verpasst, erhältst du jetzt eine einzige stündliche „ungelesene Nachrichten“-Zusammenfassung statt einer E-Mail pro Nachricht — und nur, wenn du es nicht deaktiviert hast.'],
    },
  },
  {
    version: '0.19.0-beta',
    date: '2026-07-21',
    highlights: {
      en: ['React to messages with emoji (👍 ❤️ 😂 😮 🎉) — tap the reaction button on any message and see reaction counts, just like WhatsApp or Slack.'],
      tr: ['Mesajlara emoji ile tepki ver (👍 ❤️ 😂 😮 🎉) — herhangi bir mesajdaki tepki butonuna dokun, tepki sayılarını gör; tıpkı WhatsApp veya Slack gibi.'],
      de: ['Reagiere auf Nachrichten mit Emojis (👍 ❤️ 😂 😮 🎉) — tippe bei einer Nachricht auf die Reaktionsschaltfläche und sieh die Reaktionszahlen, wie bei WhatsApp oder Slack.'],
    },
  },
  {
    version: '0.18.0-beta',
    date: '2026-07-21',
    highlights: {
      en: ['Messages now show WhatsApp-style read receipts — a single tick when delivered and a blue double tick once your message has been read.'],
      tr: ['Mesajlarda artık WhatsApp tarzı okundu tikleri var — iletildiğinde tek tik, mesajın okunduğunda mavi çift tik.'],
      de: ['Nachrichten zeigen jetzt WhatsApp-artige Lesebestätigungen — ein Häkchen bei Zustellung und ein blaues Doppelhäkchen, sobald deine Nachricht gelesen wurde.'],
    },
  },
  {
    version: '0.17.1-beta',
    date: '2026-07-21',
    highlights: {
      en: ['Dark mode: text inside colored info boxes (like the portal’s “complete your profile” note) is now readable instead of dark-on-dark.'],
      tr: ['Koyu tema: renkli bilgi kutularındaki yazılar (ör. portaldaki “profilini tamamla” notu) artık koyu-üstüne-koyu yerine okunaklı.'],
      de: ['Dunkelmodus: Text in farbigen Infoboxen (z. B. der Hinweis „Profil vervollständigen“ im Portal) ist jetzt lesbar statt dunkel auf dunkel.'],
    },
  },
  {
    version: '0.17.0-beta',
    date: '2026-07-21',
    highlights: {
      en: ['Filter the candidate list by pipeline stage, and — in the mentee portal — your journey/pipeline stage now shows at the top of the page without scrolling.'],
      tr: ['Aday listesini pipeline aşamasına göre filtrele; mentee portalında ise yolculuk/pipeline aşaman artık sayfanın en üstünde, kaydırmadan görünüyor.'],
      de: ['Filtere die Kandidatenliste nach Pipeline-Phase; im Mentee-Portal wird deine Journey-/Pipeline-Phase jetzt ganz oben ohne Scrollen angezeigt.'],
    },
  },
  {
    version: '0.16.0-beta',
    date: '2026-07-21',
    highlights: {
      en: ['Admins can now log an interaction directly from a candidate’s page and send targeted email to mentees from a new Email page — matching what mentors can do.'],
      tr: ['Adminler artık bir adayın sayfasından doğrudan etkileşim ekleyebilir ve yeni E-posta sayfasından mentee’lere hedefli e-posta gönderebilir — tıpkı mentörler gibi.'],
      de: ['Admins können jetzt direkt auf der Seite einer Kandidatin/eines Kandidaten eine Interaktion erfassen und über eine neue E-Mail-Seite gezielt E-Mails an Mentees senden — genau wie Mentoren.'],
    },
  },
  {
    version: '0.15.0-beta',
    date: '2026-07-21',
    highlights: {
      en: ['Edit and delete your messages — fix a typo (shows an “edited” label), or delete a message for everyone (leaves a “deleted” placeholder) or just for yourself.'],
      tr: ['Mesajlarını düzenle ve sil — bir yazım hatasını düzelt (“düzenlendi” etiketi görünür) ya da bir mesajı herkesten sil (“silindi” yer tutucusu kalır) veya yalnızca kendinden sil.'],
      de: ['Nachrichten bearbeiten und löschen — einen Tippfehler korrigieren (zeigt „bearbeitet“), oder eine Nachricht für alle löschen (hinterlässt einen „gelöscht“-Platzhalter) oder nur für dich.'],
    },
  },
  {
    version: '0.14.7-beta',
    date: '2026-07-21',
    highlights: {
      en: ['The mentor getting-started checklist now disappears once you’ve completed the essential steps (scheduling a meeting is correctly optional).'],
      tr: ['Mentör başlangıç kontrol listesi, temel adımları tamamlayınca artık kayboluyor (toplantı planlamak doğru şekilde isteğe bağlı).'],
      de: ['Die Mentor-Startcheckliste verschwindet jetzt, sobald du die wesentlichen Schritte erledigt hast (das Planen eines Meetings ist korrekt optional).'],
    },
  },
  {
    version: '0.14.6-beta',
    date: '2026-07-21',
    highlights: {
      en: ['When a page fails to load its data, you now see a clear error instead of a blank screen, and saving an evaluation shows an error if it doesn’t go through.'],
      tr: ['Bir sayfa verisini yükleyemediğinde artık boş ekran yerine net bir hata görüyorsun; bir değerlendirme kaydedilmezse hata gösteriliyor.'],
      de: ['Wenn eine Seite ihre Daten nicht laden kann, siehst du jetzt einen klaren Fehler statt eines leeren Bildschirms, und beim Speichern einer Bewertung wird ein Fehler angezeigt, falls es nicht klappt.'],
    },
  },
  {
    version: '0.14.5-beta',
    date: '2026-07-21',
    highlights: {
      en: ['The language shown in Account settings now always matches the actual interface language.'],
      tr: ['Hesap ayarlarında görünen dil artık her zaman arayüzün gerçek diliyle aynı.'],
      de: ['Die in den Kontoeinstellungen angezeigte Sprache stimmt jetzt immer mit der tatsächlichen Oberflächensprache überein.'],
    },
  },
  {
    version: '0.14.4-beta',
    date: '2026-07-21',
    highlights: {
      en: ['Contacting your mentor from the portal is more reliable — use the in-app “Message mentor” button; the email address is now a clickable link.'],
      tr: ['Portaldan mentörünle iletişim daha güvenilir — uygulama-içi “Mentöre mesaj” butonunu kullan; e-posta adresi artık tıklanabilir bir bağlantı.'],
      de: ['Die Kontaktaufnahme mit deinem Mentor über das Portal ist zuverlässiger — nutze die In-App-Schaltfläche „Mentor benachrichtigen“; die E-Mail-Adresse ist jetzt ein anklickbarer Link.'],
    },
  },
  {
    version: '0.14.2-beta',
    date: '2026-07-21',
    highlights: {
      en: ['Fixed a broken app icon (the `/icon.svg` address returned an error).'],
      tr: ['Bozuk uygulama simgesi düzeltildi (`/icon.svg` adresi hata veriyordu).'],
      de: ['Ein defektes App-Symbol behoben (die Adresse `/icon.svg` gab einen Fehler zurück).'],
    },
  },
  {
    version: '0.14.1-beta',
    date: '2026-07-20',
    highlights: {
      en: ['Meeting invite emails now correctly say “Meeting link” instead of “Google Meet” (the links are Jitsi).'],
      tr: ['Toplantı davet e-postaları artık “Google Meet” yerine doğru şekilde “Toplantı bağlantısı” diyor (bağlantılar Jitsi).'],
      de: ['Meeting-Einladungs-E-Mails sagen jetzt korrekt „Meeting-Link“ statt „Google Meet“ (die Links sind Jitsi).'],
    },
  },
  {
    version: '0.14.0-beta',
    date: '2026-07-20',
    highlights: {
      en: [
        'Add mentees to a project with a functional role — Developer, Tester, or Marketing — so a project shows who does what.',
      ],
      tr: [
        'Projeye mentee’leri işlevsel rolüyle ekle — Geliştirici, Test uzmanı veya Pazarlama — böylece projede kimin ne yaptığı görünür.',
      ],
      de: [
        'Füge Mentees mit einer funktionalen Rolle zu einem Projekt hinzu — Entwickler, Tester oder Marketing — damit ersichtlich ist, wer was macht.',
      ],
    },
  },
  {
    version: '0.13.0-beta',
    date: '2026-07-20',
    highlights: {
      en: [
        'Browser notifications — turn them on in Account → Notifications and get a desktop popup for new messages while the app is open.',
      ],
      tr: [
        'Tarayıcı bildirimleri — Hesap → Bildirimler’den aç, uygulama açıkken yeni mesajlarda masaüstü bildirimi al.',
      ],
      de: [
        'Browser-Benachrichtigungen — aktiviere sie unter Konto → Benachrichtigungen und erhalte bei neuen Nachrichten ein Desktop-Popup, solange die App geöffnet ist.',
      ],
    },
  },
  {
    version: '0.12.0-beta',
    date: '2026-07-20',
    highlights: {
      en: [
        'See how long you’ve been a member — your account page now shows “Member for 3 months”.',
        'Project members now show how long each person has been on the project.',
      ],
      tr: [
        'Ne zamandır üye olduğunu gör — hesap sayfanda artık “Üyelik süresi: 3 ay” yazıyor.',
        'Proje üyelerinde her kişinin projede ne kadar süredir olduğu görünüyor.',
      ],
      de: [
        'Sieh, wie lange du schon Mitglied bist — deine Kontoseite zeigt jetzt „Mitglied seit 3 Monaten“.',
        'Bei Projektmitgliedern wird jetzt angezeigt, wie lange jede Person schon im Projekt ist.',
      ],
    },
  },
  {
    version: '0.11.0-beta',
    date: '2026-07-20',
    highlights: {
      en: [
        'Paste images into messages — copy an image and paste it right into the reply box; it shows as a thumbnail you can preview and remove, and it’s sent with your message.',
        'Attach several files at once to a single message.',
        'Message attachments (including pasted images) now also arrive in the email notification.',
      ],
      tr: [
        'Mesajlara resim yapıştır — bir resmi kopyalayıp doğrudan yanıt kutusuna yapıştır; önizleyip kaldırabileceğin bir küçük resim olarak görünür ve mesajınla birlikte gönderilir.',
        'Tek mesaja aynı anda birden çok dosya ekle.',
        'Mesaj ekleri (yapıştırılan resimler dâhil) artık e-posta bildiriminde de geliyor.',
      ],
      de: [
        'Bilder in Nachrichten einfügen — ein Bild kopieren und direkt ins Antwortfeld einfügen; es erscheint als Miniaturansicht zum Vorschauen und Entfernen und wird mit der Nachricht gesendet.',
        'Mehrere Dateien gleichzeitig an eine Nachricht anhängen.',
        'Nachrichtenanhänge (auch eingefügte Bilder) kommen jetzt auch in der E-Mail-Benachrichtigung an.',
      ],
    },
  },
  {
    version: '0.10.0-beta',
    date: '2026-07-20',
    highlights: {
      en: [
        'Schedule a meeting without a fixed time — if you set a time, attendees are asked to RSVP and get a reminder; if you don’t, it’s simply a shared meeting link with no RSVP.',
        '“Select all” when scheduling — pick every mentee in the list with one click.',
      ],
      tr: [
        'Sabit zaman olmadan toplantı planla — bir zaman belirlersen katılımcılardan RSVP istenir ve hatırlatma gider; belirlemezsen sadece paylaşılan bir toplantı linki olur, RSVP’siz.',
        'Planlarken “tümünü seç” — listedeki her mentee’yi tek tıkla seç.',
      ],
      de: [
        'Meeting ohne feste Zeit planen — mit Zeit werden Teilnehmer um RSVP gebeten und erhalten eine Erinnerung; ohne Zeit ist es einfach ein geteilter Meeting-Link ohne RSVP.',
        '„Alle auswählen“ beim Planen — jeden Mentee der Liste mit einem Klick wählen.',
      ],
    },
  },
  {
    version: '0.9.1-beta',
    date: '2026-07-20',
    highlights: {
      en: ['A clearer “back” link on a project’s page — it now takes you back to your project list instead of the public showcase.'],
      tr: ['Proje sayfasında daha net bir “geri” linki — artık sizi herkese açık vitrin yerine kendi proje listenize götürüyor.'],
      de: ['Ein klarerer „Zurück“-Link auf der Projektseite — er führt Sie jetzt zu Ihrer Projektliste zurück statt zur öffentlichen Vitrine.'],
    },
  },
  {
    version: '0.9.0-beta',
    date: '2026-07-20',
    highlights: {
      en: [
        'Meetings for admins — admins can now schedule and see meetings from a dedicated page, and every meeting has a one-click “Copy link” button (mentors get this too).',
        'Schedule a meeting straight from a candidate’s page — no need to leave the profile you’re looking at.',
        'Archive mentors — hide inactive mentors from the Mentors list (and bring them back) without losing any of their history.',
        'Plan limits now apply — programs on a limited plan are gently stopped from adding new mentorships past their limit; existing mentees are never affected.',
      ],
      tr: [
        'Adminler için toplantılar — adminler artık ayrı bir sayfadan toplantı planlayıp görebiliyor ve her toplantıda tek tıkla “Bağlantıyı kopyala” butonu var (mentörler de faydalanıyor).',
        'Adayın sayfasından doğrudan toplantı planla — baktığın profilden ayrılmana gerek yok.',
        'Mentör arşivle — pasif mentörleri geçmişlerini kaybetmeden Mentörler listesinden gizle (ve geri getir).',
        'Plan limitleri artık geçerli — sınırlı plandaki programlar limit üstü yeni mentorluk eklemede nazikçe durduruluyor; mevcut mentee’ler asla etkilenmiyor.',
      ],
      de: [
        'Meetings für Admins — Admins können Meetings jetzt über eine eigene Seite planen und einsehen, und jedes Meeting hat einen „Link kopieren“-Button mit einem Klick (auch für Mentoren).',
        'Meeting direkt von der Kandidatenseite planen — ohne das Profil zu verlassen.',
        'Mentoren archivieren — inaktive Mentoren aus der Mentorenliste ausblenden (und zurückholen), ohne ihre Historie zu verlieren.',
        'Plan-Limits greifen jetzt — Programme mit begrenztem Tarif werden am Anlegen neuer Mentorships über dem Limit sanft gehindert; bestehende Mentees sind nie betroffen.',
      ],
    },
  },
  {
    version: '0.8.0-beta',
    date: '2026-07-17',
    highlights: {
      en: [
        'Run several programs on one platform — a new Organizations area lets an administrator create and manage separate programs, each with its own plan, and see how much data each holds.',
        'Your own look — each program can set its name, logo, accent color and support email (white-label), and configure enterprise single sign-on (SAML/OIDC).',
        'Know where you stand — a new benchmark compares your hiring-funnel conversion against the anonymized platform average; no other program’s data is ever shown.',
        'Google Calendar — the groundwork is in: administrators can see the integration status and follow the setup guide to connect it.',
        'Sign-in fixes — resolved a Safari sign-in loop, and “forgot password” now reliably finds your account regardless of capitalization or spaces in your email.',
      ],
      tr: [
        'Tek platformda birden çok program — yeni Organizasyonlar alanı, yöneticinin her biri kendi planına sahip ayrı programlar oluşturup yönetmesini ve her birinin ne kadar veri tuttuğunu görmesini sağlar.',
        'Kendi görünümün — her program kendi adını, logosunu, vurgu rengini ve destek e-postasını belirleyebilir (white-label) ve kurumsal tek oturum açmayı (SAML/OIDC) yapılandırabilir.',
        'Nerede olduğunu bil — yeni kıyaslama, işe alım huni dönüşümünü anonimleştirilmiş platform ortalamasıyla karşılaştırır; başka hiçbir programın verisi gösterilmez.',
        'Google Takvim — altyapı hazır: yöneticiler entegrasyon durumunu görebilir ve kurulum kılavuzunu izleyerek bağlayabilir.',
        'Giriş düzeltmeleri — Safari’deki giriş döngüsü giderildi ve “şifremi unuttum” artık e-postandaki büyük/küçük harf veya boşluk farkına bakmaksızın hesabını güvenilir biçimde buluyor.',
      ],
      de: [
        'Mehrere Programme auf einer Plattform — im neuen Bereich Organisationen kann eine Administratorin separate Programme mit je eigenem Tarif anlegen und verwalten und sehen, wie viele Daten jedes enthält.',
        'Ihr eigenes Erscheinungsbild — jedes Programm kann Name, Logo, Akzentfarbe und Support-E-Mail festlegen (White-Label) und Enterprise-Single-Sign-on (SAML/OIDC) konfigurieren.',
        'Standortbestimmung — ein neuer Benchmark vergleicht Ihre Einstellungs-Funnel-Conversion mit dem anonymisierten Plattformdurchschnitt; Daten anderer Programme werden nie angezeigt.',
        'Google Kalender — die Grundlage steht: Administratoren sehen den Integrationsstatus und können ihn per Anleitung verbinden.',
        'Anmelde-Fixes — eine Safari-Anmeldeschleife wurde behoben, und „Passwort vergessen“ findet Ihr Konto jetzt zuverlässig, unabhängig von Groß-/Kleinschreibung oder Leerzeichen in der E-Mail.',
      ],
    },
  },
  {
    version: '0.7.0-beta',
    date: '2026-07-11',
    highlights: {
      en: [
        'Projects, rebuilt — the screen now opens with rich project cards (who is on it, tech, links, progress); the form appears only when you add or edit. Every project has a detail page.',
        'Share project ownership — projects can now have several owners and several mentors. Owners add or remove people from the card and can hand a project over in one step.',
        'Clear roles — the project name, status, visibility and dates can only be changed by an owner; everyone on the project can work on the description, links, goals and tasks.',
      ],
      tr: [
        'Projeler yenilendi — ekran artık zengin proje kartlarıyla açılıyor (kimler var, teknolojiler, linkler, ilerleme); form yalnızca ekleme/düzenlemede geliyor. Her projenin bir detay sayfası var.',
        'Proje sahipliğini paylaş — projelerde artık birden çok owner ve birden çok mentör olabiliyor. Owner’lar kart üzerinden kişi ekleyip çıkarabiliyor ve projeyi tek adımda devredebiliyor.',
        'Net roller — proje adı, durumu, görünürlüğü ve tarihlerini yalnızca owner değiştirebilir; projedeki herkes açıklama, linkler, hedefler ve görevler üzerinde çalışabilir.',
      ],
      de: [
        'Projekte, neu gebaut — der Bildschirm öffnet jetzt mit reichhaltigen Projektkarten (wer dabei ist, Technologien, Links, Fortschritt); das Formular erscheint nur beim Anlegen/Bearbeiten. Jedes Projekt hat eine Detailseite.',
        'Geteilte Projektverantwortung — Projekte können jetzt mehrere Owner und mehrere Mentoren haben. Owner fügen Personen direkt auf der Karte hinzu und übergeben ein Projekt in einem Schritt.',
        'Klare Rollen — Name, Status, Sichtbarkeit und Termine ändert nur ein Owner; an Beschreibung, Links, Zielen und Aufgaben arbeiten alle Projektmitglieder.',
      ],
    },
  },
  {
    version: '0.6.0-beta',
    date: '2026-07-11',
    highlights: {
      en: [
        'Join on your own — you can now sign up directly as a mentee; an admin approves your account and you land in your portal.',
        'Request a mentor — once your profile basics and CV are in place, ask for a mentor right from your dashboard; admins match you and you are notified the moment it is decided.',
        'Built-in support — every user has a pinned "Support" conversation in Messages. Write to us anytime; you can follow the status of your request (open, in progress, closed) and get notified on replies.',
        'New Features page — everything InternshipCRM can do, categorized and in three languages, linked from the landing page.',
      ],
      tr: [
        'Kendi başına katıl — artık doğrudan mentee olarak kaydolabilirsin; hesabını bir admin onaylar ve portalına ulaşırsın.',
        'Mentör talep et — temel profil bilgilerin ve CV’in hazır olduğunda panelinden mentör isteyebilirsin; adminler eşleştirir ve karar verilir verilmez haberdar olursun.',
        'Yerleşik destek — her kullanıcının Mesajlar’da sabit bir "Destek" sohbeti var. Bize istediğin an yaz; talebinin durumunu (açık, işlemde, kapalı) takip edebilir ve yanıtlarda bildirim alırsın.',
        'Yeni Özellikler sayfası — InternshipCRM’in yapabildiği her şey, kategorili ve üç dilde, açılış sayfasından erişilebilir.',
      ],
      de: [
        'Selbst beitreten — du kannst dich jetzt direkt als Mentee registrieren; ein Admin bestätigt dein Konto und du landest in deinem Portal.',
        'Mentor anfragen — sobald Profilbasics und Lebenslauf vorliegen, fragst du direkt vom Dashboard einen Mentor an; Admins vermitteln und du wirst sofort über die Entscheidung informiert.',
        'Eingebauter Support — jede*r hat in den Nachrichten eine angeheftete "Support"-Unterhaltung. Schreib uns jederzeit; du verfolgst den Status deiner Anfrage (offen, in Bearbeitung, geschlossen) und wirst bei Antworten benachrichtigt.',
        'Neue Funktionsseite — alles, was InternshipCRM kann, kategorisiert und in drei Sprachen, verlinkt von der Startseite.',
      ],
    },
  },
  {
    version: '0.5.0-beta',
    date: '2026-07-11',
    highlights: {
      en: [
        'You decide who sees you — companies can only find you in talent search after your explicit consent, and a friendly banner helps you choose. Withdrawing hides you immediately.',
        'AI helpers for mentees (free for you): constructive CV feedback and an interview-prep assistant with realistic questions and tips for your target position.',
        'AI helpers for mentors: one-click summary of your interaction log with a mentee — progress, themes, risks and next steps (with the mentee’s permission).',
        'Smarter mentor matching — suggestions now come with a short AI rationale; without AI they gracefully fall back to skill overlap.',
        'Premium analytics for admins: cohort comparison, conversion per referral source, a full printable/Excel report and a weekly report email.',
        'Fair AI usage — a monthly AI quota managed in Settings; mentees never see pricing or quotas.',
      ],
      tr: [
        'Seni kimin göreceğine sen karar verirsin — şirketler seni ancak açık iznin sonrasında yetenek aramasında bulabilir; dostça bir banner seçim yapmana yardım eder. İzni geri çekince anında gizlenirsin.',
        'Mentee’lere AI yardımcıları (senin için ücretsiz): yapıcı CV geri bildirimi ve hedef pozisyonuna uygun gerçekçi sorular + ipuçlarıyla mülakat hazırlık asistanı.',
        'Mentörlere AI yardımcıları: bir mentee ile etkileşim kaydının tek tıkla özeti — ilerleme, temalar, riskler ve sonraki adımlar (mentee’nin izniyle).',
        'Daha akıllı mentör eşleştirme — öneriler artık kısa bir AI gerekçesiyle geliyor; AI yoksa yetenek örtüşmesine zarifçe düşüyor.',
        'Adminlere premium analitik: cohort karşılaştırması, kaynak bazlı dönüşüm, yazdırılabilir/Excel tam rapor ve haftalık rapor e-postası.',
        'Adil AI kullanımı — Ayarlar’dan yönetilen aylık AI kotası; mentee’ler asla fiyat veya kota görmez.',
      ],
      de: [
        'Du entscheidest, wer dich sieht — Unternehmen finden dich in der Talentsuche erst nach deiner ausdrücklichen Einwilligung; ein freundlicher Hinweis hilft dir bei der Wahl. Ein Widerruf verbirgt dich sofort.',
        'KI-Helfer für Mentees (für dich kostenlos): konstruktives Lebenslauf-Feedback und ein Interview-Vorbereitungsassistent mit realistischen Fragen und Tipps für deine Zielposition.',
        'KI-Helfer für Mentoren: Ein-Klick-Zusammenfassung des Interaktionsprotokolls mit einem Mentee — Fortschritt, Themen, Risiken und nächste Schritte (mit Einwilligung des Mentees).',
        'Intelligenteres Mentoren-Matching — Vorschläge kommen jetzt mit einer kurzen KI-Begründung; ohne KI greift die Fähigkeiten-Überschneidung.',
        'Premium-Analytik für Admins: Cohort-Vergleich, Konversion pro Quelle, ein druckbarer/Excel-Gesamtbericht und eine wöchentliche Berichts-E-Mail.',
        'Faire KI-Nutzung — ein monatliches KI-Kontingent in den Einstellungen; Mentees sehen nie Preise oder Kontingente.',
      ],
    },
  },
  {
    version: '0.4.0-beta',
    date: '2026-07-10',
    highlights: {
      en: [
        'Company Premium — companies can now search a privacy-safe talent pool of mentees who opted in, see a "verified" candidate card with mentor evaluations and project work, get alerts when a candidate matches an open position, and preview newly-hireable candidates first. Mentor and mentee features stay free.',
        'Messaging is easier to reach — a new inbox icon in the header and a single Messages page for all your conversations.',
        'Daily activity report — mentors and admins can get a daily summary of mentee activity (logins, time on site, pages visited, completed to-dos).',
        'Mentor attention queue — mentees with no open goal are now flagged, and you get an in-app heads-up when a mentee goes quiet.',
        'Tidier admin — deactivated users move to an "Archived" tab instead of cluttering the list; assign a mentor to a candidate right from the Candidates screen.',
        'Personalization — pick your own accent color for the app.',
        'Fixes — mobile users can now reach Sign out from the menu; editing a company with empty optional fields no longer errors; emails land in the inbox more reliably.',
      ],
      tr: [
        'Şirket Premium — şirketler artık rıza vermiş mentee’lerden oluşan gizlilik-güvenli bir yetenek havuzunda arama yapabilir, mentör değerlendirmeleri ve proje çalışmasıyla "doğrulanmış" aday kartını görebilir, açık pozisyona uyan aday çıkınca bildirim alabilir ve yeni işe alınabilir adayları önce görebilir. Mentör ve mentee özellikleri ücretsiz kalır.',
        'Mesajlaşmaya erişim kolaylaştı — başlıkta yeni bir gelen kutusu ikonu ve tüm sohbetleriniz için tek bir Mesajlar sayfası.',
        'Günlük aktivite raporu — mentör ve adminler mentee aktivitesinin (giriş, sitede geçen süre, gezilen sayfalar, tamamlanan görevler) günlük özetini alabilir.',
        'Mentor dikkat kuyruğu — açık hedefi olmayan mentee’ler artık işaretleniyor ve bir mentee sessizleştiğinde uygulama içi uyarı alıyorsunuz.',
        'Daha derli admin — pasifleştirilen kullanıcılar listeyi doldurmak yerine "Arşiv" sekmesine taşınıyor; adayı doğrudan Adaylar ekranından bir mentöre atayabilirsiniz.',
        'Kişiselleştirme — uygulama için kendi vurgu renginizi seçin.',
        'Düzeltmeler — mobil kullanıcılar artık menüden Çıkış’a ulaşabiliyor; opsiyonel alanları boş bir şirketi düzenlemek artık hata vermiyor; e-postalar gelen kutusuna daha güvenilir ulaşıyor.',
      ],
      de: [
        'Unternehmens-Premium — Unternehmen können jetzt in einem datenschutzfreundlichen Talent-Pool von Mentees suchen, die zugestimmt haben, eine „verifizierte" Kandidatenkarte mit Mentor-Bewertungen und Projektarbeit sehen, Benachrichtigungen bei passenden Kandidaten erhalten und neu vermittelbare Kandidaten zuerst sehen. Mentor- und Mentee-Funktionen bleiben kostenlos.',
        'Nachrichten sind leichter erreichbar — ein neues Posteingang-Symbol in der Kopfzeile und eine einzige Nachrichten-Seite für alle Unterhaltungen.',
        'Täglicher Aktivitätsbericht — Mentoren und Admins erhalten eine tägliche Zusammenfassung der Mentee-Aktivität (Logins, Verweildauer, besuchte Seiten, erledigte To-dos).',
        'Mentor-Aufmerksamkeitsliste — Mentees ohne offenes Ziel werden jetzt markiert, und du bekommst einen In-App-Hinweis, wenn ein Mentee still wird.',
        'Aufgeräumtere Verwaltung — deaktivierte Nutzer wandern in einen „Archiviert"-Tab, statt die Liste zu überladen; weise einem Kandidaten direkt aus der Kandidaten-Ansicht einen Mentor zu.',
        'Personalisierung — wähle deine eigene Akzentfarbe für die App.',
        'Korrekturen — Mobile Nutzer erreichen jetzt „Abmelden" im Menü; das Bearbeiten eines Unternehmens mit leeren optionalen Feldern schlägt nicht mehr fehl; E-Mails landen zuverlässiger im Posteingang.',
      ],
    },
  },
  {
    version: '0.3.0-beta',
    date: '2026-07-03',
    highlights: {
      en: [
        'Meetings & calendar — schedule a meeting, mentees RSVP with one click, and everything shows on the calendar with reminder emails.',
        'Smarter mentor matching — suggestions now rank by real skill overlap, and mentors can set their expertise and how many mentees they can take on.',
        'Analytics you can trust — "time in stage" is now computed from real pipeline history, plus a date-range filter (last 30/90 days, 6/12 months).',
        'Cleaner pipeline board — the 13 stages are grouped into collapsible phases (pre-internship / internship / outcome), with overdue flags and a workload hint.',
        'Account security — your organization can require two-factor authentication, sessions time out automatically, and you can now "sign out of all devices".',
        'Privacy — cookie consent is now by category (necessary / analytics / …), and the whole app is fully translated in English, Turkish and German.',
        'Everyday polish — invitation status with timestamps, confirmation toasts on changes, editable notes, a dedicated My Notes page, message attachments, and an adjustable font size.',
      ],
      tr: [
        'Toplantılar & takvim — toplantı planla, mentee’ler tek tıkla katılım (RSVP) versin; her şey hatırlatma e-postalarıyla takvimde görünsün.',
        'Daha akıllı mentor eşleştirme — öneriler artık gerçek yetenek örtüşmesine göre sıralanıyor; mentörler uzmanlıklarını ve kaç mentee alabileceklerini belirleyebiliyor.',
        'Güvenilir analitik — "aşamada geçen süre" artık gerçek süreç geçmişinden hesaplanıyor; ayrıca tarih aralığı filtresi (son 30/90 gün, 6/12 ay).',
        'Daha derli toplu pano — 13 aşama katlanabilir fazlara gruplandı (staj öncesi / staj / sonuç); gecikme işaretleri ve iş yükü uyarısıyla.',
        'Hesap güvenliği — kuruluşunuz iki adımlı doğrulamayı zorunlu kılabilir, oturumlar otomatik zaman aşımına uğrar ve artık "tüm cihazlardan çıkış" yapabilirsiniz.',
        'Gizlilik — çerez rızası artık kategori bazlı (gerekli / analitik / …) ve tüm uygulama İngilizce, Türkçe ve Almanca olarak eksiksiz çevrildi.',
        'Günlük iyileştirmeler — zaman damgalı davet durumu, değişikliklerde onay bildirimleri, düzenlenebilir notlar, ayrı bir Notlarım sayfası, mesaj ekleri ve ayarlanabilir yazı boyutu.',
      ],
      de: [
        'Meetings & Kalender — plane ein Meeting, Mentees sagen mit einem Klick zu (RSVP), und alles erscheint im Kalender samt Erinnerungs-E-Mails.',
        'Intelligenteres Mentoren-Matching — Vorschläge werden nach echter Fähigkeiten-Überschneidung sortiert, und Mentoren können ihre Expertise und Kapazität festlegen.',
        'Verlässliche Analysen — die „Zeit in Phase" wird jetzt aus dem echten Pipeline-Verlauf berechnet, plus ein Zeitraumfilter (letzte 30/90 Tage, 6/12 Monate).',
        'Übersichtlicheres Board — die 13 Phasen sind in einklappbare Abschnitte gruppiert (vor dem Praktikum / Praktikum / Ergebnis), mit Überfällig-Markierungen und Auslastungshinweis.',
        'Kontosicherheit — deine Organisation kann Zwei-Faktor-Authentifizierung verlangen, Sitzungen laufen automatisch ab, und du kannst dich jetzt „von allen Geräten abmelden".',
        'Datenschutz — die Cookie-Einwilligung erfolgt jetzt kategorienweise (notwendig / Analyse / …), und die gesamte App ist vollständig auf Englisch, Türkisch und Deutsch übersetzt.',
        'Feinschliff im Alltag — Einladungsstatus mit Zeitstempeln, Bestätigungs-Toasts bei Änderungen, bearbeitbare Notizen, eine eigene „Meine Notizen"-Seite, Nachrichtenanhänge und eine anpassbare Schriftgröße.',
      ],
    },
  },
  {
    version: '0.2.0-beta',
    date: '2026-07-01',
    highlights: {
      en: [
        'Dark mode — follows your system by default, or switch it yourself from any sidebar. Your choice is remembered on your account.',
        'CV tools — upload your CV and get one-click suggestions for your profile fields and skills, parsed locally on our server (nothing sent anywhere). An optional AI-assisted mode can fill in more fields once you turn it on in Account → Privacy.',
        'Document templates — CV, cover letter, interview-prep checklist and more, now with an in-app preview and export to PDF, Word-friendly text, or Markdown, in your language.',
        'Public profile upgrades — visitors can switch language and theme, get a link back to InternshipCRM, and send you a message directly (spam-protected).',
        'Skill ratings — self-assess your skills with a simple 1–5 star picker instead of a dropdown.',
        'A number of dark-mode and navigation polish fixes across the app.',
      ],
      tr: [
        'Karanlık mod — varsayılan olarak işletim sisteminizi takip eder, dilerseniz herhangi bir kenar çubuğundan değiştirebilirsiniz. Tercihiniz hesabınızda hatırlanır.',
        'CV araçları — CV\'nizi yükleyin, profil alanlarınız ve becerileriniz için tek tıkla öneriler alın; işlem sunucumuzda yerel olarak yapılır (hiçbir yere gönderilmez). Hesap → Gizlilik\'ten açtığınızda isteğe bağlı AI destekli mod daha fazla alanı doldurabilir.',
        'Doküman şablonları — CV, ön yazı, mülakat hazırlık listesi ve daha fazlası; artık uygulama içi önizleme ve dilinizde PDF, Word-uyumlu metin veya Markdown olarak dışa aktarma ile.',
        'Herkese açık profil geliştirmeleri — ziyaretçiler dil ve temayı değiştirebilir, InternshipCRM\'e geri dönen bir bağlantı görebilir ve size doğrudan mesaj gönderebilir (spam korumalı).',
        'Yetenek değerlendirmesi — becerilerinizi açılır menü yerine basit bir 1–5 yıldız seçiciyle değerlendirin.',
        'Uygulama genelinde çok sayıda karanlık mod ve gezinme iyileştirmesi.',
      ],
      de: [
        'Dunkelmodus — folgt standardmäßig deinem System, oder wechsle ihn selbst über jede Seitenleiste. Deine Wahl wird für dein Konto gespeichert.',
        'Lebenslauf-Tools — lade deinen Lebenslauf hoch und erhalte mit einem Klick Vorschläge für deine Profilfelder und Fähigkeiten, lokal auf unserem Server verarbeitet (nichts wird irgendwohin gesendet). Ein optionaler KI-gestützter Modus kann weitere Felder ausfüllen, sobald du ihn unter Konto → Datenschutz aktivierst.',
        'Dokumentvorlagen — Lebenslauf, Anschreiben, Interview-Checkliste und mehr, jetzt mit Vorschau in der App und Export als PDF, Word-freundlicher Text oder Markdown, in deiner Sprache.',
        'Verbessertes öffentliches Profil — Besucher können Sprache und Theme wechseln, finden einen Link zurück zu InternshipCRM und können dir direkt eine Nachricht senden (spamgeschützt).',
        'Fähigkeitsbewertung — bewerte deine Fähigkeiten mit einer einfachen 1–5-Sterne-Auswahl statt eines Dropdowns.',
        'Zahlreiche Verbesserungen am Dunkelmodus und an der Navigation in der gesamten App.',
      ],
    },
  },
  {
    version: '0.1.0',
    date: '2026-01-01',
    highlights: {
      en: [
        'The original platform: mentor–mentee pipeline tracking, role-based dashboards for admins, mentors, mentees and companies, interaction logging, analytics, document uploads, two-factor authentication, and multi-language support (EN/TR/DE).',
        'This is a retroactive summary — detailed release notes start with 0.2.0-beta.',
      ],
      tr: [
        'Orijinal platform: mentor–mentee süreç takibi, admin/mentör/mentee/şirket için rol bazlı panolar, etkileşim kaydı, analitik, doküman yükleme, iki faktörlü kimlik doğrulama ve çok dilli destek (EN/TR/DE).',
        'Bu geriye dönük bir özettir — detaylı sürüm notları 0.2.0-beta ile başlar.',
      ],
      de: [
        'Die ursprüngliche Plattform: Mentor-Mentee-Pipeline-Tracking, rollenbasierte Dashboards für Admins, Mentoren, Mentees und Unternehmen, Interaktionsprotokolle, Analysen, Dokument-Uploads, Zwei-Faktor-Authentifizierung und mehrsprachige Unterstützung (EN/TR/DE).',
        'Dies ist eine rückwirkende Zusammenfassung — detaillierte Versionshinweise beginnen mit 0.2.0-beta.',
      ],
    },
  },
];

export const LATEST_RELEASE_VERSION = RELEASE_NOTES[0]?.version ?? '0.0.0';

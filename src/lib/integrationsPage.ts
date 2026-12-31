import type { Locale } from '@/i18n/config';

/**
 * /integrations — what the product connects to, on one page, and what it does
 * not. The rule of `/trust` and `/ai` holds here too: write what is true today.
 *
 * `needs` names a connection that works only where this installation has the
 * provider's credentials; the page reads the environment and says "on request"
 * where it has none. scripts/test/integrations-page.test.mjs keeps the lists,
 * the languages and the products in step.
 */
export type IntegrationNeed = 'google' | 'microsoft' | 'slack' | 'teams' | 'inboundMail';

export type IntegrationGroup = 'calendar' | 'data' | 'team' | 'technical';

export interface PublicIntegration {
  key: string;
  group: IntegrationGroup;
  /** Only this product has it; both when absent. */
  product?: 'internship' | 'marketing';
  needs?: IntegrationNeed;
  /** Where the page goes into detail. */
  href?: string;
  copy: Record<Locale, { t: string; d: string }>;
}

export const INTEGRATION_GROUPS: readonly IntegrationGroup[] = ['calendar', 'data', 'team', 'technical'];

export const PUBLIC_INTEGRATIONS: readonly PublicIntegration[] = [
  {
    key: 'googleCalendar', group: 'calendar', needs: 'google',
    copy: {
      en: { t: 'Google Calendar and Meet', d: 'Each person connects their own calendar. Meetings appear there, move and disappear with the original. A Google Meet room can be created with the meeting.' },
      tr: { t: 'Google Takvim ve Meet', d: 'Herkes kendi takvimini bağlar. Toplantılar orada görünür, aslıyla birlikte taşınır ve silinir. Toplantıyla birlikte bir Google Meet odası açılabilir.' },
      de: { t: 'Google Kalender und Meet', d: 'Jede Person verbindet ihren eigenen Kalender. Termine erscheinen dort, verschieben sich und verschwinden mit dem Original. Ein Google-Meet-Raum kann mit dem Termin angelegt werden.' },
    },
  },
  {
    key: 'microsoftCalendar', group: 'calendar', needs: 'microsoft',
    copy: {
      en: { t: 'Outlook, Microsoft 365 and Teams meetings', d: 'The same for an Outlook calendar, with a Teams room for the meeting where your organisation switches that on.' },
      tr: { t: 'Outlook, Microsoft 365 ve Teams toplantıları', d: 'Aynısı Outlook takvimi için; kurumunuz açarsa toplantıya bir Teams odası da eklenir.' },
      de: { t: 'Outlook, Microsoft 365 und Teams-Besprechungen', d: 'Dasselbe für einen Outlook-Kalender, mit einem Teams-Raum zum Termin, wenn Ihre Organisation das einschaltet.' },
    },
  },
  {
    key: 'icsFeed', group: 'calendar',
    copy: {
      en: { t: 'Any other calendar', d: 'A personal, revocable link that Apple Calendar, Thunderbird and others subscribe to. Every invitation also carries an .ics file.' },
      tr: { t: 'Diğer bütün takvimler', d: 'Apple Takvim, Thunderbird ve benzerlerinin abone olduğu kişisel, iptal edilebilir bir bağlantı. Her davette bir .ics dosyası da vardır.' },
      de: { t: 'Jeder andere Kalender', d: 'Ein persönlicher, widerrufbarer Link, den Apple Kalender, Thunderbird und andere abonnieren. Jede Einladung enthält außerdem eine .ics-Datei.' },
    },
  },
  {
    key: 'ownMeetingLink', group: 'calendar',
    copy: {
      en: { t: 'Your own video tool', d: 'Paste a Zoom, Meet, Teams or Webex link and the invitation uses it. Without one, the meeting gets a room in the product.' },
      tr: { t: 'Kendi görüntülü görüşme aracınız', d: 'Bir Zoom, Meet, Teams ya da Webex bağlantısı yapıştırın, davet onu kullanır. Bağlantı yoksa toplantı ürünün içinde bir oda alır.' },
      de: { t: 'Ihr eigenes Videotool', d: 'Fügen Sie einen Zoom-, Meet-, Teams- oder Webex-Link ein, und die Einladung verwendet ihn. Ohne Link bekommt der Termin einen Raum im Produkt.' },
    },
  },
  {
    key: 'spreadsheet', group: 'data',
    copy: {
      en: { t: 'Excel and CSV', d: 'Import with a preview that shows what will be created, changed or refused before anything is written. Export your lists as Excel or CSV.' },
      tr: { t: 'Excel ve CSV', d: 'Bir şey yazılmadan önce neyin ekleneceğini, değişeceğini ya da reddedileceğini gösteren önizlemeyle içe aktarma. Listelerinizi Excel ya da CSV olarak dışa aktarma.' },
      de: { t: 'Excel und CSV', d: 'Import mit einer Vorschau, die zeigt, was angelegt, geändert oder abgelehnt wird, bevor etwas geschrieben wird. Export Ihrer Listen als Excel oder CSV.' },
    },
  },
  {
    key: 'rosterFeed', group: 'data', product: 'internship',
    copy: {
      en: { t: 'Your HR or campus system', d: 'It drops a CSV file on an SFTP server or serves it over HTTPS. The product reads it on a schedule, adds who is new and switches off who has left, with limits against a broken file.' },
      tr: { t: 'İK ya da kampüs sisteminiz', d: 'Sisteminiz bir CSV dosyasını SFTP sunucusuna bırakır ya da HTTPS üzerinden sunar. Ürün dosyayı takvimle okur, yeni gelenleri ekler, ayrılanların erişimini kapatır; bozuk bir dosyaya karşı sınırları vardır.' },
      de: { t: 'Ihr HR- oder Campus-System', d: 'Es legt eine CSV-Datei auf einen SFTP-Server oder stellt sie per HTTPS bereit. Das Produkt liest sie nach Zeitplan, legt neue Personen an und sperrt ausgeschiedene, mit Grenzen gegen eine fehlerhafte Datei.' },
    },
  },
  {
    key: 'klaviyo', group: 'data', product: 'marketing',
    copy: {
      en: { t: 'Klaviyo', d: 'A read-only key turns every profile into a lead and keeps it in step every 15 minutes. Nothing is written back and nobody is e-mailed.' },
      tr: { t: 'Klaviyo', d: 'Salt okunur bir anahtar her profili bir müşteri adayına çevirir ve 15 dakikada bir eşitler. Klaviyo’ya hiçbir şey yazılmaz, kimseye e-posta gitmez.' },
      de: { t: 'Klaviyo', d: 'Ein Nur-Lese-Schlüssel macht aus jedem Profil einen Lead und gleicht ihn alle 15 Minuten ab. Es wird nichts zurückgeschrieben und niemand angeschrieben.' },
    },
  },
  {
    key: 'accountEvents', group: 'data', product: 'marketing',
    copy: {
      en: { t: 'The product you sell', d: 'It reports a trial, a purchase or a cancellation, and the pipeline follows. We register your product as a source together with you.' },
      tr: { t: 'Sattığınız ürün', d: 'Ürününüz bir denemeyi, satın almayı ya da iptali bildirir, satış hunisi buna göre ilerler. Ürününüzü kaynak olarak birlikte tanımlarız.' },
      de: { t: 'Das Produkt, das Sie verkaufen', d: 'Es meldet einen Test, einen Kauf oder eine Kündigung, und die Pipeline zieht nach. Wir richten Ihr Produkt gemeinsam mit Ihnen als Quelle ein.' },
    },
  },
  {
    key: 'bcc', group: 'team', product: 'marketing', needs: 'inboundMail',
    copy: {
      en: { t: 'Your mailbox', d: 'Copy the CRM’s address on an e-mail (BCC), or forward the customer’s reply to it: date, subject and address are logged on the account. The text itself is not stored.' },
      tr: { t: 'E-posta kutunuz', d: 'CRM’in adresini gizli kopyaya (BCC) ekleyin ya da müşterinin yanıtını ona iletin: tarih, konu ve adres hesaba işlenir. Metnin kendisi saklanmaz.' },
      de: { t: 'Ihr Postfach', d: 'Setzen Sie die Adresse des CRM in BCC oder leiten Sie die Antwort des Kunden dorthin weiter: Datum, Betreff und Adresse stehen dann am Account. Der Text selbst wird nicht gespeichert.' },
    },
  },
  {
    key: 'slack', group: 'team', needs: 'slack',
    copy: {
      en: { t: 'Slack', d: 'Notifications reach the people who link their Slack account. E-mail and the bell in the product keep working.' },
      tr: { t: 'Slack', d: 'Bildirimler, Slack hesabını bağlayan kişilere ulaşır. E-posta ve ürün içi bildirimler çalışmaya devam eder.' },
      de: { t: 'Slack', d: 'Benachrichtigungen erreichen alle, die ihr Slack-Konto verknüpfen. E-Mail und die Glocke im Produkt laufen weiter.' },
    },
  },
  {
    key: 'teams', group: 'team', needs: 'teams',
    copy: {
      en: { t: 'Microsoft Teams messages', d: 'The same notifications as a chat message in Teams.' },
      tr: { t: 'Microsoft Teams mesajları', d: 'Aynı bildirimler, Teams’te bir sohbet mesajı olarak.' },
      de: { t: 'Nachrichten in Microsoft Teams', d: 'Dieselben Benachrichtigungen als Chatnachricht in Teams.' },
    },
  },
  {
    key: 'sso', group: 'technical',
    copy: {
      en: { t: 'Single sign-on', d: 'SAML or OpenID Connect with your own directory, such as Entra ID, Okta or Google Workspace. It can be made the only way in.' },
      tr: { t: 'Tek oturum açma (SSO)', d: 'Entra ID, Okta ya da Google Workspace gibi kendi dizininizle SAML ya da OpenID Connect. Tek giriş yolu yapılabilir.' },
      de: { t: 'Single Sign-on', d: 'SAML oder OpenID Connect mit Ihrem eigenen Verzeichnis, etwa Entra ID, Okta oder Google Workspace. Es lässt sich als einziger Zugang festlegen.' },
    },
  },
  {
    key: 'api', group: 'technical', href: '/developers',
    copy: {
      en: { t: 'API and webhooks', d: 'A documented REST API with keys per scope, and signed webhooks when something changes. Tools such as Make or n8n connect through them.' },
      tr: { t: 'API ve webhook’lar', d: 'Kapsam başına anahtarlı, belgelenmiş bir REST API ve bir şey değiştiğinde giden imzalı webhook’lar. Make ya da n8n gibi araçlar bunlarla bağlanır.' },
      de: { t: 'API und Webhooks', d: 'Eine dokumentierte REST-API mit Schlüsseln je Berechtigung und signierte Webhooks, wenn sich etwas ändert. Werkzeuge wie Make oder n8n docken darüber an.' },
    },
  },
  {
    key: 'auditStream', group: 'technical',
    copy: {
      en: { t: 'Your security monitoring', d: 'The audit trail of your organisation, sent as signed batches to an address of your SIEM.' },
      tr: { t: 'Güvenlik izleme sisteminiz', d: 'Kurumunuzun denetim kaydı, SIEM’inizin bir adresine imzalı paketler hâlinde gönderilir.' },
      de: { t: 'Ihre Sicherheitsüberwachung', d: 'Das Audit-Protokoll Ihrer Organisation, in signierten Paketen an eine Adresse Ihres SIEM gesendet.' },
    },
  },
];

interface IntegrationLabels {
  nav: string;
  title: string;
  lead: string;
  description: string;
  groups: Record<IntegrationGroup, string>;
  onRequest: string;
  onRequestNote: string;
  details: string;
  planNote: string;
  /** The internship product sells the file export with a plan; every marketing plan includes it. */
  exportNote: string;
  missingTitle: string;
  missing: string[];
  ask: string;
  askBody: string;
  askLink: string;
  /** The imprint: the address and e-mail that exist on every installation. */
  contact: string;
}

export const INTEGRATION_LABELS: Record<Locale, IntegrationLabels> = {
  en: {
    nav: 'Integrations',
    title: 'What it connects to',
    lead: 'Calendars, spreadsheets, sign-in and your own systems. And, at the end, what is not there yet.',
    description: 'Calendars, Excel and CSV, single sign-on, API and webhooks: what connects today, what is switched on when you ask, and what is not available.',
    groups: { calendar: 'Calendar and meetings', data: 'Getting data in and out', team: 'Where your team works', technical: 'Sign-in and your own systems' },
    onRequest: 'On request',
    onRequestNote: '“On request” means: built, but not switched on for this installation. Tell us if you need it.',
    details: 'Details',
    planNote: 'Some connections, such as the API and single sign-on, belong to the larger plans.',
    exportNote: 'Exporting lists as Excel or CSV starts with the Program plan.',
    missingTitle: 'What is not there yet',
    missing: [
      'A ready-made connector to another CRM, an ERP or an applicant tracking system. Excel, CSV and the API are the way.',
      'SCIM, the automatic user sync from a directory.',
      'A mailbox sync that reads all your e-mail. That is on purpose.',
    ],
    ask: 'Is something missing that you need?',
    askBody: 'Say which system it is and what should happen. You get an honest answer, also when it is no.',
    askLink: 'Prices and plans',
    contact: 'Contact',
  },
  tr: {
    nav: 'Entegrasyonlar',
    title: 'Neyle birlikte çalışır',
    lead: 'Takvimler, tablolar, oturum açma ve kendi sistemleriniz. Sonda da henüz olmayanlar.',
    description: 'Takvimler, Excel ve CSV, tek oturum açma, API ve webhook’lar: bugün ne bağlanıyor, ne istek üzerine açılıyor ve ne henüz yok.',
    groups: { calendar: 'Takvim ve toplantılar', data: 'Veriyi içeri ve dışarı almak', team: 'Ekibinizin çalıştığı yer', technical: 'Oturum açma ve kendi sistemleriniz' },
    onRequest: 'İstek üzerine',
    onRequestNote: '“İstek üzerine”: hazır, ama bu kurulumda açık değil. İhtiyacınız varsa bize söyleyin.',
    details: 'Ayrıntılar',
    planNote: 'API ve tek oturum açma gibi bazı bağlantılar büyük planlara dahildir.',
    exportNote: 'Listeleri Excel ya da CSV olarak dışa aktarma Program planıyla başlar.',
    missingTitle: 'Henüz olmayanlar',
    missing: [
      'Başka bir CRM’e, ERP’ye ya da başvuru takip sistemine hazır bağlantı. Bunun yolu Excel, CSV ve API.',
      'SCIM, yani kullanıcıların bir dizinden otomatik eşitlenmesi.',
      'Bütün e-postalarınızı okuyan bir posta kutusu eşitlemesi. Bu bilinçli bir tercih.',
    ],
    ask: 'İhtiyacınız olan bir şey mi eksik?',
    askBody: 'Hangi sistem olduğunu ve ne olması gerektiğini yazın. Yanıt hayır olsa da açıkça söyleriz.',
    askLink: 'Fiyatlar ve planlar',
    contact: 'İletişim',
  },
  de: {
    nav: 'Integrationen',
    title: 'Womit es zusammenarbeitet',
    lead: 'Kalender, Tabellen, Anmeldung und Ihre eigenen Systeme. Und am Ende das, was es noch nicht gibt.',
    description: 'Kalender, Excel und CSV, Single Sign-on, API und Webhooks: was heute verbunden ist, was auf Anfrage eingeschaltet wird und was es nicht gibt.',
    groups: { calendar: 'Kalender und Termine', data: 'Daten hinein und heraus', team: 'Wo Ihr Team arbeitet', technical: 'Anmeldung und eigene Systeme' },
    onRequest: 'Auf Anfrage',
    onRequestNote: '„Auf Anfrage“ heißt: fertig gebaut, aber in dieser Installation nicht eingeschaltet. Sagen Sie uns, wenn Sie es brauchen.',
    details: 'Einzelheiten',
    planNote: 'Einige Verbindungen, etwa die API und Single Sign-on, gehören zu den größeren Tarifen.',
    exportNote: 'Der Export von Listen als Excel oder CSV beginnt mit dem Tarif Program.',
    missingTitle: 'Was es noch nicht gibt',
    missing: [
      'Eine fertige Anbindung an ein anderes CRM, ein ERP oder ein Bewerbermanagement. Der Weg führt über Excel, CSV und die API.',
      'SCIM, also den automatischen Abgleich der Benutzer aus einem Verzeichnis.',
      'Eine Postfach-Synchronisierung, die alle Ihre E-Mails liest. Das ist Absicht.',
    ],
    ask: 'Fehlt etwas, das Sie brauchen?',
    askBody: 'Schreiben Sie, um welches System es geht und was passieren soll. Sie bekommen eine ehrliche Antwort, auch wenn sie Nein lautet.',
    askLink: 'Preise und Tarife',
    contact: 'Kontakt',
  },
};

export function integrationsFor(product: 'internship' | 'marketing'): PublicIntegration[] {
  return PUBLIC_INTEGRATIONS.filter((i) => !i.product || i.product === product);
}

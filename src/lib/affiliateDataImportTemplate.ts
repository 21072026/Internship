import 'server-only';
// The empty workbook of the unified data import (#4080): what an upstream source
// system fills in. Generic on purpose — no tenant, no example data. The columns
// come from DATA_COLUMNS, so the template and the reader cannot drift.

import { DATA_COLUMNS, DATA_SHEETS, type DataSheet } from '@/lib/affiliateDataImportRule';

type Text = { en: string; de: string; tr: string };

const SHEET_TITLE: Record<DataSheet, Text> = {
  partners: { en: 'One partner per row', de: 'Ein Partner pro Zeile', tr: 'Her satır bir partner' },
  customers: { en: 'One customer per row', de: 'Ein Kunde pro Zeile', tr: 'Her satır bir müşteri' },
  invoices: { en: 'Every invoice of these customers, from the first one', de: 'Alle Rechnungen dieser Kunden ab der ersten', tr: 'Bu müşterilerin ilk faturadan itibaren tüm faturaları' },
  commissions: { en: 'Commissions already calculated up to the cut-off day', de: 'Bereits berechnete Provisionen bis zum Stichtag', tr: 'Kesim gününe kadar hesaplanmış komisyonlar' },
  payouts: { en: 'Transfers to partners up to the cut-off day', de: 'Überweisungen an Partner bis zum Stichtag', tr: 'Kesim gününe kadar partnerlere yapılan havaleler' },
};

const COLUMN_TEXT: Record<string, Text> = {
  partner_code: { en: 'The partner’s ?ref= code. Unique.', de: 'Ref-Code des Partners (?ref=). Eindeutig.', tr: 'Partnerin ?ref= kodu. Benzersiz.' },
  name: { en: 'Name or company', de: 'Name oder Firma', tr: 'Ad soyad veya firma' },
  email: { en: 'Address for the portal invitation', de: 'E-Mail für die Einladung ins Portal', tr: 'Portal daveti için e-posta' },
  status: { en: 'Partners: ACTIVE or ENDED. Customers: ACTIVE or CANCELLED. Commissions: PAID or APPROVED.', de: 'Partner: ACTIVE oder ENDED. Kunden: ACTIVE oder CANCELLED. Provisionen: PAID oder APPROVED.', tr: 'Partner: ACTIVE veya ENDED. Müşteri: ACTIVE veya CANCELLED. Komisyon: PAID veya APPROVED.' },
  registered_on: { en: 'Day of registration', de: 'Tag der Registrierung', tr: 'Kayıt günü' },
  ended_on: { en: 'ENDED only: when the partnership ended', de: 'Nur bei ENDED: Ende der Partnerschaft', tr: 'Yalnızca ENDED: bitiş günü' },
  special_from: { en: 'Special terms: from this day', de: 'Sonderkonditionen: ab diesem Tag', tr: 'Özel şart: bu günden itibaren' },
  special_percent: { en: 'Special terms: percent (e.g. 25)', de: 'Sonderkonditionen: Prozentsatz (z. B. 25)', tr: 'Özel şart: yüzde (ör. 25)' },
  special_switch_at_customer: { en: 'Special terms: percent from paying customer no.', de: 'Sonderkonditionen: Prozent ab zahlendem Kunden Nr.', tr: 'Özel şart: yüzdenin başladığı ödeme yapan müşteri no.' },
  special_window_months: { en: 'Special terms: months of percent per customer', de: 'Sonderkonditionen: Monate Prozent je Kunde', tr: 'Özel şart: müşteri başına yüzde süresi (ay)' },
  special_until: { en: 'Special terms: up to this day (customers gained until then keep them)', de: 'Sonderkonditionen: bis zu diesem Tag (bis dahin gewonnene Kunden behalten sie)', tr: 'Özel şart: bu güne kadar (o zamana kadar gelen müşteriler korur)' },
  after_counter: { en: 'After special_until: CONTINUE (keep counting customers), RESTART (count from zero) or RESUME (carry on without the special customers)', de: 'Nach special_until: CONTINUE (weiterzählen), RESTART (neu zählen) oder RESUME (ohne die Sonderkunden weiterzählen)', tr: 'special_until sonrası: CONTINUE (saymaya devam), RESTART (sıfırdan say) veya RESUME (özel dönem müşterileri hariç devam)' },
  customer_no: { en: 'Customer number in your system. Unique, never changes.', de: 'Kundennummer in Ihrem System. Eindeutig, ändert sich nie.', tr: 'Sisteminizdeki müşteri no. Benzersiz, değişmez.' },
  customer_name: { en: 'Company name (shown to the partner; never a person’s name)', de: 'Firmenname (sieht der Partner; nie ein Personenname)', tr: 'Firma adı (partner görür; kişi adı yazmayın)' },
  cancelled_on: { en: 'CANCELLED only: day of cancellation', de: 'Nur bei CANCELLED: Kündigungstag', tr: 'Yalnızca CANCELLED: iptal günü' },
  free_until: { en: 'Last day of the free period (may lie ahead). Empty: registration + the programme’s free months.', de: 'Letzter Tag des kostenlosen Zeitraums (darf in der Zukunft liegen). Leer: Registrierung + kostenlose Monate des Programms.', tr: 'Ücretsiz dönemin son günü (ileri bir tarih olabilir). Boş: kayıt + programın ücretsiz ay sayısı.' },
  country: { en: 'Country, two letters (DE, NL, AT …). For information only.', de: 'Land, zwei Buchstaben (DE, NL, AT …). Nur zur Information.', tr: 'Ülke, iki harf (DE, NL, AT …). Yalnızca bilgi için.' },
  invoice_no: { en: 'Invoice number. Unique; a repeated delivery adds only what was paid since.', de: 'Rechnungsnummer. Eindeutig; eine erneute Lieferung ergänzt nur, was seitdem bezahlt wurde.', tr: 'Fatura no. Benzersiz; tekrar gelirse yalnızca sonradan ödenen tutar eklenir.' },
  invoice_date: { en: 'Invoice date', de: 'Rechnungsdatum', tr: 'Fatura tarihi' },
  billing_month: { en: 'Month billed (YYYY-MM)', de: 'Abgerechneter Monat (JJJJ-MM)', tr: 'Faturalanan ay (YYYY-AA)' },
  transaction_count: { en: 'Paid transactions in that month', de: 'Bezahlte Transaktionen in diesem Monat', tr: 'O ayki ücretli işlem sayısı' },
  free_transaction_count: { en: 'Free transactions in the same month (a free period ending mid-month). The one-off commission is chosen by paid + free together.', de: 'Kostenlose Transaktionen im selben Monat (kostenloser Zeitraum endet mitten im Monat). Die Einmalprovision richtet sich nach bezahlten + kostenlosen zusammen.', tr: 'Aynı aydaki ücretsiz işlem sayısı (ücretsiz dönem ay ortasında bittiyse). Tek seferlik komisyon ücretli + ücretsiz toplamına göre seçilir.' },
  net_amount: { en: 'Net amount', de: 'Nettobetrag', tr: 'Net tutar' },
  vat_amount: { en: 'VAT amount (0 with reverse charge)', de: 'MwSt.-Betrag (0 bei Reverse Charge)', tr: 'KDV tutarı (reverse charge ise 0)' },
  gross_amount: { en: 'Gross amount', de: 'Bruttobetrag', tr: 'Brüt tutar' },
  reverse_charge: { en: 'JA / NEIN', de: 'JA / NEIN', tr: 'JA / NEIN' },
  paid_amount: { en: 'Total paid on this invoice so far (0 while open)', de: 'Bisher insgesamt auf diese Rechnung bezahlt (0 solange offen)', tr: 'Bu faturaya bugüne kadar ödenen toplam (açıkken 0)' },
  paid_on: { en: 'Day of the latest payment', de: 'Tag der letzten Zahlung', tr: 'Son ödemenin günü' },
  payment_status: { en: 'PAID, PARTIAL, OPEN or REFUNDED (all of it was given back)', de: 'PAID, PARTIAL, OPEN oder REFUNDED (alles wurde erstattet)', tr: 'PAID, PARTIAL, OPEN veya REFUNDED (tamamı iade edildi)' },
  refunded_amount: { en: 'Given back on this invoice so far, gross (a total, like paid_amount; a partial refund too). Empty: none.', de: 'Bisher auf diese Rechnung erstattet, brutto (Summe wie paid_amount; auch teilweise). Leer: keine.', tr: 'Bu faturadan bugüne kadar iade edilen brüt tutar (paid_amount gibi toplam; kısmi iade de olur). Boş: iade yok.' },
  refunded_on: { en: 'Day of the latest refund; required with refunded_amount. Empty with REFUNDED: the import day.', de: 'Tag der letzten Erstattung; Pflicht mit refunded_amount. Leer bei REFUNDED: der Importtag.', tr: 'Son iadenin günü; refunded_amount varsa zorunlu. REFUNDED ile boşsa: aktarım günü.' },
  commission_amount: { en: 'Commission as calculated', de: 'Provision wie berechnet', tr: 'Hesaplanmış komisyon' },
  payout_ref: { en: 'Your number for the transfer', de: 'Ihre Nummer der Überweisung', tr: 'Havalenin numarası' },
  calculation_note: { en: 'Why a hand-calculated commission is what it is (admins only)', de: 'Warum eine von Hand berechnete Provision so ist (nur Admins)', tr: 'Elle hesaplanan komisyonun gerekçesi (yalnızca adminler görür)' },
  amount: { en: 'Amount transferred (+ deducted_amount) = sum of its commissions', de: 'Überwiesener Betrag (+ deducted_amount) = Summe der Provisionen', tr: 'Havale tutarı (+ deducted_amount) = komisyonların toplamı' },
  bank_reference: { en: 'Bank reference', de: 'Verwendungszweck', tr: 'Banka açıklaması' },
  deducted_amount: { en: 'Debt taken off this transfer (a refunded commission). amount + deducted_amount = its commissions.', de: 'Von dieser Überweisung abgezogene Schuld (erstattete Provision). amount + deducted_amount = Summe der Provisionen.', tr: 'Bu havaleden düşülen borç (iade edilen komisyon). amount + deducted_amount = komisyonların toplamı.' },
};

export async function dataImportTemplate(): Promise<Buffer> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const guide: string[][] = [
    ['Affiliate data import / Affiliate-Datenimport / Affiliate veri aktarımı'],
    ['Days YYYY-MM-DD, amounts like 49.90. Required columns marked *. Extra columns are ignored; a repeated delivery skips what exists.'],
    ['Tage JJJJ-MM-TT, Beträge wie 49.90. Pflichtspalten mit *. Zusätzliche Spalten werden ignoriert; eine erneute Lieferung überspringt Vorhandenes.'],
    ['Günler YYYY-AA-GG, tutarlar 49.90 gibi. Zorunlu sütunlar * ile. Fazla sütunlar yok sayılır; tekrar gelen kayıt atlanır.'],
    [],
    ['sheet', 'column', 'EN', 'DE', 'TR'],
  ];
  for (const sheet of DATA_SHEETS) {
    const cols = [...DATA_COLUMNS[sheet].required, ...DATA_COLUMNS[sheet].optional];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([cols]), sheet);
    guide.push([sheet, '', SHEET_TITLE[sheet].en, SHEET_TITLE[sheet].de, SHEET_TITLE[sheet].tr]);
    for (const c of cols) {
      const t = COLUMN_TEXT[c] ?? { en: '', de: '', tr: '' };
      const mark = DATA_COLUMNS[sheet].required.includes(c) ? ' *' : '';
      guide.push(['', `${c}${mark}`, t.en, t.de, t.tr]);
    }
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(guide), 'columns');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

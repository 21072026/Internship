// ── The column contract ──────────────────────────────────────────────────────
// One declaration, read by the validator, printed by the CLI and written out
// column by column in docs/marketing-import.md. `aliases` exist because the
// source file is a German/Turkish export: header lookup is already
// case/space-insensitive (`headerIndex`), these add the other spellings.
//
// There is deliberately NO tenant/org column. One run imports into ONE
// organization — the one that owns `--owner` — and a column that could name a
// different tenant would be a cross-tenant write with a spreadsheet as its
// authorization (docs/tenant-isolation.md).

export interface MarketingColumnSpec {
  /** The field name in the report and in this module's types. */
  field: string;
  /** The canonical header. */
  header: string;
  required: boolean;
  aliases: readonly string[];
  /** See `ImportColumn.headerElse`. */
  headerElse?: string;
  /** Where the value lands today; `null` means "no column yet" (see below). */
  target: string | null;
}

export const MARKETING_IMPORT_COLUMNS: readonly MarketingColumnSpec[] = [
  { field: 'name', header: 'name', required: true, headerElse: 'contactName', aliases: ['company', 'company name', 'account', 'firma', 'firma adi', 'unternehmen', 'şirket', 'şirket adı', 'hesap', 'hesap adı', 'account name', 'name des kontos', 'name des unternehmens', 'organization', 'organisation', 'organization name', 'organization 1 - name', 'unternehmensname', 'kunde', 'kundenname', 'customer', 'customer name', 'client', 'müşteri', 'müşteri adı', 'cari adı', 'person - organization', 'person - organisation', 'deal - organization', 'deal - organisation'], target: 'Company.name' },
  { field: 'legalName', header: 'legal_name', required: false, aliases: ['legal name', 'firmenname', 'ticari unvan', 'unvan', 'rechtlicher name'], target: null },
  { field: 'country', header: 'country', required: false, aliases: ['land', 'ulke', 'country/region', 'land/region', 'billing country', 'business country/region', 'land/region geschäftlich'], target: 'Company.country + User.country' },
  { field: 'city', header: 'city', required: false, aliases: ['stadt', 'sehir', 'ort', 'town', 'il', 'billing city', 'business city', 'ort geschäftlich'], target: 'User.city (the lead)' },
  { field: 'vatId', header: 'vat_id', required: false, aliases: ['vat', 'ustid', 'ust-idnr', 'umsatzsteuer-id', 'vergi no', 'vergi numarası'], target: 'Company.vatId' },
  { field: 'website', header: 'website', required: false, aliases: ['url', 'web', 'webseite', 'web sitesi', 'domain', 'company domain name', 'homepage', 'internetseite', 'web site', 'website url'], target: null },
  { field: 'industry', header: 'industry', required: false, aliases: ['branche', 'sektor'], target: 'Company.industry' },
  { field: 'locale', header: 'locale', required: false, aliases: ['language', 'sprache', 'dil'], target: 'User.preferredLanguage' },
  { field: 'stage', header: 'stage', required: false, aliases: ['funnel_stage', 'status', 'lifecycle stage', 'lead status', 'aşama', 'phase', 'lifecycle-phase', 'stufe', 'durum', 'durumu', 'deal stage', 'deal - stage'], target: 'MentorshipRelation.pipelineStatus' },
  { field: 'source', header: 'source', required: false, aliases: ['quelle', 'kaynak', 'lead source', 'herkunft', 'leadquelle'], target: 'User.referralSource' },
  { field: 'monthlyTransactions', header: 'monthly_transactions', required: false, aliases: ['transactions', 'bestellungen', 'aylık işlem', 'transaktionen pro monat'], target: null },
  { field: 'mrr', header: 'mrr', required: false, aliases: ['monthly_revenue', 'aylık gelir', 'monatlicher umsatz'], target: null },
  { field: 'ownerEmail', header: 'owner_email', required: false, aliases: ['owner (email or name)', 'zuständige person (e-mail oder name)', 'sorumlu (e-posta ya da ad)', 'owner', 'contact owner', 'company owner', 'account owner', 'betreuer', 'zuständig', 'sorumlu', 'temsilci', 'owner’s email', 'sorumlunun e-postası', 'e-mail der zuständigen person', 'lead owner', 'deal owner', 'deal - owner', 'person - owner', 'person - besitzer', 'besitzer', 'verantwortlich', 'verantwortliche person', 'zuständiger mitarbeiter', 'sales rep', 'assigned to', 'müşteri temsilcisi', 'satış temsilcisi'], target: 'MentorshipRelation.mentorId' },
  { field: 'channels', header: 'channels', required: false, aliases: ['kanale', 'kanallar'], target: 'CompanyChannel (USING, additive)' },
  { field: 'contactName', header: 'contact_name', required: false, aliases: ['contact', 'contact person', 'ansprechpartner', 'ansprechperson', 'kontakt', 'ilgili kişi', 'yetkili', 'contact name', 'kontaktperson', 'ansprechpartner/in', 'ansprechpartner(in)', 'yetkili kişi', 'yetkili adı', 'ad soyad', 'person - name', 'deal - contact person'], target: 'Company.contactName + User.fullName' },
  { field: 'contactFirstName', header: 'contact_first_name', required: false, aliases: ['vorname der kontaktperson', 'ilgili kişinin adı', 'first name', 'given name', 'vorname', 'ad', 'adı'], target: 'part of contact_name' },
  { field: 'contactLastName', header: 'contact_last_name', required: false, aliases: ['nachname der kontaktperson', 'ilgili kişinin soyadı', 'last name', 'surname', 'family name', 'nachname', 'familienname', 'soyad', 'soyadı'], target: 'part of contact_name' },
  { field: 'contactEmail', header: 'contact_email', required: false, aliases: ['email', 'e-mail', 'e-mail-adresse', 'e-posta', 'eposta', 'ilgili kişinin e-postası', 'e-mail der ansprechperson', 'email address', 'mail', 'mail address', 'mail adresi', 'e-posta adresi', 'person - email', 'person - email - work', 'e-mail 1 - value'], target: 'Company.contactEmail + User.email' },
  { field: 'contactPhone', header: 'contact_phone', required: false, aliases: ['telefon', 'phone', 'phone number', 'mobile', 'mobil', 'handy', 'cep telefonu', 'telefonnummer', 'telefon numarası', 'ilgili kişinin telefonu', 'telefon der ansprechperson', 'tel', 'telephone', 'rufnummer', 'mobiltelefon', 'mobilnummer', 'mobile phone', 'business phone', 'telefon geschäftlich', 'telefon no', 'cep', 'gsm', 'person - phone', 'person - phone - work', 'person - telefon', 'phone 1 - value'], target: 'Company.contactPhone + User.phone' },
  { field: 'contactPosition', header: 'contact_position', required: false, aliases: ['position der kontaktperson', 'ilgili kişinin görevi', 'job title', 'position', 'title', 'funktion', 'jobtitel', 'pozisyon', 'görev', 'görevi', 'organization title', 'organization 1 - title', 'rolle', 'rol'], target: 'Company.contactPosition' },
  // #2554. The account's id in the product the tenant sells — its stable,
  // never-changing key (#2565). It is the key the usage feed matches on
  // (docs/usage-feed.md), and the first half of the match key below. Only the
  // generic spellings live here; a header that names the tenant's own product
  // is that organization's data (`importExternalIdAliases`, parseHeaderAliases()).
  {
    field: 'externalId',
    header: 'external_id',
    required: false,
    aliases: ['external id', 'externalid', 'externe_id', 'externe id', 'harici_id', 'harici id', 'harici kimlik'],
    target: 'Company.externalId',
  },
  // #2554. The funnel record's dates, so an imported trial is reminded about and
  // expires like any other, and the cohort reports read when the customer
  // arrived rather than the day of the import. ISO dates only (see
  // parseImportDate). A file date always wins over the automatic trial stamp.
  {
    field: 'trialStartedAt',
    header: 'trial_started_at',
    required: false,
    aliases: ['trial_start', 'trial start', 'testbeginn', 'test_beginn', 'deneme_baslangic', 'deneme başlangıç', 'deneme başlangıcı'],
    target: 'MentorshipRelation.trialStartedAt',
  },
  {
    field: 'trialEndsAt',
    header: 'trial_ends_at',
    required: false,
    aliases: ['trial_end', 'trial end', 'testende', 'test_ende', 'deneme_bitis', 'deneme bitiş', 'deneme bitişi'],
    target: 'MentorshipRelation.trialEndsAt',
  },
  {
    field: 'customerSince',
    header: 'customer_since',
    required: false,
    aliases: ['customer since', 'kunde_seit', 'kunde seit', 'musteri_tarihi', 'müşteri tarihi', 'müşteri olma tarihi'],
    target: 'MentorshipRelation.startDate',
  },
  // #2844: a won customer who has already given notice
  // carries the day the contract ends. Only on a DEAL_WON row.
  {
    field: 'contractEndsAt',
    header: 'contract_ends_at',
    required: false,
    aliases: ['contract_end', 'contract end', 'vertragsende', 'vertrag_ende', 'sozlesme_bitis', 'sözleşme bitiş', 'sözleşme bitişi'],
    target: 'MentorshipRelation.contractEndsAt',
  },
  // The two columns every hand-kept lead list has. A day that has passed is an
  // overdue step, not a reminder to send (importedFollowUp()).
  {
    field: 'nextActionAt',
    header: 'follow_up_on',
    required: false,
    aliases: ['follow_up', 'follow-up on', 'follow-up date', 'next_follow_up', 'wiedervorlage', 'wiedervorlage am', 'takip tarihi', 'sonraki takip', 'next contact', 'nächster kontakt', 'nächster anruf', 'sonraki görüşme', 'sonraki temas'],
    target: 'MentorshipRelation.nextActionAt',
  },
  {
    field: 'nextActionNote',
    header: 'next_step',
    required: false,
    aliases: ['next action', 'nächster schritt', 'sıradaki adım', 'sonraki adım'],
    target: 'MentorshipRelation.nextActionNote',
  },
  // What a hand-kept list says about the company in words. It lands on the
  // account, not the lead's record: a row without a stage has no record.
  {
    field: 'note',
    header: 'note',
    required: false,
    aliases: ['notes', 'notiz', 'notizen', 'bemerkung', 'bemerkungen', 'kommentar', 'comment', 'comments', 'remarks', 'not', 'notlar', 'açıklama', 'anmerkung', 'anmerkungen', 'hinweis'],
    target: 'AccountNote.body (additive)',
  },
];

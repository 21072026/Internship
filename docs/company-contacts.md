# Bir hesabın muhatapları — adres defteri (#2442)

Bir firma (hesap) artık birden fazla muhatap tutar ve aralarından **biri birinciltir**.

## Model kararı

| Soru | Karar |
|---|---|
| Birincil muhatap nerede? | `Company.contactName` / `contactEmail` / `contactPhone` / `contactPosition` — **olduğu yerde**. Bu dört kolon birincil muhataptır. |
| Diğerleri? | `CompanyContact` satırları (`companyId`, `name`, `email`, `phone`, `position`). |
| Neden `isPrimary` bayrağı yok? | Birincil muhatabı okuyan yerler zaten var ve çok: iletişim izni (#2577, UWG § 7 — izin *o adrese* aittir), mektup kampanyaları, içe aktarma, export, silme kuralı (#2434), talep dönüşümü. Bir `isPrimary` aynası bu kolonları yazan **altı** yolun hepsine bir senkron yükümlülüğü ekler; biri unutulunca iki "birincil" olur. Birincili kolonlarda tutmak "tek birincil"i **yapısal** yapar: iki tane olamaz. |
| Neden `User` değil? | `User` bir oturum sahibidir (parola, kilit, davet, GDPR silme, rol). Tüccarın muhatabı hiç giriş yapmaz. |
| Funnel taşıyıcısı mı? | Hayır — funnel kaydı `MentorshipRelation` olarak kalır (`docs/marketing-vertical/pipeline-record.md`). Adres defteri yalnızca adres defteridir. |

Kural (bağımlılıksız, birim testli): `src/lib/companyContactsRule.ts`
(`scripts/test/company-contacts.test.mjs`). Prisma yarısı: `src/lib/companyContacts.ts`.

## Birincil yapmak = takas

"Bunu birincil yap" seçilen satırı kolonlara taşır, önceki birincili **yeni bir satır**
olarak yazar, seçilen satırı siler. Hepsi **tek transaction** içinde ve önce firma
satırının kilidi alınır (`SELECT … FOR UPDATE`):

- Aynı firmada iki eşzamanlı istek **sıraya girer**; hiçbir kişi kaybolmaz ya da çoğalmaz.
- Aynı satır için iki istek: ilki satırı tüketir, ikincisi `404` alır — tekrar eden bir
  istek iki kişiyi **geri takas etmez** (önceki birinciline seçilen satırın id'si
  verilmediği için).
- Birincil değişince `contactEmail` de değişir; bir iletişim izni hâlâ **izni veren
  adrese** aittir (`marketingEmailAllowed`), yeni birincile otomatik geçmez.

Hesabın **ilk** muhatabı doğrudan birincil olur.

## Taşıma

İnsanlar iş değiştirir: `POST /api/companies/[id]/contacts/[contactId]/move` `{ companyId }`
bir muhatabı (satır ya da `primary`) **aynı kiracıdaki** başka bir hesaba taşır. Hedefin
birincili yoksa kişi onun birincili olur; varsa satır **kendi id'si ve `createdAt`'i ile**
taşınır. Geçmiş, `company_contact.moved` ActivityLog kaydıdır (hangi hesaptan hangisine,
hedefteki id ile). Başka kiracının hesabı yokmuş gibi `404`.

## Leads

Bir lead'in kişisi (#4273) `MentorshipRelation.contactId`'dir; **boşsa** hesabın birincil
muhatabı (kolondan önceki her lead böyledir). Tek okuyucu `src/lib/leadContact.ts`: lead
sayfası, lead listesi araması, genel arama ve aday listesi oradan okur. Bağlı kişinin boş
adresi boştur, birincilinki gösterilmez.

- Lead sayfasındaki düzeltme bağlı satırı yazar, birincili değil (`writeContactRowTx`).
- **Birincil yapma:** seçilen kişiye bağlı lead varsa, eski birincili izleyen lead'ler onun
  yeni satırına bağlanır; yoksa eskisi gibi yeni birincili izlerler.
- **Kaldırma ve taşıma:** lead'i olan satır `409 contact_has_lead` ile reddedilir.
- **Firma birleştirme:** her lead kendi kişisini korur, yerini kaybeden birincilin lead'leri dahil.
- **Unutma:** lead'e bağlı satır silinmez, boşaltılır; silinse lead başkasını gösterirdi.
- **Var olan hesaba yeni lead** (`src/lib/secondLead.ts`): kurum ayarı `leadsPerAccount = 'many'`
  iken (varsayılan `'one'`) "bu hesap zaten var" cevabı formda "yeni lead ekle" düğmesini gösterir;
  form aynı alanları `companyId` ile yeniden gönderir. Kişi birincilse lead bağsız kalır, adres
  defterindeyse o satıra, yeniyse açılan satıra bağlanır. Aynı kişinin açık lead'i varsa
  `409 contact_in_funnel`. Satışçı yalnız kendi hesabında yapabilir (başkası 404).
- **Dış olaylar** hesaba gelir, lead'e değil: birden çok açık lead varsa yalnız deneme ya da
  müşteri olan tek kayıt ilerler, belirsizse hiçbiri (`docs/integrations/account-events.md`).
- Devir ve geri kazanma bağı yeni kayda taşır (`CARRIED_OVER_FIELDS`).

## Kim neyi görür, kim yazar

- **Okuma** `GET /api/companies/[id]/contacts`: firmayı okuyabilen herkes
  (`scopeForRole(user, 'company')`). ADMIN dışındaki okur `name`, `phone`, `position`
  görmez (`redactContactForReader`, `src/lib/companyVisibility.ts`) — birincilin
  `contactName`/`contactPhone`/`contactPosition` kolonlarıyla aynı kural.
- **Ekle, düzenle** (#4273): ADMIN ve satış ürününde hesabın notunu yazabilen kişi
  (`mayWriteAccountNote`: hesaba bakan ya da orada kendi kaydı olan) — `contactEditor()`.
  Bu kişi `/sales/accounts/[id]` sayfasında o hesabın muhataplarını maskesiz görür;
  `GET` yanıtı yine maskelidir. Başka hesap `404`. **Birincil muhatabı** burada yalnızca ADMIN
  düzenler: satışçı onu lead sayfasında düzeltir, orada lead'in adı ve telefonu da birlikte
  değişir (`src/lib/salesLeadContact.ts`).
- **Sil, birincil yap, taşı**: yalnızca ADMIN, `companies`
  capability'si olan bir org, ve kendi kiracısındaki firma (`adminCompany()`,
  `src/lib/companyContactsAccess.ts`). `check:capability-writers` modeli `companies`
  modülüne bağlar.
- Adres **firma başına** tekildir (`@@unique([companyId, email])` + birincilin adresi),
  asla global değil: iki kiracı aynı tüccarı tutabilir. Adresler küçük harfle saklanır.

## Silme ve export

- Bir adresi unutmak (DSGVO Art. 17 — hesap silme ve `forget`, #2434/#2559) o adresi
  taşıyan adres defteri satırlarını **siler** (satırın tamamı kişisel veridir) ve
  birincil kolonlarını (artık `contactPosition` dahil) temizler — aynı kiracı kuralıyla.
- Firma export'u (#2435) `contacts` dizisini içerir; firma silinince adres defteri
  cascade ile gider.

## Arayüz

`/admin/companies/[id]` → **Muhataplar** kartı: liste (birincil rozetli), ekle,
düzenle, kaldır, birincil yap, başka hesaba taşı (`CompanyContactsEditor`). Satış
temsilcisi kendi hesabında aynı kartta ekler ve düzenler; başkasının hesabında liste
salt okunur ve maskelidir.

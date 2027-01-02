# PII erişiminde yaşam döngüsü / PII access lifecycle

Yetkilendirme "**erişebilir mi?**" sorusunu doğru cevaplıyordu; bu doküman
"**ne kadar süre**" ve "**ne kadarına**" sorularının cevabını yazıyor.

Kaynak kod: [`src/lib/retention.ts`](../src/lib/retention.ts)
(`accessGrantingRelation`), [`src/lib/cvAccess.ts`](../src/lib/cvAccess.ts),
[`src/lib/documentAccess.ts`](../src/lib/documentAccess.ts),
[`src/app/api/users/route.ts`](../src/app/api/users/route.ts).

İlgili: story [#832](https://github.com/21072026/Internship/issues/832),
task'lar [#854](https://github.com/21072026/Internship/issues/854) ·
[#855](https://github.com/21072026/Internship/issues/855). Rol bazlı kapsamlama
ayrı bir katman: [`role-access-matrix.md`](role-access-matrix.md).

## 1. Ne kadar süre — mentorluk sonrası erişim penceresi

### Ürün kararı

**Mentorluk `COMPLETED` olarak işaretlendikten sonra mentorun (ve bağlı
şirketin) mentee'nin CV ve belgelerine erişimi 6 ay daha sürer, sonra kapanır.**

`POST_MENTORSHIP_ACCESS_MONTHS = 6` — [`src/lib/retention.ts`](../src/lib/retention.ts).

### Önceki durum

`canAccessCv` ve `canAccessUserDocs`, ilişkinin **var olup olmadığına** bakıyor,
`status` alanına hiç bakmıyordu. Yani ilişki bittikten sonra da erişim
sürüyordu — süresiz. `MentorshipRelation.status` (`ACTIVE | COMPLETED`) şemada
zaten vardı, bu kontrollerde kullanılmıyordu.

### Değerlendirilen alternatif

| | Seçenek A — anında kapat | Seçenek B — 6 ay pencere ✅ |
|---|---|---|
| Amaçla sınırlılık (KVKK m.4, GDPR Art. 5(1)(b)) | En sıkı | Uyumlu; süre sınırlı ve gerekçeli |
| Referans yazma / staj sonrası soru | Kırılıyor | Karşılanıyor |
| Gerçek dünyadaki davranış | Mentoru **özel kopya tutmaya** iter — veri kontrolden çıkar | Erişim sistem içinde ve denetlenebilir kalır |

Seçilen: **B**. Savunulamayan şey erişimin *var olması* değil, **süresiz**
olmasıydı. Mentorun stajdan sonra referans yazması işin gerçek bir parçası;
ilişkiyi `COMPLETED` işaretler işaretlemez erişimi kesmek, mentorları CV'yi
kendi diskine indirmeye iter ve veriyi uygulamanın denetim izinin dışına
taşır — mahremiyet açısından net bir kayıp.

### Uygulama

`MentorshipRelation.completedAt` (yeni, nullable) pencereyi çapalıyor:

- `PUT /api/mentorship/[id]` durumu `COMPLETED`'a çevirdiğinde damgalanıyor.
- Aynı ilişki tekrar `ACTIVE` yapılırsa `null`'a dönüyor — pencere yeniden başlar.
- Erişim koşulu: `status = ACTIVE` **veya** (`status = COMPLETED` ve
  `completedAt >= bugün - 6 ay`).

**Sahip ve ADMIN etkilenmez** — kendi CV'sine erişim ve admin erişimi her zaman
açık.

#### Eski kayıtlar

`completedAt: { gte: ... }` karşılaştırması `NULL`'ları **eşleştirmez**, yani
kolon eklenmeden önce `COMPLETED` olmuş ilişkiler bu özellik canlıya çıktığı an
erişimi kaybederdi. [`prisma/backfill-relation-completed-at.mjs`](../prisma/backfill-relation-completed-at.mjs)
bu satırları deploy anıyla damgalıyor: pencereleri yükseltme anından başlıyor,
6 ay içinde normal şekilde kapanıyorlar. Sadece `NULL` doldurduğu için
idempotent; `infra/deploy-prod.sh` içinde kalıcı olarak duruyor.

## 2. Ne kadarına — veri minimizasyonu

`GET /api/users` ADMIN dalı **tüm** kullanıcıları, e-posta ve telefon dahil tüm
alanlarla, tek yanıtta döndürüyordu. Ele geçirilmiş tek bir admin oturumu tek
istekte tüm PII tablosunu alabiliyordu.

### Alan kümeleri / Field sets

`?view=` parametresi çağıranın **gerçekten render ettiği** alanları istemesini
sağlıyor:

| `view` | Alanlar | Kullanan |
|---|---|---|
| `picker` | `id, fullName, role` | `/admin/mentorship` atama menüleri, `ProjectsManager` |
| `directory` | `id, fullName, email, role, isActive, emailVerified` | `/admin/users` listesi |
| *(yok)* | tarihsel tam küme | `/admin/candidates`, `/admin/mentors` — üniversite/beceri/kapasite sütunlarını gösteriyorlar |

MENTOR dalı zaten PII'sız (`id, fullName, role`) ve **değişmedi**.

### Sayfalama

`?page=` verildiğinde sayfalanıyor: varsayılan `perPage=25`, üst sınır `100`,
yanıt `{ users, total, page, perPage, archivedCount }`.

Sayfalama **opt-in** — bu, `/api/mentorship`'in zaten kullandığı sözleşmenin
aynısı. Varsayılan olarak sayfalamak `/admin/candidates` ve `/admin/mentors`
ekranlarını sessizce bozardı: ikisi de tüm kümeyi çekip tarayıcıda filtreliyor
ve kırpılmış bir listeyi tam liste sanardı.

`/admin/users` artık sunucu tarafında sayfalanıyor; rol filtresi, arşiv sekmesi
ve arama da sunucuya taşındı (arama 300 ms debounce'lu).

### Kalan iş

`/admin/candidates` ve `/admin/mentors` hâlâ tam listeyi tam alan kümesiyle
çekiyor. İkisi de gerçekten PII sütunları gösteriyor, dolayısıyla düzeltme
"alanları kırp" değil "sunucu tarafı filtre + sayfalama"dan geçiyor — ayrı bir
iş. Erişim **loglanmıyor**; PII erişim kaydı
[#821](https://github.com/21072026/Internship/issues/821) kapsamında.

## Canlı parola linkleri yanıt gövdesine yazılmaz (#987)

**Karar: A** — parola belirleme linki yalnızca e-posta ile gider; API yanıtı
`{ ok, emailSent }` döner. `POST /api/admin/company-users` ve
`POST /api/admin/source-users` artık `setPasswordUrl` döndürmüyor.

Gerekçe: bu link canlı, tek kullanımlık bir kimlik bilgisi. HTTP yanıt gövdesine
koymak onu ters proxy log'larına, tarayıcı devtools'una ve her ekran paylaşımına
koymak demek — `/api/admin/users/[id]/reset-password` için #875'te kapatılan
desenin aynısı. İki kural olması uzun vadede kafa karıştırır.

Issue, A'nın gerçek bir operasyonel maliyeti olduğunu varsayıyordu: hesabı admin
oluşturuyor, e-posta gitmezse hesap erişilemez kalıyor. **Ölçtük, öyle değildi:**
`src/app/admin/companies/page.tsx` ve `src/app/admin/sources/page.tsx` yanıttaki
linki hiç okumuyordu — yalnızca başarı mesajı gösterip formu temizliyorlardı.
Yani link, hiçbir tüketicisi olmadan sızıyordu; kaldırmanın maliyeti sıfır.

Asıl kusur başka yerdeydi ve aynı işte düzeltildi: her iki uç da e-posta hatasını
yutup yine `ok: true` dönüyordu. Admin "hesap oluşturuldu" görüyordu, posta hiç
gitmemişken. Artık:

- yanıt `emailSent` taşıyor ve arayüz gönderilemediğini açıkça söylüyor
  (hesap var, kimse giremiyor, posta düzelince "Parolayı sıfırla");
- denetim kaydının `detail` alanına da yazılıyor, çünkü bu durumu sonradan
  açıklamaya çalışan kişi oraya bakacak.

Posta arızasında kurtarma yolu değişmedi: kullanıcı üzerinde parola sıfırlama
akışını tekrar tetiklemek. Link elle paylaşılacaksa bunun için ayrı ve denetlenen
bir yol var (#670, e-postasız davet linkleri) — "yanıt gövdesinde döndür" o yol
değil.

## Silme ne kadarına ulaşıyor (#2052)

Hesap sayfası ve yönetici akışı iki seçenek sunuyor — **anonimleştir** ya da
**tamamen sil** — ve gizlilik metni silme hakkını taahhüt ediyor. Kaynak kod:
[`src/lib/accountErasure.ts`](../src/lib/accountErasure.ts). Her iki yol da
**elle ve yönetici tarafından** başlatılır; `src/lib/retention.ts` kimin
gözden geçirilmesi gerektiğini gösterir, hiçbir şeyi kendiliğinden silmez.

### Önceki durum

`anonymizeUser()` yalnızca `User` satırını yeniden yazıyor ve yüklenen dosyaları
siliyordu. Kişinin yazdığı **her serbest metin** yerinde kalıyordu: mesaj
gövdeleri ve ekleri, destek konuşması ve ekleri, hakkında yazılmış notlar,
etkileşim kayıtları. Yani "artık kimseyi tanımlamıyor" diyen bir satırın yanında
telefon numarası, adres ve mentörün özel notları duruyordu. `Message.senderId`'in
`User`'a **foreign key'i yok**, dolayısıyla tamamen silmede de cascade
çalışmıyor: `relationId` taşımayan (konuşma katmanındaki) bir mesaj hesaptan
sonra da yaşıyordu.

### İki kural

Serbest metnin sahibi kim olduğuna göre davranış değişir:

| | Kişinin **yazdığı** içerik | Kişi **hakkında** yazılan içerik |
|---|---|---|
| Ne olur | **Mezar taşı**: gövde boşaltılır, ek satırları silinir, **satır kalır** | **Temizlenir**: serbest metin gider, satırın tarihi/türü/aşaması kalır |
| Neden | Karşı tarafın konuşması anlamsızlaşmasın — mevcut `Message.deletedForEveryoneAt` maskesi zaten "mesaj silindi" yer tutucusunu gösteriyor | Tarih, tür ve aşama kurumun operasyonel geçmişi; metin gittikten sonra PII taşımıyorlar |
| Kapsam | `Message.body` + `MessageAttachment`, `SupportMessage.body` + `SupportAttachment`, `SupportTicket.subject` (kişinin ilk mesajının ilk 80 karakterinin birebir kopyası), `MentorshipRequest.message`, `MentorQuestion.question`, `MeetingRequest.topic`, `ProjectJoinRequest.message`; **yazar olarak** yazdıkları (kimin hakkında olursa olsun): `Evaluation.comment`/`publicExcerpt`, mentörken verdiği `MentorQuestion.answer`, incelediği `WeeklyReport.mentorComment`; kişinin kendi `PersonalNote` satırları ve kendi **bildirimleri** (yalnızca kendisine ait → doğrudan silinir) | `InteractionLog.notes`/`subject`, `RelationNote.body`, ilgili kişisi olduğu hesabın `AccountNote.body` satırları (#4162), yönetimin kişi hakkındaki `PersonNote` satırları (doğrudan silinir), kişinin toplantısında alınmış `PersonalNote.body`, `Evaluation.comment`/`publicExcerpt` (ilişkisi ya da panel öznesi), `WeeklyReport.summary`/`blockers`/`mentorComment`, `MentorQuestion`, `MeetingRequest.topic`, `Meeting.title`/`cancelReason` (ilişkisi ya da 1:1 konuşması), `Goal.description`, `Offer.compensationNote`/`declineNote`, `StatusChange.reasonNote`, `CompanyInterest.note`, `RequisitionFit.reason`, `InterviewRequest.note`/`declineNote`, `ProjectJoinRequest.decisionNote` (#2106) |

`User` satırında ayrıca gözden kaçmış üç alan temizleniyor: `country`,
`referralSource`, `reEngageNote`.

"Hakkında" kapsamı **mentee olduğu ilişkilerle** sınırlı: kişinin *mentör*
olduğu bir ilişkideki aynı kolonlar üçüncü bir kişinin kaydıdır, onları silmek
başkasının geçmişini silmek olur (tamamen silmede o ilişkiler cascade ile
zaten gidiyor). `PersonalNote` **yazarına** bağlı, özneye değil; özneye tek
bağlantı `meetingId` → toplantının ilişkisi ya da kişiyle olan `DIRECT` (1:1)
konuşması.

### İki sıra kuralı

- Her iki yolda da temizlik **tek bir `$transaction`** içinde: yarım kalmış bir
  silme mümkün olmamalı.
- Tamamen silmede temizlik **ilişkiler silinmeden önce** çalışır.
  `PersonalNote.meetingId` `SetNull` olduğu için, ilişki (ve onunla toplantı)
  silindikten sonra not metniyle birlikte hayatta kalır ve özneye giden tek
  bağı kopmuş olur — hiçbir sorgunun bir daha bulamayacağı bir PII.

### Firma kaydındaki kişi: kişiyi sil, firmayı koru (#2434)

Bir firmanın ticari geçmişi (ihtiyaçları, teklifleri, iş talepleri, ilişkileri,
geldiği başvuru) kurumundur; o kayıtlardaki **adı geçen insan** değildir.
`CompanyInquiry.contactName/email/phone/note` ve `Company.contactName/contactEmail/contactPhone`
(#2407) bir kişinin kimliği ve doğrudan hattı — ve iki silme yolu da bunlara hiç
uğramıyordu: "Erased candidate" diyen bir hesabın yanında aynı kişinin adı,
e-postası ve telefonu başvuruda duruyordu. Artık her iki yol da bu satırları
temizliyor; kural [`src/lib/companyContactErasure.ts`](../src/lib/companyContactErasure.ts)'te
(birim testli), Prisma tarafı `accountErasure.ts` → `companyContactOps()`.

- **Eşleşme adresle:** iki tablonun da `User`'a foreign key'i yok. Adres, kullanıcı
  satırı yeniden yazılmadan/silinmeden **önce** okunur ve yazmalar temizliğin
  geri kalanıyla **aynı `$transaction`** içinde koşar.
- **Mezar taşı / temizlik ayrımı aynı:** kişinin yazdığı `message` mezar taşı
  (null); kimliğini taşıyan `contactName`/`email`/`phone` ve hakkında yazılan
  `note` temizlenir. Zorunlu kolonlar `User` satırının mezar taşını alır
  (`Erased contact`, `erased-<id>@erased.local`). Firma adı, açık roller, durum,
  dönüşüm bağlantısı ve tarihler hesabındır, kalır; `Company` satırı hiç silinmez.
- **Yalnızca kişinin kendi kiracısı:** adres kiracı sınırı değildir — iki kiracı
  aynı firmayı tutabilir ve her kiracı ayrı veri sorumlusudur. `MT_ENFORCE_ISOLATION`
  kapalıyken (#2542) middleware filtre eklemez, bu yüzden her iki `updateMany`
  silinen kişinin **kendi satırındaki** org'a (`orgScoped()`) daraltılır; org'u
  olmayan kişi varsayılan org'undur. Varsayılan org için henüz backfill
  damgalanmamış (`orgId` NULL) satırlar da dahildir, çünkü deploy backfill'i
  (`prisma/backfill-organization.mjs`) onları varsayılan org'a atar — başka hiçbir
  org için NULL satıra dokunulmaz. Kanıt: [`e2e/erasure-company-contact.spec.ts`](../e2e/erasure-company-contact.spec.ts)
  (aynı adresi taşıyan iki kiracı, damgasız bir satır ve aynı kiracıda başka bir kişi).
- **Yer tutucu adresteki lead (#3136):** MARKETING içe aktarımı, hesap olayları ve
  çekme bağlayıcısı lead `User`'ını üretilmiş bir yer tutucuyla (`leadStandInEmail()`,
  `@import.local`) oluşturur; kişinin **gerçek** adı, adresi ve telefonu yalnızca
  hesabın `Company.contact*` kolonlarındadır. Lead'in kendi adresiyle eşleşme bu
  hesaba hiç ulaşmıyordu — lead silinince gerçek kimlik hesapta kalıyordu. Artık
  `companyContactOps()` lead'e **bağlı** hesapları okur (`User.companyId`, lead'in
  ilişkilerinin `companyId`'si, canlı bir bağlayıcı bağlantısının `companyId`'si;
  hepsi lead'in kiracısında) ve her biri için `leadIsAccountContact()` karar verir:
  kayıtlı adres lead'in kendi adresiyse **ya da** lead'in yer tutucusunun
  türetildiği adresse (türetme deterministik: aynı kişi + aynı org → aynı yer
  tutucu; org anahtarı run'ın org'u ya da tek kiracılı kurulumda `''`) kişi
  odur; adres yoksa kayıtlı **ad** karar verir. Başka her şey başka bir kişidir —
  **bağlı olmak tek başına yetmez**, lead'in taşındığı ve muhatabı başkası olan
  hesaba dokunulmaz. Bulunan gerçek adres aynı scrub kurucusundan
  (`contactScrubOps()`, "Bu kişiyi unut" ile aynı) geçer — hesap, adres defteri
  ve talepler — ve bağlayıcı mezar taşına (#2986) gerçek adresin hash'iyle de
  girer, bir sonraki senkron kişiyi geri yazamaz. Adressiz, yalnızca adla
  eşleşen hesabın dört iletişim kolonu kimliğiyle temizlenir.
  Kanıt: [`e2e/erasure-stand-in-lead.spec.ts`](../e2e/erasure-stand-in-lead.spec.ts)
  (`@smoke`; içe aktarıcının yazıcısıyla oluşturulan lead, anonimleştirme ve kalıcı
  silme, muhatabı başkası olan bağlı hesap) ve
  `scripts/test/company-contact-erasure.test.mjs`.
- **Hesabı hiç olmamış muhatap (#2559):** web talebinin göndereni ya da içe
  aktarılan hesabın adı geçen kişisi bir `User` satırı olmadan yalnızca adres
  olarak durur. `/admin/company-inquiries` satırındaki **Bu kişiyi unut**
  (`POST /api/admin/company-contacts/forget`) onu adresle, yöneticinin kendi
  kiracısında unutur: aynı kural, aynı scrub kurucusu (`contactScrubOps()`),
  ikinci bir silme yolu yok. Kapılar hesap silmeyle aynı: yalnız ADMIN, taklit
  sırasında asla, yöneticinin kendi parolası ve adresin yeniden yazılması.
  Kurumda bu adrese ait bir hesap varsa istek `has_account` ile reddedilir —
  o kişi hesabından silinir, çünkü mesajları ve notları da oradan erişilir.
  ActivityLog satırı yalnızca sayıları taşır; unutulan adres loglanmaz.
  Kanıt: [`e2e/forget-company-contact.spec.ts`](../e2e/forget-company-contact.spec.ts).
- **Kalan boşluk:** yöneticilere giden `signup.companyInquiry` bildirimi kişinin
  adını adres olmadan taşır; bildirim saklama süresiyle sınırlı (aşağıda,
  "Ulaşılamayanlar"). Dönüştürülmemiş başvurular `companyInquiry` saklama
  kaydıyla yaşlanıp gider (#2559).

### Yalnızca adresle, yalnızca cascade'le ya da kısa kolonda duran veri (#4572)

Yukarıdaki envanter `@db.Text` kolonlarından çıkmıştı; üç şekil onun dışında kalıyordu:

- **Yalnızca adresi tutan satırlar** ([`src/lib/addressErasure.ts`](../src/lib/addressErasure.ts),
  `addressErasureOps()`): iki silme yolu ve "Bu kişiyi unut" aynı kurucuyu kullanır,
  eşleşme firma muhatabındaki kuralla kişinin kendi kiracısındadır. Kişiden başka
  bir şey olmayan satır **silinir** (kullanılmamış davet, toplantı misafiri, zamanlanmış
  raporun dış alıcısı, iş ortağı başvurusu); kurumun kaydı da olan satır **kalır**,
  kişi gider (kabul edilmiş davet, anket davetlisi ve yanıt metni, belge incelemesinin
  dış hakemi, kaynağın muhatabı, gönderilmiş mektubun ad ve adres kopyası). Yanıtlanmamış
  anket daveti kapanır, yoksa hatırlatma gitmeye devam ederdi. Başarısız giriş sayacı
  (`AccountLockout`) iki dünya arasında adresle paylaşılır: adres başka bir hesabın da
  ise satır onundur, yalnızca bu hesabın id'si silinir.
- **Yalnızca cascade'in sildiği satırlar** (`cascadeOnlyOps()`): anonimleştirme `User`
  satırını tuttuğu için `onDelete: Cascade` hiç çalışmaz. Form yanıtları, özel alanlar,
  mülakat denemeleri, sayfa görüntülemeleri, bildirim cihazları, giriş bağlantıları ve
  kurtarma kodları kalıyordu. Aynı satırdaki takvim bağlantısı (oturum istemeyen bir
  anahtar), parola özeti ve TOTP sırrı da artık boşaltılır.
- **Kısa kolonlar:** hedef başlığı, görüşmeden çıkan yapılacaklar, güncel takip notu,
  devamsızlık notu, eleme soruları, mülakat paneli ve tekrarlayan birebirin başlığı.
  Kişinin kendi yapılacaklar listesi silinir; ortak bir **projedeki** iş ekibindir, kalır.

Anonimleştirilen satır `externalId`'yi **bilerek** tutar: personel numarasıyla eşleşen
bir besleme satırı böylece `SKIP` olur ve kişiyi geri yazmaz. Kalıcı silmede böyle bir
iz kalmaz, bu yüzden kişi önce beslemenin kaynağından çıkarılmalıdır.

Kanıt: [`e2e/erasure-address-rows.spec.ts`](../e2e/erasure-address-rows.spec.ts) (iki
silme yolu, hesapsız muhatap ve aynı adresi taşıyan ikinci bir kiracı).

### Şema değişikliği yok

Null'lamak yerine boşaltmak (`''`) bir tercih değil, **şemanın zorunluluğu**:
`Message.body`, `SupportMessage.body`, `PersonalNote.body`, `RelationNote.body`
ve `InteractionLog.notes` zorunlu kolonlar. Boş gövde bu yüzeylerde zaten
ulaşılabilir ve zaten render edilen bir durum (yalnızca ek içeren destek
mesajı, mezar taşı yapılmış sohbet mesajı).

### Kişi listesi beslemesinin çalıştırma kaydı

Roster feed'in kaydı (#1964/#1966, [`roster-feed.md`](roster-feed.md)) serbest metin
değil, ama kişiyi **anahtarıyla** anar. Her `RosterRowResult` satırı kişinin
anahtarını (e-posta ya da İK sistemindeki personel numarası) ve `userId`'sini
taşır. Bir çalıştırmanın `absentKeys` listesi de beslemenin anmadığı anahtarlardır.
`RosterRowResult.userId`'nin yabancı anahtarı **yok**, yani hard delete'te cascade
ile de gitmiyordu. Artık iki yol da `rosterLogOps()` ile kişinin satır sonuçlarını
siler (id ile; hesaba bağlanamamış bir satırı da anahtarla), org'undaki her
çalıştırmanın `absentKeys` listesinden anahtarını çıkarır. Çalıştırma satırının
kendisi (sayılar, dosya özeti, durum) beslemenin kaydıdır ve kalır. Ayrıca
`rosterRowResult` saklama kaydı 90 günden eski satır sonuçlarını siler ve aynı
pencerede `absentKeys`'i boşaltır. `scripts/sanitize-db.mjs` önizlemede satır
sonuçlarını siler, `absentKeys`'i boşaltır, beslemelerin mühürlü gizli bilgisini
düşürür ve hepsini kapatır. Böylece bir önizleme, müşterinin İK sunucusundan
kopyalanmış bir kimlik bilgisiyle veri çekemez.

### Ulaşılamayanlar — sessiz boşluk yok

Kanıt testi: [`e2e/erasure-free-text.spec.ts`](../e2e/erasure-free-text.spec.ts)
— bir mentee'ye ilişki, mesajlar+ekler, destek konuşması, mentörün notu ve
etkileşim kaydı serbest metinleriyle yazılır, **iki yol da** koşulur, sonra
tohumlanan PII dizeleri doğrudan Prisma ile aranır.

`scripts/sanitize-db.mjs` başlığındaki "Emptied" envanterinin **her** kişisel
serbest metin kolonu artık iki yolda da temizleniyor (#2106). Kalanlar bir
**karar**, gerekçesiyle birlikte `accountErasure.ts` başındaki `COVERAGE` bloğunda:

- **Toplantısız `PersonalNote`** (`meetingId: null`): yazarına bağlı, özneye
  hiçbir bağı yok. Bu notun bu kişi hakkında mı yoksa bir başkası hakkında mı
  olduğunu ayırt eden bir sorgu yazılamaz — ürün kararı gerektiriyor.
- Grup konuşması / proje toplantısında alınan notlar: not toplantı hakkındadır,
  kişi hakkında değil.
- **Başkasının metninde alıntılanan kişi** (#2098): başka bir kullanıcının açtığı
  destek talebinde adminin yanıta kişinin telefonunu yapıştırması ya da bir
  mentörün toplantısız notunda ondan söz etmesi. Buna yalnızca tam metin arama
  ulaşır, arama da bir anahtar değildir: adaşları bulur, başka sözcüklerle
  yazılmışı kaçırır ve özel notlarda arama yapmak, yazarından istenmemiş bir
  metni okumak demektir. **Bilinçli olarak ulaşılmıyor**; gizlilik metni bunu
  söylüyor (`/privacy` → "Ne kadar saklıyoruz", `privacy.erasureScope`, sürüm
  `2026-10-29`): "Hesabınızı sildiğinizde sizin yazdığınız ve size ait tüm
  metinler silinir; başka kullanıcıların kendi notlarında adınızı anması bu
  kapsamın dışındadır ve talep üzerine ayrıca incelenir." İfade hak sahibinin.
- `Meeting.meetLink` (bir oda adresi, kişisel veri değil), `MenteeOnboarding.steps`
  ve `Announcement` (kontrol listesi durumu ve kurum geneli duyuru metni).
- **Başkalarının bildirimlerinde** kişinin adı ("Ayşe sana mesaj gönderdi"): ad
  `params` JSON'unda, sabit bir kimlik olmadan duruyor; adaşından ayırt eden bir
  sorgu yok. Bunun yerine `notification` saklama kaydıyla sınırlı
  (`notificationRetentionDays`, varsayılan 180 gün). Kişinin **kendi** bildirimleri
  silinir.
- **Denetim kaydı bilinçli olarak korunur:** `ActivityLog` (`actorEmail`, `detail`,
  `ip`, `userAgent`) ve `AuditLog.detail`. Silmenin yeniden yazdığı bir defter,
  var olma nedeni olan güvenlik incelemesinde ya da hukuki talepte "kim ne yaptı"
  sorusunu cevaplayamaz (GDPR md. 17(3)(b)/(e)). `activityLog` saklama kaydıyla
  sınırlı (`activityLogRetentionDays`, varsayılan 365 gün). Bu kararı değiştirmeden
  silme bu tabloları yeniden yazmaya başlamamalı.

- **Şirket tarafının kanıt kayıtları** (#2098) — silmeden sonra **belirli bir
  süre** tutulur, sonra gece temizliği kaldırır (hak sahibinin kararı; kural ve
  hukuki dayanak `src/lib/erasureRetentionRule.ts`, birim testi
  `scripts/test/erasure-retention.test.mjs`, uçtan uca
  `e2e/erasure-retained-records.spec.ts`):
  - `ContactPermission` (`reason` ve UWG § 7 kanıtının geri kalanı): silme
    `subjectErasedAt` damgasını basar (kişinin adresiyle kurulmuş satırlar ve
    kişinin irtibat olduğu şirketin adressiz telefon/posta satırları). Satır,
    silmenin yapıldığı **takvim yılının sonundan itibaren 3 yıl** sonra
    `contactPermissionProof` saklama kaydıyla **tamamen silinir**. Sayaç silme
    anında başlar: o andan sonra kişiye hiçbir posta gidemez, kanıtın
    savunacağı son posta ondan önce gönderilmiştir; 3 yıl o talebin olağan
    zamanaşımı (BGB § 195, başlangıç yıl sonu — § 199). Satırın tamamı gider,
    yalnız `reason` değil: kanıtı sökülmüş bir basis hâlâ izin gibi okunur
    (`marketingEmailPermissionFilter()` adrese bakmaz). Şirkete sonradan yeni bir
    basis yazılırsa damga silinir — o yeni bir kişinin kanıtıdır.
  - `AffiliatePartner.payoutDetailsCipher` (IBAN, hesap sahibi): silme
    `accountErasedAt` damgasını basar (sert silmede `userId` SetNull olmadan
    önce). Bilgi, **ilişkinin bittiği** takvim yılının sonundan itibaren
    **10 yıl** sonra `affiliatePayoutDetails` saklama kaydıyla boşaltılır;
    ilişkinin sonu silme, fesih (`noticeEffectiveAt`) ve son ödemenin (`paidAt`)
    **en geç olanı** — saklama yükümlülüğü hesaba değil kayda bağlıdır
    (HGB § 257, AO § 147). Ortak satırı ve ödemeleri kalır; onlar kayıttır.
- **Bastırma listesi** (`EmailSuppression`, `EmailDeliveryEvent.detail`): silme
  bunu kaldırırsa, geri dönen ya da şikâyet eden bir adres yeniden posta alır.
  Olaylar `emailDeliveryEvent` saklama kaydıyla sınırlı.

### Yeni bir serbest metin kolonu — CI kararı zorlar (#2098)

#2106'dan #2098'e kadar şemaya kişi hakkında **on** yeni serbest metin kolonu
eklendi ve hiçbiri silmeye girmedi: anket cevapları (`SurveyAnswer.text`),
toplantı geri bildirimi, başvuru notları (`Application.coverNote`/
`dispositionNote`, `ApplicationEvent.note`), şirketin ilk mesajı
(`CandidateOutreach.firstMessage`), eşleştirme gerekçesi, yerleştirme notu,
oturum gündemi, mentör değişimi gerekçesi (`MentorshipRequest.rematchNote`),
mülakat iptal gerekçesi — ve hiçbir `User`'a bağlı olmayan, yalnızca adrese
bağlı **mentör başvurusu** (`MentorApplication`: ad, adres, telefon, iki serbest
cevap; tam silmede bile kalıyordu). Ayrıca anonimleştirme kullanıcı satırını
tuttuğu için cascade'le gitmeyenler: oturum açılan cihazların user-agent/IP'si
(`SignInDevice`, `TrustedDevice`), kişinin **kendi** hazır cevap şablonları ve
— en ağırı — **Google Takvim OAuth token'ları** (artık iki yolda da önce
Google'da iptal edilip sonra siliniyor). Hepsi #2098'de eklendi.

Kural artık yorumda değil, CI'da: `npm run check:erasure-coverage`
(`scripts/check-erasure-coverage.mjs`) şemadaki her `@db.Text` /
`MediumText` / `LongText` kolonun ya `ERASED` (bir silme modülü o modele
dokunuyor ve kolonu adlandırıyor ya da satırları siliyor) ya da gerekçeli bir
"kişi hakkında değil / bilinçli tutuluyor" kararıyla listelenmesini ister;
listede olup şemada olmayan bir kolon da kırmızıdır. #4572'den beri aynı kontrol
adı bir kişiyi düşündüren kısa kolonları (`NAMED_DECISIONS`) ve `User`'dan cascade
olan her tabloyu da (`KEPT_ON_ANONYMISE`) sorar. Yeni bir kolon için
`scripts/sanitize-db.mjs` envanteri de güncellenmeli (#4577'den beri
`scripts/test/sanitize-coverage.test.mjs` bunu sorar).

## Önizleme verisi: anonimleştirme (#1186)

Paylaşılan önizleme ortamı gerçek veriyle çalışıyordu. `scripts/sanitize-db.mjs`
(`npm run sanitize:preview`) bunu tersine çevirir: **yapıyı korur, kişiyi siler.**

- Her hesap `userN@demo.example.com` + sahte ad + tek bilinen parola olur;
  telefon, adres, biyografi, kişisel bağlantılar temizlenir.
- Yüklenen dosyalar (CV, avatar, doküman, ek) ve **her türlü kimlik bilgisi**
  (davet/sıfırlama/doğrulama token'ları, API anahtarları, webhook secret'ları,
  impersonation/SSO grant'ları) silinir.
- Kişi tarafından ya da kişi hakkında yazılmış **serbest metnin tamamı** yer
  tutucuyla değiştirilir: ilişki notları, mesaj gövdeleri, değerlendirme
  yorumları, etkileşim notları, haftalık raporlar, bildirim metinleri,
  ActivityLog `detail`/`ip`/`userAgent`, EmailLog alıcı ve konusu.
- **Korunur:** ilişkiler, aşama geçmişi, tarihler, puanlar, sayılar — önizlemenin
  test değeri buradan geliyor. Kayıt sayıları öncesi/sonrası aynı kalır.

İki koruma:

1. **Hedef kontrolü.** Script yalnızca veritabanı *adında* `preview` ya da
   `internship_pr` geçiyorsa çalışır ve **zorlama bayrağı yoktur** — prod'a
   yöneltilebilmesi mümkün olmamalı. (`seed:demo`'nun yerel-DB korumasının tam
   tersi.) Kontrol URL'nin tamamında değil, ayrıştırılmış **veritabanı adında**
   yapılır; böylece içinde "preview" geçen bir sunucu adı prod'un kapısını açamaz.
2. **Kendi kendini doğrulama.** Çalışma bittiğinde geriye gerçek bir adres,
   telefon, dosya, not ya da kimlik bilgisi kaldıysa **exit 1** verir — yarım
   kalmış bir temizlik "güvenli görünen ama olmayan" veriden çok daha kötüdür.
   `npm run sanitize:verify` bu kontrolü tek başına, hiçbir şeyi değiştirmeden
   koşar (geri yükleme veya içe aktarma sonrası "önizleme hâlâ temiz mi?").

Şema büyüdükçe **envanteri güncel tutmak şart**: `scripts/sanitize-db.mjs`
başlığındaki liste hangi modelin yeniden yazıldığını, hangisinin boşaltıldığını,
hangisinin silindiğini ve hangisinin **bilerek** dokunulmadığını sayar. Yeni bir
PII alanı eklerken o listeye de eklenmezse sızıntı olur.

## Saklama süreleri ve günlük temizlik işi (#1678)

Bu bölüme kadar anlatılan her şey **erişim** hakkındaydı. Burası **süre**
hakkında: hangi tablo ne kadar sonra temizleniyor, neden o süre, ve yeni bir
tablo bu kurala nasıl ekleniyor.

Kaynak kod: [`src/lib/retentionPrune.ts`](../src/lib/retentionPrune.ts) (kayıt
defteri, toplu silme yardımcısı, koşucu — içinde Prisma yok, bilerek) ve
[`src/lib/retentionEntries.ts`](../src/lib/retentionEntries.ts) (politikanın
veritabanına değdiği yer, zamanlama ve denetim satırı).

### Önceki durum

Üründe **tek bir tablo** temizleniyordu: `EmailLog`, hem de 09:00 hatırlatma
tick'inin içine gömülmüş bir satırla. Geri kalan her şey sonsuza kadar
büyüyordu — bunların ikisi kişisel veri tutuyor: `ActivityLog` (IP adresi ve
tarayıcı bilgisi) ve `PageView` (kullanıcı bazlı gezinme geçmişi). Artık işe
yaramayan kişisel veriyi tutmak bir disk sorunu değil, **saklama sınırı**
ilkesinin ihlalidir (GDPR m. 5(1)(e)); üstelik gizlilik metni zaten "gerekenden
uzun tutmuyoruz" diyor.

### Pencereler ve gerekçeleri

Her süre bir ayardır (`SETTING_DEFAULTS`, `src/lib/settings.ts`) ve her ayarın
gerekçesi kayıt girdisinin `reason` alanında yazılıdır. Ayarlar bilerek
**yönetici formunda değil**: bunlar tercih değil, veri koruma sonucu olan
operasyon kararları — gerekçesi yanında olmayan bir sayı, yayımlanmış bir
saklama sözünün kazara çiğnenmesidir. Gerektiğinde `PUT /api/admin/settings`
ile değiştirilir.

| Tablo | Ayar | Varsayılan | Neden bu süre |
|---|---|---|---|
| `ActivityLog` | `activityLogRetentionDays` | 365 gün | Güvenlik defteri; dördünün en uzunu. `ip`/`userAgent` taşıdığı için "bu gerçekten kullanıcı mıydı?" sorusunu ancak o cevaplıyor ve bu soru aylar sonra, tam bir yıllık denetim döngüsü içinde soruluyor. |
| `PageView` | `pageViewRetentionDays` | 180 gün | En kısası, çünkü en müdahaleci ve eskidikçe en işe yaramaz olan bu. Onu okuyan **tek** yüzey (mentee aktivite raporu) en fazla 30 gün geriye bakabiliyor; 180 gün bunun altı katı ve yukarıdaki 6 aylık mentorluk sonrası penceresiyle aynı. |
| `PushSubscription` | `pushSubscriptionStaleDays` | 180 gün | Şema yorumunun kendi deyimiyle "ölü ağırlık". Asıl temizlik push sağlayıcısının reddinde oluyor (`src/lib/webPush.ts`: 404/410 anında siler, 5 ardışık hatadan sonra da siler); bu girdi yalnızca hiç push gönderilmemiş satırı yakalar. |
| `Job` (`SUCCEEDED`/`CANCELLED`) | `jobRetentionDays` | 30 gün | Biten bir iş günler içinde okunur, kuyruk ise üründeki en hareketli tablo. `DEAD_LETTER` **asla** silinmez — operatörün ihtiyacı olan satırlar onlar; `FAILED` de silinmez, çünkü ya yeniden denenecek ya da bir teşhistir. |
| `CompanyInquiry` | `companyInquiryRetentionDays` | 730 gün | Her talep bir kişinin adı, adresi, telefonu ve kendi yazdıklarıdır ve bu girdiden önce hiçbiri silinmiyordu (#2559). Hiç hesaba dönüştürülmemiş talep **silinir**; dönüştürülmüş olan satır kalır (hesap oradan geldi) ve yalnızca kişisel kolonlarını kaybeder — hesap silmenin temizlediği kolonların aynısı (`inquiryErasureData()`). İki yıl: sessizleşen bir müşteri adayının geri dönmesine ve talep kaynaklarının yıldan yıla karşılaştırılmasına yeter, cevapsız kalmış bir talebi sonsuza dek tutmaz. Talepteki pazarlama izni kaydı da satırla birlikte gider; kalıcı bir opt-out kanıtı gerekiyorsa o #2577'nin kararıdır. |
| `DomainEvent` | `domainEventRetentionDays` | 90 gün | Olay kaydı (#1691): bir şeyin olduğu ve hangi kimliklere olduğu. En eski halka açık yükler (`application.created`) bir ad ve adres taşıyor. Okuyucuları günlere bakıyor, yıllara değil: webhook alıcısının yeniden gönderim isteği (#1695), bir otomasyon koşusunun tetikleyicisi (#1703). 90 gün, diğer "gitti mi?" defteri olan `EmailLog` ile aynı. Bir kaydın kalıcı geçmişi kaydın kendisi ve ActivityLog/AuditLog izidir, bu tablo değil. Yalnızca **global** katmandan okunur. |
| `ErrorGroup` | *(ayar yok)* | 90 gün (son görülmeden itibaren) | Uygulama hatası defteri: farklı her hata için tek satır; maskelenmiş ilk mesaj satırı, kod konumları, sayaç ve istek kimliği. Kişi, kurum ya da istek içeriği tutulmaz. |
| `AutomationRun` | *(ayar yok)* | 90 gün | Aşama otomasyonu çalışma kaydı (#1703): kimlikler, aşama anahtarları ve aksiyon kodları — ad ya da adres yok. İşaret ettiği `DomainEvent` ile aynı süre, böylece bir koşu kendi olayından uzun yaşamaz. Gecikmesini bekleyen (`PENDING`) ya da çalışan (`RUNNING`) koşular asla silinmez. |
| `AffiliateApplication` | — (sabit) | 180 gün | Herkese açık partner başvurusu (#3361): bir yabancının adı, adresi ve isteğe bağlı telefonu; yalnızca admin karar versin diye tutulur. Altı ay yavaş bir kararı ve sonrasındaki bir soruyu karşılar; o zamana kadar onaylanan kişi partner olmuştur (kayıt `AffiliatePartner` satırıdır), reddedilen ya da unutulan başvuru artık tutmamız gereken biri değildir. Durumundan bağımsız olarak satırın tamamı silinir. |
| `SupportReport` (+ `SupportReportFile`) | `supportReportRetentionDays` | 90 gün | Uygulama içi hata bildirimleri (#3130–#3132): ekran görüntüsü, kişinin kendi açıklaması ve replay açıksa yaptıklarının kaydı — destek aracının tuttuğu en kişisel satır, ve yalnızca sorun üzerinde çalışılırken işe yarıyor. 90 gün, bir düzeltmenin release'e girmesine fazlasıyla yetiyor; daha uzun yaşaması gereken bir bildirimin GitHub issue'su var ve o, tasarım gereği bunların hiçbirini taşımıyor. Dosyalar rapora bağlı satırlar olduğu için onunla birlikte siliniyor. Yalnızca **global** katmandan okunur. |
| `AuditLog` | `auditLogRetentionDays` | 730 gün (en az 365) | Ayrıcalıklı işlem izi (#1585): hesaba girme, admin parola sıfırlama, birleştirme, teklif/mülakat kararları. Kanıt niteliğinde, bu yüzden iki yıllık denetim döngüsü ve hiçbir ayar onu bir yılın altına indiremez. Bir tenant'ın audit drain'i (#2012) bir satırı henüz göndermediyse satır ne kadar eski olursa olsun **silinmez** — SIEM kesintisi boşluk değil birikme üretir; drain'i silmek satırları serbest bırakır. Ürünün başka hiçbir yolu tek bir audit satırı silmez. Yalnızca **global** katmandan okunur. |
| `ContactPermission` (silinmiş kişinin UWG § 7 kanıtı) | *(ayar yok)* | 3 yıl, silme yılının sonundan | `contactPermissionProof` (#2098): silmeden sonra yalnızca "izinsiz posta" talebine karşı kanıt olarak tutulur; 3 yıl o talebin olağan zamanaşımı (BGB §§ 195, 199). Süre dolunca satırın tamamı silinir. Ayar değil, hak sahibinin hukuki kararı; kayıt gün sayısıyla değil yıl sonu başlangıcıyla kendi kesimini hesaplar (`src/lib/erasureRetentionRule.ts`). Yukarıdaki "Ulaşılamayanlar" listesine bakın. |
| `AffiliatePartner.payoutDetailsCipher` (silinmiş ortağın IBAN'ı) | *(ayar yok)* | 10 yıl, ilişkinin bittiği yılın sonundan | `affiliatePayoutDetails` (#2098): defter tutma yükümlülüğü (HGB § 257, AO § 147). İlişkinin sonu = silme, fesih ve son ödemenin en geç olanı. Yalnızca ödeme bilgisi boşaltılır (`masked`); ortak satırı ve ödemeleri kayıttır, kalır. |
| `EmailLog` | *(ayar yok)* | 90 gün | Ürün kararı (#1211), operatör düğmesi değil. Değişmedi; yalnızca 09:00 tick'inden buraya taşındı. |
| `Notification` | `notificationRetentionDays` | 180 gün | Bir bildirim satırı, biri hakkında yazılmış bir cümle ve kaydına giden bir link — `EmailLog`'un budanma gerekçesiyle aynı türden kişisel veri, ama #1646'ya kadar hiç silinmeyen tek tablo. 180 gün, diğer kullanıcı bazlı geçmiş tablosu olan `PageView` ile aynı; ürün iki sayı yerine bir sayı savunuyor. **Okunmamış satır silinmez**, 30 günden yeni satır silinmez, onay ve hesaba erişim bildirimleri hiç silinmez (aşağıya bakın). `0` = sonsuza kadar sakla. |
| `TrialReminder` | *(ayar yok)* | 365 gün | Kayıt defterindeki, kişisel veri taşımayan iki girdiden biri (#2414; diğeri `CompanyUsage`): satır yalnızca "bu deneme için bu eşik zaten işlendi" diyor — bir ilişki kimliği, bir tam sayı ve bir zaman damgası. Bu soru ancak deneme geri sayarken sorulur; bir yıl sonra deneme çoktan sonuçlanmıştır ve satır kimsenin okumadığı bir bastırma defteridir. Silmek güvenli, çünkü seçim **tam takvim günü** eşleşmesi yapıyor (`src/lib/trialReminderRule.ts`): süresi geçmiş bir denemenin farkı negatiftir ve bir daha hiçbir eşiğe eşit olamaz, dolayısıyla eski bir claim satırını silmek çoktan biten bir deneme için hatırlatmayı diriltemez. Kural "en fazla" karşılaştırmasına dönerse bu pencere de yeniden düşünülmelidir. Operatör düğmesi yok: kişisel veri içermeyen bir tablonun ayarını kimse okumaz. |
| `OutboundDraft` | *(ayar yok)* | 30 gün | Onay kutusundaki (#2960, [`docs/outbound-approval.md`](outbound-approval.md)) **karar verilmiş** taslaklar — gönderilmiş, zamanlanmış, silinmiş ya da süresi dolmuş. Postanın kendisi (mühürlü kutu) karar anında silinir; satırda yalnızca mühürlü tek satırlık özet (konu, alıcının adı, maskelenmiş adres) ve alıcı adresinin sha256'sı kalır, "o postaya ne oldu?" sorusu bir ay cevaplanabilsin diye. Bekleyen bir taslağa dokunulmaz: önce kendi son tarihinde `EXPIRED` olur. Hesap silme taslakları hem hesap id'siyle hem de kişinin **kendi org'u içinde** adres hash'iyle siler (`forgetOutboundDrafts`); hesabı olmayan bir kişiyi unutma (`forgetCompanyContact`) da aynısını yapar. |
| `CompanyUsage` | *(ayar yok)* | 400 gün | Kayıt defterinin **en uzun** penceresi ve kişisel veri taşımayan ikinci girdi: hesap başına günde bir satır, dış beslemeden, sonsuza kadar (#2446). `PageView`'ın büyüme şekli, o yüzden aynı kapıdan geçiyor — ama savunduğu şey bir kişiye verilmiş söz değil, tablo boyutu. 400 gün, yıldan yıla karşılaştırmanın iki ucunu da içeride tutar ve en geniş okuyucunun (90 günlük sparkline, 120 günlük churn kuralı) çok ötesindedir. Satırlar `date` (kullanımın gerçekleştiği gün) ile tarihlenir, `createdAt` ile değil: geçmişi dolduran bir koşu eski günleri *bugün* yazar. |
| **Sahipsiz başvuru hesapları** (`User`) | `orphanApplicantGraceDays` | 90 gün | Kayıt defterindeki **tek kişisel hesap** girdisi ve tek satır silmeyen-anonimleştiren girdi. Yalnızca **global** katmandan okunur (koşu hiçbir kiracıya bağlı değildir), kiracıya özel bir satır yazılsa da çalışan pencere o olmaz. Ayrıntısı bu bölümün sonundaki "Sahipsiz başvuru hesapları (#1780)" başlığında. |

### Bildirim penceresinin iki freni ve tek istisnası (#1646)

`notificationRetentionDays`, yukarıdaki dördün aksine **yönetici ayar formunda**:
bir zilin geçmişini ne kadar tuttuğu, hakkında fikri olan bir program kararı.
Forma girilen bir sayı denetimden geçmeden gecelik işe ulaştığı için kural iki
freni kodun içinde taşıyor ve hiçbir ayar bunları gevşetemez:

1. **Okunmamış bir satır asla silinmez.** O hâlâ kişinin görmediği bildirim;
   fazla hevesli bir pencere, birinin birazdan açacağı zili boşaltamamalı.
2. **30 günden yeni hiçbir satır silinmez** (`NOTIFICATION_RETENTION_FLOOR_DAYS`).
   Bu bir taban, varsayılan değil — en kötü yazım hatasını yaşanabilir kılan şey.

Bir de tür bazlı istisna var (`RETAINED_NOTIFICATION_TYPES`,
`src/lib/notificationRetention.ts`). Çoğu bildirim bir kolaylıktır: arkasındaki
olgu başka bir satırda durur, bildirim ona giden işaretçidir. Şu üçü değil —
onlarda **bildirimin kendisi**, kişiye bir şey söylediğimizin kaydı:

- `retention.confirm` — KVKK/GDPR yeniden onay istemi. Link'i yenileme jetonunu
  taşıdığı için yanıtlanmamış olanı hâlâ açık bir iş; aynı bildirimin e-posta
  kopyası zaten 90 günde budanıyor ve `User.retentionReminderSentAt` yalnızca bir
  tarih tutuyor, kişiye **ne sorulduğunu** gösteremiyor.
- `impersonation.accessed` / `impersonation.accessedWithReason` — bir yöneticinin
  hesaba girdiğinin şeffaflık bildirimi. Operatör tarafındaki karşılığı
  (`impersonate.start`) `ActivityLog`'da duruyor ama oraya yalnızca yönetici
  bakabiliyor: bu satır **hesap sahibinin tek kopyası**, ve öznesinin artık
  göremediği bir şeffaflık bildirimi şeffaflık bildirimi olmaktan çıkar.

`security.*` bildirimleri bilerek bu listede **değil**: karşılıkları güvenlik
defterinde kendi (daha uzun) penceresiyle duruyor ve kullanıcıya giden kopya
bilgilendirmedir — kullanılmış bir hakkı da verilmiş bir onayı da kaydetmez.
Listeyi gerçekten tek kanıt olan satırların ötesine genişletmek, pencereyi
sessizce kapatmak olurdu.

Pencere **kiracı başına** çözülür: `pruneNotifications` org'ları tek tek dolaşır
ve her biri için ayarı yeniden okur. Kayıt mekanizmasının girdi başına tek
pencere çözen `resolveDays`'i telemetri tabloları için doğru, burada yanlış
olurdu — ilk kiracının tercihi herkese uygulanırdı (#1561).

### Denetim kaydı silinmiyor — kimliklendiriciler siliniyor

`ActivityLog`'un tamamı operasyonel iz değil. Beş eylem **kanıttır** ve yaşa
göre asla silinmez (`RETAINED_ACTIVITY_ACTIONS`):

- `email.unsubscribe` / `email.resubscribe` — [`EMAIL_DELIVERABILITY.md`](EMAIL_DELIVERABILITY.md)
  açıkça şunu diyor: "satır bırakmayan bir çıkış, 'ben iki kere istedim' diyen
  alıcıya kanıtlanamaz". Güncel tercih `User` satırında durduğu için bu satırları
  silmek kimseyi yeniden abone yapmaz; yalnızca **ne zaman istediğinin** cevabını
  yok eder.
- `account.delete` / `account.export` — silme ve taşınabilirlik talebinin yerine
  getirildiğinin kaydı. Silmenin kaydını silmek, silmenin yapıldığını
  gösterecek hiçbir şey bırakmaz.
- `contributor_terms.accepted` — fikrî hak zinciri
  ([`legal/contributor-terms-in-app.md`](legal/contributor-terms-in-app.md)).
  Asıl kanıt `ContributorTermsAcceptance` satırı; bu onun çapraz kontrolü.

Satırı tutmak, üstündeki her şeyi tutmak değildir: aynı sınırdan sonra bu
satırların `ip` ve `userAgent` alanları **boşaltılır**. Geriye kim/ne/ne zaman
kalır, ağ kimliklendiricileri kalmaz. (Bu aynı zamanda kayıt defterinin
"silmeyen girdi" yeteneğinin ürün içindeki ilk örneği.)

### Kayıt defteri sözleşmesi — yeni bir tablo nasıl eklenir

Üründe **tek bir saklama zamanlaması** var: kuyruk işi `retention.prune` (`src/lib/jobs/schedules.ts`, #1677), her gün
03:20 UTC. İkinci bir temizlik işi, ikinci bir zamanlayıcı ya da ikinci bir
prune modülü açılmıyor. Yeni bir tablo **tek bir `registerRetention()`
çağrısıdır**:

```ts
registerRetention({
  key: 'domainEvent',
  settingKey: 'domainEventRetentionDays',
  defaultDays: 90,
  reason: 'Neden bu süre — bir cümle. Zorunlu.',
  run: async (ctx) => { /* ctx.cutoff, ctx.batchSize, ctx.budget */ return { deleted: n }; },
});
```

Girdi bir **fonksiyondur**, `{ tablo, tarih alanı }` tanımı değil. Bu kapıdan
geçen tabloların hiçbiri düz bir `deleteMany` değil: #1646 okunmamış bildirimi
asla silmiyor ve pencereyi kiracı başına çözüyor, #2056 satırı silmiyor
`deletedForEveryoneAt` ile **maskeliyor**, #1585'in kendi ayrı penceresi var,
#1691 basit ama aynı kapıdan giriyor. Yalnızca `deleteMany` yapabilen bir
tasarım bunların hiçbirini ifade edemezdi.

Üç kural girdiden bağımsız olarak koşucunun garantisi:

1. **Toplu silme zorunlu.** `pruneInBatches()` önce kimlikleri seçer, sonra
   yalnızca o kimliklerle siler. Bir yıl boyunca temizlenmemiş bir tabloya tek
   bir `DELETE ... WHERE createdAt < ?` atmak, ifade süresince eşleşen her satırı
   kilitler ve o tabloya yazan herkesi arkasına dizer — bu iş tam olarak bunu
   önlemek için var. Varsayılan parti 500 satır.
2. **Koşu başına tavan.** Girdi başına 50.000 satır. 500 binlik bir birikim tek
   bir sabah yerine on gecede erir; girdi `capped: true` döndürdüğü için operatör
   "hâlâ yetişiyor" ile "temiz" arasındaki farkı görür.
3. **Bir girdinin patlaması koşuyu durdurmaz.** Hata yakalanır, kaydedilir ve
   diğerleri çalışır. İlk hatada duran bir temizlik işi, diğer dört tabloyu
   sessizce temizlemeyi bırakır ve belirtisi "satırların yavaşça yok olmaması"
   olduğu için kimse fark etmez.

### Görünürlük

Her koşu tek bir `retention.pruned` `ActivityLog` satırı bırakır; `detail`
alanında tablo başına sayılar durur (`pageView=340 job=88 (1.2s)`). Sütun
`VARCHAR(191)` olduğu için satır bu sınıra göre kısaltılır — taşan bir değer
P2000 ile **tüm** kaydı düşürürdü (#1268). Bu satır da ayrıcalıklı değil:
`ActivityLog` penceresine tabi ve kanıt listesinde değil, yani bir yıl sonra iş
kendi eski makbuzlarını da siliyor.

Aynı sayılar `/api/health?jobs=1` yanıtında `retention` altında görünüyor
(#1674'ün kuyruk sayaçlarıyla aynı kapı: gerçek bir `HEALTH_TOKEN` ya da ADMIN
oturumu; anonim çağrı için tek sorgu bile çalışmıyor). Oradaki asıl soru "kaç
satır silindi" değil, **"iş çalıştı mı"**: durmuş bir temizlik işiyle silecek
şeyi olmayan bir temizlik işi aynı görünür (ikisi de sıfır satır siler) ve
aradaki fark, söz verdiğimiz halde hâlâ tuttuğumuz kişisel veridir. `ageHours`
bu ikisini ayırır.

Elle çalıştırmak: `GET /api/cron?job=retention` (ADMIN). Toplu "hepsini
çalıştır" çağrısının **içinde değil** — geri alınamaz iş, istenmeyi hak eder.

### Sahipsiz başvuru hesapları (#1780)

**Kural, tek cümleyle:** genel başvuru bağlantısının açtığı, mentorun
reddettiği, hiç giriş yapılmamış ve başka hiçbir yaşam belirtisi taşımayan bir
mentee hesabı, karardan **90 gün** sonra (`orphanApplicantGraceDays`) otomatik
olarak **anonimleştirilir** — silinmez.

Kuralın tek kaynağı [`src/lib/orphanApplicant.ts`](../src/lib/orphanApplicant.ts);
gerekçesi ve her istisnası o dosyanın başlığında yazılı. Buradaki üç sınır
tartışmaya kapalıdır:

1. **Silme değil, anonimleştirme.** Kapanmış bir dönemin huni sayıları, raporu
   üç ay sonra yeniden açan yöneticinin altında değişmemeli. Satır ve reddedilmiş
   `MentorshipRequest` kalır; giden şey kişisel veridir. İşi
   [`src/lib/accountErasure.ts`](../src/lib/accountErasure.ts)'in
   `anonymizeUser()` fonksiyonu yapar — **ikinci bir silme yolu yok**, yönetici
   düğmesi de aynı fonksiyonu çağırır.
2. **Önce kuru koşu.** Otomatik ve geri alınamaz bir iş, önce görülebilmelidir:
   `/admin/retention` sayfası her sahipsiz hesabı, başvuru tarihini, reddeden
   mentoru ve **kaç gün kaldığını** listeler; sayfa ile gece koşusu aynı
   `orphanApplicantWhere()` fonksiyonunu okur, dolayısıyla listelenen ile alınan
   ayrışamaz. Yönetici o listeden hesabı hemen silebilir ya da (karar yanlışsa)
   şifre belirleme bağlantısını yollayıp hesabı kurtarabilir. **Kurtarma
   gerçekten kurtarır:** açık (kullanılmamış ve süresi dolmamış) bir şifre
   bağlantısı olan hesabı gece koşusu almaz — bağlantı yaşadığı sürece (ilk
   şifre bağlantısında 7 gün) geri sayım uzar ve satırın altında "Açık bir şifre
   bağlantısı var — süresi dolana kadar temizlik bekler" notu görünür. Bu kural olmadan koşu, hesabı anonimleştirirken
   `anonymizeUser()` az önce yollanan bağlantıyı da silerdi; başvuran ertesi gün
   ölü bir bağlantıya tıklardı. Erteler, iptal etmez: kimsenin tıklamadığı bir
   bağlantı terk edilmiş bir hesabı sonsuza kadar ayakta tutmamalı, yeniden
   göndermek ise tek tık.
   Bir koşuda en fazla **200 hesap** anonimleştirilir (en eskiden başlayarak);
   ilk koşuda biriken bir liste varsa sayfa bunu ayrıca söyler, çünkü "800
   hesap bu gece gidecek" ile "bu gece 200'ü gidecek" aynı cümle değildir.
3. **Her yaşam belirtisi hesabı kuralın dışına çıkarır.** Rıza kaydı, etiket,
   yüklenmiş CV veya belge, destek talebi, şirket ilgisi, mülakat talebi, proje
   üyeliği, açılmış bir konuşma, başlamış onboarding, bekleyen/onaylanmış bir
   başvuru, herhangi bir mentorluk ilişkisi, doğrulanmış e-posta, bir kez bile
   giriş — tek biri yeter. Şüpheli durum hesabın **lehine** çözülür.

Bu hesaplar neden mevcut saklama incelemesine düşmüyordu: o inceleme
`User.consentAt` üzerine kuruluydu ve bir başvuru hesabında `consentAt` hiç
oluşmuyor. Yani sonsuza kadar tutulan, hiçbir kuyrukta görünmeyen kişisel
veriydi — saklama sınırı ihlali (GDPR m. 5(1)(e) / KVKK m. 4).

Başvuran ya da adına hesap açılan kişi geri gelirse rıza, ilk parola ekranında alınır
(`consentDueFor()`, `src/lib/firstUseConsent.ts`); o andan sonra olağan saklama incelemesi geçerlidir.

Denetim izi: koşu, ortak `retention.pruned` satırına ek olarak kendi
`retention.orphanApplicants` `ActivityLog` satırını bırakır (kaç hesap
anonimleştirildi, kaçı hata verdi, hangi gün penceresiyle) — üründe bir kişinin
verisini kendiliğinden silen tek iş bu olduğu için "hangi gece gitti?" sorusunun
tek başına cevaplanabilmesi gerekiyor.

### Product-update interest records (#1406)

`Subscriber` is an organisation-scoped consent record without a User account.
Organisation admins alone can list/export it. The retention registry removes
unconfirmed requests after seven days and confirmed/withdrawn records after
365 days from signup. Mail authorization fails closed on missing or expired rows.
Account erasure deletes tenant/address-matched Subscriber rows, including their
referrer; unaffiliated contacts can request operator deletion by tenant/address.
See [interest-signup.md](interest-signup.md) for the token and delivery boundaries.

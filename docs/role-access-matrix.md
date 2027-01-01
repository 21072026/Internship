# Rol-erişim matrisi / Role access matrix

Bu doküman, her rolün hangi veriyi görebildiğini tek yerde tanımlar. Kaynak kod
karşılığı: [`src/lib/authzScope.ts`](../src/lib/authzScope.ts). Kod ile bu tablo
ayrışırsa **kod doğrudur** — tabloyu güncelleyin.

İlgili: epic [#814](https://github.com/21072026/Internship/issues/814), story
[#831](https://github.com/21072026/Internship/issues/831), denetim playbook'u
[`security-audit-playbook.md`](security-audit-playbook.md). MARKETING dikeyinin
firma kaynağı: story [#2396](https://github.com/21072026/Internship/issues/2396)
(aşağıda kendi bölümü var).

## Neden fail-closed / Why fail-closed

Route'lar kapsamı "tanıdığım rolü filtrele" mantığıyla kuruyordu:

```ts
if (role === 'MENTOR')      where.relation = { mentorId: self };
else if (role === 'MENTEE') where.relation = { menteeId: self };
// else YOK → COMPANY, SOURCE ve sonradan eklenen her rol filtresiz sorgu çalıştırır
```

`else` dalı olmadığı için, zincirin adını anmadığı rol boş bir `where` ile
devam ediyor ve **ADMIN görünürlüğü** alıyordu. Bu "allowlist-by-omission"
deseni, `COMPANY` ve `SOURCE` rolleri eklendiğinde sessizce yetki yükseltmesine
dönüştü ([#847](https://github.com/21072026/Internship/issues/847),
[#848](https://github.com/21072026/Internship/issues/848)).

Bugünkü kural: **kapsamı tanımlı olmayan rol reddedilir.**

```mermaid
flowchart TD
  R[İstek] --> SW["scopeForRole(user, resource)"]
  SW --> K{rol için builder var mı?}
  K -- evet --> F[kapsanmış where] --> Q[(Prisma)]
  K -- hayır --> D403["403 Forbidden<br/>+ authz.scope_denied (warning)"]
  style D403 fill:#ddffdd,stroke:#0e8a16,stroke-width:2px
```

`schema.prisma`'daki `Role` enum'una yeni bir rol eklemek, `authzScope.ts`'e
builder eklenmediği sürece o role **erişim vermez** — sessizce genişletmek
artık mümkün değil.

## Kapsanan kaynaklar / Scoped resources

`scopeForRole(user, resource)` üç kaynak tanıyor: `relation`, `project` ve
`company`. `{}` = kasıtlı olarak kapsamsız; `—` = builder yok, yani **403**.

### `relation` — `MentorshipRelation` ve üzerinden erişilen her şey

`GET /api/mentorship`, `GET /api/interactions`

| Rol | Kapsam | Gerekçe |
|---|---|---|
| `ADMIN` | `{}` (tümü) | Tenant'ın tamamı tasarım gereği |
| `MENTOR` | `mentorId = self` **veya** `menteeId = self` | Kendi mentilerini takip eder; aynı kişi başka bir ilişkide menti olabilir ([#1141](https://github.com/21072026/Internship/issues/1141)) |
| `MENTEE` | `menteeId = self` **veya** `mentorId = self` | Kendi ilişkisi (iki yön, aynı gerekçe) |
| `COMPANY` | `companyId = self.companyId ?? '__none__'` | Salt-okunur; yalnız kendi şirketine atanmış ilişkiler |
| `SOURCE` | `mentee.sourceId = <kendi sourceId'si> ?? '__none__'` | Yalnız kendi yönlendirdiği adaylar |
| diğer | — | 403 |

`companyId`/`sourceId` boşsa `'__none__'` sentinel'i devreye girer: hiçbir cuid
ile eşleşmediği için sonuç kümesi **boş** olur. Bu önemli — şirketi atanmamış
bir `COMPANY` hesabı "filtre yok" değil "hiçbir şey" görmeli.

### `project` — `Project`

`GET /api/projects`

| Rol | Kapsam | Gerekçe |
|---|---|---|
| `ADMIN` | `{}` (tümü) | |
| `MENTOR` | sahibi **veya** üyesi olduğu projeler | [#617](https://github.com/21072026/Internship/issues/617) / [#619](https://github.com/21072026/Internship/issues/619) |
| `MENTEE` | `isPublic = true` | Yalnız açık vitrin |
| `COMPANY` | `ownerCompanyId = self.companyId ?? '__none__'` | Kendi şirketinin projeleri |
| `SOURCE` | `isPublic = true` | Kendine ait proje akışı yok; menti ile aynı vitrin |
| diğer | — | 403 |

Vitrin rolleri (`MENTEE`, `SOURCE`) için yanıt ayrıca **PII'dan arındırılıyor**:
üye ve ilişki isimleri çıkarılıp yalnız sayı bırakılıyor.

**Her rol için kapsam ayrıca çağıranın kiracısıyla `AND`'lenir** (#2622,
`tenantWhere(session)`): `MT_ENFORCE_ISOLATION` kapalıyken ADMIN'in `{}`'i
**bütün kiracıların** projelerini, menti/kaynağın `isPublic`'i bütün kiracıların
açık projelerini listeliyordu. Kiracılar arası açık vitrin `/projects`'tir (anonim,
dikey başına), bu liste değil.

`/api/projects/[id]` ve altındaki `members`, `join-requests`, `task-templates`,
`tasks` uçlarının **hepsi** önce `projectInCallerTenant()`'e sorar
(`src/lib/projectAccess.ts`): başka kiracının projesi **yok bir proje ile aynı
404**'ü alır — `canViewProject`/`isProjectOwner`/`canManageProject` her ADMIN'e
`true` dediği için bu kontrol olmadan başka kiracının admini projeyi okuyor,
düzenliyor, siliyor, ekibini/katılma isteklerini/hedeflerini yönetiyordu.
Ayrıca: `members` POST eklenecek kullanıcıyı, `resolveOwner()` sahip
kullanıcıyı/firmayı çağıranın kiracısında çözer (yoksa 400); `POST /api/projects`
`orgId`'yi elle damgalar (bayrak kapalıyken middleware damgalamaz, NULL-org proje
varsayılan org'undur). `/projects/[id]` sayfası başka kiracıdan oturum açmış
ziyaretçiyi **anonim** gibi okur: açık projede vitrin kartı, gerisinde 404.
`/api/project-tasks/[taskId]` zaten `inCallerTenant` ile korunuyordu.

### Takvim — `GET /api/calendar-events` (#2005)

Rol listesi açıkça yazılı (`CALENDAR_ROLES`); listede olmayan rol **401** alır,
menti dalına düşüp "şans eseri boş" görmez.

| Rol | Kapsam |
|---|---|
| `ADMIN` | Kiracının tüm toplantıları, son tarihleri, kayıtlı toplantıları, serileri |
| `MENTOR` | `mentorId = self` ilişkileri + üyesi olduğu projelerin serileri |
| `MENTEE` | `menteeId = self` ilişkisi + üyesi olduğu projelerin serileri |
| `COMPANY` | Yalnız **kendi mülakat taleplerinden** planlanan toplantılar (`interviewRequestActorWhere()`'in COMPANY dalı, kiracı içinde); mentor↔menti toplantısı, son tarih, kayıt, seri **yok**. `companyId` boşsa boş liste |
| diğer (`SOURCE`, …) | — (401) |

## MARKETING dikeyi / `company` kaynağı — `Company`

Story [#2396](https://github.com/21072026/Internship/issues/2396); karar
[#2429](https://github.com/21072026/Internship/issues/2429), builder
[#2430](https://github.com/21072026/Internship/issues/2430), uygulama
[#2431](https://github.com/21072026/Internship/issues/2431), fixture
[#2432](https://github.com/21072026/Internship/issues/2432).

`Company`, INTERNSHIP'te partner firma kaydı, MARKETING'de ise **müşteri
defterinin kendisi** (account master; funnel kaydı `MentorshipRelation`'ın
`companyId`'si). `#2431` öncesinde `GET /api/companies` ve
`GET /api/companies/[id]` yalnızca `if (!session)` kontrol ediyordu — yani
**oturum açmış her rol** tenant'taki bütün firmaları `contactEmail` ve adresle
birlikte okuyordu. Fail-closed gerekçesi yukarıdaki bölümdedir; burada yalnızca
kararlar var.

### İki ayrı katman — karıştırmayın

| Katman | Sorusu | Kaynak | Kimin üzerinden karar verir |
|---|---|---|---|
| **Yetenek (capability)** | *Bu tenant'ın ürününde bu modül var mı?* | [`verticals.ts`](../src/lib/verticals.ts) + [`capabilityGate.ts`](../src/lib/capabilityGate.ts) (`requireCapability`) | Aktörün **org'unun dikeyi** (INTERNSHIP = hepsi; MARKETING = `companies`, `pipeline`, `messaging`, `documents`) |
| **Rol kapsamı (bu matris)** | *Modül varsa, bu kullanıcı hangi satırları görür?* | [`authzScope.ts`](../src/lib/authzScope.ts) `scopeForRole(user, 'company')` | Aktörün **rolü** ve kimliği |

Yetenek katmanı modülü **tenant** için açar ya da kapatır; kapsam katmanı açık
modülün içinde **satırları** süzer. MARKETING'de `companies` yeteneği açık
olduğu için firma okuma yolu vardır — kimin *hangi* firmaları okuyacağını
yalnızca aşağıdaki tablo söyler. Birinin kararı diğerini asla ima etmez.

### Rol enum'u donuktur

`Role` = `ADMIN | MENTOR | MENTEE | COMPANY | SOURCE`
(`prisma/schema.prisma`). MARKETING için `MARKETER`/`MANAGER` gibi **yeni rol
eklenmez**; devralınan backlog'un "bir marketer yalnız kendi müşterilerini mi
görür?" sorusu bu repoda **"MENTOR yalnız ilişkili firmalarını mı görür?"**
olarak yeniden yazılır. Beş rolün tamamı için karar aşağıdadır — tanımsız hücre
yoktur.

### `company` — `Company`

`GET /api/companies`, `GET /api/companies/[id]` ve firmayı dolaylı okuyan uçlar
(bkz. sonraki tablo).

| Rol | Kapsam | Gerekçe |
|---|---|---|
| `ADMIN` | `{}` (tümü) | Tenant'ın tamamı tasarım gereği; admin ekranları bayt-bayt aynı kalır |
| `MENTOR` | `mentorships.some(mentorId = self ∨ menteeId = self)` | Yalnız **kendi adının geçtiği** bir ilişki üzerinden ulaştığı firmalar — `relation` kapsamının aynası ([#1141](https://github.com/21072026/Internship/issues/1141)). "Aday yerleştirebileceğim firmalar" değil. Bugün mentor ekranlarında çağıran yok; karar ileride bir ekran açıldığında geçerli olacak sınırdır |
| `MENTEE` | — (**403**) | INTERNSHIP'te menti "kendi" firmasına `/api/mentorship` üzerinden zaten ulaşır (ilişki yükü firmayı taşır); MARKETING'de MENTEE satırı lead'in **muhatabıdır**, operatör değil. Hiçbir sevk edilmiş ekran menti olarak `/api/companies` çağırmıyor (tek admin-dışı çağıran `ProjectForm`, `showOwnerPicker={isAdmin}` arkasında). Tüketicisi olmayan bir kapsam tanımlanmaz |
| `COMPANY` | `id = self.companyId ?? '__none__'` | Yalnız kendi hesabı; atanmamış hesap **hiçbir şey görmez**, her şeyi değil |
| `SOURCE` | — (**403**) | Aday yönlendirir; müşteri defteriyle işi yok, ekranı yok |
| diğer | — | 403 |

**`'__none__'` yerine 403 neden?** `{ id: '__none__' }` da (200 + boş liste)
mümkündü. Boş liste "firma yok" diye okunur, 403 "sana göre değil" diye; ve
`logScopeDenial()` sayesinde bir istemci günün birinde sormaya başlarsa
`ActivityLog`'da `authz.scope_denied` satırı olarak **görünür** olur — sessizce
`[]` almaz.

**403 ile 404 ayrımı** (devralınan "her zaman 404" kuralı *taşınmadı*):

- kapsamı **tanımsız** rol → `logScopeDenial()` + **403** — mevcut konvansiyon
  (`authzScope.ts` başlığı, `e2e/authz-idor.spec.ts`);
- tanımlı kapsamın **dışında** kalan id → **404**, var olmayan id ile aynı yanıt;
  detay ucu yabancı satır hakkında hiçbir şey doğrulamaz. Liste ucunda aynı satır
  yalnızca **yoktur**.

Detay ucundaki iç içe `mentorships` (menti ad + e-posta) firmayla birlikte
**gelmez**; `relation` kapsamına tabidir. Bir firmaya tek ilişki üzerinden
ulaşan mentor o firmadaki *diğer* mentorların mentilerini okuyamaz. `ADMIN`'in
`{}`'i ve `COMPANY`'nin `companyId = own` kapsamı yükü olduğu gibi bırakır.

Aynı kural **liste** ucundaki `_count.mentorships` için de geçerlidir: satırları
kapsamlayıp toplamı kapsamlamamak, mentora o firmadaki *bütün* ilişkilerin
adedini söylerdi. Sayaç da `relation` kapsamından geçer; `ADMIN`'in boş kapsamı
sayacı filtresiz bırakır, yani admin sorgusu bayt-bayt aynı kalır.

### Firmayı dolaylı okuyan uçlar

İki grep birlikte (2026-09-22) — **ikisi de gerekli**: `grep prisma.company.find
src/` firmayı id ile arayan yolları bulur, ama bir ilişkiye/teklife takılı
`include` ile okunan firmayı **bulmaz**; onun için
`grep -rE "company: (true|\{)" src/` gerekir. İlk denemede yalnızca birincisi
çalıştırıldı ve `/api/mentorship/[id]`'nin `company: true`'su gözden kaçtı.
Aşağıdakilerin tamamı ya bu kapsamı kullanır ya da zaten fail-closed bir
desenle yazılmıştır:

| Uç / modül | Desen | Not |
|---|---|---|
| `GET /api/companies`, `GET /api/companies/[id]` | `scopeForRole(user, 'company')` | Bu matris |
| `GET /api/companies/[id]/export` | yalnız `ADMIN` (taklit edilmemiş) + `scopeForRole(user, 'company')` + elle `withinTenant(…, tenantWhere(session))` | Firmanın tüm kaydı tek JSON dosyası ([#2435](https://github.com/21072026/Internship/issues/2435)); aşağıda § Tek dosya |
| `GET /api/requisitions` (yükteki firma seçici) | `scopeForRole(user, 'company')` | Route girişte `ADMIN`/`COMPANY` dışını 403'lüyor; elle yazılmış `role === 'COMPANY'` filtresi kapsam builder'ıyla değiştirildi |
| `POST /api/requisitions`, `/api/company/interests`, `/api/company/*` | girişte rol allowlist'i + `companyId = session.user.companyId` | Firma id'si oturumdan gelir, gövdeden değil |
| `/api/search` firma dalı | `role === 'ADMIN'` ternary'si | Diğer roller `[]` |
| `/api/search` satış dalı (#4143) | `hasSalesSurface()`: satış temsilcisi, ya da `?surface=sales` isteyen ADMIN | Ad/hesap araması ekip okumasını (`salesTeamReadAllowed`) izler, e-posta/telefon yalnız kendi defterinde eşleşir; yanıtta adres yok |
| `/api/mentorship` (liste), `/api/mentorship/[id]`, `/api/offers*`, `/api/interview-requests`, `/api/requisitions/[id]`, `/api/candidates`, `/api/users/[id]`, `/api/account/export` | satırın kendi kapsamı + `include: { company: { select: … } }` | Firma **id ile aranmıyor**; zaten çağırana ait bir satırdan (ilişki, teklif, talep) geçilerek okunuyor. Seçilen kolonlar dar: `{ id, name }` (offers, interview-requests, requisitions/[id], candidates), `{ name }` (account/export), `{ id, name, industry }` (mentorship listesi, mentorship/[id], users/[id]). **`contactEmail`/`address`/`description`/`quota` bu uçlardan çıkmaz.** Bu yüzden `company` kapsamı değil, satırın kendi kapsamı doğru katmandır |
| `/api/mentorship/[id]` — **düzeltilmiş geçmiş** | — | Bu uç #2431'e kadar `company: true` idi: ilişkinin MENTOR'u ve MENTEE'si **bütün** Company skalerlerini (`contactEmail`, `address`, `description`, `quota`) okuyordu. Bu PR'ın ilk hâli tabloyu yanlış yazıp uca "yalnızca `id`+`name`" demişti; inceleme yakaladı. Uç artık `{ id, name, industry }` seçiyor — payload'ın üç tüketicisi (`admin/candidates/[id]`, `mentor/mentees/[id]`, iki pano) zaten yalnızca bu üçünü okuyordu |
| `/portal/journey` (sunucu bileşeni, uç değil) | `menteeRelationWhere(menteeId)` — menti **kendi** ilişkisi | Tek kalan `company: true`. Menti kendi yerleştiği firmanın `name`/`industry`/`contactEmail`/`description` alanlarını ekranda görür; bu **bilinçli bir ürün kararıdır** (staj yerinin muhatabı), API üzerinden ham satır dönüşü değil. Kapsam katmanı burada ilişkinin kendisidir: menti başka hiçbir firmaya ulaşamaz |
| `GET /api/candidates/[id]/hiring` (aday kartı "İşe alım", #1398) | başvurular `visibleApplicationsWhere()`, mülakat talepleri `interviewRequestActorWhere()`, ilgiler ADMIN → org'un firmaları / COMPANY → kendi `companyId`'si / MENTOR → aktif mentisi | MENTEE ve diğer roller **403** (`PASS` adaya hiçbir yoldan gitmez). Görülemeyen aday — başka org, MENTOR'un aktif mentisi değil, COMPANY'nin hiçbir satırı/ilişkisi yok — **404**. Firmanın serbest notu yalnız ADMIN'e ve notu yazan firmaya döner, MENTOR'a değil |
| `/api/admin/*` | `ADMIN` allowlist'i | |
| `resolveOwner()` ([`projectAccess.ts`](../src/lib/projectAccess.ts)) | yalnız admin'in sahip seçicisinden çağrılır; varlık kontrolü, veri döndürmez | |
| `/api/register`, `companyProvisioning.ts`, `emailService.ts` cron'u | oturumsuz | Kapsam katmanının konusu değil; tenant bağlamını kendileri geçer |

Yeni bir firma okuma yolu açan, bu tabloya satır ekler **ve** kapsamı
`scopeForRole(user, 'company')`'den alır — ikinci bir `if (role === …)` zinciri
yazmaz.

### Kim okudu? — `company.view` erişim kaydı

[#2433](https://github.com/21072026/Internship/issues/2433). `GET
/api/companies/[id]` başarılı bir okumada `ActivityLog`'a bir `company.view`
satırı yazar (`actorId`, `actorEmail`, `targetType: 'company'`, `targetId`,
`ip`, `userAgent`). Ayrı bir `AccessLog` tablosu **yok**: yazma yolu
`logActivity()`, saklama `activityLogRetentionDays` (365 gün,
[`pii-access-lifecycle.md`](pii-access-lifecycle.md)), görüntüleme
`/admin/activity` (eylem filtresi `company.view`; firma `targetId` ile bulunur).

**Neyin kaydı tutulur, neyin tutulmaz — tam olarak:**

- **Kaydedilir:** bir firmayı *açmak*. Üründe bunun tek yolu `/admin/companies`
  üzerindeki düzenleme penceresidir ve pencere formunu tıklandığı sayfalı liste
  satırından değil, `GET /api/companies/[id]`'den doldurur — okuma kaydın
  yazıldığı yerden geçer. Okuma başarısız olursa form açılmaz (liste satırına
  sessizce düşmek, kaydı olmayan bir açılış olurdu). Aynı rotayı doğrudan
  çağıran her istemci (API, betik) de aynı satırı yazar.
- **Kaydedilmez:** listeye göz atmak. `GET /api/companies` (sayfalı ızgara,
  `all=1` seçiciler) aynı kolonları döndürür ama satır yazmaz — 24 kartlık bir
  sayfa bir "açılış" değil, ve her sayfa görüntülemesi için 24 satır, aradığınız
  okumayı gömerdi. "Kim hangi firmayı açtı?" yanıtlanır; "kimin ekranında hangi
  firma listelendi?" yanıtlanmaz.

- **404 yazmaz** (okunan bir şey yok); **403** zaten `authz.scope_denied`
  satırını yazmıştır.
- **Gerçek okuyucu yazılır.** Taklit (impersonation) sırasında oturum
  kullanıcınındır ama okuyan admindir: satır `actorId`/`actorEmail` olarak
  **admini** taşır (`impersonate.stop` ile aynı düzen), `detail` = `as
  <userId>`. Kullanıcıya yazılsaydı son etkinlik tarihini ilerletir, kendi
  akışında yapmadığı bir okuma gösterir ve adminin e-postasıyla yapılan bir
  aramada görünmezdi (pageview takibi de bu yüzden taklitte yazmaz).
- **`detail`'de firma adı yok.** `ActivityLog`'un `orgId`'si yok ve
  `/admin/activity` kiracıya göre süzülmüyor ([#543](https://github.com/21072026/Internship/issues/543));
  firma adı orada, bir kiracının müşteri listesini diğer kiracıların
  adminlerine gösterirdi. `targetId` kaydı zaten tanımlar.
- **Kısa pencerede tekrar = tek satır.** Aynı eylem, aynı okuyucu, aynı firma,
  aynı `detail` ve aynı **IP** için `viewLogWindowMinutes` (varsayılan 15 dk)
  içinde ikinci satır yazılmaz. Farklı bir IP'den okuma yeni bir olgudur ve
  ayrı satırdır; adminin kendi okuması ile taklit ettiği hesap üzerinden
  yaptığı okuma `detail` sayesinde birleşmez.
- **Kayıt asla kapatılamaz:** `0` = her okuma satır; bir günü aşan değer bir
  güne kırpılır; boş/bozuk değer 15'e düşer, "hiç yazma"ya değil. Ayar, saklama
  pencereleri gibi `PUT /api/admin/settings` ile yazılır, formda yoktur.
- **Hata sayfayı kırmaz:** ayar okunamazsa varsayılan, tekrar kontrolü
  başarısız olursa satır **yazılır** (bir kopya, iz bırakmayan bir okumadan
  ucuzdur), yazma hatası `logActivity()` içinde yutulur. Bastırma en iyi
  çabadır: eşzamanlı iki istek ikisi de yazabilir — tam garanti bir şema
  değişikliği (unique kısıt) gerektirirdi.

Kural bağımlılıksız [`src/lib/viewLogRule.ts`](../src/lib/viewLogRule.ts)'te
(birim testi `scripts/test/view-log-rule.test.mjs`); Prisma'ya değen yarısı
`logViewActivity()` ([`src/lib/activity.ts`](../src/lib/activity.ts)). Başka bir
kaydın okunmasını loglamak isteyen aynı fonksiyonu çağırır — ikinci bir log
yolu açmaz.

### Tek dosya — firma dışa aktarımı (`company.export`)

[#2435](https://github.com/21072026/Internship/issues/2435). "Bende ne var?"
diye soran bir müşteriye ya da devredilen bir hesaba, o firmaya ait her şey
tek JSON dosyasında verilir: `GET /api/companies/[id]/export`, `/admin/companies`
kartındaki indirme düğmesi. Şekli `/api/account/export` (GDPR öz-hizmet)
örnek alır: tek GET, `Content-Disposition: attachment`, `Cache-Control:
no-store`, tek denetim satırı. **Yeni tablo yok.**

- **Kim:** yalnız `ADMIN`, taklit edilmemiş oturumla. Firmayı *okuyabilen*
  MENTOR ve COMPANY bile **403** + `authz.scope_denied` alır (hedef = route
  deseni, id değil). Neden rol başına daraltılmış bir dosya değil: her bölümün
  her kolonunu her okuma ucuna karşı yeniden kanıtlamak gerekirdi — ilk taslak
  COMPANY okuyucusuna, `GET /api/offers`'ın ona göstermediği DRAFT teklifleri
  ve `compensationNote`'u veriyordu.
- **Hangi firma:** detay okumasıyla aynı sınır, dosya okumadan geniş olamaz —
  `scopeForRole(user, 'company')` **ve** bayraktan bağımsız
  `withinTenant(…, tenantWhere(session))` (#2542, `src/lib/tenantFilter.ts` —
  detay okumasının çağırdığı aynı kural; `assertSameOrg` `MT_ENFORCE_ISOLATION`
  kapalıyken no-op olduğu için bugün tek başına koruma sağlamaz). Başka org'un firması, olmayan bir id ile aynı **404**'ü alır.
- **İçerik:** `company`, `needs`, `requisitions`, `offers` (bu firmayı adlandıran
  ya da firmasız olup bu firmanın bir ilişkisinde duran; **başka** firmayı
  adlandıran teklif o firmanındır), `interests`, `inquiries` (bu firmaya
  dönüştürülen `CompanyInquiry`), `relations` (`relation` kapsamından; kişiler
  yalnız `id`/`fullName`/`email`), `interactions` (`InteractionLog`),
  `statusChanges`. Bilinçli olarak dışarıda: `placements`, `usage`, firma
  kullanıcı hesapları (her birinin kendi `/api/account/export`'u var) ve
  diğer ilişkiler — eklemek bu listenin kararıdır, bir `include`'un yan etkisi
  değil.
- **Denetim:** sunulan her dosya `logActivity()` ile bir `company.export`
  satırı yazar; tekrar bastırması **yok** (ikinci indirme ikinci kopyadır).
  `detail`'de firma adı yok (`company.view` ile aynı gerekçe). 404 yazmaz.

Sabitleyen: `e2e/company-export.spec.ts` ve `e2e/fixtures/authz-matrix.ts`.

## Admin kademeleri / Admin tiers (role × adminLevel × scope)

`role` hâlâ **kim** olduğunu söyler (ADMIN | MENTOR | MENTEE | COMPANY | SOURCE)
ve `Role` enum'u donuktur (aşağıda). Bir ADMIN'in **ne kadar** yetkili olduğu ayrı,
eklemeli bir eksendir (#1567, story #1565):

| Eksen | Nerede | Değerler | Kaynak |
|---|---|---|---|
| Rol | `User.role` | ADMIN · MENTOR · MENTEE · COMPANY · SOURCE | JWT + DB |
| Platform | `User.isSuperAdmin` | true / false — **dünya başına** ([`docs/worlds.md`](worlds.md)) | her istekte DB ([`superAdmin.ts`](../src/lib/superAdmin.ts)) |
| Admin kademesi | `User.adminLevel` (nullable) | `ORG_ADMIN` · `PROGRAM_ADMIN` · `OBSERVER` | DB |
| Kapsam | `AdminScopeGrant` satırları (`orgId`, `cohortId?`, `companyId?`) | bir programa / firmaya devredilmiş yetki | DB, `TENANT_MODELS`'te |

| Kademe | İçerik | Kapsam |
|---|---|---|
| `isSuperAdmin` (platform) | org'lar, SSO, planlar, platform anahtarları — yalnız kendi dünyasında | dünya |
| `ORG_ADMIN` | bugünkü ADMIN: kendi tenant'ındaki her şey | org |
| `PROGRAM_ADMIN` | org admin'inin işleri, ama yalnız grant'lerinin adlandırdığı programlar/firmalar | grant'ler — **grant yoksa hiçbir şey** |
| `OBSERVER` | yalnız okuma (`*.read`) — yazma, taklit, silme yok | org (grant'ler okunmaz) |

Kurallar:

- `AdminLevel`'de **SUPER_ADMIN değeri yok**, bilerek. Platform operatörü zaten
  `isSuperAdmin`'dir: her istekte veritabanından ve dünyasına kilitli okunur. Aynı
  gücü ikinci bir kolonda tutmak ikinci bir doğruluk kaynağı olurdu (ve 12 saatlik
  JWT'de bayat kalabilirdi). Enum'a değer **eklemek** eklemelidir; çıkarmak değil —
  değer, ona ihtiyaç duyan iş gelene kadar bekler.
- Kademe yalnız `role = 'ADMIN'` için anlamlıdır; başka bir rolde kolon ne derse
  desin yetki vermez.
- `PROGRAM_ADMIN`'in sıfır grant'i **ret** demektir, "her şey" değil — `NO_MATCH`
  ile aynı fail-closed kural.
- Deploy'daki `prisma/backfill-admin-level.mjs` kademesi boş her ADMIN'e
  `ORG_ADMIN` yazar (rolün zaten taşıdığı güç); dolu bir kademeye dokunmaz, yani
  daraltılmış bir admin'i asla geri genişletmez.
- **`OBSERVER`'ın yazması tek yerde reddedilir**: `src/middleware.ts`, yolu
  `src/lib/readOnlyTierRule.ts`'te açık sayılmayan her yazmayı 403 `permission_denied` ile
  keser ve denetim satırını `/api/account/read-only-refusal` yazar. Açık olanlar: kişinin
  kendi hesabı, herkese açık kapılar, `admin` (her rotası izin katmanına sorar) ve kararı
  rotada verilen kendi yapılacakları ile kendi konuşmaları (`onlyReads()`,
  `src/lib/programReach.ts`). Yeni bir yazma rotası kendiliğinden kapalıdır. Kademe JWT'den
  okunur; bu güvenlidir, çünkü kademe değişikliği kişinin bütün oturumlarını kapatır.
- Kararı veren katman `src/lib/authz.ts` (#1569): `requirePermission(permission,
  { subject, request })` route guard'ı, `can(actor, permission, subject)` ve kuralın
  saf hali `src/lib/authzRule.ts` (katalog `PERMISSIONS`, kademe tablosu
  `TIER_PERMISSIONS`, birim testli). Route'ların ona taşınması #1571.
- **Karma rotalar** (admin + başka roller, #1571): `requireRoleOrPermission(['MENTOR'], izin, { request })`
  — ADMIN izin kuralından geçer (OBSERVER yazamaz, ret denetlenir), listelenen rol rolüyle geçer,
  diğer herkes 403. Cevaptaki `admin` hangi dalda olunduğunu söyler; "admin tüm org'u görür"
  için `session.user.role` değil o kullanılır. Bir rotanın içindeki tek bir admin dalı için
  `can(await actorFromSession(session), izin, …, session)`.
- **`npm run check:authz`** (CI, #1571): `src/app/api/**/route.*` içinde çağıranın
  rolünü `'ADMIN'` ile karşılaştıran (`session.user.role !== 'ADMIN'`, çıplak
  `role === 'ADMIN'`, `['ADMIN', …].includes(role)`) ya da yerel bir `requireAdmin…`
  yardımcısı tanımlayan her yer sayılır. Henüz taşınmamış olanlar dosya başına
  `scripts/authz-baseline.json`'da `pending` olarak sabittir ve liste **yalnız
  küçülür**: listede olmayan veya sayısı artan dosya kırmızıdır; sayısı düşen dosya
  da `npm run check:authz -- --shrink` ile sayı indirilene kadar kırmızıdır. Rolü
  erişim için değil **veri şekli** için okuyan bir yer `allowed`'a gerekçesiyle girer.

### İzin kapısının arkasındaki uçlar / Routes behind the permission guard

**Her uç kendi iznini adlandırır** (#1571): `/api/admin/*` altındaki her işlem ve
izin katmanından geçen her paylaşılan rota, iç OpenAPI belgesinde (`/admin/api-explorer`,
`GET /api/admin/openapi`) **`x-permission`** alanıyla ve açıklamasındaki "**Permission**"
satırıyla hangi izni sorduğunu söyler — rota dosyasından build anında üretilir, elle
tutulan bir tablo gibi bayatlamaz. `npm run check:openapi` izin adlandırmayan bir
`/api/admin/` işlemini kırar; `npm run check:authz` rol metnine geri dönüşü.

Alan → izin (okuma / yazma). Bir PROGRAM_ADMIN grant'leriyle daraltılmamış hiçbir uçtan
geçemez (subject yok → `unscoped_subject`); bir OBSERVER yalnız sol sütunu tutar.

| Alan | Okuma | Yazma |
|---|---|---|
| Kişiler (`users/**`, adaylar, kaynaklar, yetim başvurular, mentör limitleri, içe aktarma) | `user.read` | `user.write` · `user.erase` · `user.reset_password` · `user.impersonate` · `user.merge` |
| Davetler | `user.read` | `org.invite` |
| Programlar, eşleştirme, journey, kohortlar, mentörlük talepleri | `program.read` | `program.write` · `relation.write` · `pipeline.transition` |
| Firmalar, teklifler, işe alım, talepler, mülakat panelleri | `company.read` | `company.write` |
| Analitik, raporlar, sağlık, SLA, haftalık raporlar, 2FA kapsamı | `analytics.read` | `org.settings.write` (eşik/maliyet, AI üretimi) · `program.write` (SLA onay/erteleme, hatırlatma) |
| Şablonlar ve içerik (formlar, anketler, bültenler, duyurular, beceriler, etiketler …) | `content.read` | `content.write` |
| Posta (log, kuyruk, outbox, bastırma, CRM BCC) | `mail.read` | `mail.write` |
| Destek / güvenlik bildirimleri | `support.read` · `safeguarding.read` | `support.write` · `safeguarding.write` |
| Org ayarları, AI politikası, organizasyonlar, faturalama, planlar | `org.settings.read` | `org.settings.write` · `org.branding.write` |
| Entegrasyonlar (webhook, audit drain, API anahtarı, roster feed, Klaviyo, chat) | `org.integrations.read` | `org.integrations.write` |
| Etkinlik / denetim | `activity.read` · `audit.read` | `audit.export` |

Süper-admin'e özgü uçlar (`organizations` POST, `billing/entitlements`, `plan-requests/[id]`,
`openapi`) kapıda kiracı iznini sorar, ardından mevcut `isSuperAdmin*` kontrolü aynen
çalışır — reddin cevabı (`super_admin_only`, başka dünya için 404) değişmesin diye.
`platform.*` adlarına taşınmaları ayrı bir iş.


| Uç | İzin | ORG_ADMIN | OBSERVER | PROGRAM_ADMIN | MENTOR / MENTEE / COMPANY / SOURCE | Oturumsuz |
|---|---|---|---|---|---|---|
| `GET /api/admin/audit` (`/admin/audit`, #1583) | `audit.read` (listeleme) | ✅ kendi org'u | ✅ kendi org'u | yalnız hedefi grant'lerinin içindeki kişi olan satırlar; **grant yoksa 403** | **403** | 401 |
| `GET /api/requisitions/[id]/matches` (`/admin/requisitions/[id]`, #1401) | `user.read` | ✅ kendi org'unun talebi; yalnız rızalı aday havuzu (`CONSENTING_POOL_WHERE`) | ✅ aynı | **403** (`unscoped_subject` — talebe göre kapsam henüz verilmiyor, fail-closed) | **403** | 401 |
| `GET /api/admin/organizations/[id]/export` (#1584, `docs/tenant-lifecycle.md`) | `org.export` (veya dünyanın süper admini: `platform.org.read`) | ✅ yalnız kendi org'u; başka org **403** | **403** | **403** | **403** | 401 |
| `POST`/`DELETE …/[id]/deletion`, `DELETE /api/admin/organizations/[id]` (#1584, **`TENANT_HARD_DELETE_ENABLED` olmadan hep 403**) | `platform.org.write` | **403** (kendi org'u dahil) | **403** | **403** | **403** | 401 |
| `POST /api/admin/organizations/[id]/rename`, `POST`/`DELETE …/archive` (#1582) | `platform.org.write` | **403** (kendi org'u dahil) | **403** | **403** | **403** | 401 |
| `POST /api/requisitions/[id]/shortlist` (#1401) | `company.write` | ✅ kendi org'u; rızasız aday **409 `no_consent`**, kapalı talep 409 | **403** | **403** | **403** (COMPANY kendi kısa listesini `/api/company/interests` ile yazar) | 401 |

Org her zaman oturumdan gelir; süper-admin de burada yalnız kendi org'unu okur.
Çalıştırılabilir hali: `e2e/admin-audit.spec.ts` (`@smoke`).

### İzin kuralı / The permission rule (`authzRule.ts`)

**`requireCapability()` ile karıştırmayın**: o, `capabilityGate.ts`'teki **dikey**
kapısıdır ("bu modül tenant'ın ürününde var mı?"). Bu katman **kişinin** yetkisini
sorar ve adları bilerek farklıdır: `Permission`, `can()`, `requirePermission()`.

Sırayla, ilk eşleşen kazanır:

| # | Durum | Sonuç (`reason`) |
|---|---|---|
| 1 | Katalogda olmayan izin adı | ret `unknown_permission` |
| 2 | `platform.*` | yalnız **kendi dünyasındaki** org için süper-admin (`isSuperAdminFor` kuralı), taklitte asla — `platform_only` / `impersonating` |
| 3 | Kademe yok (ADMIN değil) | ret `no_tier` |
| 4 | Taklit edilen oturum + okuma olmayan izin | ret `impersonating` |
| 5 | `subject.orgId` ≠ aktörün org'u | ret `cross_tenant` — süper-admin dahil; platform gücü yalnız 2. satırdır |
| 6 | İzin kademenin tablosunda yok | ret `not_in_tier` |
| 7 | `PROGRAM_ADMIN`: grant yok / subject cohort-firma adlandırmıyor / grant kapsamıyor | ret `no_scope` / `unscoped_subject` / `outside_scope` |
| 7b | `PROGRAM_ADMIN` + `listing: true` (tek bir subject yok) ve en az bir grant | izin — **route satırları grant'lere daraltmak zorunda** (`requirePermission` grant'leri döndürür) |
| 8 | — | izin |

- Etkin kademe `adminTierFor(role, adminLevel)`: ADMIN değilse yok; kolonu boş
  ADMIN `ORG_ADMIN`'dir (rolün her zaman anlamı; daraltma açık bir eylemdir).
- Aktör **canlı** satırdan kurulur (rol, kademe, org, aktiflik) — JWT'deki
  `adminLevel` yalnız arayüz içindir; 09:00'da OBSERVER'a indirilen admin bir
  sonraki istekte daralır.
- Her ret, rota adıyla bir `authz.capability_denied` (warning) `ActivityLog`
  satırı yazar; cevap `403 { code: 'permission_denied', permission }`.

### Assigning tiers and scopes (#1579)

The screen is the **Admin tiers** panel on `/admin/users`. Its API is
`/api/admin/roles`: `GET`; `PATCH { userId, tier }`; `POST { userId, cohortId? | companyId? }`; and
`DELETE ?grantId=`. All of them ask `requirePermission('admin.grant')`. That
permission is in `ORG_ADMIN`'s set only, so the one permission rule decides who
may assign, and there is no second authorization path.

The change guards are pure, in `src/lib/adminTierRule.ts`, and are applied by the one writer, `src/lib/adminTiers.ts`:

| Guard | Answer |
|---|---|
| An actor changes their own tier, up or down | `400 self_change` |
| A tier above the actor's own, or a target above it | `400 above_own` / `target_above_own`. Unreachable while only ORG_ADMIN holds `admin.grant`, but kept as the rule for any later narrower tier. |
| The org's last **active** ORG_ADMIN would be demoted, deactivated or would delete their account | `409 last_org_admin` (tier change, deactivation) / `400` (self-deletion) |
| A scope grant on a tier other than PROGRAM_ADMIN, an empty grant, or another org's cohort/company | `400 not_program_admin` / `empty_grant`, `404 outside_org` |

There is no SUPER_ADMIN tier. The platform operator is the per-world
`isSuperAdmin` flag, set only by `prisma/set-super-admin.mjs` (#2647), so the
"last super admin" of the issue is the org's last active ORG_ADMIN here.

**A tier change signs the person out.** The tier rides in the JWT, so the
change stamps `sessionsValidFrom` **and** calls `revokeAllTrustedDevices()`.
Grants are different: `requirePermission()` reads them live, so a grant
change applies on the next request without a sign-out.

Every change writes an `AuditLog` row (`ADMIN_LEVEL_CHANGE`,
`ADMIN_SCOPE_GRANT`, `ADMIN_SCOPE_REVOKE`, carrying `orgId`) and a warning
activity line. A tier change also sends the target an in-app notice,
`admin_tier.changed`, in the essential `account_security` group.

Grants on a tier that no longer reads them (after a PROGRAM_ADMIN is
promoted or demoted) are kept, not deleted. The rule ignores them, and they
apply again if the tier returns.

`AdminNav` hides the few links whose page needs a write a tier lacks (the
`permission` tag in `src/lib/navLinks.ts`: automations and nudges). This is
**cosmetic**: the page's API answers 403, and that is the control.

### Program scope — what a PROGRAM_ADMIN reads and writes (#1577)

A grant is a **query filter**, not only a gate. `scopeForRole()`
(`src/lib/authzScope.ts`) loads an ADMIN's tier and `AdminScopeGrant` rows
**live** on every call and narrows the ADMIN builders:

| Tier | `relation` | `project` | `company` |
|---|---|---|---|
| `ORG_ADMIN`, empty column | the tenant | the tenant | the tenant |
| `OBSERVER` | the tenant (reads everything, writes nothing — its grants are not read, the rule of `authzRule.ts`) | the tenant | the tenant |
| `PROGRAM_ADMIN` | relations whose cohort **or** company a grant names (a grant naming both narrows to both) | projects of those relations | a granted company, or one reached through a relation of a granted cohort |
| `PROGRAM_ADMIN`, zero grants | **nothing** (`NO_MATCH`) | nothing | nothing |

Every caller of `scopeForRole()` — `GET /api/mentorship`, `/api/projects`,
`/api/companies`, `/api/interactions`, `/api/requisitions` and the lib readers —
narrows by itself. A grant of another org never widens anything.

**A relation with no cohort (and no company) is outside every program scope.**
This is deliberate, not an oversight: a PROGRAM_ADMIN sees a candidate only once
someone has put them in a programme it runs, and that is why assigning a cohort
matters. A PROGRAM_ADMIN cannot create a relation either (`POST /api/mentorship`
carries no cohort, so the subject names nothing → `unscoped_subject`).

**Writes ask about the row, not the route.** `/api/mentorship/[id]` `GET`/`PUT`
pass the relation as the subject (`relationSubject()` in `authzRule.ts`) to the
one rule: out of scope the PROGRAM_ADMIN is a plain non-participant and gets
`403`. A `PUT` that moves the relation's cohort or company is checked twice —
before **and after** the move — so it cannot hand a relation to a cohort it does
not hold or strip the cohort that put it in reach (`403 outside_scope`).

**Lists and pages.** The fragments live in one pure module,
`src/lib/programScopeRule.ts` (`programRelationWhere`, `programMenteeWhere`,
`programPeopleWhere`; the audit viewer's target filter is the same function):

| Surface | PROGRAM_ADMIN |
|---|---|
| `GET /api/candidates` (`/admin/candidates`) | `listing: true`; the mentees of relations inside the grants, and only those relations on each row |
| `GET /api/users` (every view) | `listing: true`; either side of a relation inside the grants, plus a company-only grant's COMPANY accounts |
| `/admin` dashboard, `/admin/re-engagement`, `/admin/mentee-activity`, the daily activity digest mail | narrowed through `programGrantsFor()` (`authzScope.ts`, live tier + grants; `null` = whole tenant) |
| `/admin/contributor-terms` | redirected to `/admin` — an org-wide report with nothing to narrow by |
| Bulk edit (`/api/admin/candidates/bulk`) | **403** — it asks `user.write`, which the tier does not hold |
| Duplicate detection (`/api/admin/duplicates`) and merge (`/duplicates/merge`) | **403** — detection reads every candidate of the org and asks without `listing` (`unscoped_subject`); merge asks `user.merge`, which the tier does not hold. Any cache in front of detection sits **behind** that gate, so it needs no grant in its key while the tier is refused |
| `GET /api/admin/analytics` (the overview) | `listing: true`; `loadAdminAnalytics({ scope })` computes every number over the grants — funnel, conversion, engagement, RSVP, trends and mentor workload through the covered relations, projects only with one of them, the signup funnel over the people the grants reach (`programPeopleWhere`), the programme picker only the granted cohorts. The `?program=` filter ANDs on top |
| `GET /api/admin/analytics/aging`, `/funnel` | `listing: true`; every relation (and, in the funnel, the rest of each transfer chain) ANDs `programRelationWhere(grants)` — the same always-on programme filter. The funnel's **mentor capacity** list is `[]` for the tier: a mentor's load counts every pairing, so a load counted inside the grants only would misreport who is over their ceiling |
| The relation-based reports: `/programs`, `/executive`, `/roi`, `/forecast`, `/deal-value`, `/sources`, `/scorecard`, `/attendance`, `/skills-gap`, `/closure`, `/outcomes` | `listing: true`; `reportRelationScope(grants)` is the relation conjunct of every query. Another programme's `cohortId` is a **404**. What has no programme is withheld, not shared: forecast `capacity` is `null`, ROI cost lines are the granted programmes' only, sources without a granted candidate are left out, and the scorecard's invitation, survey and NPS rows stay unmeasured |
| `/match-quality`, `/surveys`, `/benchmark`, the AI narrative | **403** (`unscoped_subject`) — nothing on the row names a programme, so no aggregate leaks |
| `GET /api/cohorts` | `listing: true`; the granted programmes, counted over the covered relations |
| A single user by id (`GET /api/users/[id]`, the candidate detail) | `listing: true`; a person the grants reach (`programPeopleWhere`) with the covered relations only; anyone else is a **404**. Editing the person asks `user.write` — **403** |
| `GET`/`POST /api/meetings`, `/api/calendar-events`, `/api/relation-health`, the personal ICS feed | the covered relations' rows; scheduling drops an uncovered pair like an unknown id |
| Applications (`/api/applications`, `/[id]/stage`, `/bulk-stage`) and candidate messages (`GET /api/company/outreach`) | the granted people only: `visibleApplicationsWhere()` / `outreachActorWhere()` AND `programMenteeWhere(grants)`; another programme's application is a **404** (bulk: skipped) |
| The account page (`/admin/companies/[id]`, a server read) | a company the grants reach, with the covered relations and their interactions only; else **404**. The printed letters of a postal campaign (`/print/post-campaign/[id]`) ask `content.read` — **404** |
| Document review (`/api/documents/[id]/review`, `/review/invite`) | the granted people's documents; else **404** |
| Group sessions (`/api/events/**`) | sees its programmes' sessions, those open to everybody and those it hosts; changes only its programmes' and its own (**404**). A new one must name a granted programme (**403** `invalid_program`) |

**One thing by id (#1577).** Two forms, and a route uses one of them:

- **The route asks a permission** and has a relation at hand: it passes the
  subject, `relationSubject(row)` or — before the row is loaded —
  `programOfRelation(id)` / `programOfBody(request)` (`src/lib/authz.ts`). The
  lookup runs for a PROGRAM_ADMIN only; other tiers cost no query and get the
  same answers as before. Cadence, lifecycle, skills, extension, certificate,
  transfer, evaluations, mentor notes, interactions, stage history, journey,
  kudos and meeting requests work this way.
- **The rule reads "an admin, or one of the pair"** (goals, minutes, agendas,
  weekly reports, threads and conversations, meetings and series, to-dos,
  projects, documents, CVs, AI drafts, availability, the person card): the admin
  half also asks `outsideProgram(viewer, target)` (`src/lib/programReach.ts`),
  which is false for everybody but a PROGRAM_ADMIN. A seat is a seat: a
  PROGRAM_ADMIN who mentors a pair outside its grants reaches that pair as its
  mentor.

A new helper with a bare `role === 'ADMIN'` branch needs one of the two —
without it a PROGRAM_ADMIN opens another programme's rows by id.
`e2e/program-scoped-admin.spec.ts` walks every surface above for both sides.

**Who hears about it (#3485).** A notice to "the org's admins" carries names,
so it is a read and follows the same scope — one pure rule, `adminReceives()`
in `programScopeRule.ts`:

| Notice | ORG_ADMIN, OBSERVER | PROGRAM_ADMIN |
|---|---|---|
| Org-level (sign-up, support ticket or report, company inquiry, mentor application, plan limit, SSO certificate, webhook disabled, document expiry, request nudge, retention summaries) | ✅ | **never** — it has no programme to be inside |
| About a relation or account (re-match request, SLA escalation/resolution, stage automation to admins, relation-health digest, trial reminder, company outreach) | ✅ | only when a grant covers its cohort/company (`grantCovers()`) |
| Scheduled analytics report (a subscription naming the admin) | ✅ | **skipped** (`recipient_out_of_scope`) — analytics is org-wide |
| Daily activity digest | ✅ | its programmes' mentees and to-dos only |

The recipient helpers in `src/lib/tenantAdmins.ts` apply it: `tenantAdminWhere()`
/ `tenantAdminIds(orgId)` are org-level (no PROGRAM_ADMIN), `tenantAdminIds(orgId,
subject)` / `tenantAdminRows(orgId, subject, select)` add the PROGRAM_ADMINs whose
grants cover `subject`. A new fan-out picks one of them — never a raw
`role: 'ADMIN'` query. Runnable: `e2e/admin-fanout-program-scope.spec.ts` (`@smoke`).

Runnable: `e2e/program-scoped-admin.spec.ts` (`@smoke`); the builders:
`scripts/test/authz-scope-program-admin.test.mjs`.

## Süper-admin yalnız uçlar / Super-admin-only endpoints

`role === 'ADMIN'` bir **tenant** admin'idir; kiracıların kendisini yönetmek
ayrı bir yetkidir (`User.isSuperAdmin`, her istekte veritabanından okunur —
[`superAdmin.ts`](../src/lib/superAdmin.ts), #1535). Aşağıdaki uçlarda düz bir
tenant ADMIN'i — hedef org'un **kendi** admin'i dahil — reddedilir ve ret
`authz.scope_denied` satırı yazar (`logCrossTenantDenial`).

| Uç | Süper-admin | Tenant ADMIN | MENTOR / MENTEE / COMPANY / SOURCE | Oturumsuz | Not |
|---|---|---|---|---|---|
| `POST /api/admin/organizations/[id]/invite-admin` | ✅ 201 — yalnızca **kendi dünyasının** org'u; öbür dünyanın org'u ve olmayan id **404** | **403** | **403** | 401 | Kendi dünyasındaki herhangi bir org'a `ADMIN` daveti — yeni bir MARKETING org'unun ilk admin'i ([`docs/worlds.md`](worlds.md) § İkinci dünyaya davet). Ret, org aranmadan önce gelir; yabancı bir org id'sinin varlığını doğrulamaz. Adres hedef org'un dünyasında kayıtlıysa `409 email_taken_in_world`, o org'da açık davet varsa `409 invitation_pending` |

| `GET /api/admin/organizations` | ✅ yalnızca kendi dünyasının org'ları (`world`, `verticals` = oluşturulabilir) | yalnızca kendi org'u | 401 | 401 | Süper-admin dünya başınadır ([`docs/worlds.md`](worlds.md) § Süper-admin dünya başınadır) |
| `POST /api/admin/organizations` | ✅ 201 — `vertical` zorunlu (`400 vertical_required`), öbür dünya `403 vertical_other_world` | **403** | 401 | 401 | Yeni müşteri org'u doğuşta dikeyiyle tiplenir |
| `PATCH /api/admin/organizations` | ✅ kendi dünyasının org'u; öbür dünyanın org'u **403**; dikey taşıma **403 `vertical_other_world`** | yalnızca kendi org'u (plan/dikey/`brandPalette` hariç — paleti yalnızca temizleyebilir) | 401 | 401 | |
| `POST` / `DELETE /api/admin/organizations/[id]/brand-mark` | ✅ kendi dünyasının org'u | yalnızca kendi org'u; yükleme planın `WHITE_LABEL` özelliğini ister (`403 feature_locked`), silme her zaman serbest | **403** | 401 | Kurumun logo işareti ve ondan üretilen simge seti (#2922, [`docs/white-label.md`](white-label.md)). Ret, org aranmadan önce gelir. Çalıştırılabilir hali: `e2e/fixtures/authz-matrix.ts` → `ORG_SETUP_WRITES` |
| `GET /api/admin/email-log` | ✅ yalnızca kendi dünyasında hesabı olan adreslere giden posta (24s kota kurulum geneli) | **403 `super_admin_only`** | 401 | 401 | |
| `GET /api/admin/mail-queue`, `POST /api/admin/mail-queue/[id]/retry` · `/cancel` | ✅ kendi dünyasının org'larının satırları (+ varsayılan dünyada org'suz satırlar) ve günlük sayaç | yalnızca **varsayılan org'un** ADMIN'i: kendi org'unun ve org'suz satırlar (günlük sayaç yok); **her diğer tenant ADMIN'i 403 `mail_queue_operator_only`** | **403** | 401 | Posta kuyruğu kurulum genelidir (#2953, [`docs/mail-queue.md`](mail-queue.md) § Operations). Kapsam dışı bir iş id'si **404** — yoksa ile aynı cevap. Satırda adres yok: şerit, kategori, dünya, deneme, neden kodu ve alıcı hash'inin 12 karakteri. Çalıştırılabilir hali: `e2e/fixtures/authz-matrix.ts` → `MAIL_QUEUE_OPERATOR_ONLY` |

Her süper-admin kontrolü isteğin host'unun dünyasını da ister: öbür dünyanın host'unda
süper-admin oturumu etkisizdir (zaten `null` olan oturumun yanında ikinci kilit).

Çalıştırılabilir hali: `e2e/fixtures/authz-matrix.ts` → `SUPER_ADMIN_ONLY`
(koşan spec `e2e/authz-matrix.spec.ts`, her rol için) ve
`e2e/super-admin-invite-org-admin.spec.ts`, `e2e/tenant-isolation-worlds.spec.ts`. Bir satır eklerken ikisini birlikte
güncelleyin.

## Dikey yeteneği kapıları / Vertical capability gates

`src/lib/navLinks.ts`'te `capability` etiketli bir hedef, o yeteneği olmayan bir
dikeyde (bugün MARKETING) menüde yoktur, URL'si **404** (`gatePage`), API'si
**`403 capability_unavailable`** verir — rolden bağımsız, okumalar dahil.
Ayrıntı: [`docs/worlds.md`](worlds.md) § Yalnız-internship yüzeyleri.

| Yüzey | Yetenek | MARKETING ADMIN |
|---|---|---|
| `/admin/newsletters`, `/newsletters`, `api/admin/newsletters/**`, `api/newsletters` | `mentorship` | 404 / 403 |
| `/admin/email` | `mentorship` | 404 |
| `/admin/re-engagement` | `mentorship` | 404 |
| `/admin/testimonials`, `api/admin/testimonials` | `mentorship` | 404 / 403 |
| `api/admin/mentorship-requests` | `mentorship` | 403 |

## MARKETING satış temsilcisi / The MARKETING sales rep (`/sales`)

Karar: [#2580](https://github.com/21072026/Internship/issues/2580), seçenek (b),
maintainer onayı 2026-09-29. Satış temsilcisi **`MENTOR`** olarak davet edilir;
`Role` enum'u değişmez. `mentorship` yeteneği olmayan bir dikeyde (MARKETING) bir
MENTOR artık `/account`'a değil, **`/sales`** satış yüzeyine düşer. Kural tek
yerde: [`src/lib/salesSurface.ts`](../src/lib/salesSurface.ts)
(`hasSalesSurface(role, capabilities)` = `MENTOR` ∧ `pipeline` ∧ ¬`mentorship`).

- **Yetenek**: yüzeyi `pipeline` açar (her dikeyde var), `mentorship` değil —
  MARKETING'e `mentorship` verilmez; o, mentor kabuğunu, menti portalını ve #2352
  kapılı her yazmayı açardı. Yüzey yalnızca mentor kabuğunun **olmadığı** yerde
  vardır: INTERNSHIP'teki bir mentor `/sales`'e gelirse `/mentor`'a döner, mentor
  kabuğunun `/sales` yönlendirmesi INTERNSHIP'te hiç çalışmaz.
- **Kim değil**: MARKETING'de `MENTEE` lead'in muhatabıdır (kayıt, operatör
  değil) ve `COMPANY` müşteridir — ikisi de `/account`'ta kalır. `ADMIN` kendi
  admin kabuğunu kullanır.
- **Satırlar**: her okuma `mentorId = self` **ve** temsilcinin tenant'ı
  (`tenantWhere`/`withinTenant`, #2542). Server component'ler API filtresinden
  geçmediği için ikisi de sayfada elle yazılı. Başka bir temsilcinin ya da başka
  bir org'un kaydı/hesabı **gerçek HTTP 404** (`/sales` altında `loading.tsx`
  yok). Hesap sayfası #2560'ın okuyucusunu (`src/lib/companyDetail.ts`)
  `ownerId` ile çağırır: hesap yalnızca temsilcinin bir ilişkisi ona bağlıysa
  bulunur; huni ve etkileşim listesi yalnızca kendi kayıtlarıdır. ADMIN-only
  kolonlar (`vatId`, `contactName`, `contactPhone`) `companyVisibility.ts`
  tarafından yine çıkarılır.

| Yüzey / uç | MARKETING `MENTOR` | Not |
|---|---|---|
| `/sales` (pano + dikkat kuyruğu) | ✅ kendi | Kuyruk: `overdue`, `trial_expired`, `trial_no_end_date`, `next_action_due`, `close_date_passed` (`SALES_ATTENTION_REASONS`); mentorluk nedenleri yok |
| `/sales/board`, `GET /api/mentorship?surface=sales` | ✅ kendi · "Ekip" org (salt-okunur) | **Kişinin kendi satış defteri** (`src/lib/salesBookRule.ts`): `mentorId = self` — ADMIN (ORG_ADMIN, OBSERVER, PROGRAM_ADMIN) dahil; yalnızca satış dağıtıcısı (#3656) org'un tamamını görür. Lead sayfası aynı kuralı okur, yani panodaki her kart açılır ve açılmayacak kart listelenmez. `surface=sales` yalnızca daraltır; parametresiz `GET /api/mentorship` admin yüzeyleri için role göre kapsamını korur. Admin'in tüm defteri `/admin/board` ve `/admin/candidates`'tadır; oradaki kartlar admin detayına (`/admin/candidates/<menteeId>`) gider. Fixture: `MARKETING_MENTOR_ROWS`; rol × kayıt matrisi `e2e/sales-book-scope.spec.ts` **Ekip görünümü** (`?view=team`, yalnızca ekip okuması açıkken — `salesTeamReadAllowed`): kartlar `GET /api/sales/team-book`'tan gelir, sahibinin baş harfi ve adını taşır; yalnızca izleyicinin kendi kartı (dağıtıcı ve `relation.write` tutan admin için hepsi) sürüklenir ve devredilir — başkasının kartı `draggable` değildir, bırakılsa da hiçbir şey olmaz. `?owners=` ekip görünümünde de süzer. Pin: `e2e/sales-team-view.spec.ts` |
| `GET /api/sales/team-book` (ekip defteri, salt-okunur) | ✅ org · ayar kapalıyken **404** | `src/lib/salesTeamBook.ts`: org'un tüm kayıtları — lead, hesap, sahip, aşama, aşamadaki gün, son temas; **e-posta, telefon, değer, takip (`nextAction*`) yok**. Kapı `salesTeamReadAllowed()` (`canReadSalesTeamBook`): ADMIN ve dağıtıcı her zaman, temsilci org ayarı `salesTeamBookForReps` açıkken (varsayılan açık); MENTEE/COMPANY ve başka dikey 404. Başka org'un sahip kimliği hiçbir şeyle eşleşmez. Yazma kapsamı (`salesBookWhere`) değişmedi. Pin: `e2e/sales-team-book.spec.ts` |
| `/sales/accounts`, `/sales/accounts/[id]` | ✅ kendi · ekip okuması açıkken org'un her hesabı (salt-okunur) / başka org 404 | Liste: sorumlusu olduğu ve kaydının bulunduğu hesaplar (#4162); sayaç yalnızca kendi kayıtları. Hesap sayfası ekip okuması açıkken org'daki her hesabı açar (editör yok, ADMIN kolonları yine çıkarılır); kapalıyken yalnızca kendi kaydının bağlı olduğu hesap |
| `/sales/leads/[id]` | ✅ kendi · ekip okuması açıkken meslektaşınki **salt-okunur** / kapalıyken ve başka org 404 | Okuma: kendi defteri ya da ekip okuması (`salesTeamReadAllowed`: admin, dağıtıcı, org ayarı `salesTeamBookForReps` açıkken temsilci — varsayılan açık). Yazma ayrı karar (`canWriteSalesRecord` / `salesBookWriteAllowed`: sahip ∨ dağıtıcı ∨ `relation.write` tutan admin). Yazamayan için: banner "Bu kayıt {sahip} adına. Yalnızca görüntülüyorsun." + "Sahibine yaz" (`/messages?to=<sahip>`); aşama, sahip, şirket, deneme, son temas ve etkileşim geçmişi görünür; **iletişimin e-posta/telefonu, takip (`nextAction*`) ve geçmişi, notlar, takip resimleri, toplantı başlıkları, bildirim süresi ve anlaşma değeri** varsayılan olarak gösterilmez; org ayarı `salesTeamContactsForReps` açıkken hepsi salt-okunur gösterilir (`salesTeamDetailAllowed()`, #4095/#4105; takip resmi rotası `/api/follow-up-images/[id]` da aynı kuralı sorar); hiçbir editör, devretme, toplantı planlama, etkileşim kaydı render edilmez |
| `PUT /api/mentorship/[id]` (aşama, takip) | ✅ kendi / 403 | Sahip ∨ ADMIN |
| `PUT /api/companies/[id]/owner` | **403** (satış dağıtıcısı ✅) | Hesap sorumlusu (#4162, `src/lib/accountOwner.ts`): ADMIN (`company.write`) ya da satış dağıtıcısı atar; sorumlu kişi hesabı kaydı olmadan da `/sales/accounts`'ta görür ve açar. Başka org'un hesabı 404, başka org'un kişisi 400 `invalid_owner` |
| `PUT /api/companies/owner` | **403** (satış dağıtıcısı ✅) | Aynı kural, birden çok hesap için (≤ 100): başka org'un hesabı sessizce atlanır, yanıt değişen hesap sayısıdır |
| `PUT /api/companies/archive` | **403** | Birden çok şirketi arşivler ya da arşivden çıkarır (≤ 100, `company.write`). Açık iş talebi olan şirket kalır, yanıt sayısını verir; başka org'un şirketi sessizce atlanır |
| `POST /api/companies/[id]/notes` · `DELETE …/notes/[noteId]` | ✅ **kendi hesabı** | Hesap notları (#4162, `src/lib/accountNoteRule.ts`): yazan = ADMIN (`company.write`), satış dağıtıcısı ya da hesapla ilgilenen (`myAccountsWhere`); yazamayan ve başka org'un hesabı 404. Silen = notun yazarı (hâlâ yazabiliyorsa), ADMIN, dağıtıcı; okuyup silemeyen 403. Yalnız MARKETING |
| `POST /api/companies/[id]/contacts` · `PATCH …/contacts/[contactId]` | ✅ **kendi hesabı** | Muhatap ekleme ve düzenleme (#4273, `contactEditor()`): ADMIN ya da hesabın notunu yazabilen satışçı; başkasının ve başka org'un hesabı 404. Birincili düzenleme, silme, taşıma ve birincil yapma yalnız ADMIN. |
| `PUT /api/mentorship/[id]` `{companyId}` | **403** `company_change_admin_only` | Kaydı başka bir hesaba bağlamak **her dikeyde** ADMIN kararı (#2613) — yoksa `/sales/accounts` o hesabı açardı. Rol kontrolü id aranmadan önce cevaplar; mevcut değeri geri göndermek no-op'tur |
| `POST /api/interactions` (kendi kaydı) | ✅ 201 | `/sales/leads/[id]` üzerinden; `mentorship` olmayan dikeyde menteeye `interaction.logged` bildirimi gitmez |
| `PATCH /api/mentorship/[id]/trial` | ✅ kendi / 403 | Sahip ∨ ADMIN, `pipeline` yeteneği |
| `GET/PUT /api/mentorship/[id]` başka temsilcinin | 403 | Aynı kiracı, sahip değil. Ekip okuması yalnızca sayfaları ve `GET /api/sales/team-book`'u açar; her yazma rotası (aşama/takip PUT, trial, contract-end, value, win-back, lifecycle, extend, next-step, certificate, ai-draft, skills/confirm, handoff, contact, `POST /api/interactions`, `interactions/[id]`, meeting-series, notes, goals, agendas …) sahipliği kendi sunucu kontrolüyle doğrular → 403/404. Fixture: `MARKETING_MENTOR_ROWS` (`refused`); pin: `e2e/sales-team-view.spec.ts` |
| `GET/PUT /api/mentorship/[id]` başka org'un | 404 | İlişki çağıranın kiracısı içinde aranır (#2613); ADMIN dahil |
| `GET /api/companies/[id]` başkasının | 404 | `company` kapsamı |
| `POST /api/sales/leads` (yeni lead, #2958) | ✅ 201, sahibi **her zaman** kendisi | Gövdedeki `ownerId`/`orgId` yok sayılır; admin formuyla aynı yazıcı ve tekilleştirme (`createMarketingAccount`). "Zaten var" cevabı yalnızca temsilcinin **kendi** kaydının kimliğini döndürür. MENTEE/COMPANY 403, INTERNSHIP MENTOR/ADMIN `403 vertical_unavailable`, oturumsuz 401. Fixture: `SALES_LEAD_CREATE` |
| `POST /api/sales/leads/[id]/handoff` (lead devri, #3672) | ✅ kendi / **404** `missing` | Sahip kendi lead'ini, org'un ADMIN'i org'daki her lead'i devreder. Başka temsilcinin ya da başka org'un lead'i **404** — var olmayan bir kimlikle aynı gövde. Alıcı zaten sahip `400 same_owner`, aktif olmayan / başka org'un / ADMIN-MENTOR olmayan alıcı `400 invalid_recipient`, geçersiz gün `400 invalid_date`, `keepFollowUp: true` ile korunacak takip yoksa `400 no_follow_up` (#3873). `GET` aynı rotada pencerenin "şu an kimde · takip" satırını döner (sahip, ad, takip günü ve notu) — yazmayla aynı kapı, devredemeyene **404**. `GET /api/sales/team` org'un aktif ADMIN/MENTOR'ları (ad + avatar + yük, #3875: herkese kişinin `ACTIVE` kayıt sayısı, gecikmiş takip sayısı ve #3905'ten beri açık takiplerin kanala göre dağılımı (`followUps`: telefon / e-posta / diğer, `nextActionType`'tan — `followUpChannel()`, `src/lib/salesTeamRule.ts`) ekip sayfasındaki kuralla — `canSeeRepOverdue`: ekibin kayıtlarını okuyabilen herkes, yani admin, dağıtıcı ve ekip okuması (`salesTeamBookForReps`) açıkken temsilciler (#4023); diğerlerine `null`). İkisinde de MENTEE/COMPANY düz 403, INTERNSHIP `403 vertical_unavailable`. Matris satırları `MARKETING_MENTOR_ROWS`; geri kalan cevaplar `e2e/sales-lead-handoff.spec.ts` |
| `POST /api/sales/leads/bulk` (toplu takip günü / devir, #4273) | ✅ kendi / lead başına `missing` | Listedeki seçim, en çok 50 lead. Her lead kendi sayfasının kuralından geçer (`canWriteSalesRecord`, `handOffLead`); yazılamayan lead isteği düşürmez, `skipped` içinde kodla döner. Kapı `salesPoolGate`: MENTEE/COMPANY/SOURCE 403, INTERNSHIP `vertical_unavailable`. |
| `POST /api/meetings` (sales calendar "New meeting", #3778) | ✅ kendi / **404** `relation_not_found` | Toplantı yalnızca çağıranın yazabildiği kayda: sahip, satış dispatcher'ı (`relation.write`, kayıt kayıt) ya da org ADMIN'i. Başka temsilcinin ya da başka org'un lead'i — ve var olmayan bir kimlik — **404**; eskiden "200, created 0" dönüyordu. `GET /api/sales/calendar` yalnızca kendi kayıtları (`mentorId = self`, org yazılı). Matris satırları `MARKETING_MENTOR_ROWS` |
| `POST /api/invite` | **403** `capability_unavailable` | ADMIN dışı davet artık `mentorship` yeteneği ister (#2580) |
| `POST /api/conversations` `{userId}`, `/messages`, Ekip odası | ✅ ekip arkadaşı / **403** | Ekip içi mesajlaşma ([`src/lib/salesTeamMessagingRule.ts`](../src/lib/salesTeamMessagingRule.ts)): aynı org'un **aktif** satış personeli (MENTOR/ADMIN, `hasSalesSurface`) birbirine doğrudan yazar; org başına tek bir "Ekip" odası (`Conversation.teamKey`), üyelik her istekte canlı okunur — devre dışı bırakılan temsilci odayı açamaz, listeden düşer. Odaya e-posta yansıması gitmez (bildirim zili + push). Sahibi olmadığı lead (MENTEE) ve müşteri girişi (COMPANY) **403**, başka org'un temsilcisi **404**; temsilcinin **kendi** lead'i kayıt üzerinden önceden olduğu gibi yazılabilir. INTERNSHIP'te kural hiç çalışmaz. Matris satırları `MARKETING_MENTOR_ROWS`; geri kalanı `e2e/sales-team-messaging.spec.ts` |
| `/sales/outbox`, `GET /api/admin/outbox[/id]`, `POST /api/admin/outbox/[id]/send` · `/schedule` · `/discard`, `POST /api/admin/outbox/bulk` | ✅ kendi / 404 | Onay bekleyen otomatik postalar (#2960, [`docs/outbound-approval.md`](outbound-approval.md)): yalnızca **şu an sahibi olduğu** kayıtların lead'ine ya da hesabına giden taslaklar (`visibleDraftsWhere`). Başka temsilcinin ya da başka org'un taslağı **404** — okuma da her eylem de. ADMIN org'unun tamamını görür. `mentorship` taşıyan dikeyde (INTERNSHIP) uçlar **403 `capability_unavailable`**. `/api/admin/*` altında MENTOR'a açık ikinci uç ailesi (ilki `duplicates/check`) |
| `/api/admin/*` (ayarlar, org, davetler, import, analitik, aktivite, kullanıcı işlemleri) | 401/403 | ADMIN-only kalır (istisna: yukarıdaki outbox) |
| `GET/PATCH /api/users/[id]` | 401 | ADMIN-only |
| `POST/PUT/DELETE /api/companies…` | 401 | ADMIN-only |
| `POST /api/mentorship`, `…/transfer` | 401/403 | Atama ve devir ADMIN'de |

Çalıştırılabilir hali: `e2e/fixtures/authz-matrix.ts` →
`MARKETING_MENTOR_ADMIN_ONLY`, `MARKETING_MENTOR_ROWS`, `MARKETING_MENTOR_PAGES`;
koşan spec `e2e/marketing-sales-surface.spec.ts`; yeni lead kapısı için
`SALES_LEAD_CREATE` → `e2e/marketing-rep-new-lead.spec.ts` (`@smoke`). Bir satır
eklerken ikisini birlikte güncelleyin. Outbox'ın kapsamı `e2e/outbound-approval.spec.ts`'te, başka
tenant'ın taslağına karşı her rolün reddi `e2e/fixtures/authz-matrix.ts` →
`OUTBOX_FOREIGN`'da koşar.

## Bu matrisin dışında kalanlar / Out of scope for this matrix

Aşağıdaki alanlar `scopeForRole` kullanmıyor çünkü zaten fail-closed bir desenle
yazılmışlar; denetimde temiz çıktılar ve **bozulmamalı**:

| Alan | Desen | Dosya |
|---|---|---|
| CV erişimi | `canAccessCv()` — sonda açık `return false` | [`src/lib/cvAccess.ts`](../src/lib/cvAccess.ts) |
| Belge erişimi | aynı desen | [`src/lib/documentAccess.ts`](../src/lib/documentAccess.ts) |
| Mesajlaşma | `getThreadIfAllowed()` | [`src/lib/messaging.ts`](../src/lib/messaging.ts) |
| Proje detayı/üyeleri | `isProjectMember()` + sahiplik; ekip yönetimi ve eklenebilir küme `canManageProjectTeam()` / `addableSeats()` (#2272) | [`src/lib/projectAccess.ts`](../src/lib/projectAccess.ts), [`src/lib/projectTeamRule.ts`](../src/lib/projectTeamRule.ts) |
| Rol-kapılı route'lar | Girişte rol allowlist'i → 401 (`/api/users`, `/api/search`, `/api/meetings`, `/api/availability`, `/api/company/*`, `/api/mentor/*`, `/api/admin/*`) | ilgili `route.ts` |
| Kayıt bazlı yetki | `allowed = ADMIN \|\| katılımcı` (varsayılan `false`) | `/api/evaluations`, `/api/questions/[id]`, `/api/mentorship/[id]`, `/api/users/[id]/activity` |

Erişimin *süresi* ve *kapsamı* (mentorluk sonrası pencere, alan minimizasyonu)
da ayrı bir katman: [`pii-access-lifecycle.md`](pii-access-lifecycle.md).

Tenant (organizasyon) izolasyonu **ayrı bir katman**: `withTenantScope()` /
`MT_ENFORCE_ISOLATION` — bkz. [`tenant-isolation.md`](tenant-isolation.md). Bu
matris tenant *içi* rol kapsamlamasını tanımlar.

## Yazma işlemleri / Write access

Bu matris **okuma** kapsamıdır. Yazma yolları ayrı korunuyor ve bu değişiklikle
ellenmedi; en kritikleri:

| İşlem | Kural |
|---|---|
| `POST /api/interactions` | `ADMIN` veya ilişkinin mentoru |
| `POST /api/mentorship` | yalnız `ADMIN`; `companyId` / `projectId` çağıranın kiracısında çözülmezse **404** `company_not_found` / `project_not_found` (#2613, #2618) |
| `PUT /api/mentorship/[id]` `{companyId}` | yalnız `ADMIN`, **her dikeyde** — sahip mentor/temsilci **403** `company_change_admin_only` (hiçbir ADMIN-dışı ekran `companyId` göndermez; mevcut değeri geri göndermek no-op). Hedef çağıranın kiracısında çözülür: başka kiracının firması ile var olmayan id **aynı 404** gövdesini alır, isim dönmez, FK hatası oluşmaz (`src/lib/relationTargets.ts`, #2613) |
| `PUT /api/mentorship/[id]` `{projectId}` / `{cohortId}` | Aynı kural (#2618): yalnız `ADMIN`, sahip **403** `project_change_admin_only` / `cohort_change_admin_only`; hedef kiracı içinde çözülür, yabancı ve yok id aynı **404** `project_not_found` / `cohort_not_found`. `projectId` bir etiket değil: ACTIVE ilişkinin `projectId`'si mentor ve mentee için **proje ekibi üyeliğidir** (`isProjectMember`, `src/lib/projectTeam.ts`) — sahip değiştirebilseydi istediği özel projeye girerdi. Karışık bir istekte bir hedef reddedilirse hiçbiri yazılmaz |
| `POST /api/projects` | `ADMIN` veya `MENTOR` (mentor daima sahip olur) |
| `GET/POST/DELETE /api/projects/[id]/members`, `GET …/members/candidates` | Ekibi yöneten: `ADMIN`, OWNER üyesi ya da eski `ownerUserId` — **MENTEE sahibi dahil** (#2272). Kural tek ve saftır: [`src/lib/projectTeamRule.ts`](../src/lib/projectTeamRule.ts) (`canManageProjectTeam`, `addableSeats`, `memberAddRefusal`); rota yalnız olguları yükler ([`projectTeamAccess.ts`](../src/lib/projectTeamAccess.ts)). **Eklenebilir küme:** `ADMIN` kiracıdaki her aktif kişiyi; `MENTOR` her aktif mentor/admin'i ve yalnız kendi mentilerini; `MENTEE` sahibi yalnız **kendi ACTIVE mentor(lar)ını** (OWNER/MENTOR koltuğu) ve **o mentorların diğer mentilerini** (MENTEE koltuğu). Bu çember **koltuklardan** okunur (#3584): 1:1'in mentor/menti çifti **ve** grup ilişkisinin (#1804, `RelationParticipant`) ek koltukları — grubun mentor/kolaylaştırıcıları ve diğer mentileri. Yalnız **etkin katılım** sayılır (`seatCounts()`): ayrılmış koltuk (`leftAt`), ACTIVE olmayan ilişki (tamamlanmış, bitmiş), bench'teki ya da pasif kişi düşer; ilişkinin **ve** kişinin org'u çağıranınkiyle açıkça karşılaştırılır (NULL = varsayılan org). Kümenin dışındaki herkes — bağlantısız aynı-org üyesi, başka kiracının kişisi, var olmayan id — **aynı 404** `not_addable`; kümedeki biri tutamayacağı koltukta istenirse **400** `wrong_seat`. Yöneticisi olmayan çağıran: ekipteyse **403**, değilse projeyi bilmiyor sayılır **404**. Seçici (`candidates`) aynı `addableSeats()`'ten geçer; `ADMIN` için boş döner, admin seçicisi program kapsamını taşıyan `/api/users`'tır |
| `POST/PUT/DELETE /api/meeting-series` (proje bağlamı) | `canWriteProjectSeries()` (aynı dosya): ekibi yönetenler — **MENTEE sahibi dahil** (#2272) — ve projenin MENTOR üyeleri. Düz menti üyesi **403**, projeyle ilgisi olmayan **404**; bir seriyi başkasının projesine taşımak hedef proje için aynı kuraldan geçer. İlişki bağlamındaki (standing 1:1) seri değişmedi: yazma yalnız ilişkinin mentoru ve `ADMIN`, menti **403** |
| `POST /api/source/mentees` | yalnız `SOURCE`, kendi `sourceId`'si ile |
| `GET/POST /api/sources` | `ADMIN` veya `MENTOR` — birleşik "getiren kişi / kaynak" seçiminin listesi ve yerinde kaynak yaratma (#1296). Yönetim uçları (istatistik, silme) `ADMIN`-only `/api/admin/sources` altında kalıyor. |

## Yapay zekâ uçları / AI endpoints

Sekiz uç bir dil modeline metin gönderir. Hepsi rol kapılı **ve** ayrıca
[`runAiGated`](../src/lib/aiGate.ts) üzerinden geçer: rıza → aylık kota →
sağlayıcı. Rol kontrolünü geçmek tek başına yetmez.

| Uç | Rol | Ek kapı |
|---|---|---|
| `POST /api/cv/[userId]/extract-ai` | `canAccessCv()` kime izin veriyorsa | CV sahibinin `AI_CV_PARSING` rızası |
| `POST /api/cv/feedback` | oturum açmış herkes — **yalnızca kendi CV'si** (uç, gövdedeki id'yi değil oturumu okur) | çağıranın `AI_CV_PARSING` rızası |
| `POST /api/interactions/summary` | `MENTOR` veya `ADMIN`, `getThreadIfAllowed()` ile kendi ilişkisinde | **mentee'nin** `AI_INTERACTION_SUMMARY` rızası |
| `POST /api/interview-prep` | yalnız `MENTEE`, kendisi için | rıza yok — kimlik taşıyan hiçbir alan gönderilmez |
| `POST /api/admin/mentor-suggest` | yalnız `ADMIN` | rıza yok — mentorlar A–E harfleriyle anonim gider |
| `POST /api/admin/surveys/[id]/summary` | yalnız `ADMIN`, kendi kiracısındaki anket | anketin yanıt tabanı (`suppressed` → 409); rıza yok — yanıtlar kimliksiz gider |
| `POST /api/admin/insights/[kind]` (`evaluations`, `weekly-reports`) | yalnız `ADMIN`, kiracı elle daraltılır; `mentorship` yeteneği | en az `NAMED_ROWS_FLOOR` (3) dolu satır, yoksa hiçbir şey gönderilmez; isimler ve iletişim bilgileri maskelenir (#2046) |
| `POST /api/admin/analytics/narrative` | yalnız `ADMIN` | rıza yok — yalnızca panonun toplamları gider; `GET` sağlayıcıyı hiç çağırmaz (#2046) |

`GET /api/cv/feedback` ve `GET /api/interview-prep` yalnızca "bu özellik açık
mı" bilgisini döndürür; kişisel veri taşımaz. `GET /api/admin/insights/[kind]`
sağlayıcıyı hiç çağırmaz: rakamları ve — tam bu satırlar için saklanmış bir
özet varsa — onu döndürür; aynı rol ve yetenek kapısı geçerlidir.

AI konsolunun iki okuma ucu (#2030) sağlayıcıyı hiç çağırmaz ve metin taşımaz:
`GET /api/admin/ai/usage` (`?month=YYYY-MM`, `?format=csv`) ve
`GET /api/admin/ai/status` — **yalnız `ADMIN`**, kontrol rotanın içinde (anonim
`401`, MENTOR/MENTEE `403`; `e2e/admin-ai-console.spec.ts`), ölçüm satırları
`orgWhere()` ile adminin org'una daraltılır — kotanın saydığı satırların aynısı.
CSV yalnızca sayaç sütunlarını içerir (kullanıcı kimliği, içerik yok); durum ucu
anahtarın tanımlı olup olmadığını söyler, anahtarın kendisini asla.

Her ucun ne gönderip neyi bilerek göndermediği, saklama ve bozulma davranışı:
[`ai.md`](ai.md).

## Regresyon testi / Regression test

İki spec bu matrisi kilitliyor:

- [`e2e/authz-matrix.spec.ts`](../e2e/authz-matrix.spec.ts) (`@smoke`) — matrisin
  **çalıştırılabilir** hâli. Tablo [`e2e/fixtures/authz-matrix.ts`](../e2e/fixtures/authz-matrix.ts)
  içinde; her rol × uç hücresi `all` / `own` / `deny`. Yeni bir kaynak veya rol
  eklerken **önce oraya satır ekleyin**.
- [`e2e/role-scoping.spec.ts`](../e2e/role-scoping.spec.ts) (`@smoke`) — özgün
  sızıntının somut senaryosu.

Her ikisi de Test **satır sahipliğini** doğruluyor,
HTTP status'unu değil — sızıntı boyunca her istek `200` dönüyordu, dolayısıyla
yalnız status kontrol eden bir test bunu yakalayamazdı.

Yeni bir rol veya yeni bir kapsanan kaynak eklerken:

1. `authzScope.ts` içindeki `BUILDERS`'a rolü ekleyin (eklemezseniz rol 403 alır — güvenli varsayılan).
2. Bu dokümandaki tabloyu güncelleyin.
3. [`e2e/fixtures/authz-matrix.ts`](../e2e/fixtures/authz-matrix.ts) tablosuna rolü/ucu ekleyin — `own` hücresi
   için `ownership` yüklemini de yazın.

## API keys — support reports (`/api/v1/support/*`)

A key works for its own org only. These rows live in `e2e/fixtures/authz-matrix.ts` (`V1_SUPPORT_PROBES`) and `e2e/v1-support-reports.spec.ts` checks them. Everything is read-only; no write route exists.

| Endpoint | No key | Key without `support:read` | `support:read` | + `support:read_screenshots` | Another org's report |
|---|---|---|---|---|---|
| `GET /api/v1/support/reports` | 401 | 403 `insufficient_scope` | 200 (masked, ≤ 50) | 200 | not listed |
| `GET /api/v1/support/reports/{id}` | 401 | 403 | 200 | 200 | 404 |
| `GET /api/v1/support/reports/{id}/screenshot` | 401 | 403 | 403 (scope `support:read_screenshots`) | 200 image | 404 |

With `support:read` + `support:read_shared_screenshots` instead (#3936, the feedback review's key): the screenshot is 200 only while an admin has shared it on the report page (`PUT /api/admin/support/reports/{id}/screenshot-share`, `support.write`, audited); otherwise 404, like a report without one. `support:read_shared_screenshots` alone is 403.

`PATCH /api/v1/support/reports/{id}` (#3937) needs `support:triage` (403 without; `support:read` does not imply it): `status` ∈ NEW / TRIAGED / IN_PROGRESS / WONT_FIX and/or `issueUrl` of this repository; RESOLVED, another repository, any other field and an empty body are 422; another org's report is 404. No notification to the reporter; one AuditLog row per change.

Every 200 writes one `AuditLog` row containing the actor `api_key:<id>` and the report ids. The sandbox key never holds `support:*`.

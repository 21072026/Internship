# Kabul edilen bağımlılık bulguları / Accepted dependency findings

`npm audit` çıktısında **bilerek açık bırakılan** bulgular ve gerekçeleri.
Buradaki her satır, "neden hâlâ kırmızı ve neden sorun değil" sorusunun cevabı.

Bir bastırma dosyası yerine düz metin: gerekçe diğer güvenlik dokümanlarının
yanında okunabilir kalıyor ve biri okuduğunda **hâlâ geçerli mi** diye sorması
gerektiği belli oluyor.

Hangi bulgunun CI'ı kırdığı, hangisinin buraya yazılarak taşınabildiği ve her
şiddet seviyesi için giderme süresi **yazılı politikada**:
[`docs/trust/vulnerability-management.md`](trust/vulnerability-management.md).
Kısaca: `critical` her zaman kırar; **yaması majör olmayan** bir `high` kırar;
**yalnız majör yaması olan** bir `high` ancak aşağıdaki tabloda gerekçesiyle
yazılıysa geçer; **hiç yaması olmayan** bir `high` kırmaz ama gerekçesini yine
buraya borçlu.

> ⚠️ **Aşağıdaki tablo makine tarafından da okunuyor.** `scripts/check-audit.mjs`
> (yani CI kapısı) `## Açık bulgular` başlığı altındaki tablodan paket adlarını
> ve gerekçe hücresini çıkarıyor: **gerekçesi boş olan satır istisna sayılmaz.**
> Başlığı ya da tablo düzenini değiştirirsen aynı commit'te o script'i de
> güncelle — kapı, doküman bulunamazsa **sessizce geçmez, düşer**. Bu bilinçli:
> istisnanın kendisi ile gerekçesi aynı şey olsun, gerekçesiz bir istisna hiç
> yazılamasın diye.

Son gözden geçirme: **2026-11-16** · Kaynak epic: [#823](https://github.com/21072026/Internship/issues/823) · Politika: [#2059](https://github.com/21072026/Internship/issues/2059)

## Açık bulgular

| Paket | Şiddet | Durum | Gerekçe |
|---|---|---|---|
| `xlsx` | high | **Yama yok** | Prototype pollution + ReDoS. Upstream (SheetJS) npm'deki `xlsx` paketini terk etti; düzeltme yalnız kendi CDN'lerinde yayınlanıyor. Tek kullanım yerimiz `src/lib/excel.ts`: **istemci tarafında**, dinamik `import('xlsx')` ile, yalnız `XLSX.writeFile` — hiç dosya okumuyoruz. Her iki advisory de *parse* yolunda, üstelik kod sunucuda değil tarayıcıda çalışıyor. Kalıcı çözüm paketi değiştirmek — ayrı iş. |

## Kapatılanlar (2026-12-30)

| Paket | Nasıl |
|---|---|
| `domutils` · `htmlparser2` · `html-to-text` | `mailparser` 3.15.11'den beri bu paketleri kendi içinde derlenmiş taşıyor (`dist/vendor/html.cjs`, `domutils` 4.1.2). Ağaçta `domutils` kalmadığı için 2026-12-23 `overrides` satırı silindi. **Dikkat:** `npm audit`, SBOM ve lisans envanteri gömülü kopyaları görmez; sürüm ve lisans listesi pakette (`dist/vendor/html.packages.json`, `html.LICENSES.txt`), hepsi MIT / BSD. Yeni bir advisory çıkarsa `mailparser` sürümüne bakılır. |

## Kapatılanlar (2026-12-29)

| Paket | Nasıl |
|---|---|
| `node-cron` · `uuid` | Paket kaldırıldı. Zamanlama #1677'den beri kuyruk üzerinden (`src/lib/jobs/schedules.ts`), kodda import eden yer yoktu; zafiyetli `uuid` 8 yalnız onun üzerinden geliyordu. |

## Kapatılanlar (2026-12-23, #4237)

| Paket | Nasıl |
|---|---|
| `domutils` · `htmlparser2` · `html-to-text` · `mailparser` | `mailparser` `htmlparser2@10.1.0`'ı sabitliyor, o da `domutils` 3.x istiyor; `npm audit` yalnız `mailparser`'ı **düşürmeyi** öneriyordu. `overrides` ile `domutils` `^4.1.2` (GHSA-42h4-gpjh-8xhf ve beş advisory daha). Etkilenen fonksiyonları ne biz ne `mailparser`/`html-to-text` çağırıyor (`DomUtils` yalnız yeniden dışa aktarılıyor). `domutils` 4 yalnız ESM: `require()` ile yüklenmesi Node ≥ 20.19 ister, 20.19.0'da denendi. `htmlparser2` 12'ye geçen bir `mailparser` çıkınca override silinebilir. |

## Kapatılanlar (2026-11-05, #3558)

| Paket | Nasıl |
|---|---|
| `zod` | 3.25.76 → 4.6.7 (GHSA-mrhx-c7xc-m3w5, #3210). v4 koleksiyon boyut sınırını elemanları ayrıştırmadan önce denetliyor. `@hookform/resolvers` 3 → 5 aynı değişiklikte. Varsayılan hata metinleri zod 3 ifadesini koruyor (`src/lib/zodV3Messages.ts`, `zod/v3`'e karşı ölçülüyor). Webhook kontratı birebir aynı. `/api/*` gövde sınırı (`src/lib/bodyLimitRule.ts`) ara önlem olarak kaldı ve hâlâ yerinde. |

## Kapatılanlar (2026-08-07, #1143)

| Paket | Nasıl |
|---|---|
| `nodemailer` | 7.0.13 → 9.0.5. Yalnız kök aralığı bumplamak yetmiyordu: `next-auth@4.24.15` `peerOptional nodemailer@"^7.0.7"` istiyor ve `npm ci` ERESOLVE ile düşüyor (Dependabot'un #1129'u tam olarak burada kırıldı). `overrides` ile `next-auth`'un peer'i köke bağlandı (`"next-auth": { "nodemailer": "$nodemailer" }`) — güvenli, çünkü `src/lib/auth.ts` yalnız `CredentialsProvider` kullanıyor, `EmailProvider` yok, yani next-auth nodemailer'ı runtime'da hiç yüklemiyor. |
| `next-auth` | Kendi kodundan değil `nodemailer` üzerinden geliyordu; onunla birlikte kapandı. |

## Kapatılanlar (2026-07-31, #882)

| Paket | Nasıl |
|---|---|
| `js-yaml` · `brace-expansion` | `npm audit fix` — geçişli, majör gerekmedi |
| `next` | 15.5.14 → 15.5.22 (yama sürümü) |
| `postcss` | ⚠️ `next@15.5.22` **postcss 8.4.31'i sabitliyor** ve bu sürüm hâlâ açık. Doğrudan bağımlılık aralığı `^8.5.18`'e yükseltilip `overrides` ile geçişli kopya da ona sabitlendi. Semver-uyumlu (8.4 → 8.5), risk düşük. |
| `sharp` | Aynı durum: `next` 0.34.5'i sabitliyor, libvips CVE'leri 0.35.0'da kapanıyor. `overrides` ile `^0.35.0`. |

### `npm audit`'in yanılttığı nokta

`npm audit` bu üçü için `fixAvailable: true` diyordu; gerçekte önerdiği "düzeltme"
`next@9.3.3`'e **düşmekti**. Next 16.2.12 denendi — **o da** postcss 8.4.31 ve
sharp 0.34.5 sabitliyor, yani majöre çıkmak bu bulguları kapatmıyordu.
`overrides` tek gerçek çözümdü.

## Kod taraması (CodeQL)

> **2026-10-12..14 arası kapalıydı (#2903).** Repo o aralıkta private'tı ve private
> bir repoda code scanning ücretli GitHub Code Security ister, bu yüzden
> `.github/workflows/codeql.yml` silinmişti. Repo 2026-10-14'ten beri yine public;
> dosya aynen geri getirildi (#2949) ve tarama yeniden çalışıyor.

### `js/xss-through-dom` — object-URL önizlemeleri (#1005)

CodeQL, `URL.createObjectURL()` sonucunu bir `<img src>`'e veren her
ek/görsel **önizlemesini** high olarak işaretliyordu: `MessageThread.tsx` (iki
satır) ve `admin/announcements/page.tsx`. Kural haklı bir taint görüyor —
DOM'dan gelen bir `File` bir `src` niteliğine ulaşıyor — ama bu hedef onu
çalıştırabilecek bir hedef değil:

- `URL.createObjectURL()` `blob:<origin>/<uuid>` üretir. Şemayı **tarayıcı**
  koyar, dosya değil; dolayısıyla asla `javascript:` ya da `data:` olamaz.
- `<img>`, baytlar SVG olsa bile script çalıştırmaz. SVG script'i yalnızca
  belge **belge olarak** yüklendiğinde çalışır (iframe, object, doğrudan
  gezinme).
- Duyuru seçicisi ayrıca dosyayı `ANNOUNCEMENT_IMAGE_MIME` + `contentMatchesType()`
  ile doğruluyor ve SVG zaten izin listesinde değil (#888/#990).

**Karar: 1 — üç uyarı "false positive" olarak kapatılır.**

Önce seçenek 2 denendi (#1325): `objectUrlSrc()` adında tek bir yardımcı,
`blob:` ile başlamayan her değeri boş string'e çeviriyor ve üç çağrı yeri de
oradan geçiyordu. **Ölçüldü ve işe yaramadı** — CodeQL bu yardımcıyı sanitizer
olarak tanımıyor; PR'da uyarılar aynı satırlarda yeniden tetiklendi
(*"3 new alerts including 3 high severity security vulnerabilities"*). Kod
değişikliği geri alındı: motorun tanımadığı bir koruma uyarıyı kapatmıyor,
üstelik o satırlara dokunan **her** PR'da "3 yeni yüksek uyarı" üretiyor —
insanları CodeQL'i görmezden gelmeye alıştıran türden bir gürültü.

Kapatılacak uyarılar (Security → Code scanning):

| # | Dosya | Kural |
|---|---|---|
| [19](https://github.com/21072026/Internship/security/code-scanning/19) | `src/app/admin/announcements/page.tsx` | `js/xss-through-dom` |
| [20](https://github.com/21072026/Internship/security/code-scanning/20) | `src/components/MessageThread.tsx` | `js/xss-through-dom` |
| [21](https://github.com/21072026/Internship/security/code-scanning/21) | `src/components/MessageThread.tsx` | `js/xss-through-dom` |

Kapatma gerekçesi olarak yukarıdaki üç madde yeterli; "used in tests" değil
**"false positive"** seçilmeli.

⚠️ Yeni bir ek/görsel kompoziti aynı deseni kullanırsa aynı uyarı yeniden
çıkar. O zaman da doğru cevap dosyayı buraya eklemek ve uyarıyı kapatmaktır —
`<img>` bir blob URL'ini çalıştıramaz, bu değişmedi.

## Bilerek yapılan tasarım tercihleri

Bağımlılık ya da tarama bulgusu değil: bir güvenlik özelliğini yaparken bilerek
verilmiş, dar kapsamlı bir taviz. Aynı sorular geçerli — neden, nerede, ne kadar.

### `SSO_REQUIRED` bir adresin SSO zorunlu bir kiracıya ait olduğunu açık eder (#1950)

**Ne:** Zorunlu SSO açık bir organizasyonun kullanıcısı parolayla giriş
denediğinde `src/lib/auth.ts` bcrypt karşılaştırmasından **önce**
`SSO_REQUIRED` fırlatıyor; giriş sayfası "kurumun tek oturum açmayı zorunlu
kılıyor" diyor ve `/auth/sso` bağlantısını gösteriyor. Aynı bilgi
`POST /api/auth/reset`, `/api/register` ve `PUT /api/account` yanıtlarında
`code: "sso_required"` olarak dönüyor.

**Taviz:** Giriş uç noktası bugüne kadar bilinmeyen e-posta ile yanlış parolayı
aynı genel hatayla yanıtlıyordu, yani bir adresin kayıtlı olup olmadığını
söylemiyordu. Bu yeni hata, SSO zorunlu kiracılar için o özelliği bozuyor:
cevabı alan kişi hem adresin var olduğunu hem de hangi tür kiracıya ait
olduğunu öğreniyor.

**Neden kabul edildi:**
- Alternatifi, parolası **doğru** olan bir kullanıcıya "e-posta veya parola
  hatalı" demek. O kişi tekrar deniyor, hesabını kilitliyor ve destek arıyor —
  yani yanlış cevap gerçek bir operasyonel maliyet üretiyor.
- Açığa çıkan bilgi bir bit: "bu adres SSO zorunlu bir organizasyona ait".
  Parola, oturum ya da yetki hakkında hiçbir şey vermiyor.
- Aynı bilgi zaten büyük ölçüde kamuya açık: kiracının SP metadata uç noktası
  (`/api/auth/sso/<slug>/metadata`) kimlik doğrulamasız yayında (#1931) ve
  kurumsal SSO müşterinin kendi duyurduğu bir şey.
- Kontrol, bcrypt'ten **önce** duruyor. Bu bilinçli: verdiğimiz söz "parolayla
  giriş kapalı", "parolayla giriş genelde başarısız" değil — zorunlu bir
  kiracının parola hash'i hiç karşılaştırılmıyor.

**Kapsam:** Yalnızca `ssoEnforced` **ve** `isSsoActive()` doğru olan
organizasyonlar. Muaf (`ssoExempt`) kullanıcılar ve zorunluluk uygulanmayan her
kiracı eski genel hatayı almaya devam ediyor. Ayrıntılar:
[`docs/sso-saml.md`](sso-saml.md) § *Enforced SSO*.

### `WRONG_WORLD_*` bir adresin öbür üründe hesabı olduğunu, parolanın sahibine açık eder (#2590)

**Ne:** Bir kişi iki üründe (internship / marketing) aynı e-postayla ayrı hesap
tutabiliyor ve hangisine gireceğini oturum açtığı host seçiyor
([`docs/worlds.md`](worlds.md)). `src/lib/auth.ts`, parola **doğrulandıktan
sonra**, hesap host'un ürününde değil de öbüründeyse `WRONG_WORLD_INTERNSHIP` /
`WRONG_WORLD_MARKETING` fırlatıyor. Giriş sayfası öbür ürünü **ne adlandırıyor ne
bağlıyor** (bir eylem başladığı dünyada kalır): yalnızca "bu bilgilerle bir <bu
ürün> hesabı yok" diyor.

**Taviz:** Giriş uç noktası bilinmeyen e-posta ile yanlış parolayı aynı genel
hatayla yanıtlıyordu. Bu yeni hata, tek bir durumda o özelliği bozuyor: cevabı alan
kişi bu adres ve parolanın **başka bir yerde** geçerli olduğunu öğreniyor (sayfa
hangisi olduğunu söylemez; ham kod, NextAuth yanıtında, söyler).

**Neden kabul edildi:**
- Alternatifi, parolası **doğru** olan bir kişiye "e-posta veya parola hatalı"
  demek. Tam bu kişi (bakımcının kendisi, iki ürüne de girmesi gereken herkes)
  tekrar dener, kendini kilitler ve destek arar; yanlış cevap gerçek bir
  operasyonel maliyet üretiyor — `SSO_REQUIRED` için yapılan tartımın aynısı.
- Kontrol parola karşılaştırmasından **sonra** duruyor. Bilinmeyen adres, yanlış
  parola ve öbür üründeki bir hesaba yanlış parola aynı `Invalid email or password`
  cevabını alır, aynı sayaçlara yazılır (`login-fail:<email>` ve `AccountLockout`)
  ve aynı kilitte biter; dışarıdan biri için bir sorgu oracle'ı yok. Bilgiyi almak
  için hesabın parolasını zaten bilmek gerekiyor, yani öğrenen kişi o hesabın sahibi.
- Açığa çıkan bilgi iki değerli: "bu adres ve parola öbür üründe". Parola, oturum,
  rol ya da veri hakkında hiçbir şey vermiyor; iki ürünün adı ve host'u zaten
  herkese açık.
- Parola sıfırlama formu bu tavizin **dışında**: `/api/auth/forgot` her durumda
  aynı gövdeyi döndürüyor ve yalnızca host'un dünyasındaki hesaba posta yolluyor;
  öbür üründeki hesaba hiçbir şey gitmiyor.
- Sahte bir `X-Forwarded-Host` hiçbir şeyi genişletmiyor: sahtekâr en fazla kendi
  parolasıyla kendi öbür hesabını seçtiriyor ya da kendi girişini başarısız kılıyor
  (`src/lib/hostWorld.ts`, TRUST NOTE).

**Kapsam:** Yalnızca parolası doğrulanmış girişler. Zorunlu SSO'lu bir kiracının
öbür üründeki hesabı için bcrypt'ten önce `SSO_REQUIRED` gelir (yukarıdaki
istisna). Grant sağlayıcıları (`impersonate`, `sso`, `remember`) parola içermez;
aynı kodu zaten grant'ı elinde tutan kişiye döner.

### `js/xss-through-dom` — kurtarma kodlarını indirme bağlantısı (#1542)

2FA kurtarma kodları ekranda bir kez gösteriliyor ve "indir" düğmesi bunları
`text/plain` bir blob olarak kaydettiriyor (`AccountSettings.tsx` ve
`TwoFactorSetupGate.tsx`). Desen yukarıdaki önizleme vakasıyla aynı aileden —
`URL.createObjectURL()` sonucu bir DOM niteliğine gidiyor — ama **hedef `<img
src>` değil, `<a href>`**, ve bu ayrım gerekçeyi değiştirdiği için ayrı
yazıyorum: bir anchor `javascript:` şemasını çalıştırabilir, bir `<img>`
çalıştıramaz. Burada çalıştıramamasının sebebi başka:

- Şemayı yine **tarayıcı** koyuyor: `createObjectURL()` `blob:<origin>/<uuid>`
  üretir, içerik şemayı seçemez. Yani `href` asla `javascript:` ya da `data:`
  olamaz.
- `a.download` ayarlı, dolayısıyla tıklama bir **indirme**, gezinme değil.
- Blob'un içeriği kullanıcı girdisi değil: uygulamanın kendi API'sinden yeni
  gelmiş kod dizisi, `text/plain` olarak serileştiriliyor.
- Anchor DOM'a hiç eklenmiyor — aynı tick içinde oluşturuluyor, tıklanıyor ve
  URL `revokeObjectURL()` ile iptal ediliyor.

**Karar: 1 — "false positive" olarak kapatılır.** Kodla susturma denenmemeli:
#1325'te ölçüldüğü gibi CodeQL bu sınıfta yardımcı fonksiyonu sanitizer olarak
tanımıyor ve uyarı aynı satırlarda yeniden çıkıyor.

⚠️ **Uyarı numarası doğrulanmadı.** PR #2337'nin CodeQL kapısı *"1 new alert
including 1 high severity security vulnerability"* diyor, ama code-scanning
uyarıları bir ajan oturumundan okunamıyor (yazma izni ister; check run'ın
`output.text`'i boş). Yukarıdaki gerekçe, diff'te bu sınıfa girebilecek **tek**
desenin bu olmasına dayanıyor. Security → Code scanning'de kural/satır bundan
başkasını gösteriyorsa bu bölüm yanlıştır: o zaman doğru hamle bu maddeyi
silip uyarıyı gerçekten adıyla ele almak.

### CSP: `style-src 'unsafe-inline'` ve yalnız geliştirmede `'unsafe-eval'` (#1552)

**Ne:** Sıkı CSP'de (`src/lib/cspPolicy.cjs`, [`csp.md`](csp.md)) `script-src`
nonce + `'strict-dynamic'` taşıyor, `'unsafe-inline'` yok. İki taviz kaldı:

- **`'unsafe-eval'` yalnız `next dev`'de.** Bağımlılık: **React'in geliştirme
  çalışma zamanı** ve Next.js'in dev webpack runtime'ı (`eval` ile kaynak harita
  sarmalayan modüller). Üretim build'i (`NODE_ENV=production`) bunu **hiç
  almıyor**; `scripts/test/csp-policy.test.mjs` ikisini de sabitliyor.
  Üretimde eval isteyen tek kod zod 4'ün JIT yoklamasıydı (`allowsEval`:
  `try { Function("") } catch {}`, `zod/v4/core/util.js`) — rapor akışındaki
  tek ihlaldi. Kaldırılmadı, **kapatıldı** (#3642): `src/lib/zodBrowserConfig.ts`
  (`src/instrumentation-client.ts`'ten) tarayıcıda `jitless` açıyor, zod yoklamayı ve `new Function`
  derlemesini atlıyor. Sunucu tarafı JIT'i koruyor (orada CSP yok).
- **`style-src 'unsafe-inline'`.** React `style` özniteliği yazıyor, Next.js ve
  Tailwind stil enjekte ediyor; bir nonce öznitelikleri kapsayamaz. #1552'nin
  kapsamı `script-src`; stil enjeksiyonu betik çalıştırmaz.

**Nerede açık:** Deploy'larda sıkı politika **varsayılan olarak report-only**;
zorunlu mod `CSP_ENFORCE=1` ile açılıyor (yeniden build gerekmez, env +
yeniden başlatma). E2E sunucuları onu **zorunlu** koşuyor, yani PR kapısı ve
zamanlanmış tam suite her sayfayı zorunlu politika altında açıyor.

**Ne zaman kapanır:** Prod'da `CSP_ENFORCE=1` açılıp `csp.violation`
akışı sessiz kaldığında bu madde yalnız `style-src`'ye iner.

### SCIM 2.0 ve doğrudan HRIS bağlayıcıları (#1970)

**Ne / Taviz:** SCIM 2.0, Workday ve SAP SuccessFactors desteği yok. Anlık,
IdP tarafından itilen hesap kapatma garantisi verilmiyor.

**Neden kabul edildi:** Tam protokol sunucusu ve doğrudan HRIS bağlayıcıları,
imzalı sözleşme ve platform önkoşulları olmadan öncelik değil. İnceleme kararı,
test edilebilir sözleşme kapısı ve kalıcı çözüm kapsamı
[provisioning-strategy.md](provisioning-strategy.md) içinde;
takip [#1970](https://github.com/21072026/Internship/issues/1970).

**Telafi edici kontrol / Kapsam:** [Planlı SFTP/HTTPS CSV beslemesi](roster-feeds.md),
otomatik erişim kapatma ayrıca açıldığında, yalnız kendi organizasyonunun
mentee hesaplarını kapatır; admin ve mentor hesaplarını kapsamaz. İlk başarılı
yokluk tespitinden sonra bekleme süresi (varsayılan bir UTC takvim günü) dolmalı
ve sonraki başarılı çalışma gelmelidir. Oturum geçerlilik damgası ve hatırlanan
cihaz/push token iptali birlikte uygulanır. Satır tabanı, kapatma yüzdesi sınırı,
korunan hesaplar veya okunamayan satırlar kapatmayı durdurabilir. Başarısız,
duraklatılmış veya güncel olmayan besleme erişimi açık bırakabilir: çalışma
kayıtları ve alarmlar izlenmeli, acil kapatma admin tarafından yapılmalıdır.
Varsayılan olarak kapalıdır; gerçek zamanlı değildir ve doğrudan HRIS API
senkronizasyonu anlamına gelmez.

**Gözden geçirme:** 2027-02-16 (üç ay sonra) veya ilgili sistemi adıyla isteyen
imzalı sözleşme geldiğinde, hangisi önceyse. Kapanış için karar kaydındaki tüm
kapılar ve ilgili entegrasyonun doğrulanmış teslimi gerekir; tarih teslim sözü değildir.

## Yeni bir istisna eklerken

0. Bulgu kod taramasından mı geliyor (bağımlılık değil)? Üstteki "Kod taraması"
   bölümüne yaz; sorular aynı, "paket" yerine dosya/kural adı geçer.
1. Neden düzeltilemediğini yaz (yama yok / majör gerekiyor / geçişli).
2. **Bu uygulamada sömürülebilir mi** — sadece "advisory var" yetmez, kod yolunu adlandır.
3. Kalıcı çözümü ve takip issue'sunu yaz.
4. Üstteki "son gözden geçirme" tarihini güncelle.
5. Paket adını **`ters kesme` içinde** yaz ve gerekçe hücresini boş bırakma —
   kapı satırı ancak öyle istisna olarak sayıyor (bkz. yukarıdaki uyarı).

Bir bulgu artık `npm audit` çıktısında görünmüyorsa satırı **sil**: kapı bunu
"gereksiz kalmış istisna" olarak iş özetinde bildiriyor, ama silmek insana
kalıyor. Duran satır bir gün canlı bir karar sanılır.

## Lisans tarafı

Aynı disiplinin lisans karşılığı `scripts/license-policy.mjs` içindeki
`ALLOWLIST`: SPDX olarak çözülemeyen bir lisans dizesi ancak paketin içindeki
LICENSE dosyası okunup **yazılı gerekçeyle** oraya eklenirse geçiyor, ve o
gerekçe [`docs/legal/third-party-licenses.md`](legal/third-party-licenses.md)
envanterine olduğu gibi basılıyor. Kapı: `npm run check:licenses`.

import type en from '../en/help.ts';

const messages: typeof en = {
  helpCenter: {
    title: 'Yardım',
    contents: 'İçindekiler',
    openScreen: 'Bu sayfayı aç',
    backToTop: 'Başa dön',
    guidesLabel: 'Kılavuzlar',
    search: 'Yardımda ara',
    searchButton: 'Ara',
    searchResults: '“{q}” için {n} sonuç',
    searchNone: 'Yardımda “{q}” için bir şey yok. Başka bir sözcük dene.',
    searchClear: 'Kılavuzun tamamına dön',
    faqTitle: 'Sık sorulan sorular',
    faqSearch: 'Sorularda ara',
    faqNoResults: 'Aramana uyan soru yok.',
    commonIntro: 'Bildirimler, hesabın ve sorun bildirme.',
    pinned: 'Bulunduğun sayfa hakkında',
    common: {
      notifications: {
        title: 'Bildirimler',
        body: [
          'Üstteki zil sana gelen yenilikleri gösterir; “Tümünü gör” bütün listeyi açar.',
          'Hesap sayfasındaki “Sana nereden ulaşalım” bölümünde her bildirim türü için uygulamada mı görüneceğini, e-postayla mı geleceğini, telefonuna mı düşeceğini seçersin. Sessiz saatlerinde e-postalar ve push bildirimleri aralık bitene kadar bekler; hiçbiri kaybolmaz. Güvenlik bildirimleri her zaman ulaşır.',
        ],
      },
      account: {
        title: 'Hesabın',
        body: [
          'Menünün altındaki adına tıklayıp “Hesap”ı seç: ad, e-posta adresi, parola, iki adımlı giriş ve oturumunun açık olduğu cihazlar burada.',
          'Bir cihazını kaybedersen ya da tanımadığın bir giriş görürsen oradan “Tüm cihazlardan çıkış yap”ı kullan ve yeni bir parola belirle.',
        ],
      },
      display: {
        title: 'Dil ve görünüm',
        body: [
          'Adının altındaki aynı menüden dili (İngilizce, Türkçe, Almanca), açık ve koyu temayı, yazı boyutunu ve listelerin sıklığını değiştirirsin. Değişiklik yalnızca seni etkiler.',
        ],
      },
      problem: {
        title: 'Bir şey çalışmıyor',
        body: [
          'Her sayfanın köşesindeki “Sorun bildir veya geri bildirim ver” düğmesini kullan. Sayfanın ekran görüntüsünü ve teknik ayrıntılarını ekler; göndermeden önce hepsini görürsün.',
          '“Gönderdiğim geri bildirimler” altında bildirimlerinin durumunu ve verilen yanıtı görürsün.',
        ],
      },
    },
    guides: {
      sales: {
        tab: 'Satış',
        intro: 'Bir lead nasıl gelir, kazanılan anlaşmaya kadar nasıl takip edilir ve ekip arkadaşların ne görür.',
        sections: {
          day: {
            title: 'Güne başlarken',
            body: [
              'Panel tek bir soruya cevap verir: bugün seni ne bekliyor?',
            ],
            steps: [
              '“Sana atananlar”, bir ekip arkadaşının ya da yöneticinin sana verdiği lead’leri gösterir. Lead’i açtığında karttan düşer.',
              '“Bugün”, bugünkü takipleri, toplantıları ve yapılacakları, gecikenlerle birlikte listeler. Her satır kendi lead’ini açar.',
              'İlgi bekleyenler listesi kolay gözden kaçanları ekler: fazla uzun süren bir aşama, bitmek üzere olan bir deneme, geçmiş bir kapanış tarihi, fesih bildiren bir müşteri.',
            ],
          },
          'new-lead': {
            title: 'Yeni lead',
            body: [
              'Bir lead sana üç yoldan gelir: kendin eklersin, sahipsiz birini alırsın ya da biri sana devreder.',
            ],
            steps: [
              'Ekle: panelde ya da panoda “Yeni lead”e bas. Bir e-posta adresi ya da telefon numarası yeter. Sahibi sen olursun.',
              'Al: paneldeki “Atanmamış lead’ler” kendiliğinden gelen lead’leri listeler. “Üzerime al” lead’i ilk aşamada senin panona koyar.',
              'Devredilen: ekip arkadaşının yazdığı sıradaki adımla birlikte “Sana atananlar” altında görünür.',
            ],
          },
          board: {
            title: 'Pano',
            body: [
              'Her sütun bir aşama, her kart bir lead. Kartı sürükleyerek taşı ya da lead’i açıp aşamayı üstten seç. Yanlış kartı mı taşıdın? Çıkan mesajdaki “Geri al”a bas.',
              'Panonun üstündeki “Simgeler ne demek?” karttaki küçük işaretleri açıklar: bu aşamadaki gün sayısı, takip tarihi ve deneme bitişi. Kırmızı, gecikmiş demektir.',
              '“Benim” senin lead’lerini, “Ekip” arkadaşlarınınkini (kurumun izin veriyorsa, yalnızca okumak için), “Devrettiklerim” başkasına verdiklerini gösterir.',
            ],
          },
          'lead-list': {
            title: 'Liste halinde lead’ler',
            body: [
              'Aynı lead’ler tablo halinde; aramak ve toparlamak için daha uygun. Üç görünümü haftada bir açmaya değer: “Takibi geciken”, “Sonraki adımı yok” ve “14 gündür temas yok”. Unutulan lead, sonraki adımı olmayan lead’dir.',
              'Arama e-posta adresini ve telefon numarasını da bulur; biri aradığında işe yarar. Birkaç lead’i işaretleyip hepsine tek seferde takip günü verebilir (“Takip tarihi ver”) ya da onları birlikte bir ekip arkadaşına geçirebilirsin (“Devret”).',
              'Listeden bir lead açınca “Önceki” ve “Sonraki” ile diğerlerini sırayla gezebilirsin. “Listeye dön” aynı filtrelere geri götürür.',
            ],
          },
          'follow-up': {
            title: 'Takip: sırada ne var',
            body: [
              'Açık her lead’in bir takibi olmalı: ne yapacaksın ve ne zaman. Takibi lead sayfasında girersin. O gün sana bir hatırlatma gelir.',
            ],
            steps: [
              '“Takip ekle”ye bas, günü seç ve sonraki adımı yaz.',
              'İşi yaptığında “Takibi tamamla”ya bas. Etkileşim formu notunla birlikte açılır; kaydedince takip kapanır ve yenisini planlayabilirsin.',
              '“Bir ekip arkadaşını haberdar et” notunu takip tarihiyle birlikte ona gönderir.',
            ],
          },
          interactions: {
            title: 'Etkileşimler: ne yapıldı',
            body: [
              'Her aramayı, e-postayı ve toplantıyı lead sayfasında kaydet (orada N tuşu da olur). Kaydettiğin ilk temas yeni lead’i ilk aşamadan ilerletir; çıkan mesajda “Geri al” vardır.',
              'Aramada yönü ve dakikayı da yazabilirsin. Açan olmadı mı? “Ulaşılamadı — deneme”yi işaretle: geçmişte durur ama temas sayılmaz.',
              'Yanlış mı yazdın? Lead sayfasında kaydı aç, “Düzenle” ya da “Sil”i seç. Silinen etkileşim geri getirilemez.',
              'Tek bir lead’le değil firmanın kendisiyle ilgili görüşmeler, hesap sayfasındaki notlara yazılır.',
            ],
          },
          'hand-over': {
            title: 'Lead’i bir ekip arkadaşına devretmek',
            steps: [
              'Panoda kartı, üstteki şeritte ekip arkadaşının üzerine sürükle ya da lead sayfasında “Devret”e bas.',
              'Ne yapması gerektiğini seçip kısa bir not yaz ya da mevcut takibi olduğu gibi bırak.',
              'Lead artık onun. Ona bildirim gider ve bütün geçmişi görür; sen lead’i “Devrettiklerim” altında bulursun.',
            ],
          },
          calendar: {
            title: 'Takvim ve toplantılar',
            body: [
              'Takvim toplantılarını, takiplerini ve deneme bitişlerini gösterir. Oradaki “Yeni toplantı” ya da lead sayfasındaki “Toplantı planla” ile toplantı kurarsın. Görüntülü görüşme linkini boş bırakırsan kayıtlı odan ya da yeni bir oda kullanılır.',
              'Planlanmış toplantı henüz temas değildir. Gerçekleştikten sonra etkileşim olarak kaydet.',
            ],
          },
          trial: {
            title: 'Denemeler',
            body: [
              'Lead deneme aşamasındayken denemenin bittiği günü gir. Tarih yoksa bitmeden önce kimseye hatırlatma gitmez.',
              'Biten bir denemeyi daha geç bir tarih girerek uzatırsın; lead süren deneme aşamasına döner.',
            ],
          },
          value: {
            title: 'Tahmini değer ve tahmin tablosu',
            body: [
              'Hesabın aylık değerini, anlaşmanın ne zaman kapanmasını beklediğini ve olasılığını gir. Ekip sayfasındaki tahmin bu üçünden hesaplanır. Yaklaşık rakam yeter; boş alan tahminde eksik kalır.',
            ],
          },
          accounts: {
            title: 'Hesaplar',
            body: [
              'Hesap, lead’lerinin arkasındaki firmadır: iletişim kişisi, lead’leri ve firma hakkındaki notların. Liste, kendi lead’lerinin bağlı olduğu hesapları gösterir.',
              'Firma adıyla ya da iletişim kişisinin e-posta adresiyle ara. Her satırda aylık açık değer ve son temas görünür.',
            ],
          },
          outbox: {
            title: 'Giden kutusu',
            body: [
              'Lead’lerine ve müşterilerine gidecek e-postalar, biri onaylayana kadar burada bekler. Önizlemeyi oku, sonra gönder, zamanla ya da sil. Kimsenin karar vermediği e-postanın süresi dolar ve gönderilmez.',
            ],
          },
          team: {
            title: 'Ekip',
            body: [
              'Ekip kaç lead’i takip ediyor, bunlar hangi aşamada, bu hafta ve bu ay ne kazanıldı, ne kaybedildi. Yalnızca isimler ve sayılar görünür, lead’in içeriği görünmez.',
            ],
          },
          'sales-report': {
            title: 'Satış raporu',
            body: [
              'Başlangıç sayfandaki “Satış raporu” kartı bir dönemde ne kazanıldığını, ne kaybedildiğini, kazanmanın ne kadar sürdüğünü ve satışların neden kaybedildiğini gösterir. Ekibin lead’lerine erişimin yoksa kendi rakamlarını görürsün.',
            ],
            steps: [
              'Dönemi üstten seç, örneğin “Geçen ay” ya da “Bu çeyrek”.',
              'Kazanılan ya da kaybedilen sayısına veya bir nedene tıkla; arkasındaki kayıtlar açılır.',
              '“Kazanma oranı” kazanılanları kaybedilenlerle karşılaştırır. Sonradan iptal eden müşteriler bu orana girmez.',
              '“CSV indir” yalnızca en yeni kayıtları değil, listenin tamamını verir.',
            ],
          },
        },
        faq: {
          items: {
            attempt: {
              q: 'Aradım ama açan olmadı. Kaydedeyim mi?',
              a: 'Evet. “Arama”yı seç ve “Ulaşılamadı — deneme”yi işaretle. Lead’de kaç kez denendiği görünür, “son temas” da doğru kalır.',
            },
            'already-exists': {
              q: '“Yeni lead” bu hesabın zaten var olduğunu söylüyor. Ne yapayım?',
              a: 'Hesap bir ekip arkadaşında ve hiçbir şey oluşturulmadı. Mesaj, mümkünse sahibinin adını da yazar. Ona yaz ya da lead’in sende olması gerekiyorsa bir yöneticiye sor.',
            },
            'colleague-lead': {
              q: 'Bir lead’i neden düzenleyemiyorum?',
              a: 'Lead bir ekip arkadaşına ait; üstteki şerit adını gösterir ve oradan ona yazabilirsin. Bir lead’i yalnızca sahibi, dağıtımdan sorumlu kişi ya da bir yönetici değiştirir.',
            },
            'lost-too-early': {
              q: 'Müşteri sessizleşti. Lead’i kaybedildi mi işaretleyeyim?',
              a: 'Deneme sürüyorsa ya da bir cevap bekleniyorsa hayır. Onun yerine takip gir. Müşteri hayır dediğinde ya da artık denemeyi bıraktığında kaybedildi işaretle.',
            },
            'came-back': {
              q: 'Kaybedilen müşteri geri döndü. Yeni lead mi açayım?',
              a: 'Hayır. Eski lead’i aç ve “Müşteri geri döndü”yü kullan: yeni deneme ya da yeniden imza. Geçmiş hesapta kalır, dönüş yeni bir kazanım sayılır.',
            },
            'who-sees-notes': {
              q: 'Takip notumu kim okur?',
              a: 'Sen ve yöneticiler; ekip arkadaşların ancak kurumun ekibe lead’lerin tamamını açtıysa. Müşteri asla görmez.',
            },
            'wrong-stage': {
              q: 'Bir lead’i bir süre önce yanlış aşamaya taşıdım. Nasıl düzeltirim?',
              a: 'Panoda ya da lead sayfasında geri taşı. İki taşıma da geçmişte kalır.',
            },
          },
        },
      },
      salesAdmin: {
        tab: 'Yönetici',
        intro: 'Satışı yürütmek: lead’ler nereden gelir, onlarla kim ilgilenir ve senden ne karar bekler.',
        sections: {
          day: {
            title: 'Güne başlarken',
            body: [
              'Panel hâlâ cevap bekleyen demo taleplerini, kimsenin ilgilenmediği lead’leri ve her aşamada kaç lead olduğunu gösterir. Soldaki menüde birbirine yakın sayfalar tek satırda toplanır; aralarında sayfanın üstündeki sekmelerle geçersin.',
            ],
          },
          requests: {
            title: 'Demo talepleri',
            body: [
              'Herkese açık sayfalarda form dolduran herkes “Demo talepleri” altında görünür.',
            ],
            steps: [
              'Varsayılan aday sahibi seçiliyse talep kendiliğinden o temsilcinin panosuna düşer. Değilse sen “Pipeline’a ekle”yi seçene kadar “Sahipsiz” kalır.',
              'Sahibi “Ayarlar” altında, “Satış ekibi” sekmesindeki “Varsayılan aday sahibi” alanında seçersin.',
              '“İletişime geçildi işaretle” ve “Kapat” listeyi kısa tutar; yeni talepler böylece göze çarpar.',
            ],
          },
          assign: {
            title: 'Lead atamak',
            body: [
              '“Müşteri Adayları” sayfasında “Atanmadı” filtresi kimsenin ilgilenmediği lead’leri listeler. Bir ya da birkaçını seç ve “Temsilci ata”ya bas. Temsilciye bildirim gider ve bütün geçmişi görür.',
            ],
          },
          board: {
            title: 'Pano',
            body: [
              'Bütün temsilcilerin bütün lead’leri, aşamalarına göre. Kartı sürükleyerek taşı; yanlış kartsa çıkan mesajdaki “Geri al”a bas. “Sorumlu” filtresi tek bir temsilcinin lead’lerini gösterir.',
            ],
          },
          team: {
            title: 'Satış ekibin',
            body: [
              'Temsilcileri “Kullanıcılar” altındaki “Davet Gönder” sekmesinden davet et. Satışa özel işlemler kullanıcı satırının menüsünde:',
            ],
            steps: [
              '“Lead dağıtıcısı yap”: kişi bütün satış kayıtlarını görür ve herhangi bir lead’i herhangi bir temsilciye verebilir; yönetici olması gerekmez.',
              '“Lead devrini kapat”: ekip arkadaşları bu kişiye artık lead devredemez, örneğin izindeyken. Kendi lead’leri onda kalır.',
              'Temsilcilerin birbirinin lead’lerini okuyup okuyamayacağını “Ayarlar” altında, “Satış ekibi” sekmesinde belirlersin.',
            ],
          },
          accounts: {
            title: 'Şirketler',
            body: [
              '“Şirketler” bütün firmaları, iletişim kişileri ve lead’leriyle listeler. “Yeni lead / şirket” telefondan ya da fuardan gelen bir lead’i girer. Zaten var olan firma ikinci kez açılmaz.',
              'Birkaç şirketin sahibini birden değiştirmek için onları işaretle, sahibi seç ve “Sahibi ata”ya bas. “Sahibi yok” filtresi sahipsiz şirketleri gösterir.',
            ],
          },
          outbox: {
            title: 'E-postaları onaylamak',
            body: [
              'Lead’lere ve müşterilere gidecek e-postalar, biri gönderene, zamanlayana ya da silene kadar “Giden kutusu”nda bekler. Ayarlardan tamamen de kapatabilirsin. Kendi ekibine giden e-postalar her zaman gider.',
            ],
          },
          deadlines: {
            title: 'Süresi geçen aşamalar',
            body: [
              '“SLA kuyruğu” bir aşamada izin verilenden uzun kalan lead’leri listeler. “Onayla” üst kademeye iletilmesini durdurur; aşama ilerleyince kayıt listeden çıkar. Süreleri “Ayarlar” altında, “Pipeline ve süreler” sekmesinde belirlersin.',
            ],
          },
          automation: {
            title: 'Otomasyon',
            body: [
              '“Aşama otomasyonu” bir lead bir aşamaya girdiğinde ya da çıktığında belirli adımları çalıştırır: bildirim, şablon e-posta ya da etiket gibi. Kural ancak “Kuru çalıştır”dan sonra açılabilir; bu, kuralın ne yapmış olacağını gösterir ve hiçbir şey göndermez.',
            ],
          },
          affiliates: {
            title: 'Affiliate',
            body: [
              'Partnerler, müşterileri, komisyonlar ve ödemeler “Affiliate” altında kendi bölümündedir. Oradaki “Yardım” sekmesi her ay yapılacak adımları anlatır.',
            ],
          },
          reports: {
            title: 'Raporlar',
            body: [
              '“Analitik” genel resmi, “Raporlar” kırılımına inebileceğin tek tek sayıları verir. “Zamanlanmış raporlar” ile bir kişiye her hafta, ay ya da üç ayda bir e-postayla rapor gider: tablo, CSV ya da Excel olarak.',
            ],
          },
          access: {
            title: 'Hesaplar ve yetkiler',
            body: [
              '“Kullanıcılar” sayfasında:',
            ],
            steps: [
              '“Pasifleştir” erişimi kapatır, kayıtları korur. Biri ayrıldığında doğru seçim budur.',
              '“İki adımlı doğrulamayı sıfırla” telefonunu ve kurtarma kodlarını kaybeden kişi içindir. Önce gerçekten o kişi olduğundan emin ol.',
              '“Yönetici kademeleri” altında bir yöneticinin yetkisinin nereye kadar uzandığını belirlersin. Gözlemci her şeyi okur, hiçbir şeyi değiştirmez.',
            ],
          },
          'clean-up': {
            title: 'Yinelenenler ve eski veriler',
            body: [
              '“Yinelenenler” büyük olasılıkla iki kez kaydedilmiş kişileri ve şirketleri listeler. “Karşılaştır ve birleştir” iki kaydı yan yana gösterir; hangisinin kalacağını sen seçersin. Listede olmayan iki kaydı “İki kaydı kendin seç” ile aynı şekilde birleştirirsin. Birleştirme kalıcıdır ve parolanı ister. Kayıtlar farklıysa “Yinelenen değil”e bas, çift listeden çıkar. “Veri saklama” uzun süredir temas edilmeyen potansiyel müşterileri listeler; hiçbir şey kendiliğinden silinmez, kararı sen verirsin.',
            ],
          },
        },
        faq: {
          items: {
            'rep-leaves': {
              q: 'Bir temsilci ayrılıyor. Ne yapayım?',
              a: 'Önce lead’lerini “Temsilci ata” ile ekip arkadaşlarına ver, sonra hesabı pasifleştir. Geçmiş her lead’de kalır.',
            },
            'mail-not-sent': {
              q: 'Bir müşteriye neden e-posta gitmedi?',
              a: 'Önce “Giden kutusu”na bak: onay bekliyor olabilir. Değilse “E-posta kaydı” gönderildi mi, atlandı mı, başarısız mı oldu ve neden, yazar.',
            },
            'invitation-missing': {
              q: 'Davet ulaşmadı. Şimdi ne olacak?',
              a: 'Davetteki bağlantıyı kopyalayıp kendin gönder. 7 gün geçerlidir; süresini “Davetler” sekmesinden uzatabilirsin.',
            },
            'what-reps-see': {
              q: 'Bir temsilcinin ne gördüğünü nasıl öğrenirim?',
              a: 'Satış rehberi de burada: bu sayfanın üstünden geç.',
            },
          },
        },
      },
    },
  },
  helpMentor: {
    tab: 'Mentor',
    intro: 'Mentee sana nasıl gelir, süreci nasıl ilerletirsin ve mentee’n neleri görür.',
    sections: {
      day: {
        title: 'Güne başlarken',
        body: [
          'Panel, seni bekleyen işlerle açılır.',
        ],
        steps: [
          '“Dikkat gerektiriyor” önce bakman gereken mentee’leri listeler: yanıtsız bir soru, bir toplantı talebi, süresi geçen bir aşama, günü gelen bir takip ya da uzun süredir temas olmaması. Her satır mentee’yi açar.',
          'Yeni katılan bir mentee için ilk haftanın kısa bir listesi çıkar. Adımların çoğu, gerçekleştiğinde kendiliğinden işaretlenir.',
          'İlk temasta yazdığın ama hiç yanıt vermeyen kişiler listede gizlenir. “Mentee’lerim” sayfasındaki “Pasifleri göster” onları geri getirir.',
        ],
      },
      'new-mentee': {
        title: 'Yeni mentee almak',
        body: [
          'Dört yolu var; program ekibi de sana birini atayabilir.',
        ],
        steps: [
          'Başvuru bağlantısı: “Başvurular” sayfasından kopyalayıp paylaş. Başvurular sen kabul ya da reddedene kadar orada bekler; başvurana her iki durumda da haber gider.',
          'Davet: “Mentee davet et” e-posta gönderir ya da senin ileteceğin bir bağlantı oluşturur. O bağlantıyla kaydolan kişi senin mentee’n olur. Bağlantı bir kez ve 7 gün geçerlidir. E-postayla davet edilip kaydolmayan kişiye, süre dolmadan yaklaşık iki gün önce bir hatırlatma gider.',
          'Teklif: “Mentorluk teklif et” teklife açık kişileri listeler. Yanıt için 14 günleri var. Aynı anda 3 teklifin bekleyebilir, 7 günde 5 teklif gönderebilirsin.',
          'Elle: zaten birlikte çalıştığın biri için “Mentee’lerim” sayfasındaki “Mentee Ekle”. Kişiye parolasını belirleyeceği bir bağlantı gider.',
        ],
      },
      capacity: {
        title: 'Kaç mentee alırsın',
        body: [
          '“Profilim” sayfasında “Mentee kapasitesi”ni gir. Sayıyı değiştirmeden ara vermek için hesap sayfasındaki “Yeni mentee alabilirim”i kapat. İkisi de mevcut mentee’lerini etkilemez.',
        ],
      },
      'mentee-page': {
        title: 'Mentee sayfası',
        body: [
          'Bir eşleşmeyle ilgili her şey tek sayfada. Adın altındaki bağlantılar bölümlere götürür: etkileşim kaydı, hedefler, gündem, belgeler, sorular ve diğerleri.',
          'En üstte aşamayı, istersen aşamanın son tarihini belirlersin. Aşama değişince mentee’ne haber gider; o bunu “Sürecim” altında görür. Aşama geçmişi her değişikliği saklar.',
        ],
      },
      log: {
        title: 'Görüşmeyi kaydetmek',
        body: [
          'Mentee’yi aç ve “Kayıt Ekle”yi seç: tarih, tür ve ne konuştuğunuz. Aynı formda sonraki takibi de ayarlayabilirsin.',
          'Mentee’n bu kayıtları okuyabilir. Yalnızca senin görmen gerekenleri “Özel notlar”a yaz.',
          'İkinizin arasındaki mesajlar da temas sayılır; her yazışmayı ayrıca kaydetmen gerekmez.',
        ],
      },
      'follow-up': {
        title: 'Takip: sırada ne var',
        body: [
          'Takip, bir mentee için kendine koyduğun hatırlatmadır: bir tarih ve sonraki adım. Tarih geçince mentee “Dikkat gerektiriyor” altında görünür. “Takibi tamamla” onu kapatır.',
        ],
      },
      meetings: {
        title: 'Toplantılar',
        steps: [
          'Haftalık saatlerini “Müsaitlik” altında gir. Mentee’lerin toplantı isterken bu saatlerden seçer. Randevu kuralları, ne kadar önceden haber istediğini ve haftada en fazla kaç toplantı yapacağını belirler.',
          'Kendin toplantı kurmak için “Toplantılar” sayfasını kullan. Bağlantıyı boş bırakırsan görüntülü görüşme odası oluşturulur.',
          'Düzenli bir saat için mentee sayfasındaki “Tekrarlayan yap”ı kullan. İkinize de bir gün ve bir saat önce hatırlatma gider.',
          'Tatilini “Uzaktayım” altında gir. O günlerde hiçbir saatin önerilmez.',
          'Dışarıdan biri de mi katılacak? Planlanmış toplantının altındaki “Dış katılımcı davet et” ona daveti gönderir. “Geri al” dersen bağlantısı çalışmaz.',
          'Toplantılarını Google ya da Outlook’ta da görmek için “Hesap” sayfasını aç ve “Bağlı takvimler” altında takvimini bağla. Önceden planlanmış toplantılar da eklenir.',
        ],
      },
      agenda: {
        title: 'Gündem ve tutanak',
        body: [
          '“Oturum gündemi” bir sonraki görüşmenin listesidir. Bir rehberle ya da boş listeyle başla; ikiniz de madde ekleyebilirsiniz, açık kalanlar sonraki oturuma devredilir.',
          '“Oturum tutanağı” anlaştıklarınızı tutar. Aynı metni ikiniz de okur ve düzenlersiniz. “- [ ]” ile başlayan satır bir aksiyon maddesidir; birinizin yapılacağına çevirebilirsin.',
        ],
      },
      goals: {
        title: 'Hedefler ve yapılacaklar',
        body: [
          'Hedef, mentee’nin varmak istediği yerdir; adımları, hedef tarihi ve başarı ölçütü olabilir. Yapılacak ise bitiş tarihi olan tek bir iştir.',
          '“Kim görebilir” ile hedefin ikinize mi, programa da mı, yoksa yalnızca sana mı açık olduğunu seçersin.',
        ],
      },
      reports: {
        title: 'Haftalık raporlar',
        body: [
          'Mentee’yi aç ve “Haftalık raporlar” sekmesine geç. Raporu oku, sonra “Onayla” ya da “Değişiklik iste”. Değişiklik isterken bir yorum yaz: mentee’n neyi değiştireceğini oradan anlar.',
        ],
      },
      evaluation: {
        title: 'Değerlendirme ve geri bildirim',
        body: [
          '“Değerlendirme” altında mentee’ni ara dönemde ya da sonda puanlarsın. Mentee’n bunu okuyabilir. 7 gün boyunca düzeltebilirsin.',
          'Mentee’lerin de seni değerlendirir. Bunları “Geri bildirim” sayfasında bulursun.',
          'Aynı sayfadaki “Toplantıların ne kadar faydalı bulunuyor” ayda bir güncellenen bir ortalamadır. Kimin ne verdiği anlaşılmasın diye yeterince farklı mentee yanıtlayınca görünür.',
        ],
      },
      questions: {
        title: 'Sorular ve mesajlar',
        body: [
          'Mentee’nin sorduğu sorular, sen yanıtlayana kadar mentee sayfasında bekler. Kısa konular için “Mesajlar” var. Birkaç mentee’ye birden yazmak için “E-posta” sayfasını kullan.',
        ],
      },
      events: {
        title: 'Grup oturumları',
        body: [
          'Birden çok kişiyle bir sunum ya da ofis saati için. Zamanı ve kontenjanı sen belirlersin, kişiler kendileri kaydolur, boşalan yer yedek listeden dolar. Kimin geldiğini başlangıçtan 15 dakika öncesinden itibaren işaretlersin.',
        ],
      },
      interviews: {
        title: 'Mülakat talepleri',
        body: [
          'Bir şirket mentee’lerinden biriyle görüşmek istiyor. “Mülakat talepleri” sayfasında onaylar ya da reddedersin; şirket gerekçeyi görür. Onaydan sonra önerilen saatlerden birini seçersin.',
        ],
      },
      ending: {
        title: 'Ara vermek ve sonlandırmak',
        body: [
          '“Eşleşme durumu” altında eşleşmeyi, örneğin sınav döneminde, duraklatır ya da sonlandırırsın. Sonlandırırken bir sebep seçersin. Yazdığın her şey okunabilir kalır.',
          'Staj tamamlandığında “Sertifika oluştur” bir sertifika ya da referans mektubu hazırlar ve mentee’nin belgelerine kaydeder.',
        ],
      },
    },
    faq: {
      items: {
        'who-sees-log': {
          q: 'Kaydettiklerimi mentee’m okuyabilir mi?',
          a: 'Evet. Etkileşimleri, değerlendirmeleri ve oturum tutanaklarını ikiniz de görürsünüz. “Özel notlar”ı yalnızca sen ve yöneticiler görür.',
        },
        'never-replied': {
          q: 'Bir mentee listemden kayboldu. Nerede?',
          a: 'İlk temasta yazdığın ama hiç yanıt vermeyen biri bir süre sonra gizlenir. “Mentee’lerim” sayfasında “Pasifleri göster”i seç. Kişi yazdığı anda kendiliğinden geri gelir.',
        },
        'no-recent-contact': {
          q: 'Neden “Yakın zamanda temas yok” yazıyor? Dün konuştuk.',
          a: 'Uygulama yalnızca aranızdaki mesajları ve kaydedilen etkileşimleri sayar. Dünkü aramayı kaydet, uyarı kalkar.',
        },
        'cannot-offer': {
          q: 'Neden yeni bir teklif gönderemiyorum?',
          a: 'Ya 3 teklifin hâlâ bekliyor, ya son 7 günde 5 teklif gönderdin ya da kapasiten dolu. Sayfa hangisi olduğunu yazar. Bekleyen bir teklifi geri çekebilirsin.',
        },
        'change-mentor': {
          q: 'Mentee’min başka bir mentora geçmesi gerekiyor. Ne yapayım?',
          a: 'Program ekibine söyle. Bir yönetici eşleşmeyi devreder, hiçbir şey kaybolmaz. Bunun için eşleşmeyi sonlandırma.',
        },
        'link-not-arrived': {
          q: 'Mentee’me parola bağlantısı ulaşmadı.',
          a: 'Mentee’yi aç. Parola belirlenmediği sürece e-posta adresini orada düzeltip bağlantıyı yeniden gönderebilir ya da kopyalayıp kendin iletebilirsin.',
        },
      },
    },
  },
  helpMentee: {
    tab: 'Mentee',
    intro: 'Profilinden mentoruna, hedeflerinden ilk işine: neyi nerede yaparsın ve kim neyi görür.',
    sections: {
      start: {
        title: 'Başlarken',
        body: [
          'Panel, ilk adımlar bitene kadar “Başlayalım” kutusunu gösterir.',
        ],
        steps: [
          '“Profilim”i doldur: üniversite, yetenekler ve hedeflediğin pozisyon. Paneldeki gösterge neyin eksik olduğunu yazar.',
          'CV’ni yükle. Mentor talep edebilmek için CV’n, üniversiten ve en az bir yeteneğin gerekir.',
          'Bir kart eksik belge istiyorsa onu da aynı sayfadan yükle.',
        ],
      },
      'find-mentor': {
        title: 'Mentor bulmak',
        body: [
          'Program ekibi sana bir mentor atayabilir. Kendin de harekete geçebilirsin.',
        ],
        steps: [
          'Menüden “Mentorlar”a bak ve bir profil aç. “Bu mentoru iste” o kişiyle bir talep başlatır.',
          'Ya da panelden “Mentor talep et”i kullan. Ne aradığını yaz; tercih ettiğin mentor bir istektir, garanti değildir. 14 gün yanıt gelmezse talep kapanır, yenisini gönderebilirsin.',
          '“Mentorlar bana mentorluk teklif edebilir” açıksa mentorlar da sana gelebilir. O zaman panelde kabul ya da reddedersin.',
        ],
      },
      journey: {
        title: 'Sürecim',
        body: [
          'Paneldeki bu sekme hangi aşamada olduğunu, sırada ne olduğunu ve şimdi ne yapabileceğini gösterir. Aşamayı mentorun ya da program ekibi değiştirir, sana bildirim gelir.',
        ],
      },
      messages: {
        title: 'Soru, mesaj, toplantı',
        steps: [
          'Kısa bir şey: “Mesajlar”.',
          'Düzgün bir yanıt gereken soru: “Sorular ve talepler” altında “Mentoruna sor”. Mentorun yanıtlayana kadar açık kalır.',
          'Görüşme: aynı yerde “Toplantı iste”. Mentorunun müsait saatlerinden birini seç ya da başka bir saat öner. Mentorunun kabul etmesi gerekir.',
          'Yaklaşan toplantılar panelde durur. Katılıp katılmayacağını orada belirt. Takvim sekmesinden hepsini kendi takvim uygulamana ekleyebilirsin.',
        ],
      },
      goals: {
        title: 'Hedefler ve yapılacaklar',
        body: [
          '“Hedefler ve geri bildirim” hedeflerini tutar. Sen de mentorun da ekleyebilirsiniz; “Kim görebilir” ile birini yalnızca kendine saklayabilirsin. Tamamlandı işaretlediğin hedef arşive geçer.',
          'Menüdeki “Yapılacaklar” bitiş tarihi olan tek tek işlerdir: kendi yazdıkların ve mentorunun verdikleri.',
        ],
      },
      'weekly-report': {
        title: 'Haftalık rapor',
        body: [
          '“Hedefler ve geri bildirim” altında haftada bir ne üzerinde çalıştığını, kaç saat harcadığını ve seni neyin engellediğini yazarsın.',
        ],
        steps: [
          '“Taslak kaydet” sonraya saklar; mentorun raporu “Raporu gönder”den sonra inceler.',
          'Mentorun değişiklik isterse yorumu oku, raporu düzelt ve yeniden gönder. Onaylanan rapor artık değiştirilemez.',
          'Cuma öğleden sonraya kadar rapor yoksa sana hatırlatma gelir.',
          'Bir haftayı kaçırdın mı? Formun üstünde hâlâ açık olan haftalar durur. Birini seç ve yaz, geç teslim sayılır.',
          '“Staj günlüğünü yazdır” raporları kâğıda döker, örneğin üniversiten için.',
        ],
      },
      feedback: {
        title: 'İki yönlü geri bildirim',
        body: [
          '“Hedefler ve geri bildirim” altında mentorunun yazdığı değerlendirmeleri okursun, sen de mentorunu değerlendirebilirsin. Mentorun bunu adınla görür; 7 gün boyunca düzeltebilirsin.',
        ],
      },
      notes: {
        title: 'Notlarım',
        body: [
          'Kendi defterin. Yalnızca sen görürsün; mentorun da program ekibi de göremez. Nottaki bir satırı tek tıkla hedefe ya da göreve çevirebilirsin.',
        ],
      },
      jobs: {
        title: 'İlanlar ve başvurular',
        body: [
          '“İlanlar” programındaki şirketlerin açık pozisyonlarını listeler. Birini açıp “Başvur”u seç; ön yazı isteğe bağlıdır. “Başvurularım” her başvurunun durumunu gösterir; oradan geri de çekebilirsin.',
        ],
      },
      offer: {
        title: 'Teklif geldiğinde',
        body: [
          'Teklif, karar vermen gereken tarihle birlikte panelde görünür. Sakince oku: kabul ederken bir kez daha sorulur, reddederken bir neden istenir.',
        ],
      },
      projects: {
        title: 'Projeler ve grup oturumları',
        body: [
          '“Projeler” üzerinde çalıştıklarını gösterir. Proje vitrininde ekip arayan başka projeleri bulursun. “Grup oturumları” sunumları ve ofis saatlerini listeler; doluysa yedek listeye gir, yer açılırsa haber verilir.',
        ],
      },
      visibility: {
        title: 'Başkaları senin neyini görür',
        body: [
          'Mentorun ve program ekibi profilini ve CV’ni görür. Şirketler seni aramalarında ancak “Hesap” sayfasında izin verirsen bulur, o zaman da e-postan ve telefonun görünmez. Herkese açık profil de senin seçimin; “Profilim” sayfasından açarsın.',
          '“Etkinliğim” mentorunun senin hakkında gördüğü özetin aynısını gösterir.',
        ],
      },
      end: {
        title: 'Mentorluk tamamlandığında',
        body: [
          'Her şey okunabilir kalır: mentorun, aşamaların, geri bildirimlerin. Yeni soru, toplantı talebi ve haftalık rapor kapanır. Mentorun sertifika oluşturduysa onu “Sürecim” altından indirirsin.',
        ],
      },
    },
    faq: {
      items: {
        'no-answer': {
          q: 'Mentorum yanıt vermiyor. Ne yapabilirim?',
          a: '“Sorular ve talepler” altında sor: açık soru, yanıtlanana kadar mentorunun listesinde görünür. Yine bir şey olmazsa program ekibine yaz ya da farklı bir mentor iste.',
        },
        'other-mentor': {
          q: 'Mentorumla olmuyor. Değiştirebilir miyim?',
          a: 'Evet. Panelde “Farklı bir mentor iste”yi seç ve bir sebep belirt. Mentorun sebebi de notunu da görmez; program ekibi birini bulana kadar hiçbir şey değişmez.',
        },
        'who-reads-reports': {
          q: 'Haftalık raporlarımı kim okur?',
          a: 'Mentorun ve program ekibi. Taslak incelenmez.',
        },
        'cannot-request': {
          q: 'Neden mentor talep edemiyorum?',
          a: 'Profilinde bir eksik var: üniversite, en az bir yetenek ya da CV. Kart hangisi olduğunu yazar. Bekleyen bir talebin varsa önce onun yanıtını bekle.',
        },
        'found-elsewhere': {
          q: 'Başka yerde staj buldum. Şimdi ne olacak?',
          a: 'Mentoruna söyle. Uygun aşamayı o seçer, böylece kimse senin için aramaya devam etmez. Kaydın kalır.',
        },
        'delete-account': {
          q: 'Verilerimi alabilir ya da silebilir miyim?',
          a: 'Evet, ikisi de hesap sayfasında: verilerini indir ya da hesabı sil. Silme geri alınamaz.',
        },
      },
    },
  },
  helpCompany: {
    tab: 'Şirket',
    intro: 'Şirket profilinden işe alıma: pozisyonlar, adaylar, mülakatlar ve ekibinizin yetkileri.',
    sections: {
      start: {
        title: 'Başlarken',
        body: [
          'Genel görünümdeki “Başlarken” kartı kalan adımları listeler. En önemli ikisi:',
        ],
        steps: [
          'Şirket profilini tamamlayın: logo, açıklama, sektör ve büyüklük. Bunları adaylar ve program ekibi görür.',
          'Şirketinizi doğrulatın. O zamana kadar pozisyonları yalnızca taslak olarak kaydedebilirsiniz ve herkese açık sayfanız yayına girmez. Kartta bir DNS kaydı görünüyorsa eklemeniz süreci hızlandırır.',
        ],
      },
      roles: {
        title: 'Pozisyon açmak',
        body: [
          '“İş talepleri” sayfasında “İş talebi oluştur”u seçin: başlık, kontenjan, gerekli yetkinlikler, şehir, çalışma şekli ve başlangıç tarihi. Yetkinlikler ne kadar netse önerilen adaylar o kadar uygun olur.',
          'Durum “Açık” olunca adaylar pozisyonu “İlanlar” altında görür. “Beklemede” ara verir. Adayların başvururken yanıtlayacağı en fazla 8 ön eleme sorusu ekleyebilirsiniz.',
        ],
      },
      applicants: {
        title: 'Adaylar',
        body: [
          'Pozisyonu açın. Her sütun bir aşamadır ve içinde kaç kişi olduğunu gösterir.',
        ],
        steps: [
          'Karttaki isme tıklayınca yetkinlikler, eğitim ve şehir açılır. “Tam profili aç” bir mentorun doğruladıklarıyla birlikte daha fazlasını gösterir.',
          'Kişileri ön elemeye ya da kısa listeye taşıyın veya bir gerekçeyle reddedin. Birkaçını birden taşımak için önce onları seçin.',
          'Mülakat, teklif ve işe alındı aşamalarını mentor ya da program ekibi girer; böylece iki taraf da aynı durumu görür.',
          'Genel görünümde uygun birini mi gördünüz? “Bu pozisyona aday ekle” ile ekleyin.',
        ],
      },
      interest: {
        title: 'İlgi bildirmek',
        body: [
          'Genel görünüm şirketinize bağlı adayları listeler. Aday sayfasında “İlgileniyorum”, “Kısa listeye aldım” ya da “Geç”i seçin, isterseniz not ekleyin. Mentora hemen haber gider.',
        ],
      },
      interviews: {
        title: 'Mülakat talep etmek',
        steps: [
          'Kısa listedeki bir adayın kartında “Mülakat talep et”i seçin ve birkaç saat önerin.',
          'Mentor ya da program ekibi onaylar veya reddeder. Reddederlerse gerekçeyi görürsünüz.',
          'Saat belirlenince mülakat takviminize düşer. Mülakatçılara e-postayla davet gider, hesap açmaları gerekmez.',
        ],
      },
      'talent-pool': {
        title: 'Yetenek havuzu',
        body: [
          'Yöneticiniz açtıysa, şirketlerin kendisini bulmasına izin veren bütün adaylarda arama yapabilirsiniz. E-posta adresini ve telefonu görmezsiniz. “Tanıştırma iste” ilk mesajınızı program ekibi onayladıktan sonra iletir; devamı “Mesajlar”da.',
        ],
      },
      team: {
        title: 'Ekibiniz',
        body: [
          '“Ekip” sayfasında bir sahip, çalışma arkadaşlarını davet eder ve kimin ne yapabileceğini belirler.',
        ],
        steps: [
          'Sahip: ekip ve şirket profili dahil her şey.',
          'İşe alım uzmanı: pozisyonlar, adaylar, mülakatlar ve yetenek havuzu.',
          'İşe alım yöneticisi: pozisyonlar, adaylar ve mülakatlar.',
          'Mülakatçı: yalnızca mülakatına girdiği adaylar.',
        ],
      },
      analytics: {
        title: 'Analitik',
        body: [
          'Kaç aday hangi aşamaya geldi, bir işe alım ne kadar sürüyor, başvurular nereden geliyor. Tek bir pozisyonla ya da dönemle sınırlayıp Excel olarak indirebilirsiniz.',
        ],
      },
      api: {
        title: 'Kendi sisteminizi bağlamak',
        body: [
          'Bir API anahtarıyla aday takip sisteminiz pozisyonları, teklifleri ve mülakat taleplerini okur. Webhook’lar değişiklikleri bildirir. Anahtar yalnızca bir kez gösterilir, güvenli bir yerde saklayın.',
        ],
      },
    },
    faq: {
      items: {
        'cannot-open': {
          q: 'Pozisyonu neden yalnızca taslak olarak kaydedebiliyorum?',
          a: 'Şirketiniz henüz doğrulanmadı. Doğrulanınca pozisyonu “Açık” yapabilirsiniz.',
        },
        'no-contact-data': {
          q: 'Neden e-posta adresi ya da telefon görmüyorum?',
          a: 'Bu bilgiler programda kalır. Adaylara mülakat talebi, tanıştırma ya da mentorları üzerinden ulaşırsınız.',
        },
        offer: {
          q: 'Teklif yapmak istiyoruz. Nereden?',
          a: 'Program ekibine söyleyin. Teklifi onlar oluşturur, aday uygulamada kabul eder ya da reddeder.',
        },
        'not-allowed': {
          q: '“Koltuğunuz buna izin vermiyor” ne demek?',
          a: 'Şirketteki rolünüz bu adımı kapsamıyor. Bir sahip, rolünüzü “Ekip” sayfasında değiştirebilir.',
        },
      },
    },
  },
  helpSource: {
    tab: 'Yönlendiren kurum',
    intro: 'Birini nasıl yönlendirirsiniz ve süreçlerini nasıl izlersiniz.',
    sections: {
      refer: {
        title: 'Birini yönlendirmek',
        body: [
          'Panelde “Mentee ekle” bölümünü doldurun: ad, e-posta adresi, üniversite, bölüm ve yetenekler. Bilgilerini ilettiğinizi kişiye önceden söyleyin.',
          '“Mentee gönder” yönlendirmeyi program ekibine iletir. Kişiyi bir mentor üstlenir.',
        ],
      },
      status: {
        title: 'Şu an neredeler',
        body: [
          '“Gönderilen mentee\'ler” yönlendirdiğiniz herkesi listeler. “Mentor bekliyor” henüz kimsenin üstlenmediği anlamına gelir; aksi halde mentorun adını görürsünüz.',
        ],
      },
      outcomes: {
        title: 'Sonuçlar',
        body: [
          'Yönlendirdiklerinizden kaçı süreçte, kaçı yerleşti ve ne kadar sürdü; aylara göre. Oranlar ve program ortalaması yalnızca belirli bir sayının üstünde görünür; böylece tek tek kişiler anlaşılmaz. Listeyi Excel olarak indirebilirsiniz.',
        ],
      },
      api: {
        title: 'Kendi sisteminizi bağlamak',
        body: [
          'Bir API anahtarıyla sisteminiz yönlendirdiğiniz adayları okur. Anahtar yalnızca bir kez gösterilir, güvenli bir yerde saklayın.',
        ],
      },
    },
    faq: {
      items: {
        'which-company': {
          q: 'Birinin hangi şirkete girdiğini neden görmüyorum?',
          a: 'Şirket adları burada gösterilmez. “Yerleşen”, kişinin programın son aşamasına ulaştığı anlamına gelir.',
        },
        'nobody-picked': {
          q: 'Bir yönlendirme uzun süredir bekliyor. Ne yapabilirim?',
          a: 'Program ekibine yazın. Doğrudan bir mentor atayabilirler.',
        },
        correct: {
          q: 'Yönlendirmede hata yaptım. Nasıl düzeltirim?',
          a: 'Program ekibine bildirin. Kişiyi ikinci kez göndermeyin.',
        },
      },
    },
  },
  helpAdmin: {
    tab: 'Yönetici',
    intro: 'Programı yürütmek: kişiler, eşleştirmeler, şirketler ve senden karar bekleyenler.',
    sections: {
      day: {
        title: 'Güne başlarken',
        body: [
          'Panel bekleyenleri gösterir: cevapsız talepler, kimsenin ilgilenmediği adaylar ve süresi geçmiş son tarihler. Soldaki menüde birbirine yakın sayfalar tek satırda toplanır; aralarında sayfanın üstündeki sekmelerle geçersin.',
        ],
      },
      invite: {
        title: 'Kişi davet etmek',
        body: [
          '“Kullanıcılar” altında “Davet Gönder” sekmesini aç.',
        ],
        steps: [
          'E-posta adresini gir, rolü ve davetin dilini seç.',
          'E-postadaki bağlantı 7 gün geçerli. E-posta ulaşmazsa bağlantıyı kopyalayıp kendin gönder.',
          '“Davetler” sekmesi bağlantıyı kimin açtığını, kimin kayıt olduğunu gösterir. Yeniden davet etmek, süreyi uzatmak ve iptal etmek de orada.',
        ],
      },
      assign: {
        title: 'Mentor atamak',
        body: [
          '“Adaylar” sayfasında “Atanmadı” filtresi mentoru olmayan herkesi listeler. Kişiyi aç ve “Mentor ata” altından bir mentor seç; uygulama becerilere ve boş kapasiteye göre öneri de verebilir.',
          'Bir mentee’nin aynı anda tek aktif mentoru olur. Değiştirmek için “Mentorluklar” sayfasındaki “Mentoru değiştir”i kullan: aşama aynı kalır, geçmiş korunur.',
        ],
      },
      board: {
        title: 'Pano',
        body: [
          'Her sütun bir aşama, her kart bir eşleştirme. Kartı sürükleyerek taşı; yanlış kartsa çıkan mesajdaki “Geri al”a bas. “Sorumlu” filtresi tek bir mentorun kartlarını gösterir.',
        ],
      },
      attention: {
        title: 'İlgi bekleyen eşleştirmeler',
        steps: [
          '“İlişki sağlığı” eşleştirmeleri riske göre sıralar, nedenini ve önerilen sonraki adımı yazar.',
          '“SLA kuyruğu” süresi geçmiş aşama tarihlerini listeler. “Onayla” üst kademeye iletilmesini durdurur; aşama ilerleyince kayıt listeden çıkar.',
          'Aşama sürelerini “Ayarlar” altında, “Pipeline ve süreler” sekmesinde belirlersin.',
        ],
      },
      lists: {
        title: 'Listeyle çalışmak',
        steps: [
          'Birkaç kişiyi, şirketi ya da mentorluğu işaretle; çıkan çubuk hepsi için yapabileceklerini gösterir: takip planlama, etiket ya da sorumlu verme, arşivleme. Sonraki sayfalarla birlikte listenin tamamını da seçebilirsin.',
          'Sık kullandığın filtreleri “Görünümü kaydet” ile saklar, ekibinle paylaşabilirsin. Açık görünümdeki küçük ev simgesine basarsan liste her seferinde onunla açılır. Büyük listeler tablo olarak da gösterilir ve CSV olarak iner.',
          'Menüde açık sayfanın yanındaki iğne onu en üstte tutar.',
          'Aday ve mentor sayfasındaki “Notlar” bölümüne iç not yazabilirsin, henüz mentor atanmamış olsa da. Kişi bunları görmez; eşleşmiş bir adayda mentorun okuyabileceğini “Mentor da okuyabilsin” ile sen seçersin.',
          'Bölüm ya da bölge gibi kendi alanlarını “Öznitelikler” sayfasında açarsın. Değerleri kişinin ya da şirketin sayfasında, işaretlediğin satırlar için ya da dosyadan girer, sonra listeyi onlara göre süzer veya tabloda sütun olarak gösterirsin.',
          'Çok satır işaretlemek için ilkini işaretle, Shift basılıyken sonuncuyu işaretle; aradakiler de işaretlenir.',
        ],
      },
      'programme-end': {
        title: 'Bir program bittiğinde',
        steps: [
          '“Mentorluklar” sayfasında “Bitiş tarihi yaklaşan ya da geçen” filtresi süresi dolan eşleştirmeleri listeler. İşaretleyip birlikte uzat ya da “Tamamlandı olarak işaretle” de. İki taraf da haber alır.',
          'Aynı sayfada “Tamamladı, belgesi yok” filtresi staj belgesi eksik olanları listeler. İşaretleyip belgelerini birlikte oluştur.',
          'Sonraki dönem için “Kohortlar” sayfasında kohortun menüsünü aç, “Sonraki dönem için kopyala”yı seç.',
          'Biten kohortu arşivle. Yeni işlerde artık sunulmaz, kişileri ve raporları olduğu gibi kalır. Süren mentorluk ya da eksik belge varsa önce sana söylenir ve listesine bağlantı verilir.',
        ],
      },
      requests: {
        title: 'Başvurular ve talepler',
        body: [
          'İki liste senden karar bekler: “Mentor Başvuruları” (mentor olmak isteyenler) ve “Firma talepleri” (herkese açık sayfalardan gelenler). Mentor başvurusunda yazdığın ret nedeni içeride kalır; kişiye genel bir ret mesajı gider.',
        ],
      },
      companies: {
        title: 'Şirketler',
        steps: [
          'Şirketi oluştur, sonra “Şirket girişi ekle”yi kullan. İlgili kişiye parola belirleme bağlantısı gider.',
          'Şirketi “Onayla” ile doğrula. O zamana kadar pozisyonlarını yalnızca taslak olarak kaydedebilir. Reddedersen yazdığın gerekçe şirkete gösterilir.',
          'Mentorluk atarken şirketi seçerek adayı bağlarsın. Şirket yalnızca kendisine bağlı adayları görür.',
          'Şirketle yaptığın arama, e-posta ve görüşmeyi şirketin sayfasındaki “Şirket notları” bölümüne yaz. Listedeki “Son temas” bunları da sayar. Yapılacak işi “Yapılacaklar” bölümüne yaz, bir iş arkadaşına ver ve tarih koy.',
        ],
      },
      hiring: {
        title: 'İşe alım',
        body: [
          '“İşe alım masası” takılanları toplar: karar bekleyen mülakat talepleri, ilerlemeyen başvurular, süresi dolmak üzere olan teklifler ve adayı olmayan açık pozisyonlar. “Tümünü gör” ilgili listeyi açar.',
        ],
      },
      communication: {
        title: 'Birçok kişiye yazmak',
        body: [
          '“Duyurular” uygulamada görünür, işaretlersen e-postayla da gider. “Bülten” e-postayla ve yalnızca abonelikten çıkmamış kişilere gider. Gönderilmiş bülten değiştirilemez ve silinemez; önce önizlemeyi oku.',
          'Belirli menteelere yazmak için “Adaylar” sayfasında onları işaretle ve “E-posta yaz” de. Form, göndermeden önce mesajın nasıl okunacağını gösterir. Kendi metinlerin “Şablonlar” altındadır. “Sonra gönder” ile e-posta seçtiğin saatte gider; o ana kadar iptal edebilirsin.',
          '“Anketler” belirli bir anda geri bildirim ister, örneğin bir aşamaya gelindiğinde. “Gönderimler” altında neyin ne zaman gittiğini görür, istersen duraklatırsın.',
        ],
      },
      automation: {
        title: 'Otomasyon ve hatırlatmalar',
        body: [
          '“Aşama otomasyonu” biri bir aşamaya girdiğinde ya da çıktığında belirli adımları çalıştırır: mesaj, son tarih ya da hedef gibi. “Hatırlatmalar” tarif ettiğin kişilere gider; örneğin son dönemde etkileşimi olmayan mentee’lere.',
          'Önce dene: aşama kuralı ancak “Kuru çalıştır”dan sonra açılabilir; “Kitleyi önizle” bir hatırlatmanın kimlere gideceğini gösterir. İkisi de hiçbir şey göndermez.',
        ],
      },
      reports: {
        title: 'Raporlar',
        body: [
          '“Analitik” genel resmi, “Raporlar” kırılımına inebileceğin tek tek sayıları verir. “Zamanlanmış raporlar” ile bir kişiye her hafta, ay ya da üç ayda bir e-postayla rapor gider: tablo, CSV ya da Excel olarak.',
          'Bir yerleştirmenin maliyeti “Analitik” sayfasının menüsündeki “Program yatırım getirisi” raporunda. Harcamaları orada “Maliyet kalemleri” altına gir; girilmezse sayfanın hesaplayacağı bir şey olmaz.',
        ],
      },
      access: {
        title: 'Hesaplar ve yetkiler',
        body: [
          '“Kullanıcılar” sayfasında:',
        ],
        steps: [
          '“Pasifleştir” erişimi kapatır, kayıtları korur. Biri ayrıldığında doğru seçim budur.',
          '“İki adımlı doğrulamayı sıfırla” telefonunu ve kurtarma kodlarını kaybeden kişi içindir. Önce gerçekten o kişi olduğundan emin ol.',
          '“Yönetici kademeleri” altında bir yöneticinin yetkisinin nereye kadar uzandığını belirlersin: kurum yöneticisi her şeyi, program yöneticisi yalnızca kendisine verilen kohort ve şirketleri yönetir, gözlemci yalnızca okur.',
        ],
      },
      'clean-up': {
        title: 'Yinelenenler ve eski veriler',
        body: [
          '“Yinelenenler” büyük olasılıkla iki kez kaydedilmiş kişileri ve şirketleri listeler. “Karşılaştır ve birleştir” iki kaydı yan yana gösterir; hangisinin kalacağını sen seçersin. Listede olmayan iki kaydı “İki kaydı kendin seç” ile aynı şekilde birleştirirsin. Birleştirme kalıcıdır ve parolanı ister. Kayıtlar farklıysa “Yinelenen değil”e bas, çift listeden çıkar. “Veri saklama” rızası çok eskimiş adayları listeler; hiçbir şey kendiliğinden silinmez, kararı sen verirsin.',
        ],
      },
      settings: {
        title: 'Ayarlar',
        body: [
          'Bütün program için geçerli olan her şey, sekmelere ayrılmış: güvenlik, bildirimler, aşamalar ve süreler, değerlendirme, e-posta, kurulum ve dışa aktarma. E-posta metinleri ve hazır yanıtlar “Şablonlar” altında. Kişi listesi eklemek için “Liste içe aktar”ı kullan.',
        ],
      },
    },
    faq: {
      items: {
        'mentor-leaves': {
          q: 'Bir mentor ayrılıyor. Ne yapayım?',
          a: 'Önce “Mentorluklar” sayfasında her mentee’yi “Mentoru değiştir” ile devret, sonra hesabı pasifleştir. Geçmiş eski eşleştirmede kalır.',
        },
        'mark-complete': {
          q: 'Mentoru değiştirmek için eşleştirmeyi tamamlandı mı işaretleyeyim?',
          a: 'Hayır. Bu, olmamış bir başarıyı kayda geçirir. “Mentoru değiştir” işi tek adımda yapar.',
        },
        'admin-sees-nothing': {
          q: 'Yeni bir yönetici hiç veri görmüyor. Neden?',
          a: 'Büyük olasılıkla kapsamı olmayan bir program yöneticisi. “Kullanıcılar” sayfasında “Yönetici kademeleri” altından ona bir kohort ya da şirket ver.',
        },
        'no-nudge': {
          q: 'Birine neden hatırlatma gitmedi?',
          a: 'Hatırlatmaları kapatanlar, ilk temasa hiç yanıt vermeyenler ve eşleşmesi bitenler her zaman dışarıda kalır; koyduğun sınıra ulaşanlar da.',
        },
        'see-as-user': {
          q: 'Bir mentorun ya da mentee’nin ne gördüğünü nasıl öğrenirim?',
          a: 'Onların rehberleri de burada: bu sayfanın üstünden geç.',
        },
      },
    },
  },
};

export default messages;

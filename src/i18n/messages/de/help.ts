import type en from '../en/help.ts';

const messages: typeof en = {
  helpCenter: {
    title: 'Hilfe',
    contents: 'Inhalt',
    openScreen: 'Diese Seite öffnen',
    backToTop: 'Nach oben',
    guidesLabel: 'Leitfäden',
    search: 'Hilfe durchsuchen',
    searchButton: 'Suchen',
    searchResults: '{n} Treffer für „{q}“',
    searchNone: 'Die Hilfe sagt nichts zu „{q}“. Versuch ein anderes Wort.',
    searchClear: 'Zurück zum ganzen Leitfaden',
    faqTitle: 'Häufige Fragen',
    faqSearch: 'Fragen durchsuchen',
    faqNoResults: 'Keine Frage passt zu deiner Suche.',
    commonIntro: 'Benachrichtigungen, dein Konto und wie du ein Problem meldest.',
    pinned: 'Zur Seite, auf der du gerade warst',
    common: {
      notifications: {
        title: 'Benachrichtigungen',
        body: [
          'Die Glocke oben zeigt, was für dich neu ist; „Alle anzeigen“ öffnet die ganze Liste.',
          'Auf der Kontoseite legst du unter „Wo wir dich erreichen“ für jede Art von Benachrichtigung fest, ob sie in der App erscheint, per E-Mail kommt oder auf dein Handy geht. In deinen Ruhezeiten warten E-Mails und Push-Benachrichtigungen, bis das Zeitfenster endet; nichts geht verloren. Sicherheitshinweise erreichen dich immer.',
        ],
      },
      account: {
        title: 'Dein Konto',
        body: [
          'Klick unten im Menü auf deinen Namen und wähle „Konto“: Name, E-Mail-Adresse, Passwort, Anmeldung in zwei Schritten und die Geräte, auf denen du angemeldet bist.',
          'Wenn du ein Gerät verlierst oder eine Anmeldung nicht kennst, nutze dort „Von allen Geräten abmelden“ und setze ein neues Passwort.',
        ],
      },
      display: {
        title: 'Sprache und Darstellung',
        body: [
          'Im selben Menü unter deinem Namen stellst du die Sprache (Englisch, Türkisch, Deutsch), helles und dunkles Design, die Schriftgröße und den Abstand in Listen um. Die Änderung gilt nur für dich.',
        ],
      },
      problem: {
        title: 'Etwas funktioniert nicht',
        body: [
          'Nutze die Schaltfläche „Problem melden oder Feedback geben“ in der Ecke jeder Seite. Sie hängt einen Screenshot und technische Details der Seite an; du siehst alles, bevor du es sendest.',
          'Unter „Meine Rückmeldungen“ siehst du, was aus deinen Meldungen geworden ist, und liest die Antwort.',
        ],
      },
    },
    guides: {
      sales: {
        tab: 'Vertrieb',
        intro: 'Wie ein Lead zu dir kommt, wie du ihn bis zum gewonnenen Deal bearbeitest und was deine Kolleg:innen davon sehen.',
        sections: {
          day: {
            title: 'Der Start in den Tag',
            body: [
              'Das Dashboard beantwortet eine Frage: Was braucht dich heute?',
            ],
            steps: [
              '„Dir zugewiesen“ zeigt Leads, die dir jemand aus dem Team oder ein Admin gegeben hat. Ein Lead verschwindet dort, sobald du ihn öffnest.',
              '„Heute“ listet die Wiedervorlagen, Termine und Aufgaben von heute und alles Überfällige. Jede Zeile öffnet ihren Lead.',
              'Die Aufmerksamkeitsliste ergänzt, was leicht untergeht: eine Phase, die zu lange dauert, eine Testphase kurz vor dem Ende, ein verstrichener Abschlusstermin, eine Kündigung.',
            ],
          },
          'new-lead': {
            title: 'Ein neuer Lead',
            body: [
              'Leads kommen auf drei Wegen zu dir: Du legst einen an, du übernimmst einen freien, oder jemand übergibt dir einen.',
            ],
            steps: [
              'Anlegen: Klick auf dem Dashboard oder dem Board auf „Neuer Lead“. Eine E-Mail-Adresse oder eine Telefonnummer genügt. Er gehört dann dir.',
              'Übernehmen: „Nicht zugewiesene Leads“ auf dem Dashboard zeigt Leads, die von selbst hereingekommen sind. „Übernehmen“ setzt den Lead in der ersten Phase auf dein Board.',
              'Übergeben bekommen: Er steht unter „Dir zugewiesen“, mit dem nächsten Schritt, den die andere Person notiert hat.',
            ],
          },
          board: {
            title: 'Das Board',
            body: [
              'Jede Spalte ist eine Phase, jede Karte ein Lead. Zieh eine Karte weiter, oder öffne den Lead und wähle die Phase oben aus. Die falsche verschoben? Klick in der Meldung auf „Rückgängig“.',
              '„Was bedeuten die Symbole?“ über dem Board erklärt die kleinen Zeichen auf einer Karte: Tage in dieser Phase, Wiedervorlage und Ende der Testphase. Rot heißt überfällig.',
              '„Meine“ zeigt deine Leads, „Team“ die der anderen (nur zum Lesen, wenn deine Organisation es erlaubt) und „Von mir übergeben“ die, die du weitergegeben hast.',
            ],
          },
          'lead-list': {
            title: 'Leads als Liste',
            body: [
              'Dieselben Leads als Tabelle, besser zum Suchen und Aufräumen. Drei Ansichten lohnen sich einmal pro Woche: „Wiedervorlage überfällig“, „Ohne nächsten Schritt“ und „Seit 14 Tagen kein Kontakt“. Vergessen wird der Lead ohne nächsten Schritt.',
              'Die Suche findet auch E-Mail-Adressen und Telefonnummern, etwa wenn jemand anruft. Markiere mehrere Leads, um allen einen Termin zu geben („Wiedervorlage setzen“) oder sie zusammen zu übergeben („Übergeben“).',
              'Öffnest du einen Lead aus der Liste, kommst du mit „Vorheriger“ und „Nächster“ durch die übrigen. „Zurück zur Liste“ bringt dich zu denselben Filtern zurück.',
            ],
          },
          'follow-up': {
            title: 'Die Wiedervorlage: was als Nächstes kommt',
            body: [
              'Jeder offene Lead sollte eine Wiedervorlage haben: was du tust und wann. Du trägst sie auf der Lead-Seite ein. Am Tag selbst bekommst du eine Erinnerung.',
            ],
            steps: [
              'Klick auf „Wiedervorlage anlegen“, wähle einen Tag und schreib den nächsten Schritt auf.',
              'Wenn du es getan hast, klick auf „Wiedervorlage erledigt“. Das Interaktionsformular öffnet sich mit deiner Notiz; beim Speichern wird die Wiedervorlage geschlossen und du kannst die nächste planen.',
              '„Eine Kollegin oder einen Kollegen informieren“ schickt jemandem deine Notiz mit dem Datum der Wiedervorlage.',
            ],
          },
          interactions: {
            title: 'Interaktionen: was schon passiert ist',
            body: [
              'Erfasse jeden Anruf, jede E-Mail und jeden Termin auf der Lead-Seite (oder drück dort N). Der erste erfasste Kontakt bringt einen neuen Lead aus der ersten Phase weiter; die Meldung bietet „Rückgängig“ an.',
              'Bei einem Anruf kannst du Richtung und Minuten angeben. Niemand ging ran? Setz den Haken bei „Nicht erreicht — ein Versuch“: Er steht im Verlauf, zählt aber nicht als Kontakt.',
              'Vertippt? Öffne den Eintrag auf der Lead-Seite und wähle „Bearbeiten“ oder „Löschen“. Eine gelöschte Interaktion lässt sich nicht wiederherstellen.',
              'Gespräche mit der Firma selbst, die nicht zu einem einzelnen Lead gehören, kommen in die Notizen auf der Account-Seite.',
            ],
          },
          'hand-over': {
            title: 'Einen Lead übergeben',
            steps: [
              'Zieh die Karte auf dem Board auf die Person in der Leiste darüber, oder klick auf der Lead-Seite auf „Übergeben“.',
              'Wähle, was zu tun ist, und schreib eine kurze Notiz, oder behalte die aktuelle Wiedervorlage.',
              'Der Lead gehört jetzt der anderen Person. Sie wird benachrichtigt und sieht den ganzen Verlauf; du findest ihn unter „Von mir übergeben“.',
            ],
          },
          calendar: {
            title: 'Kalender und Termine',
            body: [
              'Der Kalender zeigt deine Termine, Wiedervorlagen und Testenden. Einen Termin planst du dort mit „Neuer Termin“ oder auf der Lead-Seite mit „Termin planen“. Lässt du den Videolink leer, wird dein gespeicherter oder ein neuer Raum genutzt.',
              'Ein geplanter Termin ist noch kein Kontakt. Erfasse ihn als Interaktion, wenn er stattgefunden hat.',
            ],
          },
          trial: {
            title: 'Testphasen',
            body: [
              'Solange ein Lead in einer Testphase ist, trag den Tag ein, an dem sie endet. Ohne dieses Datum erinnert niemand, bevor sie ausläuft.',
              'Eine abgelaufene Testphase verlängerst du mit einem späteren Datum; der Lead kehrt in die laufende Testphase zurück.',
            ],
          },
          value: {
            title: 'Geschätzter Wert und Prognose',
            body: [
              'Trag ein, was der Account pro Monat wert ist, wann du mit dem Abschluss rechnest und wie wahrscheinlich er ist. Daraus entsteht die Prognose auf der Team-Seite. Eine Schätzung reicht; ein leeres Feld fehlt in der Prognose.',
            ],
          },
          accounts: {
            title: 'Accounts',
            body: [
              'Ein Account ist die Firma hinter deinen Leads: ihr Kontakt, ihre Leads und deine Notizen zur Firma. Die Liste zeigt die Accounts hinter deinen eigenen Leads.',
              'Such nach dem Firmennamen oder der E-Mail-Adresse der Kontaktperson. Jede Zeile zeigt den offenen Wert pro Monat und den letzten Kontakt.',
            ],
          },
          outbox: {
            title: 'Postausgang',
            body: [
              'E-Mails an deine Leads und Kunden warten hier, bis jemand sie freigibt. Lies die Vorschau und sende, plane oder verwirf sie dann. Eine E-Mail, über die niemand entscheidet, läuft ab und wird nicht gesendet.',
            ],
          },
          team: {
            title: 'Team',
            body: [
              'Wie viele Leads das Team betreut, in welchen Phasen sie stehen und was diese Woche und diesen Monat gewonnen und verloren wurde. Zu sehen sind nur Namen und Zahlen, nie der Inhalt eines Leads.',
            ],
          },
          'sales-report': {
            title: 'Vertriebsbericht',
            body: [
              'Die Karte „Vertriebsbericht“ auf deiner Startseite zeigt, was in einem Zeitraum gewonnen und verloren wurde, wie lange ein Abschluss dauert und warum Deals verloren gingen. Ohne Zugriff auf die Leads des Teams siehst du deine eigenen Zahlen.',
            ],
            steps: [
              'Wähl oben den Zeitraum, zum Beispiel „Letzter Monat“ oder „Dieses Quartal“.',
              'Klick auf eine gewonnene oder verlorene Zahl oder auf einen Grund, um die Datensätze dahinter zu sehen.',
              '„Gewinnquote“ setzt gewonnene ins Verhältnis zu verlorenen Deals. Kunden, die später gekündigt haben, zählen nicht mit.',
              '„CSV herunterladen“ liefert die ganze Liste, nicht nur die neuesten Datensätze.',
            ],
          },
        },
        faq: {
          items: {
            attempt: {
              q: 'Ich habe angerufen, aber niemand ging ran. Erfasse ich das?',
              a: 'Ja. Wähle „Anruf“ und setz den Haken bei „Nicht erreicht — ein Versuch“. Der Lead zeigt, wie oft es versucht wurde, und „Letzter Kontakt“ bleibt richtig.',
            },
            'already-exists': {
              q: '„Neuer Lead“ meldet, dass es den Account schon gibt. Was nun?',
              a: 'Jemand aus dem Team hat ihn bereits, und es wurde nichts angelegt. Wenn möglich nennt die Meldung die Person. Schreib ihr, oder frag einen Admin, wenn der Lead dir gehören soll.',
            },
            'colleague-lead': {
              q: 'Warum kann ich einen Lead nicht bearbeiten?',
              a: 'Er gehört jemand anderem; der Hinweis oben nennt die Person, und du kannst ihr von dort schreiben. Ändern können einen Lead nur die zuständige Person, wer die Leads verteilt oder ein Admin.',
            },
            'lost-too-early': {
              q: 'Der Kunde meldet sich nicht mehr. Markiere ich den Lead als verloren?',
              a: 'Nicht, solange die Testphase läuft oder eine Antwort aussteht. Leg stattdessen eine Wiedervorlage an. Verloren ist der Lead, wenn der Kunde abgesagt hat oder du es nicht weiter versuchst.',
            },
            'came-back': {
              q: 'Ein verlorener Kunde ist zurück. Lege ich einen neuen Lead an?',
              a: 'Nein. Öffne den alten Lead und nutze „Kunde ist zurück“: neue Testphase oder erneut unterschrieben. Der Verlauf bleibt beim Account, und die Rückkehr zählt als neuer Gewinn.',
            },
            'who-sees-notes': {
              q: 'Wer liest meine Notiz zur Wiedervorlage?',
              a: 'Du und die Admins; deine Kolleg:innen nur, wenn deine Organisation dem Team ganze Leads freigibt. Der Kunde sieht sie nie.',
            },
            'wrong-stage': {
              q: 'Ich habe einen Lead vor einiger Zeit in die falsche Phase verschoben. Wie korrigiere ich das?',
              a: 'Verschieb ihn auf dem Board oder auf der Lead-Seite zurück. Beide Schritte bleiben im Verlauf.',
            },
          },
        },
      },
      salesAdmin: {
        tab: 'Administration',
        intro: 'Den Vertrieb leiten: woher Leads kommen, wer sich um sie kümmert und was auf deine Entscheidung wartet.',
        sections: {
          day: {
            title: 'Dein Tag',
            body: [
              'Das Dashboard zeigt Demo-Anfragen, die noch auf Antwort warten, Leads ohne Betreuung und wie viele Leads in jeder Phase sind. Im Menü links stehen verwandte Seiten in einer Zeile; zwischen ihnen wechselst du mit den Tabs oben auf der Seite.',
            ],
          },
          requests: {
            title: 'Demo-Anfragen',
            body: [
              'Wer auf den öffentlichen Seiten ein Formular ausfüllt, erscheint unter „Demo-Anfragen“.',
            ],
            steps: [
              'Ist eine Standard-Zuständigkeit gesetzt, landet die Anfrage von selbst auf dem Board dieser Person. Sonst bleibt sie „Ohne Zuständige“, bis du „In die Pipeline“ wählst.',
              'Die Zuständigkeit legst du unter „Einstellungen“ im Tab „Vertriebsteam“ bei „Standard-Zuständigkeit für Leads“ fest.',
              '„Als kontaktiert markieren“ und „Schließen“ halten die Liste kurz, damit neue Anfragen auffallen.',
            ],
          },
          assign: {
            title: 'Leads zuweisen',
            body: [
              '„Leads“ mit dem Filter „Nicht zugewiesen“ zeigt, worum sich niemand kümmert. Wähle einen oder mehrere aus und klicke auf „Vertriebsmitarbeiter zuweisen“. Die Person wird benachrichtigt und sieht den ganzen Verlauf.',
            ],
          },
          board: {
            title: 'Board',
            body: [
              'Alle Leads des ganzen Teams nach Phase. Zieh eine Karte, um sie zu verschieben; war es die falsche, hilft „Rückgängig“ in der Meldung. Der Filter „Zuständig“ zeigt die Leads einer Person.',
            ],
          },
          team: {
            title: 'Dein Vertriebsteam',
            body: [
              'Lade neue Personen unter „Benutzer“ im Tab „Einladung senden“ ein. Im Menü einer Benutzerzeile findest du, was nur den Vertrieb betrifft:',
            ],
            steps: [
              '„Zum Lead-Verteiler machen“: Die Person sieht alle Vertriebsdatensätze und darf jeden Lead an jeden übergeben, ohne Admin zu sein.',
              '„Lead-Übergaben schließen“: Andere können dieser Person keine Leads mehr übergeben, zum Beispiel im Urlaub. Die eigenen Leads bleiben bei ihr.',
              'Ob das Team die Leads der anderen lesen darf, legst du unter „Einstellungen“ im Tab „Vertriebsteam“ fest.',
            ],
          },
          accounts: {
            title: 'Unternehmen',
            body: [
              '„Unternehmen“ listet alle Firmen mit Ansprechpersonen und Leads. Mit „Neuer Lead / Unternehmen“ erfasst du einen Lead aus einem Anruf oder von einer Messe. Eine vorhandene Firma wird nicht doppelt angelegt.',
              'Um die Zuständigkeit für mehrere Unternehmen auf einmal zu ändern, markiere sie, wähle die Person und klicke auf „Zuweisen“. Der Filter „Niemand“ zeigt Unternehmen ohne zuständige Person.',
            ],
          },
          outbox: {
            title: 'E-Mails freigeben',
            body: [
              'E-Mails an Leads und Kunden warten im „Postausgang“, bis jemand sie sendet, plant oder verwirft. In den Einstellungen kannst du sie auch ganz abschalten. E-Mails an das eigene Team gehen immer raus.',
            ],
          },
          deadlines: {
            title: 'Überfällige Phasen',
            body: [
              '„SLA-Warteschlange“ listet Leads, die länger als erlaubt in einer Phase sind. „Bestätigen“ stoppt die Eskalation; der Eintrag verschwindet, sobald sich die Phase bewegt. Die Grenzen legst du unter „Einstellungen“ im Tab „Pipeline & Fristen“ fest.',
            ],
          },
          automation: {
            title: 'Automatisierung',
            body: [
              'Die „Phasen-Automatisierung“ führt feste Schritte aus, wenn ein Lead eine Phase betritt oder verlässt, etwa eine Benachrichtigung, eine Vorlagen-E-Mail oder ein Tag. Eine Regel lässt sich nur nach einem „Probelauf“ einschalten; er zeigt, was sie getan hätte, und versendet nichts.',
            ],
          },
          affiliates: {
            title: 'Affiliates',
            body: [
              'Partner, ihre Kunden, Provisionen und Auszahlungen haben unter „Affiliates“ einen eigenen Bereich. Der Tab „Hilfe“ dort erklärt die monatlichen Schritte.',
            ],
          },
          reports: {
            title: 'Berichte',
            body: [
              '„Analysen“ gibt den Überblick, „Berichte“ einzelne Zahlen, die du weiter aufschlüsseln kannst. Mit „Geplante Berichte“ bekommt jemand jede Woche, jeden Monat oder jedes Quartal einen Bericht per E-Mail, als Tabelle, CSV- oder Excel-Datei.',
            ],
          },
          access: {
            title: 'Konten und Rechte',
            body: [
              'Auf der Seite „Benutzer“:',
            ],
            steps: [
              '„Deaktivieren“ sperrt den Zugang und behält die Daten. Das ist richtig, wenn jemand ausscheidet.',
              '„Zwei-Faktor zurücksetzen“ hilft, wenn jemand Handy und Wiederherstellungscodes verloren hat. Prüfe vorher, ob es wirklich diese Person ist.',
              'Unter „Admin-Stufen“ legst du fest, wie weit die Rechte reichen. Ein Beobachter liest alles und ändert nichts.',
            ],
          },
          'clean-up': {
            title: 'Duplikate und alte Daten',
            body: [
              '„Duplikate“ listet Personen und Unternehmen, die wahrscheinlich doppelt erfasst sind. „Vergleichen & zusammenführen“ zeigt beide Datensätze nebeneinander; du wählst, welcher bleibt. „Zwei Einträge selbst wählen“ macht dasselbe für zwei, die nicht in der Liste stehen. Das Zusammenführen ist endgültig und verlangt dein Passwort. Sind es zwei verschiedene, klick auf „Kein Duplikat“, dann verschwindet das Paar von der Liste. „Datenaufbewahrung“ listet Interessenten, zu denen lange kein Kontakt bestand; nichts wird automatisch gelöscht, du entscheidest.',
            ],
          },
        },
        faq: {
          items: {
            'rep-leaves': {
              q: 'Jemand verlässt das Vertriebsteam. Was mache ich?',
              a: 'Gib die Leads zuerst mit „Vertriebsmitarbeiter zuweisen“ an andere weiter und deaktiviere dann das Konto. Der Verlauf bleibt bei jedem Lead.',
            },
            'mail-not-sent': {
              q: 'Warum hat ein Kunde keine E-Mail bekommen?',
              a: 'Schau zuerst in den „Postausgang“: Vielleicht wartet sie auf Freigabe. Sonst steht im „E-Mail-Protokoll“, ob sie gesendet, übersprungen oder fehlgeschlagen ist, und warum.',
            },
            'invitation-missing': {
              q: 'Eine Einladung ist nicht angekommen. Was jetzt?',
              a: 'Kopiere den Link aus der Einladung und schicke ihn selbst. Er gilt 7 Tage; verlängern kannst du ihn im Tab „Einladungen“.',
            },
            'what-reps-see': {
              q: 'Wie erfahre ich, was der Vertrieb sieht?',
              a: 'Die Vertriebsanleitung steht auch hier: Wechsle oben auf dieser Seite.',
            },
          },
        },
      },
    },
  },
  helpMentor: {
    tab: 'Mentor',
    intro: 'Wie ein Mentee zu dir kommt, wie du das Mentoring voranbringst und was dein Mentee sieht.',
    sections: {
      day: {
        title: 'Der Tag beginnt',
        body: [
          'Das Dashboard zeigt zuerst, was auf dich wartet.',
        ],
        steps: [
          '„Braucht Aufmerksamkeit“ listet die Mentees, die zuerst dran sind: eine unbeantwortete Frage, eine Terminanfrage, eine überfällige Phase, eine fällige Wiedervorlage oder länger kein Kontakt. Jede Zeile öffnet den Mentee.',
          'Für neue Mentees erscheint eine kurze Checkliste für die erste Woche. Die meisten Schritte haken sich selbst ab, sobald sie passiert sind.',
          'Wen du beim Erstkontakt angeschrieben hast und wer nie geantwortet hat, wird ausgeblendet. „Inaktive anzeigen“ auf der Seite „Meine Mentees“ holt diese Personen zurück.',
        ],
      },
      'new-mentee': {
        title: 'Neue Mentees gewinnen',
        body: [
          'Es gibt vier Wege; außerdem kann dir das Programmteam jemanden zuweisen.',
        ],
        steps: [
          'Bewerbungslink: Kopiere ihn auf der Seite „Bewerbungen“ und teile ihn. Bewerbungen warten dort, bis du sie annimmst oder ablehnst; die Person erfährt beides.',
          'Einladung: „Mentee einladen“ schickt eine E-Mail oder erzeugt einen Link, den du selbst weitergibst. Wer sich darüber registriert, wird dein Mentee. Der Link gilt einmal und 7 Tage lang. Wer per E-Mail eingeladen ist und sich nicht registriert hat, bekommt etwa zwei Tage vorher eine Erinnerung.',
          'Angebot: „Mentoring anbieten“ zeigt Personen, die offen dafür sind. Sie haben 14 Tage Zeit. Du kannst 3 offene Angebote haben und 5 in 7 Tagen senden.',
          'Von Hand: „Mentee hinzufügen“ auf der Seite „Meine Mentees“, wenn ihr schon zusammenarbeitet. Die Person bekommt einen Link, um ihr Passwort zu setzen.',
        ],
      },
      capacity: {
        title: 'Wie viele Mentees du aufnimmst',
        body: [
          'Trage in „Mein Profil“ deine „Mentee-Kapazität“ ein. Für eine Pause, ohne die Zahl zu ändern, schalte auf der Kontoseite „Ich kann eine neue Mentee-Person aufnehmen“ aus. Deine bisherigen Mentees betrifft beides nicht.',
        ],
      },
      'mentee-page': {
        title: 'Die Seite eines Mentees',
        body: [
          'Alles zu einem Mentoring steht auf einer Seite. Die Links unter dem Namen springen zu den Bereichen: Protokoll, Ziele, Agenda, Dokumente, Fragen und mehr.',
          'Oben setzt du die Phase und, wenn du willst, eine Frist dafür. Bei einem Phasenwechsel wird dein Mentee informiert und sieht ihn unter „Mein Weg“. Der Phasenverlauf hält jeden Wechsel fest.',
        ],
      },
      log: {
        title: 'Ein Gespräch festhalten',
        body: [
          'Öffne den Mentee und wähle „Protokoll hinzufügen“: Datum, Typ und worüber ihr gesprochen habt. Im selben Formular setzt du die nächste Wiedervorlage.',
          'Dein Mentee kann diese Einträge lesen. Was nur du sehen sollst, gehört in „Private Notizen“.',
          'Auch Nachrichten zwischen euch zählen als Kontakt. Du musst nicht jeden Chat protokollieren.',
        ],
      },
      'follow-up': {
        title: 'Wiedervorlage: was als Nächstes kommt',
        body: [
          'Eine Wiedervorlage ist deine eigene Erinnerung zu einem Mentee: ein Datum und der nächste Schritt. Ist das Datum vorbei, erscheint der Mentee unter „Braucht Aufmerksamkeit“. „Wiedervorlage erledigt“ schließt sie ab.',
        ],
      },
      meetings: {
        title: 'Meetings',
        steps: [
          'Trage deine wöchentlichen Zeiten unter „Verfügbarkeit“ ein. Deine Mentees wählen daraus, wenn sie um ein Meeting bitten. Die Buchungsregeln legen fest, wie viel Vorlauf du brauchst und wie viele Meetings pro Woche möglich sind.',
          'Selbst planst du ein Meeting auf der Seite „Meetings“. Bleibt der Link leer, wird ein Videoraum erstellt.',
          'Für einen festen Termin nutze „Wiederkehrend machen“ auf der Seite des Mentees. Ihr bekommt beide einen Tag und eine Stunde vorher eine Erinnerung.',
          'Urlaub trägst du unter „Abwesend“ ein. An diesen Tagen werden keine deiner Zeiten angeboten.',
          'Soll jemand von außen teilnehmen? „Externen Gast einladen“ unter dem geplanten Meeting verschickt die Einladung. Nach „Zurückziehen“ funktioniert der Link nicht mehr.',
          'Damit deine Meetings auch in Google oder Outlook stehen, öffne „Konto“ und verbinde deinen Kalender unter „Verbundene Kalender“. Bereits geplante Meetings kommen mit.',
        ],
      },
      agenda: {
        title: 'Agenda und Protokoll',
        body: [
          'Die „Sitzungsagenda“ ist die Liste für das nächste Gespräch. Beginne mit einem Leitfaden oder einer leeren Liste; ihr könnt beide Punkte ergänzen, und Offenes lässt sich in die nächste Sitzung übernehmen.',
          'Das „Sitzungsprotokoll“ hält fest, was ihr vereinbart habt. Ihr lest und bearbeitet denselben Text. Eine Zeile, die mit „- [ ]“ beginnt, ist ein Aktionspunkt; daraus machst du eine Aufgabe für einen von euch.',
        ],
      },
      goals: {
        title: 'Ziele und Aufgaben',
        body: [
          'Ein Ziel ist, wo dein Mentee hinwill; es kann Schritte, ein Zieldatum und Erfolgskriterien haben. Eine Aufgabe ist ein einzelner Schritt mit Fälligkeitsdatum.',
          '„Wer sieht es“ legt fest, ob ein Ziel nur für euch beide, auch für das Programm oder nur für dich sichtbar ist.',
        ],
      },
      reports: {
        title: 'Wochenberichte',
        body: [
          'Öffne den Mentee und wähle den Reiter „Wochenberichte“. Lies den Bericht, dann „Genehmigen“ oder „Änderungen anfordern“. Schreibe bei Änderungen einen Kommentar: Er sagt deinem Mentee, was anders werden soll.',
        ],
      },
      evaluation: {
        title: 'Bewertungen und Feedback',
        body: [
          'Unter „Bewertung“ bewertest du deinen Mentee, zwischendurch oder zum Abschluss. Dein Mentee kann das lesen. Korrigieren kannst du es 7 Tage lang.',
          'Deine Mentees bewerten auch dich. Das findest du auf der Seite „Feedback“.',
          '„Wie hilfreich deine Meetings sind“ auf derselben Seite ist ein Durchschnitt, der einmal im Monat aktualisiert wird. Er erscheint erst, wenn genug verschiedene Mentees geantwortet haben, damit niemand erkennbar ist.',
        ],
      },
      questions: {
        title: 'Fragen und Nachrichten',
        body: [
          'Fragen deines Mentees warten auf seiner Seite, bis du antwortest. Für alles Schnelle gibt es „Nachrichten“. Mehrere Mentees auf einmal erreichst du über die Seite „E-Mail“.',
        ],
      },
      events: {
        title: 'Gruppensitzungen',
        body: [
          'Für einen Vortrag oder eine Sprechstunde mit mehreren Personen. Du legst Zeit und Plätze fest, die Leute melden sich selbst an, und eine Warteliste füllt frei werdende Plätze. Wer da war, erfasst du ab 15 Minuten vor Beginn.',
        ],
      },
      interviews: {
        title: 'Interviewanfragen',
        body: [
          'Ein Unternehmen möchte einen deiner Mentees kennenlernen. Auf der Seite „Interviewanfragen“ genehmigst du oder lehnst ab; das Unternehmen sieht den Grund. Nach der Genehmigung wählst du einen der vorgeschlagenen Termine.',
        ],
      },
      ending: {
        title: 'Pausieren und beenden',
        body: [
          'Unter „Status der Zusammenarbeit“ pausierst du ein Mentoring, etwa in der Prüfungszeit, oder beendest es. Beim Beenden wählst du einen Grund. Alles, was du geschrieben hast, bleibt lesbar.',
          'Ist das Praktikum abgeschlossen, erstellt „Zertifikat erstellen“ ein Zertifikat oder ein Referenzschreiben und legt es in den Dokumenten deines Mentees ab.',
        ],
      },
    },
    faq: {
      items: {
        'who-sees-log': {
          q: 'Kann mein Mentee lesen, was ich protokolliere?',
          a: 'Ja. Interaktionen, Bewertungen und Sitzungsprotokolle seht ihr beide. „Private Notizen“ sehen nur du und die Admins.',
        },
        'never-replied': {
          q: 'Ein Mentee ist aus meiner Liste verschwunden. Wo ist er?',
          a: 'Wer beim Erstkontakt angeschrieben wurde und nie geantwortet hat, wird nach einer Weile ausgeblendet. Wähle „Inaktive anzeigen“ auf der Seite „Meine Mentees“. Sobald die Person schreibt, erscheint sie von selbst wieder.',
        },
        'no-recent-contact': {
          q: 'Warum steht da „Kein aktueller Kontakt“? Wir haben gestern gesprochen.',
          a: 'Die App zählt nur eure Nachrichten und protokollierte Interaktionen. Protokolliere das Gespräch von gestern, dann verschwindet der Hinweis.',
        },
        'cannot-offer': {
          q: 'Warum kann ich kein weiteres Angebot senden?',
          a: 'Entweder sind noch 3 Angebote offen, du hast in den letzten 7 Tagen 5 gesendet oder deine Kapazität ist voll. Die Seite sagt dir, was zutrifft. Ein offenes Angebot kannst du zurückziehen.',
        },
        'change-mentor': {
          q: 'Mein Mentee braucht einen anderen Mentor. Was tue ich?',
          a: 'Sag dem Programmteam Bescheid. Ein Admin übergibt das Mentoring, dabei geht nichts verloren. Beende es dafür nicht.',
        },
        'link-not-arrived': {
          q: 'Mein Mentee hat den Link für das Passwort nicht bekommen.',
          a: 'Öffne den Mentee. Solange kein Passwort gesetzt ist, kannst du dort die E-Mail-Adresse korrigieren und den Link erneut senden oder ihn kopieren und selbst weitergeben.',
        },
      },
    },
  },
  helpMentee: {
    tab: 'Mentee',
    intro: 'Vom Profil zum Mentor, zu deinen Zielen und zum ersten Job: was du wo machst und wer es sieht.',
    sections: {
      start: {
        title: 'Der Einstieg',
        body: [
          'Das Dashboard zeigt „Loslegen“, bis die ersten Schritte erledigt sind.',
        ],
        steps: [
          'Fülle „Mein Profil“ aus: Universität, Skills und die Position, die du anstrebst. Die Anzeige auf dem Dashboard sagt dir, was noch fehlt.',
          'Lade deinen Lebenslauf hoch. Zusammen mit der Universität und mindestens einem Skill brauchst du ihn, um einen Mentor anfragen zu können.',
          'Fragt eine Karte nach fehlenden Dokumenten, lädst du sie auf derselben Seite hoch.',
        ],
      },
      'find-mentor': {
        title: 'Einen Mentor finden',
        body: [
          'Das Programmteam kann dir jemanden zuweisen. Du kannst auch selbst aktiv werden.',
        ],
        steps: [
          'Sieh unter „Mentoren“ im Menü nach und öffne ein Profil. „Diesen Mentor anfragen“ startet eine Anfrage mit dieser Person.',
          'Oder nutze „Mentor anfragen“ auf dem Dashboard. Schreib, was du suchst; ein Wunsch-Mentor ist ein Wunsch, keine Zusage. Nach 14 Tagen ohne Antwort läuft die Anfrage ab und du kannst eine neue senden.',
          'Ist „Mentoren dürfen mir ein Mentoring anbieten“ eingeschaltet, können Mentoren auch auf dich zukommen. Du nimmst dann auf dem Dashboard an oder lehnst ab.',
        ],
      },
      journey: {
        title: 'Mein Weg',
        body: [
          'Dieser Reiter auf dem Dashboard zeigt, in welcher Phase du bist, was als Nächstes kommt und was du jetzt tun kannst. Die Phase ändert dein Mentor oder das Programmteam; du wirst benachrichtigt.',
        ],
      },
      messages: {
        title: 'Fragen, Nachrichten, Meetings',
        steps: [
          'Etwas Schnelles: „Nachrichten“.',
          'Eine Frage, die eine richtige Antwort braucht: „Fragen & Anfragen“, dann „Frag deinen Mentor“. Sie bleibt offen, bis dein Mentor geantwortet hat.',
          'Ein Gespräch: „Meeting anfragen“ an derselben Stelle. Wähle eine der freien Zeiten deines Mentors oder schlage eine andere vor. Dein Mentor muss zusagen.',
          'Anstehende Meetings stehen auf dem Dashboard. Sag dort, ob du teilnimmst. Über den Kalender kannst du alles in deine eigene Kalender-App übernehmen.',
        ],
      },
      goals: {
        title: 'Ziele und Aufgaben',
        body: [
          'Unter „Ziele & Feedback“ stehen deine Ziele. Du und dein Mentor könnt welche anlegen, und mit „Wer sieht es“ behältst du eines für dich. Ein erledigtes Ziel wandert ins Archiv.',
          '„Aufgaben“ im Menü sind einzelne Schritte mit Fälligkeitsdatum: deine eigenen und die von deinem Mentor.',
        ],
      },
      'weekly-report': {
        title: 'Wochenbericht',
        body: [
          'Unter „Ziele & Feedback“ schreibst du einmal pro Woche, woran du gearbeitet hast, wie viele Stunden es waren und was dich aufgehalten hat.',
        ],
        steps: [
          '„Entwurf speichern“ hebt ihn für später auf; dein Mentor prüft ihn nach „Bericht einreichen“.',
          'Bittet dein Mentor um Änderungen, lies den Kommentar, korrigiere den Bericht und reiche ihn erneut ein. Ein genehmigter Bericht lässt sich nicht mehr ändern.',
          'Fehlt der Bericht am Freitagnachmittag noch, bekommst du eine Erinnerung.',
          'Eine Woche verpasst? Über dem Formular stehen die Wochen, die noch offen sind. Wähle eine und schreibe sie, sie zählt als verspätet.',
          '„Praktikumstagebuch drucken“ bringt die Berichte aufs Papier, zum Beispiel für deine Hochschule.',
        ],
      },
      feedback: {
        title: 'Feedback in beide Richtungen',
        body: [
          'Unter „Ziele & Feedback“ liest du die Bewertungen deines Mentors und kannst ihn auch selbst bewerten. Dein Mentor sieht das mit deinem Namen; korrigieren kannst du es 7 Tage lang.',
        ],
      },
      notes: {
        title: 'Meine Notizen',
        body: [
          'Dein eigenes Notizbuch. Nur du siehst es, weder dein Mentor noch das Programmteam. Aus einer Zeile machst du mit einem Klick ein Ziel oder eine Aufgabe.',
        ],
      },
      jobs: {
        title: 'Stellen und Bewerbungen',
        body: [
          '„Stellen“ zeigt die offenen Stellen der Unternehmen in deinem Programm. Öffne eine und wähle „Bewerben“; ein Anschreiben ist optional. „Meine Bewerbungen“ zeigt, wo jede Bewerbung steht. Dort kannst du sie auch zurückziehen.',
        ],
      },
      offer: {
        title: 'Wenn du ein Angebot bekommst',
        body: [
          'Ein Angebot erscheint auf dem Dashboard, mit dem Datum, bis zu dem du dich entscheidest. Lies es in Ruhe: Beim Annehmen wird noch einmal gefragt, beim Ablehnen brauchst du einen Grund.',
        ],
      },
      projects: {
        title: 'Projekte und Gruppensitzungen',
        body: [
          '„Projekte“ zeigt die, an denen du arbeitest. Im Projekt-Schaufenster findest du weitere, die Leute suchen. „Gruppensitzungen“ listet Vorträge und Sprechstunden; ist eine voll, geh auf die Warteliste und du erfährst, wenn ein Platz frei wird.',
        ],
      },
      visibility: {
        title: 'Was andere von dir sehen',
        body: [
          'Dein Mentor und das Programmteam sehen dein Profil und deinen Lebenslauf. Unternehmen finden dich in ihrer Suche nur, wenn du es unter „Konto“ erlaubst, und dann ohne E-Mail-Adresse und Telefonnummer. Auch ein öffentliches Profil ist deine Entscheidung, in „Mein Profil“.',
          '„Meine Aktivität“ zeigt dir dieselbe Übersicht, die dein Mentor über dich sieht.',
        ],
      },
      end: {
        title: 'Wenn das Mentoring abgeschlossen ist',
        body: [
          'Alles bleibt lesbar: dein Mentor, deine Phasen, dein Feedback. Neue Fragen, Terminanfragen und Wochenberichte sind geschlossen. Hat dein Mentor ein Zertifikat erstellt, lädst du es unter „Mein Weg“ herunter.',
        ],
      },
    },
    faq: {
      items: {
        'no-answer': {
          q: 'Mein Mentor antwortet nicht. Was kann ich tun?',
          a: 'Frag unter „Fragen & Anfragen“: Eine offene Frage steht in der Liste deines Mentors, bis sie beantwortet ist. Passiert nichts, wende dich an das Programmteam oder frage einen anderen Mentor an.',
        },
        'other-mentor': {
          q: 'Es passt nicht mit meinem Mentor. Kann ich wechseln?',
          a: 'Ja. Wähle auf dem Dashboard „Anderen Mentor anfragen“ und einen Grund. Dein Mentor sieht weder den Grund noch deine Notiz, und bis das Programmteam jemanden gefunden hat, ändert sich nichts.',
        },
        'who-reads-reports': {
          q: 'Wer liest meine Wochenberichte?',
          a: 'Dein Mentor und das Programmteam. Ein Entwurf wird nicht geprüft.',
        },
        'cannot-request': {
          q: 'Warum kann ich keinen Mentor anfragen?',
          a: 'In deinem Profil fehlt etwas: die Universität, mindestens ein Skill oder der Lebenslauf. Die Karte sagt, was. Hast du schon eine offene Anfrage, warte zuerst die Antwort ab.',
        },
        'found-elsewhere': {
          q: 'Ich habe anderswo ein Praktikum gefunden. Was jetzt?',
          a: 'Sag es deinem Mentor. Er setzt die passende Phase, damit niemand weiter für dich sucht. Deine Einträge bleiben.',
        },
        'delete-account': {
          q: 'Kann ich meine Daten mitnehmen oder löschen?',
          a: 'Ja, beides auf der Kontoseite: Daten herunterladen oder Konto löschen. Das Löschen lässt sich nicht rückgängig machen.',
        },
      },
    },
  },
  helpCompany: {
    tab: 'Unternehmen',
    intro: 'Vom Unternehmensprofil bis zur Einstellung: Stellen, Bewerbungen, Interviews und was Ihr Team darf.',
    sections: {
      start: {
        title: 'Der Einstieg',
        body: [
          '„Erste Schritte“ auf der Übersicht zeigt, was noch offen ist. Am wichtigsten sind diese beiden:',
        ],
        steps: [
          'Vervollständigen Sie das Unternehmensprofil: Logo, Beschreibung, Branche und Größe. Kandidaten und das Programmteam sehen es.',
          'Lassen Sie das Unternehmen verifizieren. Bis dahin können Sie Stellen nur als Entwurf speichern, und Ihre öffentliche Seite bleibt offline. Zeigt die Karte einen DNS-Eintrag, geht es damit schneller.',
        ],
      },
      roles: {
        title: 'Eine Stelle ausschreiben',
        body: [
          'Wählen Sie auf der Seite „Stellenanforderungen“ die Schaltfläche „Anforderung erstellen“: Titel, Zahl der Stellen, erforderliche Kenntnisse, Stadt, Arbeitsmodell und Startdatum. Je genauer die Kenntnisse, desto besser passen die Vorschläge.',
          'Mit dem Status „Offen“ sehen Kandidaten die Stelle unter „Stellen“. „Pausiert“ hält sie an. Sie können bis zu 8 Vorauswahlfragen hinzufügen, die beim Bewerben beantwortet werden.',
        ],
      },
      applicants: {
        title: 'Bewerbungen',
        body: [
          'Öffnen Sie eine Stelle. Jede Spalte ist eine Phase und zeigt, wie viele Personen darin sind.',
        ],
        steps: [
          'Ein Klick auf den Namen auf der Karte zeigt Kompetenzen, Ausbildung und Stadt. „Vollständiges Profil öffnen“ zeigt mehr, auch was ein Mentor bestätigt hat.',
          'Verschieben Sie Personen in die Vorauswahl oder die engere Wahl, oder lehnen Sie mit einem Grund ab. Für mehrere auf einmal wählen Sie sie zuerst aus.',
          'Gespräch, Angebot und Eingestellt setzt der Mentor oder das Programmteam, damit beide Seiten denselben Stand haben.',
          'Passt jemand aus der Übersicht? Nehmen Sie die Person mit „Eine Person für diese Stelle hinzufügen“ auf.',
        ],
      },
      interest: {
        title: 'Interesse zeigen',
        body: [
          'Die Übersicht zeigt die Kandidaten, die mit Ihrem Unternehmen verknüpft sind. Wählen Sie auf der Seite einer Person „Interessiert“, „Auf die Shortlist“ oder „Absagen“, bei Bedarf mit Notiz. Der Mentor erfährt es sofort.',
        ],
      },
      interviews: {
        title: 'Ein Interview anfragen',
        steps: [
          'Wählen Sie auf der Karte einer Person in der engeren Wahl „Interview anfragen“ und schlagen Sie einige Termine vor.',
          'Der Mentor oder das Programmteam genehmigt oder lehnt ab. Bei einer Ablehnung sehen Sie den Grund.',
          'Steht der Termin, finden Sie das Interview in Ihrem Kalender. Interviewer bekommen eine Einladung per E-Mail und brauchen kein Konto.',
        ],
      },
      'talent-pool': {
        title: 'Talentpool',
        body: [
          'Hat Ihre Administration ihn freigeschaltet, durchsuchen Sie alle Kandidaten, die von Unternehmen gefunden werden möchten. E-Mail-Adresse und Telefonnummer sehen Sie nicht. „Vorstellung anfragen“ übermittelt Ihre erste Nachricht, sobald das Programmteam zugestimmt hat; danach geht es unter „Nachrichten“ weiter.',
        ],
      },
      team: {
        title: 'Ihr Team',
        body: [
          'Auf der Seite „Team“ lädt eine Inhaberin oder ein Inhaber Kolleginnen und Kollegen ein und legt fest, was sie dürfen.',
        ],
        steps: [
          'Inhaber:in: alles, auch Team und Unternehmensprofil.',
          'Recruiter:in: Stellen, Bewerbungen, Interviews und den Talentpool.',
          'Hiring Manager:in: Stellen, Bewerbungen und Interviews.',
          'Interviewer:in: nur die Personen, mit denen das Interview stattfindet.',
        ],
      },
      analytics: {
        title: 'Analysen',
        body: [
          'Wie viele Kandidaten welche Phase erreichen, wie lange eine Einstellung dauert und woher Bewerbungen kommen. Sie können auf eine Stelle oder einen Zeitraum eingrenzen und nach Excel exportieren.',
        ],
      },
      api: {
        title: 'Ihr eigenes System anbinden',
        body: [
          'Mit einem API-Schlüssel liest Ihr Bewerbersystem Stellen, Angebote und Interviewanfragen. Webhooks melden Änderungen. Der Schlüssel wird nur einmal angezeigt, bewahren Sie ihn sicher auf.',
        ],
      },
    },
    faq: {
      items: {
        'cannot-open': {
          q: 'Warum kann ich meine Stelle nur als Entwurf speichern?',
          a: 'Ihr Unternehmen ist noch nicht verifiziert. Sobald es das ist, können Sie die Stelle auf „Offen“ setzen.',
        },
        'no-contact-data': {
          q: 'Warum sehe ich keine E-Mail-Adresse und keine Telefonnummer?',
          a: 'Sie bleiben beim Programm. Sie erreichen Kandidaten über eine Interviewanfrage, eine Vorstellung oder ihren Mentor.',
        },
        offer: {
          q: 'Wir möchten ein Angebot machen. Wo?',
          a: 'Sagen Sie dem Programmteam Bescheid. Es erstellt das Angebot, und die Person nimmt es in der App an oder lehnt es ab.',
        },
        'not-allowed': {
          q: 'Was heißt „Ihr Platz erlaubt das nicht“?',
          a: 'Ihre Rolle im Unternehmen umfasst diesen Schritt nicht. Eine Inhaberin oder ein Inhaber kann Ihre Rolle auf der Seite „Team“ ändern.',
        },
      },
    },
  },
  helpSource: {
    tab: 'Vermittelnde Stelle',
    intro: 'Wie Sie jemanden vermitteln und wie Sie sehen, was daraus wurde.',
    sections: {
      refer: {
        title: 'Jemanden vermitteln',
        body: [
          'Füllen Sie auf dem Dashboard „Mentee hinzufügen“ aus: Name, E-Mail-Adresse, Universität, Studiengang und Skills. Sagen Sie der Person vorher, dass Sie ihre Daten weitergeben.',
          '„Mentee einreichen“ schickt die Vermittlung an das Programmteam. Ein Mentor übernimmt die Person.',
        ],
      },
      status: {
        title: 'Wo sie stehen',
        body: [
          '„Eingereichte Mentees“ zeigt alle, die Sie vermittelt haben. „Wartet auf einen Mentor“ heißt, dass noch niemand übernommen hat; sonst sehen Sie den Namen des Mentors.',
        ],
      },
      outcomes: {
        title: 'Ergebnisse',
        body: [
          'Wie viele Ihrer Vermittlungen laufen, wie viele platziert wurden und wie lange es gedauert hat, Monat für Monat. Quoten und der Programmdurchschnitt erscheinen erst ab einer bestimmten Zahl, damit niemand erkennbar ist. Die Liste lässt sich als Excel-Datei exportieren.',
        ],
      },
      api: {
        title: 'Ihr eigenes System anbinden',
        body: [
          'Mit einem API-Schlüssel liest Ihr System die von Ihnen vermittelten Kandidaten. Der Schlüssel wird nur einmal angezeigt, bewahren Sie ihn sicher auf.',
        ],
      },
    },
    faq: {
      items: {
        'which-company': {
          q: 'Warum sehe ich nicht, zu welchem Unternehmen jemand gegangen ist?',
          a: 'Unternehmensnamen werden hier nicht gezeigt. „Platziert“ heißt, dass die Person die letzte Phase des Programms erreicht hat.',
        },
        'nobody-picked': {
          q: 'Eine Vermittlung wartet schon lange. Was kann ich tun?',
          a: 'Schreiben Sie dem Programmteam. Es kann direkt einen Mentor zuweisen.',
        },
        correct: {
          q: 'Bei einer Vermittlung ist mir ein Fehler passiert. Wie korrigiere ich ihn?',
          a: 'Sagen Sie dem Programmteam Bescheid. Reichen Sie die Person nicht ein zweites Mal ein.',
        },
      },
    },
  },
  helpAdmin: {
    tab: 'Administration',
    intro: 'Das Programm leiten: Personen, Tandems, Unternehmen und was auf deine Entscheidung wartet.',
    sections: {
      day: {
        title: 'Dein Tag',
        body: [
          'Das Dashboard zeigt, was wartet: Anfragen ohne Antwort, Kandidaten ohne Betreuung und abgelaufene Fristen. Im Menü links stehen verwandte Seiten in einer Zeile; zwischen ihnen wechselst du mit den Tabs oben auf der Seite.',
        ],
      },
      invite: {
        title: 'Personen einladen',
        body: [
          'Öffne unter „Benutzer“ den Tab „Einladung senden“.',
        ],
        steps: [
          'Gib die E-Mail-Adresse ein und wähle die Rolle und die Sprache der Einladung.',
          'Der Link in der E-Mail gilt 7 Tage. Kommt die E-Mail nicht an, kopiere den Link und schicke ihn selbst.',
          'Der Tab „Einladungen“ zeigt, wer den Link geöffnet und wer sich registriert hat. Dort lädst du erneut ein, verlängerst oder widerrufst.',
        ],
      },
      assign: {
        title: 'Einen Mentor zuweisen',
        body: [
          '„Kandidaten“ mit dem Filter „Nicht zugewiesen“ zeigt alle ohne Mentor. Öffne die Person und wähle unter „Mentor zuweisen“ einen Mentor; die App kann anhand von Fähigkeiten und freier Kapazität einen vorschlagen.',
          'Ein Mentee hat immer nur einen aktiven Mentor. Zum Wechseln nutzt du auf der Seite „Mentorings“ „Mentor wechseln“: Die Phase bleibt gleich und der Verlauf erhalten.',
        ],
      },
      board: {
        title: 'Board',
        body: [
          'Jede Spalte ist eine Phase, jede Karte ein Tandem. Zieh eine Karte, um sie zu verschieben; war es die falsche, hilft „Rückgängig“ in der Meldung. Der Filter „Zuständig“ zeigt die Karten eines Mentors.',
        ],
      },
      attention: {
        title: 'Tandems, die Aufmerksamkeit brauchen',
        steps: [
          '„Beziehungs-Health“ sortiert Tandems nach Risiko und nennt den Grund und einen nächsten Schritt.',
          '„SLA-Warteschlange“ listet abgelaufene Phasenfristen. „Bestätigen“ stoppt die Eskalation; der Eintrag verschwindet, sobald sich die Phase bewegt.',
          'Die Fristen je Phase legst du unter „Einstellungen“ im Tab „Pipeline & Fristen“ fest.',
        ],
      },
      lists: {
        title: 'Mit Listen arbeiten',
        steps: [
          'Hake mehrere Personen, Firmen oder Mentorings an, und eine Leiste zeigt, was du für alle tun kannst: eine Wiedervorlage planen, ein Tag oder Zuständige setzen, archivieren. Du kannst auch die ganze Liste auswählen, mit den nächsten Seiten.',
          'Filter, die du oft brauchst, behältst du mit „Ansicht speichern“ und kannst sie mit deinem Team teilen. Mit dem kleinen Haus an einer offenen Ansicht startet die Liste jedes Mal mit ihr. Große Listen gibt es auch als Tabelle und als CSV-Datei.',
          'Die Nadel neben der offenen Seite im Menü hält sie ganz oben.',
          'Unter „Notizen“ auf der Seite eines Kandidaten oder Mentors schreibst du interne Notizen, auch bevor ein Mentor zugeordnet ist. Die Person sieht sie nie; bei einem zugeordneten Kandidaten teilst du eine Notiz mit „Der Mentor darf sie auch lesen“ mit dem Mentor.',
          'Eigene Felder wie Abteilung oder Region legst du unter „Attribute“ an. Du füllst sie auf der Seite der Person oder des Unternehmens aus, für die angehakten Zeilen oder aus einer Datei; danach filterst du die Liste nach ihnen oder zeigst sie als Spalte an.',
          'Für viele Zeilen die erste ankreuzen, Umschalt halten und die letzte ankreuzen; alles dazwischen wird mit angekreuzt.',
        ],
      },
      'programme-end': {
        title: 'Wenn ein Programm endet',
        steps: [
          'Unter „Mentorings“ zeigt der Filter „Enddatum naht oder ist vorbei“ die Tandems, die auslaufen. Hake sie an und verlängere sie gemeinsam, oder wähle „Als abgeschlossen markieren“. Beide Seiten erfahren davon.',
          'Auf derselben Seite zeigt der Filter „Abgeschlossen, noch ohne Bescheinigung“, wem die Praktikumsbescheinigung noch fehlt. Hake sie an und stelle die Bescheinigungen gemeinsam aus.',
          'Für die nächste Runde öffnest du unter „Kohorten“ das Menü der Kohorte und wählst „Für die nächste Aufnahme kopieren“.',
          'Archiviere die beendete Kohorte. Sie wird für Neues nicht mehr angeboten; ihre Personen und Berichte bleiben, wie sie sind. Laufen noch Mentorings oder fehlen Bescheinigungen, sagt dir die Seite das vorher, mit Link zur Liste.',
        ],
      },
      requests: {
        title: 'Bewerbungen und Anfragen',
        body: [
          'Zwei Listen warten auf deine Entscheidung: „Mentor-Bewerbungen“ (Personen, die Mentor werden möchten) und „Unternehmensanfragen“ (von den öffentlichen Seiten). Der Ablehnungsgrund einer Mentor-Bewerbung bleibt intern; die Person erhält eine allgemeine Absage.',
        ],
      },
      companies: {
        title: 'Unternehmen',
        steps: [
          'Lege das Unternehmen an und nutze dann „Unternehmenszugang hinzufügen“. Die Ansprechperson bekommt einen Link, um ein Passwort zu setzen.',
          'Bestätige das Unternehmen mit „Freigeben“. Bis dahin kann es Stellen nur als Entwurf speichern. Bei einer Ablehnung sieht das Unternehmen deine Begründung.',
          'Kandidaten verknüpfst du, indem du beim Zuweisen des Mentorings das Unternehmen auswählst. Das Unternehmen sieht nur die mit ihm verknüpften Kandidaten.',
          'Anrufe, E-Mails und Termine mit einem Unternehmen hältst du auf seiner Seite unter „Notizen zum Unternehmen“ fest. „Letzter Kontakt“ in der Liste zählt sie mit. Was noch zu tun ist, schreibst du unter „Aufgaben“, gibst es jemandem aus dem Team und setzt ein Datum.',
        ],
      },
      hiring: {
        title: 'Recruiting',
        body: [
          'Der „Recruiting-Schreibtisch“ sammelt, was festhängt: Gesprächsanfragen ohne Entscheidung, Bewerbungen ohne Bewegung, bald ablaufende Angebote und offene Stellen ohne Bewerbungen. „Alle anzeigen“ führt zur passenden Liste.',
        ],
      },
      communication: {
        title: 'Vielen Personen schreiben',
        body: [
          '„Ankündigungen“ erscheinen in der App und auf Wunsch auch per E-Mail. Der „Newsletter“ geht per E-Mail raus, und nur an Personen, die ihn nicht abbestellt haben. Ein versendeter Newsletter lässt sich weder ändern noch löschen; lies deshalb zuerst die Vorschau.',
          'Um bestimmten Mentees zu schreiben, hake sie unter „Kandidaten“ an und wähle „E-Mail schreiben“. Das Formular zeigt vor dem Senden, wie die Nachricht zu lesen sein wird. Deine eigenen Texte dafür stehen unter „Vorlagen“. Mit „Später senden“ geht die E-Mail zu dem Zeitpunkt raus, den du festlegst, und lässt sich bis dahin absagen.',
          '„Umfragen“ bitten zu einem festen Zeitpunkt um Feedback, zum Beispiel wenn eine Phase erreicht ist. Unter „Versand“ siehst du, was wann rausgeht, und kannst es pausieren.',
        ],
      },
      automation: {
        title: 'Automatisierung und Erinnerungen',
        body: [
          'Die „Phasen-Automatisierung“ führt feste Schritte aus, wenn jemand eine Phase betritt oder verlässt, etwa eine Nachricht, eine Frist oder ein Ziel. „Erinnerungen“ gehen an Personen, die du beschreibst, zum Beispiel Mentees ohne aktuelle Interaktion.',
          'Erst ausprobieren: Eine Phasenregel lässt sich nur nach einem „Probelauf“ einschalten, und „Empfänger anzeigen“ zeigt, wen eine Erinnerung erreichen würde. Beides versendet nichts.',
        ],
      },
      reports: {
        title: 'Berichte',
        body: [
          '„Analysen“ gibt den Überblick, „Berichte“ einzelne Zahlen, die du weiter aufschlüsseln kannst. Mit „Geplante Berichte“ bekommt jemand jede Woche, jeden Monat oder jedes Quartal einen Bericht per E-Mail, als Tabelle, CSV- oder Excel-Datei.',
          'Was eine Vermittlung kostet, steht unter „Programm-ROI“ im Menü der Seite „Analysen“. Trag die Ausgaben dort unter „Kostenposten“ ein; ohne sie hat die Seite nichts zu rechnen.',
        ],
      },
      access: {
        title: 'Konten und Rechte',
        body: [
          'Auf der Seite „Benutzer“:',
        ],
        steps: [
          '„Deaktivieren“ sperrt den Zugang und behält die Daten. Das ist richtig, wenn jemand ausscheidet.',
          '„Zwei-Faktor zurücksetzen“ hilft, wenn jemand Handy und Wiederherstellungscodes verloren hat. Prüfe vorher, ob es wirklich diese Person ist.',
          'Unter „Admin-Stufen“ legst du fest, wie weit die Rechte reichen: Ein Org-Admin verwaltet alles, ein Programm-Admin nur die ihm zugewiesenen Kohorten und Unternehmen, ein Beobachter liest nur.',
        ],
      },
      'clean-up': {
        title: 'Duplikate und alte Daten',
        body: [
          '„Duplikate“ listet Personen und Unternehmen, die wahrscheinlich doppelt erfasst sind. „Vergleichen & zusammenführen“ zeigt beide Datensätze nebeneinander; du wählst, welcher bleibt. „Zwei Einträge selbst wählen“ macht dasselbe für zwei, die nicht in der Liste stehen. Das Zusammenführen ist endgültig und verlangt dein Passwort. Sind es zwei verschiedene, klick auf „Kein Duplikat“, dann verschwindet das Paar von der Liste. „Datenaufbewahrung“ listet Kandidaten mit zu alter Einwilligung; nichts wird automatisch gelöscht, du entscheidest.',
        ],
      },
      settings: {
        title: 'Einstellungen',
        body: [
          'Alles, was für das ganze Programm gilt, in Tabs sortiert: Sicherheit, Benachrichtigungen, Phasen und Fristen, Bewertung, E-Mail, Einrichtung und Export. Texte für E-Mails und vorgefertigte Antworten findest du unter „Vorlagen“. Eine Personenliste holst du über „Liste importieren“ herein.',
        ],
      },
    },
    faq: {
      items: {
        'mentor-leaves': {
          q: 'Ein Mentor hört auf. Was mache ich?',
          a: 'Übergib zuerst jeden Mentee auf der Seite „Mentorings“ mit „Mentor wechseln“ und deaktiviere dann das Konto. Der Verlauf bleibt beim alten Tandem.',
        },
        'mark-complete': {
          q: 'Soll ich ein Tandem als abgeschlossen markieren, um den Mentor zu wechseln?',
          a: 'Nein. Damit würdest du einen Erfolg festhalten, den es nicht gab. „Mentor wechseln“ erledigt es in einem Schritt.',
        },
        'admin-sees-nothing': {
          q: 'Ein neuer Admin sieht keine Daten. Warum?',
          a: 'Wahrscheinlich ist er Programm-Admin ohne Geltungsbereich. Weise ihm auf der Seite „Benutzer“ unter „Admin-Stufen“ eine Kohorte oder ein Unternehmen zu.',
        },
        'no-nudge': {
          q: 'Warum hat jemand keine Erinnerung bekommen?',
          a: 'Wer Erinnerungen abgeschaltet, nie auf den Erstkontakt geantwortet oder ein beendetes Tandem hat, wird immer ausgelassen. Das gilt auch, wenn die von dir gesetzte Grenze erreicht ist.',
        },
        'see-as-user': {
          q: 'Wie erfahre ich, was ein Mentor oder Mentee sieht?',
          a: 'Ihre Anleitungen stehen auch hier: Wechsle oben auf dieser Seite.',
        },
      },
    },
  },
};

export default messages;

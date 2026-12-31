// Mid-programme migration rules (#2073) — no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('./ts-extensionless-resolve.mjs', import.meta.url);

const R = await import('../../src/lib/migration/migrationRules.ts');
const NOW = new Date('2026-10-06T12:00:00Z');
const STAGES = new Set(['APPLICATION_100', 'INTERVIEW_PENDING_250', 'INTERNSHIP_IN_PROGRESS_450', 'HIRED_660']);

test('columns are found through the mapping, else by name; a missing required field is named', () => {
  const t = R.mappedTable('people', 'E-Mail;Name;Rolle\nada@demo.example.com;Ada;Mentee', { email: 'E-Mail', fullName: 'Name', role: 'Rolle' });
  assert.deepEqual(t.rows[0].values.slice(0, 3), ['ada@demo.example.com', 'Ada', 'Mentee']);
  assert.deepEqual(t.missing, []);
  assert.deepEqual(R.mappedTable('people', 'mail,name\nx@y.de,X').missing, ['email', 'role']);
});

test('people: roles in three languages, lengths, lower-cased keys', () => {
  const row = (values) => ({ row: 1, values });
  assert.deepEqual(R.validatePerson(row(['Ada@Demo.example.com', 'Ada', 'Mentör', '', '', ''])), {
    ok: true, row: 1, key: 'ada@demo.example.com',
    value: { email: 'ada@demo.example.com', fullName: 'Ada', role: 'MENTOR', phone: null, university: null, department: null },
  });
  assert.equal(R.validatePerson(row(['a@b.co', '', 'Praktikant', '', '', ''])).value.role, 'MENTEE');
  assert.match(R.validatePerson(row(['a@b.co', '', 'boss', '', '', ''])).reason, /unknown role/);
  assert.match(R.validatePerson(row(['a@b.co', 'N'.repeat(192), 'mentee', '', '', ''])).reason, /fullName too long/);
});

test('a stage is translated only when someone said how — never defaulted', () => {
  const map = { 'Erstgespräch': 'APPLICATION_100', 'Im Praktikum': 'INTERNSHIP_IN_PROGRESS_450', Typo: 'NOT_A_STAGE' };
  assert.equal(R.translateStage(' im  praktikum ', map, STAGES), 'INTERNSHIP_IN_PROGRESS_450');
  assert.equal(R.translateStage('HIRED_660', map, STAGES), 'HIRED_660'); // an exact key of ours
  assert.equal(R.translateStage('Abgelehnt', map, STAGES), null);
  assert.equal(R.translateStage('Typo', map, STAGES), null);
  assert.deepEqual(R.invalidStageTargets(map, STAGES), ['NOT_A_STAGE']);
});

test('history rows: unmapped, future, X → X and unreadable dates are rejected', () => {
  const h = (values) => R.validateHistory({ row: 3, values }, { Start: 'APPLICATION_100' }, STAGES, NOW);
  assert.match(h(['m@x.de', 'e@x.de', '', 'Somewhere', '2026-01-01']).reason, /unmapped stage "Somewhere"/);
  assert.match(h(['m@x.de', 'e@x.de', '', 'HIRED_660', '2027-01-01']).reason, /future/);
  assert.match(h(['m@x.de', 'e@x.de', 'HIRED_660', 'HIRED_660', '2026-01-01']).reason, /same stage/);
  assert.match(h(['m@x.de', 'e@x.de', '', 'HIRED_660', '03/04/2026']).reason, /unreadable date/);
  const ok = h(['M@x.de', 'e@x.de', '', 'HIRED_660', '01.03.2026']);
  assert.equal(ok.ok, true);
  assert.equal(ok.value.at.toISOString(), '2026-03-01T00:00:00.000Z');
  assert.equal(ok.key, 'm@x.de|e@x.de');
});

test('history is ordered in time, a missing `from` is the previous `to`, and a chain X → X is dropped', () => {
  const v = (row, toStage, at, fromStage = null) => ({ row, value: { pair: 'p', mentorEmail: 'm', menteeEmail: 'e', fromStage, toStage, at: new Date(at) } });
  const { moves, rejected, final } = R.orderHistory(
    [v(1, 'INTERNSHIP_IN_PROGRESS_450', '2026-03-01'), v(2, 'INTERVIEW_PENDING_250', '2026-02-01'), v(3, 'INTERNSHIP_IN_PROGRESS_450', '2026-04-01'), v(4, 'HIRED_660', '2026-05-01')],
    'APPLICATION_100',
  );
  assert.deepEqual(moves.map((m) => [m.row, m.fromStage, m.toStage]), [
    [2, 'APPLICATION_100', 'INTERVIEW_PENDING_250'],
    [1, 'INTERVIEW_PENDING_250', 'INTERNSHIP_IN_PROGRESS_450'],
    [4, 'INTERNSHIP_IN_PROGRESS_450', 'HIRED_660'],
  ]);
  assert.deepEqual(rejected, [{ row: 3, reason: 'from and to are the same stage' }]);
  assert.equal(final, 'HIRED_660'); // the pair stands where its last move took it
  for (const m of moves) assert.notEqual(m.fromStage, m.toStage); // #934
});

test('interactions: types in three languages, required notes, limits', () => {
  const i = (values) => R.validateInteraction({ row: 1, values }, NOW);
  assert.equal(i(['m@x.de', 'e@x.de', '2026-02-01', 'Görüşme', '', 'Kickoff']).value.type, 'Meeting');
  assert.equal(i(['m@x.de', 'e@x.de', '2026-02-01', 'e-mail', 'Hi', 'Sent the plan']).value.type, 'Email');
  assert.match(i(['m@x.de', 'e@x.de', '2026-02-01', 'Lunch', '', 'x']).reason, /unknown type/);
  assert.match(i(['m@x.de', 'e@x.de', '2026-02-01', 'Meeting', '', '']).reason, /notes missing/);
  assert.match(i(['m@x.de', 'e@x.de', '2026-02-01', 'Meeting', '', 'N'.repeat(5001)]).reason, /notes too long/);
});

test('pairs: the same person on both sides, and an unknown status are rejected; a first day to come starts the pair now', () => {
  const p = (values) => R.validatePair({ row: 1, values }, NOW);
  assert.match(p(['a@x.de', 'A@x.de', '', '']).reason, /same person/);
  assert.match(p(['a@x.de', 'b@x.de', 'paused', '']).reason, /unknown status/);
  assert.deepEqual([p(['a@x.de', 'b@x.de', '', '2030-01-01']).value.startDate, p(['a@x.de', 'b@x.de', '', '2030-01-01']).value.startsLater], [null, true]);
  assert.deepEqual(p(['A@x.de', 'b@x.de', 'Abgeschlossen', '']).value, { mentorEmail: 'a@x.de', menteeEmail: 'b@x.de', status: 'COMPLETED', stage: null, startDate: null, startsLater: false });
});

test('a mapping is proposed from foreign headers, one column per field', () => {
  assert.deepEqual(R.suggestMapping('people', ['E-Posta', 'Ad Soyad', 'Rolle', 'Handy']), { email: 'E-Posta', fullName: 'Ad Soyad', role: 'Rolle', phone: 'Handy' });
  assert.deepEqual(R.suggestMapping('stageHistory', ['Mentor', 'Stajyer', 'Aşama', 'Tarih']), { mentorEmail: 'Mentor', menteeEmail: 'Stajyer', toStage: 'Aşama', date: 'Tarih' });
  assert.deepEqual(R.suggestMapping('interactions', ['mentor', 'mentee', 'Datum', 'Art', 'Betreff', 'Notizen']), {
    mentorEmail: 'mentor', menteeEmail: 'mentee', date: 'Datum', type: 'Art', subject: 'Betreff', notes: 'Notizen',
  });
});

test('the tabs of one workbook are proposed for the lists they hold', () => {
  const people = { name: 'Tabelle1', header: ['E-Mail', 'Name', 'Rolle'] };
  const pairs = { name: 'Tabelle2', header: ['Mentor', 'Praktikant', 'Status'] };
  const history = { name: 'Tabelle3', header: ['Mentor', 'Praktikant', 'Phase', 'Datum'] };
  const notes = { name: 'Tabelle4', header: ['Mentor', 'Praktikant', 'Datum', 'Art', 'Notizen'] };
  // By their columns, whatever their order.
  assert.deepEqual(R.suggestTabs([notes, history, pairs, people]), { people: 'Tabelle1', pairs: 'Tabelle2', stageHistory: 'Tabelle3', interactions: 'Tabelle4' });
  // A tab that holds none of the lists is left alone.
  assert.deepEqual(R.suggestTabs([{ name: 'Info', header: ['Stand', 'Autor'] }, people]), { people: 'Tabelle1' });
  // Two that would do: the name decides.
  assert.deepEqual(R.suggestTabs([{ ...pairs, name: 'Archiv' }, { ...pairs, name: 'Eşleşmeler' }]), { pairs: 'Eşleşmeler' });
});

test('the distinct source stages of a history sheet, through its mapping', () => {
  const csv = 'm,e,Phase,Von,When\na@x.de,b@x.de,Im Praktikum,Interview,2026-01-01\na@x.de,b@x.de,Interview,,2026-01-01';
  assert.deepEqual(R.sourceStages(csv, { toStage: 'Phase', fromStage: 'Von' }), ['Im Praktikum', 'Interview']);
});

test('a word counts whatever its case or its letters, as Excel lists write it', () => {
  const row = (values) => ({ row: 1, values });
  for (const [word, role] of [['MENTÖR', 'MENTOR'], ['Betreuerin', 'MENTOR'], ['STAJYER', 'MENTEE'], ['Öğrenci', 'MENTEE'], ['Praktikant/in', 'MENTEE'], ['Student', 'MENTEE']]) {
    assert.equal(R.validatePerson(row(['a@b.co', '', word, '', '', ''])).value?.role, role, word);
  }
  const now = new Date('2026-06-01');
  for (const [word, status] of [['AKTİF', 'ACTIVE'], ['Devam ediyor', 'ACTIVE'], ['laufend', 'ACTIVE'], ['TAMAMLANDI', 'COMPLETED'], ['Tamamlandı', 'COMPLETED'], ['Beendet', 'COMPLETED']]) {
    assert.equal(R.validatePair(row(['m@b.co', 'e@b.co', word, '']), now).value?.status, status, word);
  }
  for (const [word, type] of [['TOPLANTI', 'Meeting'], ['Görüşme', 'Meeting'], ['E-POSTA', 'Email'], ['Geri Bildirim', 'Feedback'], ['whatsapp', 'WhatsApp']]) {
    assert.equal(R.validateInteraction(row(['m@b.co', 'e@b.co', '2026-02-01', word, '', 'x']), now).value?.type, type, word);
  }
});

test('the empty workbook the screen offers is read back column for column, in every language', async () => {
  for (const locale of ['en', 'tr', 'de']) {
    const { default: messages } = await import(`../../src/i18n/messages/${locale}/index.ts`);
    const m = messages.migration;
    const tabs = R.emptyWorkbook(m.sheets, m.fields);
    assert.ok(tabs.every((tab) => tab.name.length <= 31 && !/[\\/?*[\]:]/.test(tab.name)), locale);
    const found = R.suggestTabs(tabs.map((tab) => ({ name: tab.name, header: tab.columns })));
    for (const sheet of R.SHEETS) {
      assert.equal(found[sheet], m.sheets[sheet], `${locale} ${sheet}`);
      const mapping = R.suggestMapping(sheet, tabs.find((tab) => tab.name === found[sheet]).columns);
      for (const { field } of R.SHEET_FIELDS[sheet]) assert.equal(mapping[field], m.fields[field], `${locale} ${sheet}.${field}`);
    }
  }
});

test('a list of interns: no role column, first and last name apart, the mentor by name', () => {
  const header = ['Nachname', 'Vorname', 'E-Mail', 'Betreuer', 'Beginn', 'Status'];
  const mapping = { ...R.suggestMapping('people', header), role: R.everyoneByName('Praktikanten 2026.xlsx') };
  assert.equal(mapping.fullName, 'Vorname + Nachname');
  assert.equal(mapping.role, '=MENTEE');
  assert.equal(R.everyoneByName('Betreuerliste'), '=MENTOR');
  const text = `${header.join(';')}\nLovelace;Ada;ada@demo.example.com;"Müller, Eva";01.03.2026;läuft\nTester;Bo;bo@demo.example.com;Kim Yok;;\nEins;Cem;cem@demo.example.com;Jan Doppelt;;`;
  const people = R.mappedTable('people', text, mapping);
  assert.deepEqual(people.missing, []);
  assert.deepEqual(R.validatePerson(people.rows[0]).value, { email: 'ada@demo.example.com', fullName: 'Ada Lovelace', role: 'MENTEE', phone: null, university: null, department: null });

  const inside = R.pairsWithin(header, mapping);
  assert.deepEqual(inside, { mentorEmail: 'Betreuer', menteeEmail: 'E-Mail', status: 'Status', startDate: 'Beginn' });
  assert.equal(R.pairsWithin(['E-Mail', 'Name'], { email: 'E-Mail' }), null);
  const pairs = R.mappedTable('pairs', text, inside);
  assert.equal(R.hasNames('pairs', pairs), true);
  const book = R.emptyNameBook();
  R.addName(book, 'mentorEmail', 'Eva Müller', 'Eva@demo.example.com');
  R.addName(book, 'mentorEmail', 'Jan Doppelt', 'jan1@demo.example.com');
  R.addName(book, 'mentorEmail', 'Jan Doppelt', 'jan2@demo.example.com');
  const { table, problems } = R.resolveNames('pairs', pairs, book);
  assert.deepEqual(R.validatePair(table.rows[0], NOW).value, { mentorEmail: 'eva@demo.example.com', menteeEmail: 'ada@demo.example.com', status: 'ACTIVE', stage: null, startDate: new Date('2026-03-01T00:00:00Z'), startsLater: false });
  assert.deepEqual([...problems.values()], ['no mentor named "Kim Yok"', 'several mentors named "Jan Doppelt"'], 'never a guess');
});

test('a stage in the status column: ours for active and completed, any other word through the mapping', () => {
  const text = 'mentor,mentee,status\na@x.de,b@x.de,Läuft\na@x.de,c@x.de,Gespräch\na@x.de,d@x.de,gespräch \na@x.de,e@x.de,Beworben';
  const mapping = R.suggestMapping('pairs', ['mentor', 'mentee', 'status']);
  assert.deepEqual(R.statusStages(text, mapping), ['Beworben', 'Gespräch']);
  const map = { Gespräch: 'INTERVIEW_PENDING_250' };
  const rows = R.mappedTable('pairs', text, mapping).rows.map((r) => R.validatePair(r, NOW, map, STAGES));
  assert.deepEqual(rows.slice(0, 3).map((r) => [r.value.status, r.value.stage]), [['ACTIVE', null], ['ACTIVE', 'INTERVIEW_PENDING_250'], ['ACTIVE', 'INTERVIEW_PENDING_250']]);
  assert.match(rows[3].reason, /unknown status "Beworben"/);
});

test('"Name" beside "Vorname" is the surname; tabs named after interns are the people', () => {
  assert.equal(R.suggestMapping('people', ['Name', 'Vorname', 'Mail']).fullName, 'Vorname + Name');
  assert.equal(R.suggestMapping('people', ['Ad', 'Soyad', 'E-posta']).fullName, 'Ad + Soyad');
  assert.deepEqual(R.suggestTabs([{ name: 'Mentoren', header: ['Name', 'E-Mail'] }, { name: 'Praktikanten', header: ['Name', 'E-Mail'] }]), { people: 'Praktikanten' });
});

test('a hand-kept intern list: other column names, an address with its name, "-" for nothing, no mentor yet', () => {
  const header = ['Öğrenci', 'E-posta', 'Okul', 'Danışman'];
  const mapping = { ...R.suggestMapping('people', header), role: R.EVERYONE.MENTEE };
  assert.deepEqual([mapping.fullName, mapping.email, mapping.university], ['Öğrenci', 'E-posta', 'Okul']);
  assert.equal(R.suggestMapping('people', ['Teilnehmer', 'Mail']).fullName, 'Teilnehmer');
  const text = `${header.join(';')}\nAda;Ada L <ada@demo.example.com>;-;eva@demo.example.com\nBo;mailto:bo@demo.example.com;TU;-\nCem;cem@demo.example.com;TU;`;
  const people = R.mappedTable('people', text, mapping).rows.map((r) => R.validatePerson(r).value);
  assert.deepEqual(people.map((p) => [p.email, p.university]), [['ada@demo.example.com', null], ['bo@demo.example.com', 'TU'], ['cem@demo.example.com', 'TU']]);

  const pairs = R.withMentor(R.mappedTable('pairs', text, R.pairsWithin(header, mapping)));
  assert.deepEqual(pairs.rows.map((r) => r.row), [1]);
});

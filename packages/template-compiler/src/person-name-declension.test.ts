import assert from "node:assert/strict";
import test from "node:test";

import { TemplateCompilerError } from "./errors.js";
import { formatScalarDisplay, parseScalarFormatter } from "./scalar-formatter.js";
import { PERSON_NAME_CASES, PersonNameDeclensionError, type PersonNameCase } from "./person-name-declension.js";

function render(source: string, grammaticalCase: PersonNameCase, options: Record<string, unknown> = {}): string {
  return formatScalarDisplay("string", source, {
    version: 2, kind: "person-name.ru", sourceOrder: "family-given-patronymic",
    pattern: "{Фамилия} {Имя} {Отчество}", grammaticalCase, gender: "auto", familyNameRule: "auto", ...options
  });
}

const paradigms: readonly [string, readonly string[]][] = [
  ["Иванов Иван Иванович", ["Иванов Иван Иванович", "Иванова Ивана Ивановича", "Иванову Ивану Ивановичу", "Иванова Ивана Ивановича", "Ивановым Иваном Ивановичем", "Иванове Иване Ивановиче"]],
  ["Петрова Анна Петровна", ["Петрова Анна Петровна", "Петровой Анны Петровны", "Петровой Анне Петровне", "Петрову Анну Петровну", "Петровой Анной Петровной", "Петровой Анне Петровне"]],
  ["Синицын Павел Ильич", ["Синицын Павел Ильич", "Синицына Павла Ильича", "Синицыну Павлу Ильичу", "Синицына Павла Ильича", "Синицыным Павлом Ильичом", "Синицыне Павле Ильиче"]],
  ["Толстой Лев Николаевич", ["Толстой Лев Николаевич", "Толстого Льва Николаевича", "Толстому Льву Николаевичу", "Толстого Льва Николаевича", "Толстым Львом Николаевичем", "Толстом Льве Николаевиче"]],
  ["Чайковский Пётр Ильич", ["Чайковский Пётр Ильич", "Чайковского Петра Ильича", "Чайковскому Петру Ильичу", "Чайковского Петра Ильича", "Чайковским Петром Ильичом", "Чайковском Петре Ильиче"]],
  ["Склодовская Мария", ["Склодовская Мария", "Склодовской Марии", "Склодовской Марии", "Склодовскую Марию", "Склодовской Марией", "Склодовской Марии"]],
  ["Блок Любовь Дмитриевна", ["Блок Любовь Дмитриевна", "Блок Любови Дмитриевны", "Блок Любови Дмитриевне", "Блок Любовь Дмитриевну", "Блок Любовью Дмитриевной", "Блок Любови Дмитриевне"]],
  ["Шмидт Алексей Игоревич", ["Шмидт Алексей Игоревич", "Шмидта Алексея Игоревича", "Шмидту Алексею Игоревичу", "Шмидта Алексея Игоревича", "Шмидтом Алексеем Игоревичем", "Шмидте Алексее Игоревиче"]],
  ["Берия Георгий", ["Берия Георгий", "Берии Георгия", "Берии Георгию", "Берию Георгия", "Берией Георгием", "Берии Георгии"]],
  ["Гоголь Николай Васильевич", ["Гоголь Николай Васильевич", "Гоголя Николая Васильевича", "Гоголю Николаю Васильевичу", "Гоголя Николая Васильевича", "Гоголем Николаем Васильевичем", "Гоголе Николае Васильевиче"]],
  ["Толстая Анна", ["Толстая Анна", "Толстой Анны", "Толстой Анне", "Толстую Анну", "Толстой Анной", "Толстой Анне"]],
  ["Грин Александр", ["Грин Александр", "Грина Александра", "Грину Александру", "Грина Александра", "Грином Александром", "Грине Александре"]]
];

for (const [source, expected] of paradigms) {
  test(`six cases: ${source}`, () => {
    PERSON_NAME_CASES.forEach((grammaticalCase, index) => assert.equal(render(source, grammaticalCase), expected[index], grammaticalCase));
  });
}

test("ordinary two-part FIO works without a patronymic and in either explicit order", () => {
  assert.equal(render("Иванов Иван", "dative"), "Иванову Ивану");
  assert.equal(render("Иван Иванов", "dative", { sourceOrder: "given-family" }), "Иванову Ивану");
  assert.equal(render("Иван Иванов", "dative", { sourceOrder: "given-patronymic-family" }), "Иванову Ивану");
  assert.equal(render("Иван Иванович Иванов", "genitive", { sourceOrder: "given-patronymic-family", pattern: "{Имя} {Отчество} {Фамилия}" }), "Ивана Ивановича Иванова");
  assert.equal(render("", "dative"), "");
  assert.equal(render("Аль Хасан Мухаммад Ибн Саид", "nominative"), "Аль Хасан Мухаммад Ибн Саид");
});

test("initials stay unchanged while full components decline", () => {
  assert.equal(render("Иванов Иван Иванович", "dative", { pattern: "{Фамилия} {И}.{О}." }), "Иванову И.И.");
  assert.equal(render("Иванов И.И.", "dative", { pattern: "{И}.{О}. {Фамилия}" }), "И.И. Иванову");
  assert.equal(render("Иванов И.И.", "dative"), "Иванову И. И.");
  assert.equal(render("Иванов И.И.", "nominative"), "Иванов И. И.");
  assert.equal(render("И.И. Иванов", "dative", { sourceOrder: "given-patronymic-family" }), "Иванову И. И.");
  assert.equal(render("Шмидт Саша", "dative", { pattern: "{И}." }), "С.");
  assert.equal(render("Пушкин И.И.", "instrumental", { pattern: "{Фамилия} {И}.{О}." }), "Пушкиным И.И.");
  assert.equal(render("Петрова Анна-Мария", "dative", { pattern: "{Фамилия} {И}.{О}." }), "Петровой А.-М.");
});

test("hyphenated names, compound surnames and particles keep their spelling and boundaries", () => {
  assert.equal(render("Иванов-Петров Иван", "dative"), "Иванову-Петрову Ивану");
  assert.equal(render("Иванова‑Петрова Анна‑Мария", "dative"), "Ивановой‑Петровой Анне‑Марии");
  assert.equal(render("Римский-Корсаков Николай", "genitive"), "Римского-Корсакова Николая");
  assert.equal(render("Бонч-Бруевич Михаил", "dative"), "Бонч-Бруевичу Михаилу");
  assert.equal(render("Кара-Мурза Сергей", "genitive"), "Кара-Мурзы Сергея");
  assert.equal(render("де Голль Шарль", "dative", { sourceOrder: "family-given" }), "де Голлю Шарлю");
  assert.equal(render("Шарль де Голль", "dative", { sourceOrder: "given-family" }), "де Голлю Шарлю");
  assert.equal(render("Алиев Рустам Ибрагим оглы", "dative"), "Алиеву Рустаму Ибрагим оглы");
  assert.equal(render("Бельмондо Жан-Поль", "genitive"), "Бельмондо Жан-Поля");
  assert.equal(render("Руссо Жан-Жак", "dative"), "Руссо Жан-Жаку");
  assert.equal(render("Трентиньян Жан-Луи", "dative"), "Трентиньяну Жану-Луи");
  assert.equal(render("Симон Пьер-Анри", "genitive"), "Симона Пьера-Анри");
});

test("Russian and foreign indeclinable families, feminine consonants and masculine loan names", () => {
  for (const family of ["Черных", "Долгих", "Шевченко", "Минадзе", "Ли", "Гюго", "Шоу", "Галуа", "Дюма", "Золя", "Пеккала"]) {
    assert.equal(render(`${family} Иван`, "dative"), `${family} Ивану`);
    assert.equal(render(`${family} Анна`, "dative"), `${family} Анне`);
  }
  for (const family of ["Блок", "Шмидт", "Герцен", "Король", "Акопян"]) {
    assert.equal(render(`${family} Анна`, "dative"), `${family} Анне`);
  }
  assert.equal(render("Капабланка Иван", "genitive"), "Капабланки Ивана");
  assert.equal(render("Шипелевич Игорь", "instrumental"), "Шипелевичем Игорем");
  assert.equal(render("Дарвин Чарльз", "instrumental"), "Дарвином Чарльзом");
  assert.equal(render("Смит Кармен", "genitive"), "Смит Кармен");
  assert.equal(render("Шмидт Отто", "dative", { gender: "male" }), "Шмидту Отто");
  assert.equal(render("Куросава Акира", "instrumental"), "Куросавой Акирой");
  assert.equal(render("Миттеран Франсуа", "dative", { gender: "male" }), "Миттерану Франсуа");
  assert.equal(render("Франс Анатоль", "dative"), "Франсу Анатолю");
  assert.equal(render("Иванова Ия", "dative"), "Ивановой Ие");
  assert.equal(render("Иванова Лия", "prepositional"), "Ивановой Лие");
  assert.equal(render("Рерих Николай", "dative"), "Рериху Николаю");
  assert.equal(render("Фрейндлих Алиса", "dative"), "Фрейндлих Алисе");
  assert.equal(render("Чаплин Анна", "instrumental"), "Чаплин Анной");
  assert.equal(render("Бокий Анна", "dative"), "Бокий Анне");
  assert.equal(render("Даль Владимир", "instrumental"), "Далем Владимиром");
});

test("v2 preserves letter case, ё, blanks and confirmed explicit family rules", () => {
  assert.equal(render("  СЕМЁНОВ\u00a0  ПЁТР  ", "dative"), "СЕМЁНОВУ ПЕТРУ");
  assert.equal(render("семёнов пётр", "dative"), "семёнову петру");
  assert.equal(render("Петров Илья", "instrumental"), "Петровым Ильёй");
  assert.equal(render("Чаплин Чарльз", "instrumental", { familyNameRule: "noun" }), "Чаплином Чарльзом");
  assert.equal(render("Чаплин Всеволод", "instrumental", { familyNameRule: "adjective" }), "Чаплиным Всеволодом");
  assert.equal(render("Топчий Иван", "dative", { familyNameRule: "noun" }), "Топчию Ивану");
  assert.equal(render("Топчий Иван", "dative", { familyNameRule: "adjective" }), "Топчему Ивану");
  assert.equal(render("Шенгелая Николай", "dative", { familyNameRule: "noun" }), "Шенгелае Николаю");
  assert.equal(render("Шмидт Саша", "dative", { gender: "male" }), "Шмидту Саше");
  assert.equal(render("Шмидт Саша", "dative", { gender: "female" }), "Шмидт Саше");
  assert.equal(render("Гавальда Анна", "dative", { familyNameRule: "indeclinable" }), "Гавальда Анне");
  assert.equal(render("Гурцкая Диана", "dative", { familyNameRule: "noun" }), "Гурцкае Диане");
  assert.equal(render("Гурцкая Роберт", "dative", { familyNameRule: "noun" }), "Гурцкае Роберту");
});

test("ambiguity is a structured recoverable error, with the original value unmodified", () => {
  for (const [source, grammaticalCase, reason] of [
    ["Шмидт Саша", "dative", "gender_unknown"],
    ["Чаплин Иван", "instrumental", "family_rule_required"],
    ["Бокий Иван", "dative", "family_rule_required"],
    ["Шенгелая Николай", "dative", "family_rule_required"],
    ["Гурцкая Диана", "dative", "family_rule_required"],
    ["Иванов Иван Петровна", "dative", "gender_conflict"],
    ["Петрова Анна-Иван", "dative", "gender_conflict"],
    ["Иванов Иван Четвёртая Часть", "dative", "name_structure"],
    ["Иванова Гузель", "dative", "unsupported_name"],
    ["Иванова Алия", "dative", "unsupported_name"],
    ["Smith John", "dative", "unsupported_name"],
    ["Король Иван", "instrumental", "unsupported_name"],
    ["Шмель Иван", "instrumental", "unsupported_name"]
  ] as const) {
    assert.throws(() => render(source, grammaticalCase), (error: unknown) => {
      assert.ok(error instanceof PersonNameDeclensionError);
      assert.equal(error.code, "person_name_ambiguous");
      assert.equal(error.details.reason, reason, source);
      assert.equal(error.details.severity, "error");
      assert.equal(error.details.grammaticalCase, grammaticalCase);
      assert.equal(error.details.repair.kind, "review-person-name");
      assert.ok(source.includes(error.details.rawValue));
      assert.match(error.userMessage, /Исходное значение сохранено/u);
      return true;
    });
  }
  assert.throws(() => render("Иванов Иван", "dative", { gender: "female" }), { code: "person_name_ambiguous" });
});

test("formatter versions are immutable and new options are allowlisted", () => {
  const original = { version: 1, kind: "person-name.ru", sourceOrder: "family-given-patronymic", pattern: "{Фамилия} {Имя}" };
  assert.deepEqual(parseScalarFormatter("string", original), original);
  assert.equal(formatScalarDisplay("string", "Иванов Иван", { ...original, grammaticalCase: "dative" }), "Иванов Иван");
  assert.deepEqual(parseScalarFormatter("string", { ...original, version: 2 }), { ...original, version: 2, grammaticalCase: "nominative", gender: "auto", familyNameRule: "auto" });
  for (const options of [{ grammaticalCase: "vocative" }, { gender: "unknown" }, { familyNameRule: "script" }, { version: 3 }]) {
    assert.throws(() => render("Иванов Иван", "dative", options), (error: unknown) => error instanceof TemplateCompilerError && error.code === "invalid_formatter");
  }
  assert.throws(() => parseScalarFormatter("date", { ...original, version: 2 }), { code: "invalid_formatter" });
});

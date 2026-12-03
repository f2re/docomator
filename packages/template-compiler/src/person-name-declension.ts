import { TemplateCompilerError } from "./errors.js";

/** The rules are deliberately versioned by the enclosing formatter (v2).
 * References: Gramota, «Склонение фамилий (пошаговый алгоритм)»,
 * «Словарь собственных имён: Склонение», and the 1956 spelling rules.
 * Spelling cannot establish every bearer-specific stress/origin/gender.
 * Ambiguous known classes require an explicit rule instead of a silent guess.
 */
export const PERSON_NAME_CASES = [
  "nominative", "genitive", "dative", "accusative", "instrumental", "prepositional"
] as const;
export type PersonNameCase = typeof PERSON_NAME_CASES[number];
export type PersonNameGender = "auto" | "male" | "female";
export type FamilyNameRule = "auto" | "indeclinable" | "noun" | "adjective";
export interface PersonNameParts {
  family: string;
  given: string;
  patronymic: string;
}
export interface PersonNameDeclensionOptions {
  grammaticalCase: PersonNameCase;
  gender: PersonNameGender;
  familyNameRule: FamilyNameRule;
}
type Part = keyof PersonNameParts;
type Gender = Exclude<PersonNameGender, "auto">;
type ObliqueCase = Exclude<PersonNameCase, "nominative">;
type Forms = readonly [string, string, string, string, string];
const CASE_INDEX: Record<ObliqueCase, number> = {
  genitive: 0, dative: 1, accusative: 2, instrumental: 3, prepositional: 4
};

export type PersonNameReviewReason =
  | "gender_unknown" | "gender_conflict" | "family_rule_required"
  | "name_structure" | "unsupported_name";
export class PersonNameDeclensionError extends TemplateCompilerError {
  readonly details: {
    part: Part;
    rawValue: string;
    reason: PersonNameReviewReason;
    grammaticalCase: PersonNameCase;
    severity: "error";
    repair: { kind: "review-person-name"; options: readonly string[] };
  };

  constructor(part: Part, rawValue: string, reason: PersonNameReviewReason, grammaticalCase: PersonNameCase) {
    const actions: Record<PersonNameReviewReason, string> = {
      gender_unknown: "Укажите мужской или женский род в настройках ФИО.",
      gender_conflict: "Проверьте порядок частей ФИО и указанный род: части имени противоречат друг другу.",
      family_rule_required: "Выберите правило склонения фамилии в настройках ФИО после проверки формы у её носителя.",
      name_structure: "Проверьте порядок частей ФИО. Составные имена соедините дефисом; частицы фамилии оставьте с фамилией.",
      unsupported_name: "Уточните написание имени или используйте отдельное поле с подтверждённой падежной формой без автоматического склонения."
    };
    super("person_name_ambiguous", `Не удалось однозначно склонить «${rawValue}». Исходное значение сохранено. ${actions[reason]}`);
    this.details = {
      part, rawValue, reason, grammaticalCase, severity: "error",
      repair: { kind: "review-person-name", options: reason === "gender_unknown"
        ? ["male", "female"]
        : reason === "family_rule_required" ? ["indeclinable", "noun", "adjective"] : ["correct-source", "use-confirmed-form"] }
    };
  }
}

function words(value: string): Set<string> { return new Set(value.split(" ")); }
const MALE_NAMES = words("авдей адам адриан азамат аким алан александр алексей альберт анатолий андрей антон аркадий арсен арсений артем артём артур архип асхат ахмет ахмад богдан борис булат вадим валентин валерий василий виктор виталий владимир владислав всеволод вячеслав гавриил геннадий георгий герман глеб гордей григорий давид даниил данил данила денис дмитрий евгений евдоким егор елисей ефим ефрем захар ибрагим иван игнат игнатий игорь илья иннокентий иосиф исаак ислам исмаил кирилл клим константин корней кузьма лаврентий лев леонид лука макар максим марат марк матвей мирон мирослав михаил назар нестер нестор никита николай олег осип павел петр пётр платон прохор рафаэль ренат ринат родион роман ростислав руслан рустам савва савелий савелий семен семён серафим сергей станислав степан тарас тимофей тимур тихон фаддей федор фёдор феликс филипп фома харитон эдуард эмиль юлиан юрий яков ян ярослав юнус юсуф викентий вениамин мстислав софрон лазарь шота акыра акира чарльз шарль жюль оскар клод дональд джон джеймс антонио пабло отто ханс хью томас роберт ричард карл карел франц эдек владек анатоль франсуа бенуа жан поль жак пьер жозеф луи анри хосе рауль гия");
const FEMALE_NAMES = words("августа агата аглая агнесса агния ада аделина азалия аида аксинья алевтина александра алина алиса алла альбина амалия амина анастасия ангелина анжела анжелика анна антонина анфиса арина ася белла валентина валерия варвара василиса вера вероника виктория виолетта галина дарина дарья диана дина ева евгения евдокия екатерина елена елизавета жанна зинаида злата зоя инга инесса инна ирина карина каролина кира клавдия кристина ксения лада лариса лейла лидия лилия любовь людмила майя маргарита марианна марина мария марта милана милена надежда наталия наталья нелли нина нонна оксана олеся ольга пелагея полина прасковья раиса регина римма роза светлана серафима снежана софия софья стелла таисия тамара татьяна ульяна фаина фекла фёкла эвита эвелина элеонора эльвира эльза эмма юлия яна янина ярослава руфь рахиль эсфирь юдифь суламифь агарь гузель нинель жизель рашель кармен долорес эдит элен бетти бригит бернадетт мерседес ирэн ия лия вия зия зульфия алия рабия сафия");
const THIRD_DECLENSION_NAMES = words("любовь руфь рахиль эсфирь юдифь суламифь агарь");
const FIXED_GIVEN_NAMES = words("франсуа бенуа рене");
const STRESS_DEPENDENT_IA_NAMES = words("зульфия алия зия рабия сафия");
const WESTERN_COMPOUND_PREFIXES = words("жан пьер жозеф хосе");
const FIXED_FAMILIES = words("дюма золя деррида гавальда диарра дрогба пеккала сала маунула");
const FOREIGN_NOUN_FAMILIES = words("дарвин гершвин гудвин кельвин бюлов вирхов франклин грин" );
const AMBIGUOUS_FAMILIES = words("чаплин кронин левин остин");
const AMBIGUOUS_ADJECTIVE_FAMILIES = words("гурцкая смородина жемчужина");
const FOREIGN_IH_FAMILIES = words("фрейндлих дитрих дидерих эрлих рерих рёрих");
const SIBILANT_INSTRUMENTAL: Record<string, string> = {
  шульц: "Шульцем", шварц: "Шварцем", швец: "Швецом", жорж: "Жоржем", ференц: "Ференцем"
};
const KNOWN_SOFT_FAMILY_INSTRUMENTAL = words("гоголь даль розенталь");
const ADJECTIVE_FAMILIES = words("толстой толстая белый белая черный чёрный черная чёрная седой седая сухой сухая молодой молодая злой злая рыжий рыжая горький горькая малый малая косой косая босой босая глухой глухая благой благая светлый светлая темный тёмный темная тёмная");
const FAMILY_PARTICLES = words("де дель дю ла ле фон ван дер ден да дос ди ду эль аль ибн бен сан сен санта");
const FIXED_HYPHEN_PREFIXES = words("бонч грум кара тер демут де дю ла ле фон ван аль эль сен сан");
const GIVEN_FORMS: Record<string, Forms> = {
  павел: ["Павла", "Павлу", "Павла", "Павлом", "Павле"],
  лев: ["Льва", "Льву", "Льва", "Львом", "Льве"],
  пётр: ["Петра", "Петру", "Петра", "Петром", "Петре"],
  петр: ["Петра", "Петру", "Петра", "Петром", "Петре"],
  илья: ["Ильи", "Илье", "Илью", "Ильёй", "Илье"],
  ия: ["Ии", "Ие", "Ию", "Ией", "Ие"],
  лия: ["Лии", "Лие", "Лию", "Лией", "Лие"],
  вия: ["Вии", "Вие", "Вию", "Вией", "Вие"],
  гия: ["Гии", "Гие", "Гию", "Гией", "Гие"]
};

function key(value: string): string { return value.toLocaleLowerCase("ru-RU"); }
function caseLike(original: string, changed: string): string {
  if (original === original.toLocaleUpperCase("ru-RU")) return changed.toLocaleUpperCase("ru-RU");
  if (original === original.toLocaleLowerCase("ru-RU")) return changed.toLocaleLowerCase("ru-RU");
  return changed;
}
function form(original: string, values: Forms, grammaticalCase: ObliqueCase): string {
  return caseLike(original, values[CASE_INDEX[grammaticalCase]] ?? original);
}
function ending(original: string, remove: number, endings: Forms, grammaticalCase: ObliqueCase): string {
  const suffix = endings[CASE_INDEX[grammaticalCase]] ?? "";
  return caseLike(original, original.slice(0, remove === 0 ? undefined : -remove) + suffix);
}
function isInitial(value: string): boolean { return /^(?:\p{L}\.?)(?:[-‐‑]\p{L}\.?)?$/u.test(value); }

function nameGender(value: string, part: Part): Gender | undefined {
  const lower = key(value);
  if (part === "patronymic") {
    if (/(?:ич|оглы|оглу)$/u.test(lower)) return "male";
    if (/(?:[оеё]вна|ична|инична|кызы|гызы)$/u.test(lower)) return "female";
  }
  if (part === "given") {
    const candidates = lower.split(/[-‐‑]/u).map(name => MALE_NAMES.has(name) ? "male" : FEMALE_NAMES.has(name) ? "female" : undefined);
    const known = new Set(candidates.filter((candidate): candidate is Gender => candidate !== undefined));
    if (known.size === 1) return candidates.find(candidate => candidate !== undefined);
  }
  if (part === "family") {
    if (/(?:[оеё]ва|ина|ына|ская|цкая)$/u.test(lower)) return "female";
    if (/(?:[оеё]в|ин|ын|ский|цкий)$/u.test(lower) && !FOREIGN_NOUN_FAMILIES.has(lower) && !AMBIGUOUS_FAMILIES.has(lower)) return "male";
  }
  return undefined;
}

function resolveGender(parts: PersonNameParts, options: PersonNameDeclensionOptions): Gender | undefined {
  // Name/patronymic are primary evidence. A family is not proof of sex when
  // the selected rule is explicitly a foreign/indeclinable form.
  const evidence = (["given", "patronymic"] as const).map(part => nameGender(parts[part], part));
  const known = new Set(evidence.filter((value): value is Gender => value !== undefined));
  for (const component of parts.given.split(/[-‐‑]/u)) {
    const candidate = nameGender(component, "given");
    if (candidate !== undefined) known.add(candidate);
  }
  if (options.gender !== "auto") known.add(options.gender);
  if (known.size > 1) throw new PersonNameDeclensionError("given", parts.given, "gender_conflict", options.grammaticalCase);
  const gender = [...known][0];
  if (gender !== undefined) return gender;
  if (options.familyNameRule === "auto" || options.familyNameRule === "adjective") return nameGender(parts.family, "family");
  return undefined;
}

/** A v2 parser rejects a component split that cannot be represented faithfully. */
export function validatePersonNameParts(parts: PersonNameParts, grammaticalCase: PersonNameCase): void {
  for (const part of ["family", "given", "patronymic"] as const) {
    const value = parts[part];
    if (value === "") continue;
    if (value.length > 500 || /[\u0000-\u001f\u007f]/u.test(value)) {
      throw new PersonNameDeclensionError(part, value.slice(0, 500), "unsupported_name", grammaticalCase);
    }
    if (!value.includes(" ")) continue;
    if (part === "patronymic" && /^[А-Яа-яЁё-]+ (?:оглы|оглу|кызы|гызы)$/iu.test(value)) continue;
    const segments = value.split(" ");
    if (part === "family" && segments.slice(0, -1).every(segment => FAMILY_PARTICLES.has(key(segment)))) continue;
    throw new PersonNameDeclensionError(part, value, "name_structure", grammaticalCase);
  }
}

function firstDeclension(value: string, grammaticalCase: ObliqueCase): string {
  const lower = key(value);
  if (lower.endsWith("ия")) return ending(value, 1, ["и", "и", "ю", "ей", "и"], grammaticalCase);
  if (lower.endsWith("я")) return ending(value, 1, ["и", "е", "ю", "ей", "е"], grammaticalCase);
  return ending(value, 1, [/[гкхжчшщ]а$/u.test(lower) ? "и" : "ы", "е", "у", /[жчшщц]а$/u.test(lower) ? "ей" : "ой", "е"], grammaticalCase);
}

function masculineNoun(value: string, grammaticalCase: ObliqueCase, part: Part): string {
  const lower = key(value);
  if (grammaticalCase === "instrumental") {
    const known = SIBILANT_INSTRUMENTAL[lower];
    if (known !== undefined) return caseLike(value, known);
    if ((/[жчшщц]$/u.test(lower) && !lower.endsWith("ич")) ||
        (part === "family" && lower.endsWith("ь") && !KNOWN_SOFT_FAMILY_INSTRUMENTAL.has(lower))) {
      throw new PersonNameDeclensionError(part, value, "unsupported_name", grammaticalCase);
    }
  }
  if (lower.endsWith("ий")) return ending(value, 1, ["я", "ю", "я", "ем", "и"], grammaticalCase);
  if (/[ьй]$/u.test(lower)) return ending(value, 1, ["я", "ю", "я", "ем", "е"], grammaticalCase);
  let instrumental = /[жчшщц]$/u.test(lower) ? "ем" : "ом";
  if (part === "patronymic" && /^(?:ильич|кузьмич|лукич|фомич)$/u.test(lower)) instrumental = "ом";
  return ending(value, 0, ["а", "у", "а", instrumental, "е"], grammaticalCase);
}

function adjective(value: string, grammaticalCase: ObliqueCase): string | undefined {
  const lower = key(value);
  if (/(?:ова|ева|ёва|ина|ына)$/u.test(lower)) return ending(value, 1, ["ой", "ой", "у", "ой", "ой"], grammaticalCase);
  if (/(?:ов|ев|ёв|ин|ын)$/u.test(lower)) return ending(value, 0, ["а", "у", "а", "ым", "е"], grammaticalCase);
  if (lower.endsWith("ая")) return ending(value, 2, ["ой", "ой", "ую", "ой", "ой"], grammaticalCase);
  if (lower.endsWith("яя")) return ending(value, 2, ["ей", "ей", "юю", "ей", "ей"], grammaticalCase);
  if (lower.endsWith("ый") || lower.endsWith("ой")) return ending(value, 2, ["ого", "ому", "ого", "ым", "ом"], grammaticalCase);
  if (lower.endsWith("ий")) return ending(value, 2,
    /[гкх]ий$/u.test(lower) ? ["ого", "ому", "ого", "им", "ом"] : ["его", "ему", "его", "им", "ем"], grammaticalCase);
  return undefined;
}

function declineFamily(value: string, gender: Gender | undefined, options: PersonNameDeclensionOptions): string {
  const grammaticalCase = options.grammaticalCase as ObliqueCase;
  const lower = key(value);
  if (options.familyNameRule === "indeclinable" || FIXED_FAMILIES.has(lower) || (/(?:ых|их|[еиоуыэюё])$/u.test(lower) && !FOREIGN_IH_FAMILIES.has(lower))) return value;
  // A feminine consonant-ending family is invariant regardless of the
  // homographic masculine noun/adjective distinction (e.g. Анна Чаплин).
  if (gender === "female" && /[бвгджзйклмнпрстфхцчшщьыъ]$/u.test(lower)) return value;
  if (options.familyNameRule === "adjective") {
    if (gender === "female" && /[бвгджзйклмнпрстфхцчшщьыъ]$/u.test(lower)) return value;
    if (gender === "male" && /(?:ая|яя|ова|ева|ёва|ина|ына)$/u.test(lower)) throw new PersonNameDeclensionError("family", value, "gender_conflict", grammaticalCase);
    const result = adjective(value, grammaticalCase);
    if (result === undefined) throw new PersonNameDeclensionError("family", value, "family_rule_required", grammaticalCase);
    return result;
  }
  if (options.familyNameRule === "auto") {
    if (AMBIGUOUS_ADJECTIVE_FAMILIES.has(lower)) throw new PersonNameDeclensionError("family", value, "family_rule_required", grammaticalCase);
    if (AMBIGUOUS_FAMILIES.has(lower) && grammaticalCase === "instrumental") {
      throw new PersonNameDeclensionError("family", value, "family_rule_required", grammaticalCase);
    }
    if (!FOREIGN_NOUN_FAMILIES.has(lower) && /(?:ова|ева|ёва|ина|ына|ская|цкая)$/u.test(lower)) {
      if (gender === "male") throw new PersonNameDeclensionError("family", value, "gender_conflict", grammaticalCase);
      return adjective(value, grammaticalCase) ?? value;
    }
    if (!FOREIGN_NOUN_FAMILIES.has(lower) && (/(?:ов|ев|ёв|ин|ын|ский|цкий|ый)$/u.test(lower) || ADJECTIVE_FAMILIES.has(lower))) {
      if (gender === "female" && !/(?:ая|яя)$/u.test(lower)) return value;
      if (gender === undefined && !/(?:ая|яя)$/u.test(lower)) throw new PersonNameDeclensionError("family", value, "gender_unknown", grammaticalCase);
      return adjective(value, grammaticalCase) ?? value;
    }
    if (/(?:ий|ой|ая|яя)$/u.test(lower) && !/(?:[аеёиоуыэю]я)$/u.test(lower)) {
      throw new PersonNameDeclensionError("family", value, "family_rule_required", grammaticalCase);
    }
    // -ая can also be a Georgian noun (Шенгелая), not an adjective.
    if (/(?:ая|яя)$/u.test(lower)) throw new PersonNameDeclensionError("family", value, "family_rule_required", grammaticalCase);
  }
  if (/[аеёиоуыэю]а$/u.test(lower)) return value;
  if (/[ая]$/u.test(lower)) return firstDeclension(value, grammaticalCase);
  if (gender === undefined) throw new PersonNameDeclensionError("family", value, "gender_unknown", grammaticalCase);
  return gender === "female" ? value : masculineNoun(value, grammaticalCase, "family");
}

function declineGiven(value: string, part: "given" | "patronymic", gender: Gender | undefined, options: PersonNameDeclensionOptions): string {
  const grammaticalCase = options.grammaticalCase as ObliqueCase;
  const lower = key(value);
  if (part === "patronymic" && / (?:оглы|оглу|кызы|гызы)$/u.test(lower)) return value;
  const irregular = part === "given" ? GIVEN_FORMS[lower] : undefined;
  if (irregular !== undefined) return form(value, irregular, grammaticalCase);
  if (part === "given" && FIXED_GIVEN_NAMES.has(lower)) return value;
  if (part === "given" && STRESS_DEPENDENT_IA_NAMES.has(lower) && (grammaticalCase === "dative" || grammaticalCase === "prepositional")) {
    throw new PersonNameDeclensionError(part, value, "unsupported_name", grammaticalCase);
  }
  if (part === "given" && THIRD_DECLENSION_NAMES.has(lower)) return ending(value, 1, ["и", "и", "ь", "ью", "и"], grammaticalCase);
  if (/[еиоуыэюё]$/u.test(lower)) return value;
  if (/[ая]$/u.test(lower)) return firstDeclension(value, grammaticalCase);
  if (gender === undefined) throw new PersonNameDeclensionError(part, value, "gender_unknown", grammaticalCase);
  if (gender === "female") {
    // Sources disagree on modern borrowed feminine names ending in ь. Do not
    // silently choose between Гузель / Гузели for a particular bearer.
    if (lower.endsWith("ь")) throw new PersonNameDeclensionError(part, value, "unsupported_name", grammaticalCase);
    return value;
  }
  return masculineNoun(value, grammaticalCase, part);
}

export function declinePersonName(parts: PersonNameParts, options: PersonNameDeclensionOptions, included: readonly Part[] = ["family", "given", "patronymic"]): PersonNameParts {
  if (options.grammaticalCase === "nominative" || included.length === 0) return { ...parts };
  validatePersonNameParts(parts, options.grammaticalCase);
  const gender = resolveGender(parts, options);
  const result = { ...parts };
  for (const part of included) {
    const value = parts[part];
    if (value === "" || isInitial(value)) continue;
    // Preserve hyphen and non-breaking-hyphen spelling and every surname particle.
    const pieces = value.split(/([-‐‑ ])/u);
    const firstPiece = pieces[0] ?? "";
    const lastPiece = pieces.at(-1) ?? "";
    const westernCompound = part === "given" && pieces.length >= 3 && WESTERN_COMPOUND_PREFIXES.has(key(firstPiece));
    const westernChangedIndex = /[еиоуыэюё]$/iu.test(lastPiece) ? 0 : pieces.length - 1;
    result[part] = pieces.map((piece, index) => {
      if (piece === "" || /^[-‐‑ ]$/u.test(piece) || isInitial(piece)) return piece;
      if (part === "family" && (FAMILY_PARTICLES.has(key(piece)) || (index < pieces.length - 1 && FIXED_HYPHEN_PREFIXES.has(key(piece))))) return piece;
      if (part === "family" && options.familyNameRule === "indeclinable") return piece;
      if (part === "patronymic" && / (?:оглы|оглу|кызы|гызы)$/iu.test(value)) return piece;
      if (westernCompound && index !== westernChangedIndex) return piece;
      if (!/^[А-Яа-яЁё]+$/u.test(piece)) throw new PersonNameDeclensionError(part, value, "unsupported_name", options.grammaticalCase);
      return part === "family" ? declineFamily(piece, gender, options) : declineGiven(piece, part, gender, options);
    }).join("");
  }
  return result;
}

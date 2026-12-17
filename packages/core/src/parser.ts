/**
 * Parser local em português do Brasil. Roda a cada tecla na barra de captura,
 * sem rede, e serve de reserva quando a IA não está disponível.
 *
 * Estratégia: o texto é comparado numa versão minúscula e sem acentos com o
 * mesmo comprimento do original. Assim os trechos de data e hora encontrados
 * na versão normalizada podem ser recortados do texto original para formar o
 * título, preservando maiúsculas e acentos.
 */
import type { Area, GoalPeriod, ItemType, ParsedItem } from "./types";
import { findLinks, maskLinks } from "./links";
import { addDays, toHHMM, toISODate } from "./dates";

export interface ParseOptions {
  now?: Date;
}

/** Minúsculas e sem acento, caractere por caractere (mantém o comprimento). */
export function normalize(s: string): string {
  let out = "";
  for (const ch of s) {
    const base = ch.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    // Garante 1 unidade UTF-16 por unidade original.
    out += base.length === ch.length ? base : ch.length === 1 ? (base[0] ?? ch) : ch;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Vocabulário

const VERBS = [
  "lembrar", "lembra", "lembre", "ligar", "mandar", "enviar", "comprar", "pagar", "marcar",
  "agendar", "fazer", "responder", "anotar", "pedir", "buscar", "levar", "trazer", "revisar",
  "terminar", "preparar", "reservar", "cancelar", "confirmar", "checar", "verificar", "estudar",
  "ler", "escrever", "limpar", "lavar", "arrumar", "resolver", "falar", "avisar", "nao esquecer",
  "renovar", "trocar", "consertar", "instalar", "atualizar", "corrigir", "subir", "publicar",
  "devolver", "entregar", "retirar", "sacar", "transferir", "agradecer", "convidar", "olhar",
  "ver", "procurar", "pesquisar", "organizar", "separar", "imprimir", "assinar", "tirar",
  "pegar", "planejar", "cobrar", "conferir", "finalizar",
];
const VERB_RE = VERBS.join("|");

export const EVENT_WORDS = [
  "reuniao", "call", "meeting", "consulta", "dentista", "medico", "medica", "almoco com",
  "jantar com", "cafe com", "aniversario", "encontro", "entrevista", "aula", "voo", "evento",
  "1:1", "one on one", "daily", "standup", "apresentacao", "workshop", "festa", "show",
  "cinema", "palestra", "webinar", "sync", "alinhamento", "exame", "terapia", "psicologo",
  "psicologa", "academia", "treino", "casamento", "viagem", "check-in", "checkin", "visita",
];

const AREA_WORDS: Record<Area, string[]> = {
  trabalho: [
    "reuniao", "cliente", "proposta", "deploy", "pr", "pull request", "codigo", "sprint", "jira",
    "chefe", "gestor", "call", "daily", "standup", "relatorio", "apresentacao", "email", "e-mail",
    "planilha", "contrato", "empresa", "bug", "release", "servidor", "trabalho", "projeto",
    "entrevista", "sync", "alinhamento", "1:1", "slack", "teams", "outlook", "orcamento", "fatura",
    "nota fiscal", "nf", "backlog", "roadmap", "prd", "review", "code review", "time",
  ],
  casa: [
    "limpar", "lavar", "louca", "roupa", "mercado", "supermercado", "aluguel", "condominio",
    "boleto", "conta de luz", "conta de agua", "net", "internet", "gas", "faxina", "geladeira",
    "lampada", "consertar", "encanador", "eletricista", "casa", "lixo", "racao", "feira",
    "iptu", "diarista", "planta", "plantas", "cozinha",
  ],
  pessoal: [
    "medico", "medica", "dentista", "academia", "treino", "consulta", "aniversario", "mae", "pai",
    "irmao", "irma", "amigo", "amiga", "cinema", "viagem", "presente", "terapia", "psicologo",
    "psicologa", "corrida", "exame", "remedio", "farmacia", "namorada", "namorado", "esposa",
    "marido", "filho", "filha", "vo", "avo", "barbeiro", "cabelo", "livro", "filme", "serie",
  ],
};

const MONTHS = [
  "janeiro", "fevereiro", "marco", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const WEEKDAYS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];

const NUMBER_WORDS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8,
  nove: 9, dez: 10, onze: 11, doze: 12, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, meia: 0.5,
};

/** Situações que servem de momento. Lista curta de propósito: na dúvida, o texto fica no título. */
const SITUATIONS = [
  "(?:do|de|da) (?:almoco|jantar|janta|lanche|cafe(?: da manha)?|banho|trabalho|servico|expediente|aula|escola|faculdade|academia|treino|reuniao|consulta|terapia|missa|culto)",
  "de (?:almocar|jantar|acordar|levantar|dormir|deitar|trabalhar|treinar)",
  "de (?:sair|chegar)(?: (?:de casa|em casa|do trabalho))?",
].join("|");

/** Antecedência máxima de um aviso: um dia. */
export const MAX_LEAD = 24 * 60;

/** "me avisa 3 min antes", "avisar com meia hora de antecedência", "me lembra 10 min antes da reunião". */
const LEAD_RE = new RegExp(
  "(?:\\be\\s+)?(?:\\b(?:pra|para|quero)\\s+(?:que\\s+)?(?:(?:vc|voce)\\s+)?)?(?:\\bme\\s+)?\\b(?:avis|notif|lembr|alert|alarm|cham)[a-z]*(?:[\\s-]+me)?" +
    `\\s+(?:com\\s+)?(?:(?:uns|umas)\\s+)?(?<n>\\d+|${Object.keys(NUMBER_WORDS).join("|")})\\s*` +
    "(?:(?<hours>horas?|horinhas?|hs|hrs|h)(?:\\s*(?<mins>\\d{2})|\\s+e\\s+(?<half>meia))?|mins?|minutos?|minutinhos?)" +
    "\\s+(?:antes|de antecedencia)\\b" +
    "(?:\\s+(?:del[ae]s?|disso|d[aeo]s?(?:\\s+(?:comecar|inicio|hora|horario))?)\\b)?",
);

function leadOf(m: RegExpExecArray): number {
  const { n, hours, mins, half } = m.groups!;
  return Math.round(hours ? toNumber(n!) * 60 + (half ? 30 : Number(mins ?? 0)) : toNumber(n!));
}

/** "daqui a", "em" e como se escreve com pressa: "daq", "daki". */
const FROM_NOW = "\\b(?:da(?:qui|qi|ki|q)\\s+(?:(?:a|ha)\\s+)?(?:(?:uns|umas)\\s+)?|em\\s+)";

/** "me chama daqui a 1 min": o aviso com hora própria. Com outra hora na frase, vira antecedência. */
const NOTICE_IN = new RegExp(
  `(?:\\be\\s+)?(?:\\bme\\s+(?:avis|notif|lembr|alert|alarm|cham)[a-z]*|\\b(?:avis|notif|lembr|alert|alarm|cham)[a-z]*[\\s-]+me)\\s+${FROM_NOW}` +
    `(?<n>\\d+|${Object.keys(NUMBER_WORDS).join("|")})\\s*(?:(?<hours>horas?|hs|hrs|h)|mins?|minutos?|minutinhos?)(?![a-z0-9:])`,
);

/** Minutos entre o aviso de "me chama daqui a N" e o começo do item. */
function leadUntil(m: RegExpExecArray, date: string | null, time: string, now: Date): number {
  const { n, hours } = m.groups!;
  const at = now.getTime() + toNumber(n!) * (hours ? 60 : 1) * 60_000;
  let start = new Date(`${date ?? toISODate(now)}T${time}`).getTime();
  if (!date && start < now.getTime()) start += 86_400_000;
  return Math.min(MAX_LEAD, Math.max(0, Math.round((start - at) / 60_000)));
}

const HOURS = "uma|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze";

const toNumber = (s: string): number => NUMBER_WORDS[s] ?? Number(s.replace(",", "."));

const hasWord = (norm: string, word: string) =>
  new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(norm);

// ---------------------------------------------------------------------------
// Metas

const GOAL_PREFIX = /^\s*(?:meta|objetivo)\s*[:\-]\s*/;
const LEAD_IN = "^\\s*(?:(?:eu\\s+)?(?:preciso|tenho que|tenho de|tem que|devo|vou|quero|gostaria de)\\s+)?";
/** Com número e prazo, estes verbos dizem uma meta. "Comprar 12 ovos até sexta" continua tarefa. */
const GOAL_VERB = new RegExp(
  `${LEAD_IN}(?:ler|estudar|correr|caminhar|andar|pedalar|nadar|treinar|malhar|meditar|praticar|tocar|escrever|desenhar|aprender|decorar|assistir|juntar|economizar|poupar|perder|emagrecer|vender)\\b`,
);
const INFINITIVE = new RegExp(`${LEAD_IN}[a-z]+[aei]r\\b`);

// "todo dia 10" é todo mês, e não todo dia.
const PER = "(?:por|ao|a cada|cada) (?:dia|semana)\\b";
const EVERY = `(?:${PER}|todos os dias\\b|todo (?:santo )?dia\\b(?!\\s+\\d)|diariamente\\b|todas as semanas\\b|toda semana\\b|semanalmente\\b)`;
const RHYTHM = new RegExp(`\\b${EVERY}`);
const COUNT = "\\d{1,3}|uma?|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez";
/** "3x por semana", "duas vezes ao dia", "3x na semana". */
const TIMES = new RegExp(`\\b(${COUNT})\\s*(?:x|vez|vezes)\\s+(?:${EVERY}|na semana\\b(?!\\s+que))`);
/** O "2h" de "estudar 2h por dia": duração, e não duas da manhã. */
const HOURS_EACH = new RegExp(`(?<!\\b(?:as|pras|pelas|das)\\s+)\\b(\\d{1,2})\\s*(?:hs|hrs|horas?|h)(?:\\s*(\\d{2}))?(?=\\s+(${EVERY}))`);
/** Até aqui, "estudar 5h todos os dias" é duração; "treinar 6h todos os dias" é horário. */
const MAX_HOURS_EACH = 5;
const AMOUNT = /\br\$\s*(\d{1,3}(?:\.\d{3})+|\d+)|(?<![\d.,:/])\b(\d{1,3}(?:\.\d{3})+|\d+)\s*(?!(?:ate|e|de|do|da|em|x|h|hs|hrs|horas?|mins?|minutos?)\b)[a-z]|\b(dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|quinze|vinte|trinta|quarenta|cinquenta)\s+[a-z]/;

// ---------------------------------------------------------------------------
// Divisão de uma frase em vários itens

const NOTE_PREFIX = /^\s*(?:nota|ideia|anotar|obs|insight|pensamento|anotacao)\s*[:\-]\s*/;
const SPLIT_RE = new RegExp(
  [
    "(?<explicit>\\s*[\\n;]+\\s*|\\s*\\|\\s*)",
    `\\s*,?\\s+e\\s+(?=(?:tambem\\s+)?(?:me\\s+)?(?:${VERB_RE})\\b)`,
    `(?:\\s*,\\s*|[.!?]+\\s+)(?=(?:tambem\\s+)?(?:me\\s+)?(?:${VERB_RE})\\b)`,
  ].join("|"),
  "g",
);

/** Marcador de lista no começo da linha: "-", "*", "•", "1.", "[ ]", "- [x]". */
const BULLET = /^\s*(?:(?:[-–—*•]+|\d{1,3}[.)])(?:\s+|$))?(?:\[[ xX]?\](?:\s+|$))?/;

/** As linhas de uma lista, sem marcadores e sem as vazias. */
export const splitLines = (text: string): string[] =>
  text.split(/\r?\n/).map((line) => line.replace(BULLET, "").trim()).filter(Boolean);

export function splitSegments(text: string): string[] {
  const norm = normalize(maskLinks(text));
  const parts: string[] = [];
  let last = 0;
  /** Uma nota ou meta com prefixo fica inteira. */
  const whole = (s: string) => NOTE_PREFIX.test(s) || GOAL_PREFIX.test(s);
  let note = whole(norm);
  for (const m of norm.matchAll(SPLIT_RE)) {
    if (note && !m.groups?.explicit) continue;
    parts.push(text.slice(last, m.index));
    last = m.index! + m[0].length;
    note = whole(norm.slice(last));
  }
  parts.push(text.slice(last));
  return parts.map((p) => p.trim()).filter((p) => p.length > 0);
}

// ---------------------------------------------------------------------------
// Extração de data, hora e duração de um segmento

interface Extraction {
  date: string | null;
  /** Onde a data foi dita. */
  dateSpan: [number, number] | null;
  time: string | null;
  durationMin: number | null;
  /** Trechos [início, fim) a remover do título. */
  spans: Array<[number, number]>;
  /** Período do dia citado sem hora exata ("de manhã", "à noite"). */
  periodHint: string | null;
  /** Quantos minutos antes avisar, e onde isso foi dito. */
  leadMin: number | null;
  lead: [number, number] | null;
  /** Onde está o momento ("depois do almoço"). */
  moment: [number, number] | null;
}

const PREP_DATE = "(?:\\b(?:na|no|nesta|nessa|neste|nesse|esta|essa|este|esse|em|para|pra|pro|ate|a partir de|dia)\\s+)?";
const PREP_TIME = "(?:\\b(?:as|a|para as|pras|ate as|a partir das|por volta das|umas|la pelas)\\s+)?";

function pm(hour: number, period: string | undefined): number {
  if (!period) return hour;
  if ((period === "tarde" || period === "noite") && hour < 12) return hour + 12;
  if (period === "noite" && hour === 12) return 0;
  return hour;
}

const hhmm = (h: number, m: number) =>
  `${String(Math.min(h, 23)).padStart(2, "0")}:${String(Math.min(m, 59)).padStart(2, "0")}`;

function nextWeekday(now: Date, target: number, allowToday: boolean): Date {
  let diff = (target - now.getDay() + 7) % 7;
  if (diff === 0 && !allowToday) diff = 7;
  return addDays(now, diff);
}

function extract(norm: string, now: Date): Extraction {
  const ex: Extraction = { date: null, dateSpan: null, time: null, durationMin: null, spans: [], periodHint: null, leadMin: null, lead: null, moment: null };
  // Cópia que vai sendo "apagada" para que um trecho não seja usado duas vezes.
  let work = norm;

  const take = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = 0;
    const m = re.exec(work);
    if (!m) return null;
    ex.spans.push([m.index, m.index + m[0].length]);
    work = work.slice(0, m.index) + " ".repeat(m[0].length) + work.slice(m.index + m[0].length);
    return m;
  };

  // Aviso: vem antes do resto, para "10 min antes" não virar duração nem horário.
  const lead = NOTE_PREFIX.test(norm) ? null : take(LEAD_RE);
  if (lead) {
    ex.leadMin = Math.min(leadOf(lead), MAX_LEAD);
    ex.lead = [lead.index, lead.index + lead[0].length];
    // "reunião às 15h, me avisa 10 min antes da reunião": a palavra já está no título.
    const again = / d[ao]s?$/.test(lead[0]) && /^\s+([a-z]+)\b/.exec(norm.slice(ex.lead[1]));
    if (again && hasWord(norm.slice(0, lead.index), again[1]!)) ex.lead[1] += again[0].length;
    ex.spans = [ex.lead];
  }
  const noticeIn = lead || NOTE_PREFIX.test(norm) ? null : take(NOTICE_IN);
  if (noticeIn) ex.lead = [noticeIn.index, noticeIn.index + noticeIn[0].length];

  const each = HOURS_EACH.exec(work);
  if (each && (new RegExp(PER).test(each[3]!) || (GOAL_VERB.test(norm) && Number(each[1]) <= MAX_HOURS_EACH))) {
    take(HOURS_EACH);
    ex.durationMin = Number(each[1]) * 60 + Number(each[2] ?? 0);
  }

  // Duração: "por 2h", "durante 30 min", "de 1 hora"
  const dur = take(
    /\b(?:por|durante|de)\s+(\d+(?:[.,]\d+)?|uma|meia)\s*(hs|hrs|horas?|h|mins?|minutos?)(?![a-z0-9:])/,
  );
  if (dur) {
    const n = toNumber(dur[1]!);
    ex.durationMin = Math.round(dur[2]!.startsWith("h") ? n * 60 : n);
  }

  // Relativo: "em 30 min", "daqui a 2 horas", "daq meia hora", "daqui a 1h30"
  const n = `(\\d+|${Object.keys(NUMBER_WORDS).join("|")})`;
  const inHours = take(
    new RegExp(
      `${FROM_NOW}${n}\\s*(?:hs|hrs|horas?|horinhas?|h)(?:\\s*(\\d{2})|\\s+e\\s+(?:(meia)|${n}\\s*(?:mins?|minutos?)))?(?![a-z0-9:])`,
    ),
  );
  const inMinutes = inHours ? null : take(new RegExp(`${FROM_NOW}${n}(?:\\s+e\\s+${n})?\\s*(?:mins?|minutos?|minutinhos?)(?![a-z0-9:])`));
  if (inHours || inMinutes) {
    const mins = inHours
      ? Math.round(toNumber(inHours[1]!) * 60) + (inHours[3] ? 30 : toNumber(inHours[2] ?? inHours[4] ?? "0"))
      : toNumber(inMinutes![1]!) + toNumber(inMinutes![2] ?? "0");
    const t = new Date(now.getTime() + mins * 60_000);
    ex.date = toISODate(t);
    ex.time = toHHMM(t);
  }

  // Intervalo: "das 14h às 16h", "de 9h a 10h30", "14h-15h"
  if (!ex.time) {
    const range = take(
      new RegExp(
        "\\b(?:das?\\s+|de\\s+)?(\\d{1,2})(?:\\s*(?:h|:)\\s*(\\d{2})?)\\s*(?:as|a|ate|-)\\s*(\\d{1,2})(?:\\s*(?:h|:)\\s*(\\d{2})?)?h?(?![a-z0-9])" +
          "|\\bdas\\s+(\\d{1,2})\\s*(?:as|a|ate)\\s+(\\d{1,2})(?![a-z0-9:])",
      ),
    );
    if (range) {
      let h1: number, m1: number, h2: number, m2: number;
      if (range[1] !== undefined) {
        h1 = Number(range[1]); m1 = Number(range[2] ?? 0);
        h2 = Number(range[3]); m2 = Number(range[4] ?? 0);
      } else {
        h1 = Number(range[5]); m1 = 0; h2 = Number(range[6]); m2 = 0;
        if (h1 < 7) h1 += 12;
        if (h2 < 7) h2 += 12;
      }
      if (h1 <= 23 && h2 <= 23) {
        ex.time = hhmm(h1, m1);
        const d = h2 * 60 + m2 - (h1 * 60 + m1);
        if (d > 0) ex.durationMin = d;
      }
    }
  }

  // Meio-dia / meia-noite
  if (!ex.time) {
    const noon = take(new RegExp(`${PREP_TIME}\\bmeio[-\\s]dia(\\s+e\\s+meia)?\\b`));
    if (noon) ex.time = noon[1] ? "12:30" : "12:00";
    else {
      const midnight = take(new RegExp(`${PREP_TIME}\\bmeia[-\\s]noite\\b`));
      if (midnight) ex.time = "00:00";
    }
  }

  // Hora explícita: "15h", "15h30", "15:30", "9hs", com "da tarde" opcional
  if (!ex.time) {
    const t = take(
      new RegExp(
        `${PREP_TIME}\\b(\\d{1,2})\\s*(?:hs|hrs|h|:)\\s*(\\d{2})?(?:min)?(?:\\s+(?:da|de)\\s+(manha|tarde|noite))?(?![a-z0-9])`,
      ),
    );
    if (t) {
      const h = pm(Number(t[1]), t[3]);
      if (h <= 23) ex.time = hhmm(h, Number(t[2] ?? 0));
    }
  }

  // "às 3", "às 3 e meia", "3 da tarde"
  if (!ex.time) {
    const t =
      take(/\b(?:as|pras|ate as|por volta das|la pelas)\s+(\d{1,2})(?:\s+horas?)?(\s+e\s+meia)?(?:\s+(?:da|de)\s+(manha|tarde|noite))?(?![a-z0-9:])/) ??
      take(new RegExp(`\\b(\\d{1,2}|${HOURS})(?:\\s+horas?)?(\\s+e\\s+meia)?\\s+(?:da|de)\\s+(manha|tarde|noite)\\b`));
    if (t) {
      let h = toNumber(t[1]!);
      if (t[3]) h = pm(h, t[3]);
      else if (h >= 1 && h <= 6) h += 12; // "às 3" quase sempre é de tarde
      if (h <= 23) ex.time = hhmm(h, t[2] ? 30 : 0);
    }
  }

  // Datas
  if (!ex.date) {
    const rules: Array<[RegExp, (m: RegExpExecArray) => Date | null]> = [
      [new RegExp(`${PREP_DATE}\\bdepois de amanha\\b`), () => addDays(now, 2)],
      [new RegExp(`${PREP_DATE}\\b(?:amanha|amn)\\b`), () => addDays(now, 1)],
      [new RegExp(`${PREP_DATE}\\b(?:hoje|hj)\\b`), () => now],
      [
        new RegExp(`${FROM_NOW}(\\d+|um|uma|dois|duas|tres|quatro|cinco|seis|sete|quinze)\\s+(dias?|semanas?)\\b`),
        (m) => addDays(now, toNumber(m[1]!) * (m[2]!.startsWith("semana") ? 7 : 1)),
      ],
      [
        new RegExp(`${PREP_DATE}\\b(?:(?:semana que vem)|(?:proxima semana))\\b`),
        () => nextWeekday(now, 1, false),
      ],
      [/\b(?:no\s+|neste\s+|nesse\s+)?(?:fim de semana|final de semana|fds)\b/, () => nextWeekday(now, 6, true)],
      [
        new RegExp(
          `\\b((?:na|no|nesta|nessa|neste|nesse|esta|essa|este|esse|proxima|proximo|ate|para|pra|pro)\\s+)?(${WEEKDAYS.join("|")})(?:[-\\s]feira)?(\\s+que\\s+vem)?\\b`,
        ),
        (m) => {
          const prefix = (m[1] ?? "").trim();
          const thisWeek = ["nesta", "nessa", "neste", "nesse", "esta", "essa", "este", "esse"].includes(prefix);
          const d = nextWeekday(now, WEEKDAYS.indexOf(m[2]!), thisWeek);
          return d;
        },
      ],
      [
        /\b(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/,
        (m) => {
          const day = Number(m[1]);
          const month = Number(m[2]) - 1;
          if (day < 1 || day > 31 || month < 0 || month > 11) return null;
          let year = m[3] ? Number(m[3]) : now.getFullYear();
          if (year < 100) year += 2000;
          let d = new Date(year, month, day);
          if (!m[3] && toISODate(d) < toISODate(now)) d = new Date(year + 1, month, day);
          return d;
        },
      ],
      [
        new RegExp(`\\b(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MONTHS.join("|")})(?:\\s+de\\s+(\\d{4}))?\\b`),
        (m) => {
          const day = Number(m[1]);
          const month = MONTHS.indexOf(m[2]!);
          let year = m[3] ? Number(m[3]) : now.getFullYear();
          let d = new Date(year, month, day);
          if (!m[3] && toISODate(d) < toISODate(now)) d = new Date(year + 1, month, day);
          return d;
        },
      ],
      [
        /\b(?:no\s+|ate\s+o\s+|ate\s+)?dia\s+(\d{1,2})\b/,
        (m) => {
          const day = Number(m[1]);
          if (day < 1 || day > 31) return null;
          let d = new Date(now.getFullYear(), now.getMonth(), day);
          if (toISODate(d) < toISODate(now)) d = new Date(now.getFullYear(), now.getMonth() + 1, day);
          return d;
        },
      ],
      [
        // "até dezembro" vale até o último dia do mês.
        new RegExp(`\\bate\\s+(?:o\\s+)?(?:(?:fim|final)\\s+de\\s+)?(${MONTHS.join("|")})(?:\\s+de\\s+(\\d{4}))?\\b`),
        (m) => {
          const month = MONTHS.indexOf(m[1]!);
          const year = m[2] ? Number(m[2]) : now.getFullYear() + (month < now.getMonth() ? 1 : 0);
          return new Date(year, month + 1, 0);
        },
      ],
      [
        /\bate\s+o\s+(?:fim|final)\s+do\s+(mes|ano)\b/,
        (m) => new Date(now.getFullYear(), m[1] === "mes" ? now.getMonth() + 1 : 12, 0),
      ],
    ];
    for (const [re, fn] of rules) {
      re.lastIndex = 0;
      const probe = re.exec(work);
      if (!probe) continue;
      const d = fn(probe);
      if (!d) continue;
      take(re);
      ex.date = toISODate(d);
      ex.dateSpan = ex.spans.at(-1)!;
      break;
    }
  }

  // Período sem hora exata: "de manhã", "à tarde", "à noite"
  const period = take(/\b(?:de|a|pela|na|nesta|essa|esta)\s+(manha|tarde|noite)\b/);
  if (period) {
    ex.periodHint = period[1]!;
    if (!ex.time) ex.time = { manha: "09:00", tarde: "15:00", noite: "20:00" }[period[1] as "manha"];
  }

  // Momento: só no fim da frase ou antes do verbo, para não cortar "depois da reunião com a Ana".
  const moment = take(
    new RegExp(`\\b(?:logo\\s+)?(?:antes|depois) (?:${SITUATIONS})(?=\\s*(?:$|[.,;!?)]|(?:${VERB_RE})\\b))`),
  );
  if (moment) ex.moment = [moment.index, moment.index + moment[0].length];

  if (noticeIn) {
    if (ex.time) ex.leadMin = leadUntil(noticeIn, ex.date, ex.time, now);
    else {
      // Sem outra hora, é a hora do próprio lembrete, e o verbo fica no título como antes.
      const { n, hours } = noticeIn.groups!;
      const t = new Date(now.getTime() + toNumber(n!) * (hours ? 60 : 1) * 60_000);
      ex.date = toISODate(t);
      ex.time = toHHMM(t);
      const from = noticeIn.index + new RegExp(FROM_NOW).exec(noticeIn[0])!.index;
      ex.spans = ex.spans.map((s) => (s[0] === noticeIn.index ? [from, s[1]] : s));
      ex.lead = null;
    }
  }

  // Sem hora não há o que avisar, e o pedido fica no título.
  if (ex.lead && !ex.time) {
    const [from] = ex.lead;
    ex.spans = ex.spans.filter(([start]) => start !== from);
    ex.leadMin = ex.lead = null;
  }

  return ex;
}

// ---------------------------------------------------------------------------
// Tipo, área e título

interface Classification {
  type: ItemType;
  confidence: number;
  /** Prefixo a remover do título ("lembrar de", "nota:"). */
  prefixLen: number;
}

function classify(norm: string, hasTime: boolean): Classification {
  const note = NOTE_PREFIX.exec(norm);
  if (note) return { type: "note", confidence: 0.9, prefixLen: note[0].length };

  const reminder =
    /^\s*(?:me\s+)?(?:lembrar|lembra|lembre|lembrete|nao esquecer|nao esqueca)(?:\s*(?:de|do|da|que|:|-))?\s*(?:me\s+)?/.exec(
      norm,
    );
  if (reminder) return { type: "reminder", confidence: 0.85, prefixLen: reminder[0].length };

  const task = new RegExp(
    `^(\\s*(?:(?:eu\\s+)?(?:preciso|tenho que|tenho de|tem que|devo|vou)\\s+)?)(?:${VERB_RE})\\b`,
  ).exec(norm);
  if (task) return { type: "task", confidence: 0.8, prefixLen: task[1]!.length };

  if (EVENT_WORDS.some((w) => hasWord(norm, w)))
    return { type: "event", confidence: hasTime ? 0.9 : 0.75, prefixLen: 0 };

  if (/\bideia\b/.test(norm)) return { type: "note", confidence: 0.7, prefixLen: 0 };
  if (hasTime) return { type: "event", confidence: 0.6, prefixLen: 0 };
  return { type: "task", confidence: 0.5, prefixLen: 0 };
}

interface GoalFound {
  target: number | null;
  period: GoalPeriod | null;
  date: string | null;
  spans: Array<[number, number]>;
  prefixLen: number;
  confidence: number;
}

/** "preciso ler 12 livros até 20/12", "estudar 2h todos os dias", "correr 3x por semana" ou "meta: …". */
function findGoal(norm: string, ex: Extraction, now: Date): GoalFound | null {
  const prefix = GOAL_PREFIX.exec(norm);
  // Com hora marcada, é um compromisso ou um lembrete.
  if (!prefix && ((ex.time && !ex.periodHint) || ["note", "reminder"].includes(classify(norm, false).type))) return null;

  const spans: Array<[number, number]> = [];
  let rest = norm;
  const cut = (from: number, to: number) => {
    spans.push([from, to]);
    rest = rest.slice(0, from).padEnd(to) + rest.slice(to);
  };

  let deadline = false;
  if (ex.dateSpan) {
    const [from, to] = ex.dateSpan;
    const until = /\bate(?:\s+[oa])?\s+$/.exec(norm.slice(0, from));
    deadline = !!until || norm.slice(from, to).startsWith("ate ");
    cut(until?.index ?? from, to);
  }
  const base = {
    date: ex.dateSpan && ex.date,
    spans,
    prefixLen: prefix ? prefix[0].length : new RegExp(LEAD_IN).exec(norm)![0].length,
    confidence: prefix ? 0.9 : 0.85,
  };

  const times = TIMES.exec(rest);
  const rhythm = times ?? RHYTHM.exec(rest);
  if (rhythm) {
    const quantity = /\d|\b(?:uma|meia) hora\b/.test(rest) || AMOUNT.test(rest);
    if (!prefix && !times && !(quantity && INFINITIVE.test(norm))) return null;
    cut(rhythm.index, rhythm.index + rhythm[0].length);
    const period = /seman/.test(rhythm[0]) ? "week" : "day";
    return { ...base, period, target: times ? Math.max(1, toNumber(times[1]!)) : 1 };
  }

  const amount = AMOUNT.exec(rest);
  const found = amount && (amount[1] ?? amount[2] ?? amount[3])!;
  const target = found ? (NUMBER_WORDS[found] ?? Number(found.replace(/\./g, ""))) || null : null;
  // "estudar 3 capítulos até amanhã" ainda é coisa de um dia.
  const far = deadline && ex.date! > toISODate(addDays(now, 1));
  if (!prefix && !(target && far && GOAL_VERB.test(norm))) return null;
  return { ...base, period: null, target };
}

export function detectArea(norm: string): Area | null {
  let best: Area | null = null;
  let bestScore = 0;
  for (const area of Object.keys(AREA_WORDS) as Area[]) {
    const score = AREA_WORDS[area].filter((w) => hasWord(norm, w)).length;
    if (score > bestScore) {
      best = area;
      bestScore = score;
    }
  }
  return best;
}

const DANGLING = /(?:^|\s)(?:na|no|em|para|pra|pro|ate|até|dia|de|do|da|às|as|a|à|ao|e|com|,|-|–)\s*$/i;
const LEADING = /^\s*(?:,|-|–|e\s)\s*/i;

function cleanTitle(original: string, spans: Array<[number, number]>, prefixLen: number): string {
  const chars = original.split("");
  // Cada link vira um caractere só e volta inteiro no fim: a limpeza não mexe nele.
  const links = findLinks(original);
  for (const { link, at } of links) chars.fill("", at, at + link.length).splice(at, 1, "\uE000");
  for (let i = 0; i < Math.min(prefixLen, chars.length); i++) chars[i] = " ";
  for (const [a, b] of spans) for (let i = a; i < b && i < chars.length; i++) chars[i] = "\u0000";
  // Trechos removidos viram um separador; depois limpamos preposições soltas.
  let title = chars
    .join("")
    .split(/\u0000+/)
    .map((s) => s.trim())
    .map((s) => {
      let prev = "";
      while (prev !== s) {
        prev = s;
        s = s.replace(DANGLING, "").trim();
      }
      return s;
    })
    .filter(Boolean)
    .join(" ");
  title = title.replace(LEADING, "").replace(/\s{2,}/g, " ").replace(/\s+([,.!?])/g, "$1").trim();
  title = title.replace(/[.,;:\-–]+$/, "").trim();
  title = title && title[0]!.toUpperCase() + title.slice(1);
  return title.replace(/\uE000/g, () => links.shift()!.link);
}

// ---------------------------------------------------------------------------

export function parseSegment(text: string, now: Date, inheritedDate: string | null = null): ParsedItem {
  const norm = normalize(maskLinks(text));
  const ex = extract(norm, now);
  // Datas, horas, o momento e o aviso não dizem o que o item é: "pão depois da aula" não é uma aula.
  // Sem eles, "me lembra daqui a 10 min de tirar o bolo" perde o "de" junto com o "me lembra".
  let subject = norm;
  for (const span of [ex.moment, ...ex.spans]) {
    if (span) subject = subject.slice(0, span[0]).padEnd(span[1]) + subject.slice(span[1]);
  }
  const area = detectArea(subject);
  const goal = findGoal(norm, ex, now);
  if (goal) {
    const { target, period, date, spans, prefixLen, confidence } = goal;
    const title = cleanTitle(text, spans, prefixLen);
    if (title.length > 1) {
      return { type: "goal", title, date, time: null, durationMin: null, moment: null, leadMin: null, area, confidence, target, period };
    }
  }
  const cls = classify(subject, ex.time !== null);
  let moment = ex.moment && text.slice(...ex.moment).toLowerCase();

  let date = ex.date;
  let confidence = cls.confidence;
  if (!date && ex.time) date = toISODate(now); // "15h" sem dia = hoje
  if (!date && inheritedDate && cls.type !== "note") {
    date = inheritedDate;
    confidence -= 0.05;
  }
  if (date && cls.type !== "note") confidence += 0.05;
  if (area) confidence += 0.03;

  let title = cleanTitle(text, ex.spans, cls.prefixLen);
  if (title.length < 2) {
    title = text.trim();
    confidence = Math.min(confidence, 0.3);
    moment = null;
    ex.leadMin = null;
  }

  let durationMin = ex.durationMin;
  if (cls.type === "event" && ex.time && durationMin === null) durationMin = 60;

  return {
    type: cls.type,
    title,
    date,
    time: ex.time,
    durationMin,
    moment,
    leadMin: ex.leadMin,
    area,
    confidence: Math.round(Math.min(confidence, 0.95) * 100) / 100,
  };
}

/** O texto de uma meta, com ou sem o "meta:". */
export const parseGoal = (text: string, now: Date): ParsedItem =>
  parseSegment(GOAL_PREFIX.test(normalize(text)) ? text : `meta: ${text}`, now);

/** Transforma um texto livre em um ou mais itens. */
export function parse(text: string, opts: ParseOptions = {}): ParsedItem[] {
  const now = opts.now ?? new Date();
  const items: ParsedItem[] = [];
  let lastDate: string | null = null;
  for (const seg of splitSegments(text.replace(/[^\S\n]+/g, " "))) {
    const norm = normalize(maskLinks(seg));
    const before = LEAD_RE.exec(norm);
    const lead = before ?? NOTICE_IN.exec(norm);
    const previous = items.at(-1);
    // "reunião 15h e me lembra 10 min antes": o segundo pedaço é o aviso do primeiro.
    if (lead && previous?.time && previous.type !== "note") {
      const rest = norm.replace(lead[0], " ").replace(/[^a-z0-9]+/g, " ").trim();
      if (normalize(previous.title).includes(rest)) {
        previous.leadMin = before ? Math.min(leadOf(before), MAX_LEAD) : leadUntil(lead, previous.date, previous.time, now);
        continue;
      }
    }
    const item = parseSegment(seg, now, lastDate);
    // O prazo de uma meta não é o dia do que vem depois.
    if (item.date && item.type !== "goal") lastDate = item.date;
    items.push(item);
  }
  return items;
}

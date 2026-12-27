import type { MediaType } from "@geeklogs/shared";

/** Locales supported by the web app and monthly digest emails. */
export type DigestLocale = "en" | "pt-BR" | "es";

export function normalizeDigestLocale(raw: string | null | undefined): DigestLocale {
  if (raw === "pt-BR" || raw === "es") return raw;
  return "en";
}

export function formatDigestMonthLabel(start: Date, locale: DigestLocale): string {
  const intlLocale = locale === "pt-BR" ? "pt-BR" : locale;
  return new Intl.DateTimeFormat(intlLocale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(start);
}

export function formatDigestNumber(value: number, locale: DigestLocale): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
}

type Copy = {
  subjectPrefix: string;
  /** Subject when at least one item was finished. */
  subjectFinished: (count: number, month: string) => string;
  monthlyRecapKicker: string;
  greeting: (name: string) => string;
  intro: string;
  quietTitle: string;
  quietBody: string;
  completed: string;
  contentHours: string;
  activeDays: string;
  deltaUp: (n: string) => string;
  deltaDown: (n: string) => string;
  deltaSame: string;
  finishedHeading: string;
  /** Singular / plural label per category, e.g. ["movie", "movies"]. */
  mediaNoun: Record<MediaType, [string, string]>;
  highlightsHeading: string;
  unrated: string;
  topGenre: string;
  averageRating: string;
  newLogs: string;
  reviewsSaved: string;
  yearToDate: (year: number, count: string) => string;
  boardGamesHeading: string;
  /** Individual play sessions (BoardGameMatch rows) in the period. */
  boardGameMatchesLogged: string;
  /** Completed logs with media type board games. */
  boardGamesCompleted: string;
  /** New logs with media type board games. */
  boardGamesAdded: string;
  purchaseTotal: string;
  inProgressHeading: string;
  inProgressMore: (n: number) => string;
  openApp: string;
  footer: string;
  textYourRecap: (month: string) => string;
  textReceiving: string;
};

const en: Copy = {
  subjectPrefix: "Your Geeklogs recap",
  subjectFinished: (count, month) =>
    count === 1 ? `You finished 1 thing in ${month}` : `You finished ${count} things in ${month}`,
  monthlyRecapKicker: "Monthly recap",
  greeting: (name) => `Hi ${name},`,
  intro: "Here's how your month on Geeklogs went.",
  quietTitle: "A quiet month",
  quietBody: "Nothing new was logged this month. Your shelves are waiting whenever you're ready.",
  completed: "Finished",
  contentHours: "Hours",
  activeDays: "Active days",
  deltaUp: (n) => `▲ ${n} vs last month`,
  deltaDown: (n) => `▼ ${n} vs last month`,
  deltaSame: "Same as last month",
  finishedHeading: "What you finished",
  mediaNoun: {
    movies: ["movie", "movies"],
    tv: ["TV show", "TV shows"],
    anime: ["anime", "anime"],
    games: ["game", "games"],
    boardgames: ["board game", "board games"],
    books: ["book", "books"],
    manga: ["manga", "manga"],
    comics: ["comic", "comics"],
  },
  highlightsHeading: "Top picks of the month",
  unrated: "Not rated",
  topGenre: "Top genre",
  averageRating: "Average rating",
  newLogs: "New logs",
  reviewsSaved: "Ratings saved",
  yearToDate: (year, count) => `${count} finished so far in ${year}`,
  boardGamesHeading: "Board games",
  boardGameMatchesLogged: "Matches logged",
  boardGamesCompleted: "Played",
  boardGamesAdded: "Added",
  purchaseTotal: "Spent this month",
  inProgressHeading: "Pick up where you left off",
  inProgressMore: (n) => `+${n} more in progress`,
  openApp: "Open Geeklogs",
  footer:
    "You're receiving this because you have a Geeklogs account and monthly recaps are on. Stats use UTC calendar months.",
  textYourRecap: (month) => `Your Geeklogs recap for ${month}:`,
  textReceiving: "You're receiving this because you have a Geeklogs account.",
};

const ptBR: Copy = {
  subjectPrefix: "Seu resumo Geeklogs",
  subjectFinished: (count, month) =>
    count === 1 ? `Você concluiu 1 item em ${month}` : `Você concluiu ${count} itens em ${month}`,
  monthlyRecapKicker: "Resumo mensal",
  greeting: (name) => `Olá, ${name},`,
  intro: "Veja como foi o seu mês no Geeklogs.",
  quietTitle: "Um mês tranquilo",
  quietBody: "Nada novo foi registrado neste mês. Suas estantes estão te esperando quando quiser voltar.",
  completed: "Concluídos",
  contentHours: "Horas",
  activeDays: "Dias ativos",
  deltaUp: (n) => `▲ ${n} vs mês passado`,
  deltaDown: (n) => `▼ ${n} vs mês passado`,
  deltaSame: "Igual ao mês passado",
  finishedHeading: "O que você concluiu",
  mediaNoun: {
    movies: ["filme", "filmes"],
    tv: ["série", "séries"],
    anime: ["anime", "animes"],
    games: ["jogo", "jogos"],
    boardgames: ["jogo de tabuleiro", "jogos de tabuleiro"],
    books: ["livro", "livros"],
    manga: ["mangá", "mangás"],
    comics: ["HQ", "HQs"],
  },
  highlightsHeading: "Destaques do mês",
  unrated: "Sem nota",
  topGenre: "Gênero favorito",
  averageRating: "Nota média",
  newLogs: "Novos registros",
  reviewsSaved: "Notas salvas",
  yearToDate: (year, count) => `${count} concluídos em ${year} até agora`,
  boardGamesHeading: "Jogos de tabuleiro",
  boardGameMatchesLogged: "Partidas registradas",
  boardGamesCompleted: "Jogados",
  boardGamesAdded: "Adicionados",
  purchaseTotal: "Gasto no mês",
  inProgressHeading: "Continue de onde parou",
  inProgressMore: (n) => `+${n} em andamento`,
  openApp: "Abrir Geeklogs",
  footer:
    "Você recebeu este e-mail porque tem uma conta no Geeklogs com resumos mensais ativados. Os números usam meses civis em UTC.",
  textYourRecap: (month) => `Seu resumo Geeklogs de ${month}:`,
  textReceiving: "Você recebeu este e-mail porque tem uma conta no Geeklogs.",
};

const es: Copy = {
  subjectPrefix: "Tu resumen de Geeklogs",
  subjectFinished: (count, month) =>
    count === 1 ? `Completaste 1 título en ${month}` : `Completaste ${count} títulos en ${month}`,
  monthlyRecapKicker: "Resumen mensual",
  greeting: (name) => `Hola, ${name},`,
  intro: "Así fue tu mes en Geeklogs.",
  quietTitle: "Un mes tranquilo",
  quietBody: "No registraste nada nuevo este mes. Tus estanterías te esperan cuando quieras volver.",
  completed: "Completados",
  contentHours: "Horas",
  activeDays: "Días activos",
  deltaUp: (n) => `▲ ${n} vs mes pasado`,
  deltaDown: (n) => `▼ ${n} vs mes pasado`,
  deltaSame: "Igual que el mes pasado",
  finishedHeading: "Lo que completaste",
  mediaNoun: {
    movies: ["película", "películas"],
    tv: ["serie", "series"],
    anime: ["anime", "animes"],
    games: ["juego", "juegos"],
    boardgames: ["juego de mesa", "juegos de mesa"],
    books: ["libro", "libros"],
    manga: ["manga", "mangas"],
    comics: ["cómic", "cómics"],
  },
  highlightsHeading: "Lo mejor del mes",
  unrated: "Sin nota",
  topGenre: "Género principal",
  averageRating: "Nota media",
  newLogs: "Registros nuevos",
  reviewsSaved: "Notas guardadas",
  yearToDate: (year, count) => `${count} completados en ${year} hasta ahora`,
  boardGamesHeading: "Juegos de mesa",
  boardGameMatchesLogged: "Partidas registradas",
  boardGamesCompleted: "Jugados",
  boardGamesAdded: "Añadidos",
  purchaseTotal: "Gastado este mes",
  inProgressHeading: "Retoma donde lo dejaste",
  inProgressMore: (n) => `+${n} más en curso`,
  openApp: "Abrir Geeklogs",
  footer:
    "Recibes este correo porque tienes una cuenta en Geeklogs con los resúmenes mensuales activados. Las estadísticas usan meses civiles en UTC.",
  textYourRecap: (month) => `Tu resumen de Geeklogs para ${month}:`,
  textReceiving: "Recibes este correo porque tienes una cuenta en Geeklogs.",
};

export function digestCopy(locale: DigestLocale): Copy {
  if (locale === "pt-BR") return ptBR;
  if (locale === "es") return es;
  return en;
}

// AI search of the home page: the server function first, a local match when it is unavailable.
import { canPerformSearch, recordSearch } from './geminiLimitService';
import { loadFullBooks } from './bookService';
import { getIdToken } from '@/stores/session';

async function askServer(prompt) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const token = await getIdToken();
    const res = await fetch('/api/gemini/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ prompt }),
      signal: controller.signal,
    });
    return { status: res.status, data: (await res.json()) || {} };
  } catch {
    return { status: 0, data: {} };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Умный ИИ-поиск через Gemini API (с проверкой лимита и авторизации)
 */
export async function searchAi(prompt, userEmail = null) {
  if (!prompt || !prompt.trim()) return [];
  const cleanPrompt = prompt.trim();

  // Получаем email пользователя из параметров или localStorage
  let activeEmail = userEmail;
  if (!activeEmail) {
    try {
      const u = JSON.parse(localStorage.getItem('user') || '{}');
      activeEmail = u.email || null;
    } catch {}
  }

  // 1. Поиск Gemini доступен ТОЛЬКО зарегистрированным пользователям
  if (!activeEmail) {
    const authErr = new Error('Gemini-powered book search is only available to registered users.');
    authErr.unauthorized = true;
    authErr.code = 'UNAUTHORIZED';
    throw authErr;
  }

  // 2. Проверка лимита: 3 поисковых запроса в неделю (сброс каждые 7 дней)
  const clientCheck = canPerformSearch(activeEmail);
  if (!clientCheck.allowed) {
    const limitErr = new Error(clientCheck.message || 'Weekly limit reached');
    limitErr.limitReached = true;
    limitErr.limit = clientCheck.limit;
    limitErr.used = clientCheck.used;
    limitErr.remaining = 0;
    limitErr.resetAt = clientCheck.resetAt;
    limitErr.resetInMs = clientCheck.resetInMs;
    throw limitErr;
  }

  // 3. Запрос к серверному Gemini эндпоинту
  // Сервер узнаёт читателя по токену, поэтому email в запрос не передаётся.
  const { status, data } = await askServer(cleanPrompt);
  if (status === 200 && Array.isArray(data.books)) {
    recordSearch(activeEmail, data.limit || null);
    return data.books;
  }
  if (status === 429) {
    recordSearch(activeEmail, data);
    const limitErr = new Error(data.message || 'Weekly limit reached');
    limitErr.limitReached = true;
    limitErr.limit = data.limit || 3;
    limitErr.used = data.used || 3;
    limitErr.remaining = 0;
    limitErr.resetAt = data.resetAt;
    limitErr.resetInMs = data.resetInMs;
    throw limitErr;
  }
  if (status === 401) {
    const authErr = new Error('Gemini-powered book search is only available to registered users.');
    authErr.unauthorized = true;
    throw authErr;
  }

  // Фиксируем использование клиентского поиска при недоступности бэкенда
  recordSearch(activeEmail);

  // 2. Интеллектуальный клиентский матчинг (семантический скоринг для KZ, RU, EN)
  const books = await loadFullBooks().catch(() => []);
  if (!books || books.length === 0) return [];

  const STOP_WORDS = new Set([
    'туралы', 'жайлы', 'кітап', 'кітаптар', 'кітаптары', 'кітабы', 'көркем', 'оқу', 'оқығым',
    'келеді', 'келетін', 'қандай', 'бар', 'маған', 'маган', 'керек', 'бойынша', 'үшін', 'үшин',
    'арналған', 'арналган', 'мен', 'бен', 'пен', 'және', 'жане', 'немесе', 'тауып', 'бер', 'берші',
    'көрсет', 'көрсетші', 'жақсы', 'үздік', 'уздик', 'ең', 'ен', 'қызықты', 'кызыкты', 'қазақша',
    'орысша', 'ағылшынша', 'тілінде', 'тіліндегі', 'болсын', 'болса', 'туралысын', 'шығарма', 'шығармалар',
    'про', 'о', 'об', 'обо', 'книга', 'книги', 'книгу', 'книжек', 'книжка', 'книгах', 'книге',
    'посоветуй', 'порекомендуй', 'найди', 'хочу', 'почитать', 'какие', 'какой', 'какую', 'какие-нибудь',
    'есть', 'мне', 'для', 'прочитать', 'лучшие', 'хорошие', 'самые', 'что', 'как', 'где', 'или',
    'и', 'в', 'во', 'на', 'с', 'со', 'по', 'под', 'над', 'из', 'от', 'до', 'к', 'ко', 'у',
    'литература', 'произведение', 'роман', 'повесть', 'рассказ', 'сборник', 'том',
    'about', 'book', 'books', 'recommend', 'find', 'show', 'search', 'give', 'me', 'want',
    'to', 'read', 'reading', 'best', 'good', 'great', 'like', 'similar', 'the', 'a', 'an',
    'of', 'in', 'for', 'on', 'with', 'by', 'and', 'or', 'any', 'some', 'please', 'which'
  ]);

  const rawTokens = cleanPrompt
    .toLowerCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()«»"']/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);

  const meaningfulTokens = rawTokens.filter((w) => !STOP_WORDS.has(w));
  const tokensToUse = meaningfulTokens.length > 0 ? meaningfulTokens : rawTokens;

  const stemKazakh = (word) => {
    return word.replace(/(ның|нің|дың|дің|тың|тің|ға|ге|қа|ке|да|де|та|те|тан|тен|нан|нен|дан|ден|пен|бен|мен|лар|лер|дар|дер|тар|тер|лық|лік|дық|дік|тық|тік|ы|і|сы|сі)$/i, '');
  };

  const stemRussian = (word) => {
    return word.replace(/(ому|ему|ыми|ими|ого|его|ых|их|ая|яя|ое|ее|ые|ие|ой|ей|ям|ам|ами|ями|ах|ях|ом|ем|ов|ев|ей|у|ю|а|я|ы|и|е|о)$/i, '');
  };

  const stemmedTokens = tokensToUse.map((t) => {
    let s = t.length > 4 ? stemKazakh(t) : t;
    return s.length > 4 ? stemRussian(s) : s;
  });

  const conceptMap = {
    space: ['космос', 'ғарыш', 'garysh', 'планет', 'жұлдыз', 'марсиан', 'галактик', 'space', 'universe', 'alien', 'sci-fi', 'scifi', 'фантастик', 'азимов', 'брэдбери', 'жұлдызаралық', 'марс'],
    dystopia: ['антиутопи', 'фаренгейт', 'брэдбери', 'оруэлл', 'цензур', 'тиран', 'dystopia', 'тоталитар', '1984', 'хаксли', 'диктатура', 'болашақ', 'жасанды', 'замятин'],
    fantasy: ['фэнтези', 'магия', 'сиқыр', 'сиқыршы', 'эльф', 'айдаһар', 'дракон', 'поттер', 'роулинг', 'толкин', 'хоббит', 'сақина', 'гарри', 'fantasy', 'wizard', 'dragon', 'witch', 'қиял-ғажайып', 'хогвартс'],
    war: ['война', 'соғыс', 'военный', 'фронт', 'армия', 'память', 'победа', 'окоп', 'сражени', 'блокад', 'партизан', 'штрафбат', 'штурм', 'васильев', 'быков', 'бондарев', 'шолохов', 'судьба человека', 'они сражались за родину', 'горячий снег', 'а зори здесь тихие', 'батыр'],
    detective: ['детектив', 'холмс', 'агата', 'кристи', 'пуаро', 'қылмыс', 'тергеу', 'sherlock', 'crime', 'mystery', 'расследован', 'убийств', 'тергеуші', 'тыңшы', 'загадк'],
    history: ['тарих', 'абай', 'abay', 'мұхтар', 'жүсіп', 'казах', 'қазақ', 'хан', 'батыр', 'history', 'тарихи', 'алаш', 'әуезов', 'көшпенділер', 'есенберлин', 'мағжан', 'шәкәрім', 'соқпақбаев'],
    psychology: ['психолог', 'саморазвит', 'мотиваци', 'табыс', 'өмір', 'ақыл', 'mindset', 'habits', 'успех', 'даму', 'күш', 'мақсат', 'әдет', 'атомдық', 'клир', 'карнеги', 'франкл', 'лидер', 'өзін-өзі', 'байлық', 'бизнес', 'предпринимательств', 'финансы', 'деньги', 'инвестици', 'менеджмент'],
    adventure: ['приключен', 'саяхат', 'экспедици', 'робинзон', 'верн', 'дюма', 'adventure', 'остров', 'шытырман', 'теңіз', 'джунгли', 'қазына', 'сокровищ', 'treasure', 'саяхатшы'],
    romance: ['романтик', 'махаббат', 'сезім', 'любов', 'сүйіспеншілік', 'love', 'drama', 'ғашық', 'остин', 'романтикалық', 'сезімдер'],
    poetry: ['поэзи', 'стих', 'стихотворен', 'өлең', 'жыр', 'дастан', 'ақын', 'poetry', 'poem', 'verse', 'пушкин', 'лермонтов', 'мұқағали', 'мақатаев', 'қасым'],
    children: ['детск', 'балалар', 'сказк', 'ертегі', 'школ', 'мектеп', 'денис', 'носов', 'драгунский', 'линдгрен', 'крапивин', 'барто', 'чуковский', 'малыш', 'карлсон'],
    classics: ['классик', 'толстой', 'достоевский', 'чехов', 'пушкин', 'лермонтов', 'тургенев', 'гоголь', 'булгаков', 'бунин', 'куприн', 'набоков', 'шекспир', 'диккенс'],
    ielts: ['ielts', 'sat', 'english', 'grammar', 'toefl', 'vocabulary', 'dictionary', 'ағылшын', 'оқулық', 'учебник', 'грамматика', 'reading', 'writing', 'speaking'],
    science: ['ғылым', 'физика', 'химия', 'биология', 'математика', 'science', 'physics', 'chemistry', 'biology', 'наука', 'энциклопедия', 'алгебра'],
  };

  const expandedTokens = new Set([...tokensToUse, ...stemmedTokens]);
  for (const [, synonyms] of Object.entries(conceptMap)) {
    const matchedConcept = tokensToUse.some((t) =>
      synonyms.some((syn) => syn.includes(t) || t.includes(syn) || syn.startsWith(t.slice(0, 3)))
    );
    if (matchedConcept) {
      synonyms.forEach((syn) => expandedTokens.add(syn));
    }
  }

  const tokenList = Array.from(expandedTokens);
  const lowerPrompt = cleanPrompt.toLowerCase();

  // Явный язык запроса
  let explicitLang = '';
  if (lowerPrompt.includes('на английском') || lowerPrompt.includes('english') || lowerPrompt.includes('ағылшын')) {
    explicitLang = 'English';
  } else if (lowerPrompt.includes('на русском') || lowerPrompt.includes('русская литература') || lowerPrompt.includes('орысша')) {
    explicitLang = 'Русский';
  } else if (lowerPrompt.includes('қазақша') || lowerPrompt.includes('қазақ тілінде') || lowerPrompt.includes('на казахском')) {
    explicitLang = 'Қазақ';
  }

  const isKzQuery = /[әіңғүұқөһ]/i.test(lowerPrompt) || /(қазақ|туралы|кітап|маған|керек)/i.test(lowerPrompt);
  const isEnQuery = /^[a-z0-9\s.,!?'"-]+$/i.test(cleanPrompt) && !/[а-яё]/i.test(cleanPrompt);

  const scored = books.map((b) => {
    let score = 0;
    const title = (b.title || '').toLowerCase();
    const author = (b.author || '').toLowerCase();
    const desc = (b.description || '').toLowerCase();
    const genre = (Array.isArray(b.genre) ? b.genre.join(' ') : (b.genre || '')).toLowerCase();
    const lang = (b.language || '');

    if (title === lowerPrompt || title.includes(lowerPrompt)) score += 100;

    // Явный языковой приоритет
    if (explicitLang && lang === explicitLang) {
      score += 40;
    }

    for (const t of tokensToUse) {
      if (title.includes(t)) score += 30;
      if (genre.includes(t)) score += 25;
      if (author.includes(t)) score += 20;
      if (desc.includes(t)) score += 12;
    }

    for (const token of tokenList) {
      if (title.includes(token)) score += 12;
      if (genre.includes(token)) score += 15;
      if (author.includes(token)) score += 8;
      if (desc.includes(token)) score += 6;
      if (lang.toLowerCase().includes(token)) score += 5;
    }

    let aiReason = '';
    const bookGenre = Array.isArray(b.genre) ? b.genre[0] : (b.genre || 'Книга');
    if (isKzQuery) {
      aiReason = `«${bookGenre}» санаты және тақырып бойынша сәйкестік`;
    } else if (isEnQuery) {
      aiReason = `Matches your search query in «${bookGenre}» category`;
    } else {
      aiReason = `Соответствует вашему запросу в жанре «${bookGenre}»`;
    }

    return { ...b, matchScore: Math.min(98, Math.max(65, Math.round(score))), aiReason, _rawScore: score };
  });

  const matched = scored
    .filter((b) => b._rawScore > 0)
    .sort((a, b) => b._rawScore - a._rawScore);

  if (matched.length > 0) {
    return matched.slice(0, 20);
  }

  // Если ничего не найдено — возвращаем пустой список (без случайных заглушек!)
  return [];
}

// «NIS-пен бірге оқиық» — official reading programs as published by NIS Library
// (https://nis-kz.libguides.com/familyreading, pages «2026 жылы оқылатын кітаптар»
// and «2025 жылы оқылатын кітаптар», checked 2026-12-01).
//
// Title, author, month, cover image and links are taken from those pages. The short
// annotations are written for NIS Kitap (not copied). Recommended grades are not
// given by the official program, so `grades` is empty: the librarian can set it in
// /admin/birge. `catalogBookId` / `hundredId` link the entry to a book that already
// exists in the school catalog or in the 100 kitap list, so no duplicate is created.
const IMG = 'https://dkou0skpxpnwz.cloudfront.net/accounts/150869/images/';
const POST = 'https://nis-kz.libguides.com/c.php?g=724694&p=5276217&t=';

export const OFFICIAL_SOURCES = [
  { label: 'NIS Library — «NIS-пен бірге оқиық» жобасы', url: 'https://nis-kz.libguides.com/familyreading' },
  { label: '2026 жылы оқылатын кітаптар', url: 'https://nis-kz.libguides.com/c.php?g=724694&p=5276576' },
  { label: '2025 жылы оқылатын кітаптар', url: 'https://nis-kz.libguides.com/c.php?g=724694&p=5343166' },
  { label: 'Пікір қалдыру', url: 'https://nis-kz.libguides.com/c.php?g=724694&p=5276217' },
  { label: 'Зияткерлік мектептердің оқу клубтары', url: 'https://nis-kz.libguides.com/c.php?g=724694&p=5276587' },
];

const book = (id, year, month, author, title, extra = {}) => ({
  id,
  year,
  month,
  author,
  title,
  language: 'Қазақ',
  grades: [],
  description: '',
  coverUrl: '',
  readUrl: '',
  officialUrl: '',
  catalogBookId: '',
  hundredId: '',
  source: 'official',
  ...extra,
});

export const OFFICIAL_PROGRAM = [
  // ---------- 2026 ----------
  book('2026-01', 2026, 1, 'Тәкен Әлімқұлов', 'Ақбоз ат', {
    description: 'Ауыл жастарының тағдыры мен жылқы бейнесі арқылы ұлттық рух туралы ой қозғайтын шығарма.',
    coverUrl: `${IMG}akbozat.jpg`,
    officialUrl: `${POST}29461`,
    readUrl: 'https://adebiportal.kz/web/viewer.php?file=/storage/upload/iblock/896/896cfcfaa80ad0fcad4b2bbc8378e4e9.pdf&ln=kz',
  }),
  book('2026-02', 2026, 2, 'Әкім Тарази', 'Ауыл шетіндегі үй', {
    description: 'Ауылдағы қарапайым үй арқылы өткен мен бүгіннің байланысын көрсететін повесть.',
    coverUrl: `${IMG}4794327_1000.jpg`,
    officialUrl: `${POST}29462`,
    readUrl: 'https://adebiportal.kz/web/viewer.php?file=/storage/upload/1/2017/06/06/c5ad02272c4e56e6465aa0e30514da2c.pdf&ln=kz',
    catalogBookId: 'bk_5f699af5',
  }),
  book('2026-03', 2026, 3, 'Төлен Әбдік', 'Қонақтар', {
    description: 'Қалада тұратын бала мен ауылдағы ата-ананың арасындағы рухани алшақтық туралы әңгіме.',
    coverUrl: `${IMG}%D0%A2%D3%A9%D0%BB%D0%B5%D0%BD_%D3%98%D0%B1%D0%B4%D1%96%D0%BA%D0%BE%D0%B2_%D2%9A%D0%BE%D0%BD%D0%B0%D2%9B%D1%82%D0%B0%D1%80.gif`,
    officialUrl: `${POST}29721`,
    readUrl: 'https://adebiportal.kz/kz/news/view/tolen-abdik-qonaqtar__22047',
    catalogBookId: 'bk_16ef7e91',
    hundredId: 'h100_016',
  }),
  book('2026-04', 2026, 4, 'Асқар Алтай', 'Кентавр', {
    description: 'Семей полигонының зардабы мен адам мен табиғат байланысын мифтік бейне арқылы ашатын шығарма.',
    coverUrl: `${IMG}%D0%90%D0%BB%D1%82%D0%B0%D0%B9_%D0%90%D1%81%D2%9B%D0%B0%D1%80_%D0%9A%D0%B5%D0%BD%D1%82%D0%B0%D0%B2%D1%80.png`,
    officialUrl: `${POST}30005`,
    readUrl: 'https://bilim-all.kz/article/7640',
  }),
  book('2026-05', 2026, 5, 'Сайын Мұратбеков', 'Кәментоғай', {
    description: 'Еңбекқор Кәмен мен оның отбасы, ауыл тіршілігі мен табиғатқа қамқорлық туралы хикаят.',
    coverUrl: `${IMG}%D0%A1%D0%B0%D0%B9%D1%8B%D0%BD_%D0%9C%D2%B1%D1%80%D0%B0%D1%82%D0%B1%D0%B5%D0%BA%D0%BE%D0%B2_%D0%9A%D3%99%D0%BC%D0%B5%D0%BD%D1%82%D0%BE%D2%93%D0%B0%D0%B9.jpg`,
    officialUrl: `${POST}30006`,
    readUrl: 'https://bilim-all.kz/article/13701',
  }),
  book('2026-09', 2026, 9, 'Дулат Исабеков', 'Қара шаңырақ', {
    description: 'Отбасы бірлігі мен ұрпақтар сабақтастығы туралы әңгіме.',
    coverUrl: `${IMG}%D0%94%D1%83%D0%BB%D0%B0%D1%82_%D0%98%D1%81%D0%B0%D0%B1%D0%B5%D0%BA%D0%BE%D0%B2_%D2%9A%D0%B0%D1%80%D0%B0_%D1%88%D0%B0%D2%A3%D1%8B%D1%80%D0%B0%D2%9B.png`,
    officialUrl: `${POST}31262`,
    readUrl: 'https://adebiportal.kz/kz/news/view/dulat-isabekov-qara-sanyraq__3459',
  }),
  book('2026-10', 2026, 10, 'Шерхан Мұртаза', 'Дәрігердің үшінші қаруы', {
    description: 'Дәрігердің жауапкершілігі мен адамға деген мейірімі туралы шығарма.',
    coverUrl: `${IMG}%D0%94%D3%99%D1%80%D1%96%D0%B3%D0%B5%D1%80%D0%B4%D1%96%D2%A3_%D2%AF%D1%88%D1%96%D0%BD%D1%88%D1%96_%D2%9B%D0%B0%D1%80%D1%83%D1%8B.jpg`,
    officialUrl: `${POST}31268`,
    readUrl: 'https://qalamger.kz/literature/proza/sherhan-m-rtaza-d-rigerdi-shinshi-aruy/261',
  }),
  book('2026-11', 2026, 11, 'Зира Наурызбай', 'Бату мен достарының Алтын тостағанды іздегені', {
    description: 'Бату мен достарының қазақ аңыздары мен тарихына толы шытырман саяхаты.',
    coverUrl: `${IMG}%D0%97%D0%B8%D1%80%D0%B0_%D0%9D%D0%B0%D1%83%D1%80%D1%8B%D0%B7%D0%B1%D0%B0%D0%B9_%D0%91%D0%B0%D1%82%D1%83_%D0%BC%D0%B5%D0%BD_%D0%B4%D0%BE%D1%81%D1%82%D0%B0%D1%80.jpg`,
    officialUrl: `${POST}31269`,
    readUrl: 'https://kazneb.kz/kk/bookView/view?brId=1584468&simple=true',
    catalogBookId: 'bk_d4954734',
  }),
  book('2026-12', 2026, 12, 'Роза Мұқанова', 'Мәңгілік бала бейне', {
    description: 'Семей ядролық полигонының бір қыздың тағдырына әсері туралы шығарма.',
    coverUrl: `${IMG}%D0%A0%D0%BE%D0%B7%D0%B0_%D0%9C%D2%B1%D2%9B%D0%B0%D0%BD%D0%BE%D0%B2%D0%B0_%D0%9C%D3%99%D2%A3%D0%B3%D1%96%D0%BB%D1%96%D0%BA_%D0%B1%D0%B0%D0%BB%D0%B0_%D0%B1%D0%B5%D0%B9%D0%BD%D0%B5.jpg`,
    officialUrl: `${POST}31270`,
    readUrl: 'https://ru.scribd.com/document/791616038/%D0%9C%D3%99%D2%A3%D0%B3%D1%96%D0%BB%D1%96%D0%BA-%D0%B1%D0%B0%D0%BB%D0%B0-%D0%B1%D0%B5%D0%B9%D0%BD%D0%B5-%D0%B4%D1%80%D0%B0%D0%BC%D0%B0%D1%81%D1%8B',
    catalogBookId: 'bk_591e0a10',
  }),

  // ---------- 2025 ----------
  book('2025-02', 2025, 2, 'Бердібек Соқпақбаев', 'Ана жүрегі', {
    description: 'Соғыстан оралмаған ұлының орнына орыс баласын бауырына басқан ана туралы әңгіме.',
    coverUrl: `${IMG}anazhuregi.jpg`,
    officialUrl: `${POST}26932`,
    hundredId: 'h100_006',
  }),
  book('2025-03', 2025, 3, 'Шерхан Мұртаза', 'Интернат наны', {
    description: 'Соғыстан кейінгі ауыл өмірі мен адам тағдыры туралы шығарма.',
    coverUrl: `${IMG}internatnany.jpg`,
    officialUrl: `${POST}26941`,
    catalogBookId: 'bk_e0253dd2',
    hundredId: 'h100_025',
  }),
  book('2025-04', 2025, 4, 'Қалмақан Әбдіқадыров', 'Қажымұқан', {
    description: 'Атақты балуан Қажымұқанның өмір жолы туралы кітап.',
    coverUrl: `${IMG}kazhymukan.jpg`,
    officialUrl: `${POST}27275`,
    catalogBookId: 'bk_f8848dc6',
    hundredId: 'h100_011',
  }),
  book('2025-05', 2025, 5, 'Оралхан Бөкей', 'Апамның астауы', {
    description: 'Қазақ анасының қасиеті туралы әңгіме.',
    coverUrl: `${IMG}apamnynastauy.jpg`,
    officialUrl: `${POST}27429`,
    hundredId: 'h100_010',
  }),
  book('2025-09', 2025, 9, 'Марат Қабанбаев', 'Бауыр', {
    description: 'Ауылда өскен Манап пен балалар үйінде тәрбиеленген Қалидің тағдыры туралы шығарма.',
    coverUrl: `${IMG}ChatGPT_Image_3_%D1%81%D0%B5%D0%BD%D1%82._2025_%D0%B3.__16_16_52.png`,
    officialUrl: `${POST}28339`,
    hundredId: 'h100_030',
  }),
  book('2025-10', 2025, 10, 'Сапарғали Бегалин', 'Бала Шоқан', {
    description: 'Шоқан Уәлихановтың балалық шағы туралы тарихи деректерге негізделген шығарма.',
    coverUrl: `${IMG}balashokan.jpg`,
    officialUrl: `${POST}28620`,
    hundredId: 'h100_008',
  }),
  book('2025-11', 2025, 11, 'Оралхан Бөкей', 'Қайдасың, қасқа құлыным', {
    description: 'Арманын қасқа құлынымен байланыстырған бала туралы повесть.',
    coverUrl: `${IMG}%D0%9E%D0%B1%D0%BB%D0%BE%D0%B6%D0%BA%D0%B0.png`,
    officialUrl: `${POST}28758`,
    hundredId: 'h100_007',
  }),
  book('2025-12', 2025, 12, 'Мұхтар Мағауин', 'Шақан-Шері', {
    description: 'Аңшы Шақан мен Шері арасындағы рухани тартыс туралы шығарма.',
    coverUrl: `${IMG}shakansheri.jpg`,
    officialUrl: `${POST}29006`,
    readUrl: 'https://st.bilim-shini.kz/article/%D0%A8%D0%B0%D2%9B%D0%B0%D0%BD%20%D1%88%D0%B5%D1%80%D1%96.pdf',
    catalogBookId: 'bk_cf803190',
  }),
];

// Default project page content. Only facts from the official page and from the
// school are filled in; goals and the team details are edited in /admin/birge.
export const DEFAULT_PROJECT = {
  title: 'NIS-пен бірге оқиық',
  description: {
    kz: 'NIS кітапханасының жобасы: ай сайын қазақ тіліндегі бір көркем шығарма оқылады, оқушылар, мұғалімдер мен ата-аналар ол туралы пікір алмасады.',
    ru: 'Проект библиотеки NIS: каждый месяц читается одно художественное произведение на казахском языке, ученики, учителя и родители обсуждают его.',
    en: 'An NIS Library project: each month everyone reads one Kazakh-language literary work and shares their thoughts on it.',
  },
  goals: { kz: [], ru: [], en: [] },
  rules: {
    kz: [
      'Жобаға 7, 8 және 9-сынып оқушылары қатысады.',
      'Есепке тек қазақ тіліндегі кітаптар алынады.',
      'NIS Kitap аккаунтыңызбен кіріңіз — қайта тіркелудің қажеті жоқ.',
      'Сынып пен шаңырақ профильден автоматты түрде алынады.',
      'Кітапты алу мен қайтаруды кітапханашы растайды, ал оқу барысын өзіңіз белгілейсіз.',
    ],
    ru: [
      'Участвуют ученики 7, 8 и 9 классов.',
      'В зачёт идут только книги на казахском языке.',
      'Входите со своим аккаунтом NIS Kitap — повторная регистрация не нужна.',
      'Класс и шанырак берутся из профиля автоматически.',
      'Выдачу и возврат книги подтверждает библиотекарь, а прогресс чтения вы отмечаете сами.',
    ],
    en: [
      'Students of grades 7, 8 and 9 take part.',
      'Only Kazakh-language books count.',
      'Sign in with your NIS Kitap account — no new registration is needed.',
      'Your class and shanyrak are taken from your profile automatically.',
      'The librarian confirms when you get and return a book; you mark your reading progress yourself.',
    ],
  },
  team: [
    { name: 'Венера апай', role: 'кітапханашы' },
    { name: 'Ардақ К.', role: '' },
    { name: 'Жаңбыржан С.', role: '' },
  ],
  archivedYears: [],
};

import { createRouter, createWebHistory } from 'vue-router';
import { waitForSession, session } from '@/stores/session';
import { openLogin, toast } from '@/stores/ui';
import { preloadCatalog } from '@/services/catalogData';

// The page's code and the catalog are downloaded side by side.
const withCatalog = (load) => () => {
  preloadCatalog();
  return load();
};

const genre = (name, file) => ({ path: `/${name}`, name, component: withCatalog(() => import(`@/pages/genres/${file}.vue`)) });

const routes = [
  { path: '/', name: 'Home', component: () => import('@/pages/Home.vue') },
  { path: '/catalog', name: 'Catalog', component: withCatalog(() => import('@/pages/Catalog.vue')) },
  { path: '/book/:title', name: 'BookDetail', component: withCatalog(() => import('@/pages/BookDetail.vue')) },
  genre('fantastica', 'Fantastica'),
  genre('fantasy', 'Fantasy'),
  genre('detective', 'Detective'),
  genre('adventure', 'Adventure'),
  genre('biography', 'Biography'),
  genre('romantica', 'Romantica'),
  genre('poetry', 'Poetry'),
  { path: '/english', name: 'English', component: withCatalog(() => import('@/pages/languages/EnglishBooks.vue')) },
  { path: '/russian', name: 'Russian', component: withCatalog(() => import('@/pages/languages/RussianBooks.vue')) },
  { path: '/kazakh', name: 'Kazakh', component: withCatalog(() => import('@/pages/languages/KazakhBooks.vue')) },
  { path: '/about-us', name: 'AboutUs', component: () => import('@/pages/about-us.vue') },
  { path: '/100-kitap', name: 'HundredBooks', component: () => import('@/pages/HundredBooks.vue') },
  { path: '/100-kitap/:id', name: 'HundredBook', component: () => import('@/pages/HundredBook.vue') },
  { path: '/nis-birge-oqiyq', name: 'NisBirge', component: () => import('@/pages/NisBirge.vue') },
  { path: '/leaderboard', name: 'Leaderboard', component: () => import('@/pages/Leaderboard.vue') },
  { path: '/quiz', name: 'Quiz', component: () => import('@/pages/quiz/QuizHome.vue') },
  { path: '/quiz/attempt/:attemptId', name: 'QuizAttempt', component: () => import('@/pages/quiz/QuizAttempt.vue') },
  { path: '/quiz/result/:attemptId', name: 'QuizResult', component: () => import('@/pages/quiz/QuizResult.vue') },
  { path: '/quiz/:workId', name: 'QuizWork', component: () => import('@/pages/quiz/QuizWork.vue') },
  { path: '/quiz/:workId/ranking', name: 'QuizRanking', component: () => import('@/pages/quiz/QuizRanking.vue') },
  { path: '/profile', name: 'Cabinet', component: () => import('@/pages/Cabinet.vue'), meta: { auth: true } },
  { path: '/me', redirect: '/profile' },
  { path: '/register', redirect: { path: '/', query: { auth: 'register' } } },
  { path: '/certificate/:number', name: 'Certificate', component: () => import('@/pages/Certificate.vue') },
  {
    path: '/admin',
    component: () => import('@/pages/admin/AdminLayout.vue'),
    meta: { staff: true },
    children: [
      { path: '', name: 'AdminDesk', component: () => import('@/pages/admin/Desk.vue'), meta: { any: ['loans.manage', 'reading.verify', 'reviews.moderate', 'fund.manage'] } },
      { path: 'students', name: 'AdminStudents', component: () => import('@/pages/admin/Students.vue'), meta: { any: ['students.view'] } },
      { path: 'rewards', name: 'AdminRewards', component: () => import('@/pages/admin/Rewards.vue'), meta: { any: ['rewards.manage', 'rewards.issue', 'rewards.approve'] } },
      { path: 'classes', name: 'AdminClasses', component: () => import('@/pages/admin/Classes.vue'), meta: { any: ['classes.manage', 'students.view'] } },
      { path: 'birge', name: 'AdminBirge', component: () => import('@/pages/admin/Birge.vue'), meta: { any: ['birge.view', 'birge.manage', 'loans.manage'] } },
      { path: 'quiz', name: 'AdminQuiz', component: () => import('@/pages/admin/Quiz.vue'), meta: { any: ['quiz.view', 'quiz.manage'] } },
      { path: 'reports', name: 'AdminReports', component: () => import('@/pages/admin/Reports.vue'), meta: { any: ['reports.view', 'audit.view'] } },
      { path: 'statistics', name: 'LibraryStatistics', component: () => import('@/pages/admin/LibraryStatistics.vue'), meta: { any: ['reports.view'] } },
      { path: 'settings', name: 'AdminSettings', component: () => import('@/pages/admin/Settings.vue'), meta: { any: ['settings.manage', 'roles.manage'] } },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

function waitForAnchor(hash) {
  const find = () => document.getElementById(hash.slice(1));
  const element = find();
  if (element) return Promise.resolve(element);

  return new Promise((resolve) => {
    const finish = (target) => {
      observer.disconnect();
      clearTimeout(timeout);
      resolve(target);
    };
    const observer = new MutationObserver(() => {
      const target = find();
      if (target) finish(target);
    });
    const timeout = setTimeout(() => finish(null), 5000); // a busy phone draws the page slowly
    observer.observe(document.querySelector('#main') || document.body, { childList: true, subtree: true });
  });
}

// «Back» restores the scroll position only when the page is tall enough again: the
// leaving page fades out first and lists render a moment later.
function waitForHeight(height) {
  const deadline = performance.now() + 1000;
  return new Promise((resolve) => {
    const check = () => {
      const ready = !document.querySelector('.route-leave-active') && document.documentElement.scrollHeight >= height;
      if (ready || performance.now() > deadline) resolve();
      else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  async scrollBehavior(to, from, saved) {
    // A page that has just loaded is at the top already. Scrolling it there anyway
    // makes the browser lay out the half-built page once more.
    const first = !from.matched.length;
    if (saved && !saved.top) return first ? false : saved;
    if (saved) {
      await waitForHeight(saved.top + window.innerHeight);
      return router.currentRoute.value.fullPath === to.fullPath ? saved : false;
    }
    if (to.hash) {
      const el = await waitForAnchor(to.hash);
      if (router.currentRoute.value.fullPath !== to.fullPath) return false;
      if (el) return { el, top: 80, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' };
    }
    if (first || to.path === from.path) return false;
    return { top: 0 };
  },
});

// Only decides what to show. Every action is checked again by the server.
router.beforeEach(async (to) => {
  if (to.query.auth === 'login' && to.query.cabinetTab === 'loans') {
    await waitForSession();
    if (session.uid && session.role !== 'restricted') return { path: '/profile', query: { tab: 'loans' } };
  }
  if (to.query.auth === 'register' || to.query.auth === 'login') openLogin(to.query.auth);
  const needs = to.matched.some((r) => r.meta.auth || r.meta.staff);
  if (!needs) return true;
  await waitForSession();
  if (!session.uid) {
    openLogin('login');
    if (to.path === '/profile' && to.query.tab === 'loans') return { path: '/', query: { auth: 'login', cabinetTab: 'loans' } };
    return to.query.emailVerification === '1'
      ? { path: '/', query: { auth: 'login', emailVerification: '1' } }
      : { path: '/' };
  }
  const perms = session.permissions || [];
  if (to.matched.some((r) => r.meta.staff) && !perms.length) {
    toast('Раздел доступен только сотрудникам библиотеки.', { type: 'error' });
    return { path: '/' };
  }
  const any = to.meta.any;
  if (Array.isArray(any) && !any.some((p) => perms.includes(p))) {
    const first = router.getRoutes().find((r) => r.path.startsWith('/admin') && Array.isArray(r.meta.any) && r.meta.any.some((p) => perms.includes(p)));
    return first && first.path !== to.path ? { path: first.path } : { path: '/' };
  }
  return true;
});

// A tab opened before a deploy asks for page files that no longer exist: load the new
// version of the site at the address the reader wanted. At most once in ten seconds,
// so a real outage cannot turn into a reload loop.
router.onError((error, to) => {
  if (!/dynamically imported module|importing a module script|preload CSS/i.test(String(error?.message))) return;
  const KEY = 'nk_reloaded_at';
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY)) < 10_000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return;
  }
  window.location.assign(to.fullPath);
});

export default router;

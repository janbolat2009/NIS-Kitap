import { db } from '../admin.js';
import { hundredEntry } from '../catalog.js';
import { fail, int, id } from '../http.js';
import { getSchool } from '../settings.js';
import { schoolDay } from '../../../src/lib/schoolCalendar.js';

const planRef = (uid) => db().collection('reading_plans').doc(uid);

function asStudent(actor) {
  if (actor.role !== 'student') fail(403, 'forbidden');
}

function publicPlan(plan, utcOffset) {
  return { goals: plan?.goals || {}, nextBookId: plan?.nextBookId || '', utcOffset };
}

export async function getMyReadingPlan(actor) {
  asStudent(actor);
  const [plan, school] = await Promise.all([planRef(actor.uid).get(), getSchool()]);
  return publicPlan(plan.data(), school.utcOffset);
}

export async function saveMyReadingPlan(actor, input) {
  asStudent(actor);
  const school = await getSchool();
  const month = schoolDay(Date.now(), school.utcOffset).slice(0, 7);
  const changes = {};
  let goal;
  if (input.goal !== undefined) {
    if (input.month !== month) fail(409, 'reading_plan_month_changed');
    goal = int(input.goal, { min: 0, max: 12, field: 'goal' });
  }
  if (input.nextBookId !== undefined) {
    if (input.nextBookId === '') changes.nextBookId = '';
    else {
      const next = hundredEntry(id(input.nextBookId, 'nextBookId'));
      if (!next || next.isActive === false) fail(404, 'unknown_book');
      changes.nextBookId = next.id;
    }
  }
  if (!Object.keys(changes).length && goal === undefined) fail(400, 'bad_value');
  const ref = planRef(actor.uid);
  return db().runTransaction(async (tx) => {
    const plan = (await tx.get(ref)).data() || {};
    const goals = { ...(plan.goals || {}) };
    if (goal > 0) goals[month] = goal;
    if (goal === 0) delete goals[month];
    const update = { ...plan, ...changes, goals, updatedAt: new Date().toISOString() };
    tx.set(ref, update);
    return publicPlan(update, school.utcOffset);
  });
}

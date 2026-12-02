<template>
  <article class="card work" :class="{ intro }">
    <div class="cover-wrap">
      <img v-if="work.coverUrl && !coverFailed" :src="work.coverUrl" :alt="work.title" class="cover" loading="lazy" @error="coverFailed = true" />
      <div v-else class="cover cover-fallback" aria-hidden="true">{{ work.title.slice(0, 1) }}</div>
    </div>
    <div class="body">
      <div class="title-row">
        <component :is="intro ? 'h1' : 'h2'" class="title">{{ work.title }}</component>
        <span v-if="status === 'open'" class="badge badge-success">{{ t('quiz.open') }}</span>
        <span v-else-if="status === 'closed'" class="badge">{{ t('quiz.closedBadge') }}</span>
      </div>
      <p v-if="work.author" class="author">{{ t('quiz.author', { name: work.author }) }}</p>
      <ul class="meta" :aria-label="t('quiz.title')">
        <li class="chip">{{ t('quiz.minutes', { n: Math.round(work.durationSec / 60) }) }}</li>
        <li class="chip">{{ t('quiz.questions', { n: work.mcqCount + work.openCount }) }}</li>
        <li class="chip">{{ t('quiz.parts', { mcq: work.mcqCount, open: work.openCount }) }}</li>
        <li class="chip">{{ t('quiz.maxScore', { n: work.maxScore }) }}</li>
      </ul>
      <p v-if="work.description" class="desc">{{ work.description }}</p>
      <p v-if="!work.ready" class="muted small">{{ t('quiz.notReady') }}</p>
      <p v-else-if="!work.run" class="muted small">{{ t('quiz.noRun') }}</p>
      <p v-else-if="status === 'closed'" class="muted small">{{ t('quiz.closed') }}</p>
      <div v-if="!intro" class="actions">
        <router-link v-if="status === 'open'" :to="`/quiz/${work.id}`" class="btn btn-primary">{{ t('quiz.start') }}</router-link>
        <router-link v-else :to="`/quiz/${work.id}`" class="btn btn-secondary">{{ t('quiz.title') }}</router-link>
        <router-link v-if="work.run" :to="`/quiz/${work.id}/ranking`" class="btn btn-ghost">{{ t('quiz.results') }}</router-link>
        <button type="button" class="btn btn-ghost btn-sm copy" :title="directLink" @click="copyLink">{{ t('quiz.copy') }}</button>
      </div>
      <slot />
    </div>
  </article>
</template>

<script setup>
import { computed, ref } from 'vue';
import { t } from '@/i18n';
import { toast } from '@/stores/ui';

const props = defineProps({
  work: { type: Object, required: true },
  intro: { type: Boolean, default: false },
});
const coverFailed = ref(false);
const status = computed(() => (props.work.ready ? props.work.run?.status || '' : ''));
// The direct link of the work (for a QR code on a poster or in class).
const directLink = computed(() => `${window.location.origin}/quiz/${props.work.id}`);

async function copyLink() {
  try {
    await navigator.clipboard.writeText(directLink.value);
    toast(t('quiz.copied'), { type: 'success' });
  } catch {
    toast(directLink.value);
  }
}
</script>

<style scoped>
.work { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 18px; padding: 18px; align-items: start; }
.work.intro { grid-template-columns: 150px minmax(0, 1fr); }
.cover { width: 100%; aspect-ratio: 2 / 3; object-fit: cover; border-radius: 10px; box-shadow: var(--shadow-1); background: var(--surface-2); display: block; }
.cover-fallback { display: grid; place-items: center; font-size: 44px; font-weight: 700; color: var(--on-accent); background: var(--cover-1); }
.body { display: grid; gap: 10px; min-width: 0; }
.title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.title { margin: 0; font-size: 20px; line-height: 1.25; }
.intro .title { font-size: clamp(22px, 3vw, 30px); }
.author { margin: 0; color: var(--text-2); }
.meta { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.desc { margin: 0; color: var(--text-2); line-height: 1.5; }
.small { font-size: 14px; margin: 0; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
.copy { margin-left: auto; }
@media (max-width: 560px) {
  .work, .work.intro { grid-template-columns: 84px minmax(0, 1fr); gap: 14px; padding: 14px; }
  .actions .btn { flex: 1 1 auto; }
  .copy { margin-left: 0; }
}
</style>

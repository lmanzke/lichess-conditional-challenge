<template>
  <div class="extender">
    <label v-if="state && state.profiles.length > 1" class="profile">
      {{ t('profile.label') }}
      <select :value="state.activeId" @change="select(($event.target as HTMLSelectElement).value)">
        <option v-for="profile in state.profiles" :key="profile.id" :value="profile.id" :title="describeRule(profile.ruleTree, t)">{{ profile.name }}</option>
      </select>
      <span class="info" tabindex="0" :aria-label="t('profile.rulesInfo')">
        ⓘ
        <pre class="tooltip">{{ describeRule(getActiveProfile(state).ruleTree, t) }}</pre>
      </span>
    </label>
    <button :disabled="busy" @click="run(acceptMatchingChallenge)">{{ t('challenge.acceptMatching') }}</button>
    <button :disabled="busy" @click="declineAll">{{ t('challenge.declineUnmatching') }}</button>
    <button :disabled="busy" @click="preview">{{ t('challenge.preview') }}</button>
    <div v-if="previewed" class="preview">
      <p v-if="previewed.length === 0" class="summary">{{ t('challenge.previewNone') }}</p>
      <template v-else>
        <p class="summary">{{ t('challenge.previewSummary', summary(previewed)) }}</p>
        <ul>
          <li v-for="{ challenge, verdict } in previewed" :key="challenge.id" :class="verdict.kind">
            <span class="mark" aria-hidden="true">{{ marks[verdict.kind] }}</span>
            {{ challenge.username }} ({{ challenge.challenger.rating }}) {{ t(`challenge.${labels[verdict.kind]}`)
            }}<template v-if="verdict.kind !== 'match' && verdict.rule">: {{ describeLeaf(verdict.rule) }}</template>
          </li>
        </ul>
      </template>
    </div>
    <button v-if="devMode" @click="logInfoClicked">Log info</button>
    <p v-if="status" class="status" :class="{ error: status.error }" role="status">{{ status.text }}</p>
  </div>
</template>

<script setup lang="ts">
import type { Effect } from 'effect';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { acceptMatchingChallenge, declineUnmatchingChallenges, logInfo, NoMatchingChallenge, previewChallenges, type ActionNeeds, type ActionResult } from '@/challenge/actions';
import type { ProfileStore } from '@/challenge/profile-store';
import { getActiveProfile } from '@/challenge/profiles';
import { useProfiles } from '@/challenge/useProfiles';
import { describeRule } from '@/challenge/rule-tree';
import type { Judgement } from '@/challenge/triage';
import type { Rule } from '@/challenge/types';

// Whoever mounts the panel decides what the actions work with. The profile selector uses the same store as they do.
const props = defineProps<{
  runEffect: <A>(effect: Effect.Effect<A, Error, ActionNeeds>) => Promise<A>;
  store: ProfileStore['Service'];
}>();

const { t } = useI18n();
const devMode = import.meta.env.DEV;
const { state, select } = useProfiles(props.store);

const busy = ref(false);
const status = ref<{ text: string; error: boolean }>();
let clearStatus: ReturnType<typeof setTimeout> | undefined;

const show = (text: string, error = false) => {
  status.value = { text, error };
  clearTimeout(clearStatus);
  clearStatus = setTimeout(() => (status.value = undefined), 8000);
};

const describeResult = (result: ActionResult) => (result.kind === 'accepted' ? t('challenge.accepted') : t('challenge.declined', { count: result.count }, result.count));

const describeError = (error: unknown) => {
  if (error instanceof NoMatchingChallenge) return t('challenge.noMatch');
  console.error(error);
  return t('challenge.failed', { reason: error instanceof Error ? error.message : String(error) });
};

// What the rules would do with the challenges, as last asked for. Only shown, nothing is done on the page.
const previewed = ref<ReadonlyArray<Judgement>>();
const marks = { match: '✓', declined: '✗', skipped: '○' } as const;
const labels = { match: 'previewMatch', declined: 'previewDeclined', skipped: 'previewSkipped' } as const;

const summary = (judged: ReadonlyArray<Judgement>) => {
  const count = (kind: Judgement['verdict']['kind']) => judged.filter(({ verdict }) => verdict.kind === kind).length;
  return { match: count('match'), declined: count('declined'), skipped: count('skipped') };
};

/** The outline line of a rule, without its bullet. */
const describeLeaf = (rule: Rule) => describeRule(rule, t).replace(/^•\s*/, '');

const preview = async () => {
  busy.value = true;
  try {
    previewed.value = await props.runEffect(previewChallenges);
  } catch (error) {
    previewed.value = undefined;
    show(describeError(error), true);
  } finally {
    busy.value = false;
  }
};

const run = async (effect: Effect.Effect<ActionResult, Error, ActionNeeds>) => {
  // Whatever was previewed is out of date once something is accepted or declined.
  previewed.value = undefined;
  busy.value = true;
  try {
    show(describeResult(await props.runEffect(effect)));
  } catch (error) {
    show(describeError(error), !(error instanceof NoMatchingChallenge));
  } finally {
    busy.value = false;
  }
};

// Declining cannot be undone, so it has to be confirmed.
const declineAll = () => {
  if (confirm(t('challenge.confirmDecline'))) void run(declineUnmatchingChallenges);
};

const logInfoClicked = () => void props.runEffect(logInfo).then(console.log, console.error);
</script>

<style>
.extender {
  background-color: #fff;
}

.extender .profile {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  color: #777777;
  text-transform: uppercase;
}

.extender .profile select {
  flex: 1;
  min-width: 0;
}

.extender .info {
  position: relative;
  cursor: help;
}

.extender .tooltip {
  display: none;
  position: absolute;
  top: 100%;
  right: 0;
  z-index: 1;
  margin: 4px 0 0;
  padding: 8px 12px;
  white-space: pre;
  text-transform: none;
  font: inherit;
  color: #333;
  background: #fff;
  border: 1px solid #ccc;
  border-radius: 6px;
  box-shadow: 0 2px 8px #0003;
}

.extender .info:hover .tooltip,
.extender .info:focus .tooltip {
  display: block;
}

.extender .status {
  margin: 0;
  padding: 8px 12px;
  color: #4a7c1f;
  font-size: 0.9em;
}

.extender .status.error {
  color: #c0392b;
}

.extender .preview {
  max-height: 200px;
  overflow-y: auto;
  padding: 4px 12px 8px;
  font-size: 0.9em;
  color: #333;
}

.extender .preview .summary {
  margin: 4px 0;
  color: #777777;
}

.extender .preview ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.extender .preview li {
  padding: 2px 0;
}

.extender .preview .mark {
  display: inline-block;
  width: 1.2em;
  font-weight: bold;
}

.extender .preview .match .mark {
  color: #4a7c1f;
}

.extender .preview .declined .mark {
  color: #c0392b;
}

.extender .preview .skipped {
  color: #777777;
}

.extender button:disabled {
  opacity: 0.5;
  cursor: progress;
}

.extender button {
  width: 100%;
  padding: 12px 0;
  margin: 1px 1px 0 1px;
  text-transform: uppercase;
  line-height: 1.5;
  transition: all 150ms;
  background: none;
  border: none;
  outline: none;
  color: #777777 !important;

  &:hover {
    background: #89b25b;
    color: #fff !important;
  }
}
</style>

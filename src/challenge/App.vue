<template>
  <section class="extender" :aria-label="t('page.title')">
    <template v-if="state && state.profiles.length > 1">
      <button ref="profileButton" class="row profile" :aria-expanded="choosing" @click="choosing = !choosing">
        <span class="grow">
          <span class="label">{{ t('profile.label') }}</span>
          <span class="name">{{ getActiveProfile(state).name }}</span>
        </span>
        <PanelIcon :name="choosing ? 'up' : 'down'" />
      </button>
      <div v-if="choosing" class="profiles">
        <button
          v-for="profile in state.profiles"
          :key="profile.id"
          class="row"
          :disabled="busy"
          :aria-current="profile.id === state.activeId ? 'true' : undefined"
          @click="choose(profile.id)"
        >
          <span class="mark"><PanelIcon v-if="profile.id === state.activeId" name="match" /></span>
          <span class="grow">
            <span class="name">{{ profile.name }}</span>
            <span class="rules">{{ describeRules(profile.ruleTree, t) }}</span>
          </span>
        </button>
      </div>
    </template>

    <div v-if="confirming" class="confirm" role="group" :aria-label="t('challenge.confirmDecline')">
      <p>
        {{ t('challenge.confirmDecline') }} <span class="dim">{{ t('challenge.confirmHint') }}</span>
      </p>
      <div class="actions">
        <button ref="keepButton" class="keep" @click="keepAll">{{ t('challenge.keep') }}</button>
        <button class="danger" @click="declineAll">{{ t('challenge.confirm') }}</button>
      </div>
    </div>
    <div v-else class="actions">
      <button class="accept-matching" :title="t('challenge.acceptMatchingHint')" :disabled="busy" @click="run(acceptMatchingChallenge)">{{ t('challenge.acceptMatching') }}</button>
      <button ref="declineButton" class="decline-unmatching" :title="t('challenge.declineUnmatchingHint')" :disabled="busy" @click="askToDecline">
        {{ t('challenge.declineUnmatching') }}
      </button>
    </div>

    <p v-if="status" class="status" :class="{ error: status.error }" role="status">{{ status.text }}</p>

    <button class="row toggle-preview" :disabled="busy" :aria-expanded="previewed !== undefined" @click="togglePreview">
      <span class="grow">{{ previewLabel }}</span>
      <PanelIcon :name="previewed ? 'up' : 'down'" />
    </button>
    <ul v-if="previewed?.length" class="preview">
      <li v-for="{ challenge, verdict } in previewed" :key="challenge.id" :class="verdict.kind">
        <span class="mark"><PanelIcon :name="verdict.kind" /></span>
        <span class="grow">
          <span class="outcome">
            <span class="name">{{ challenge.username }}</span> <span class="verdict">{{ t(`challenge.verdicts.${verdict.kind}`) }}</span>
          </span>
          <span v-if="verdict.kind !== 'match' && verdict.rule" class="rules">{{ describeLeaf(verdict.rule) }}</span>
        </span>
      </li>
    </ul>

    <button v-if="devMode" class="row" @click="logInfoClicked">Log info</button>
  </section>
</template>

<script setup lang="ts">
import type { Effect } from 'effect';
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { acceptMatchingChallenge, declineUnmatchingChallenges, logInfo, NoMatchingChallenge, previewChallenges, type ActionNeeds, type ActionResult } from '@/challenge/actions';
import PanelIcon from '@/challenge/PanelIcon.vue';
import type { ProfileStore } from '@/challenge/profile-store';
import { getActiveProfile } from '@/challenge/profiles';
import { useProfiles } from '@/challenge/useProfiles';
import { describeRules } from '@/challenge/rule-tree';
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

const previewLabel = computed(() => {
  const judged = previewed.value;
  if (!judged) return t('challenge.preview');
  if (judged.length === 0) return t('challenge.previewNone');
  const count = (kind: Judgement['verdict']['kind']) => judged.filter(({ verdict }) => verdict.kind === kind).length;
  return t('challenge.previewSummary', { match: count('match'), declined: count('declined'), skipped: count('skipped') });
});

/** The outline line of the rule that decided, without its bullet. The verdict next to it already says whether the rule is silent. */
const describeLeaf = (rule: Rule) => describeRules({ ...rule, silent: false }, t);

const togglePreview = async () => {
  if (previewed.value) {
    previewed.value = undefined;
    return;
  }
  busy.value = true;
  try {
    previewed.value = await props.runEffect(previewChallenges);
  } catch (error) {
    show(describeError(error), true);
  } finally {
    busy.value = false;
  }
};

const choosing = ref(false);
const confirming = ref(false);
const profileButton = useTemplateRef<HTMLButtonElement>('profileButton');
const keepButton = useTemplateRef<HTMLButtonElement>('keepButton');
const declineButton = useTemplateRef<HTMLButtonElement>('declineButton');

// Other rules make the preview out of date, and are not the ones the question was about. The first load changes nothing.
watch(state, (_, previous) => {
  if (!previous) return;
  previewed.value = undefined;
  confirming.value = false;
});

const choose = async (id: string) => {
  choosing.value = false;
  // The button that was clicked is gone, so the keyboard focus needs a new place. The same goes for the ones below.
  profileButton.value?.focus();
  await select(id);
};

const run = async (effect: Effect.Effect<ActionResult, Error, ActionNeeds>) => {
  // Whatever was previewed is out of date once something is accepted or declined.
  previewed.value = undefined;
  choosing.value = false;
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
const askToDecline = async () => {
  confirming.value = true;
  await nextTick();
  keepButton.value?.focus();
};

const keepAll = async () => {
  confirming.value = false;
  await nextTick();
  declineButton.value?.focus();
};

const declineAll = async () => {
  confirming.value = false;
  await run(declineUnmatchingChallenges);
  await nextTick();
  // Only if the focus was not moved elsewhere in the meantime.
  if (document.activeElement === document.body) declineButton.value?.focus();
};

const logInfoClicked = () => void props.runEffect(logInfo).then(console.log, console.error);
</script>

<style>
/*
 * The panel follows the theme of lichess, by using the colors lichess defines on the page (each with a fallback).
 * The selectors start with the id of the menu, as lichess styles the buttons in its menus as well.
 */
#challenge-app .extender {
  --panel-font: var(--c-font, #4d4d4d);
  --panel-strong: var(--c-font-clearer, #000);
  --panel-dim: color-mix(in oklab, var(--panel-font) 82%, var(--c-bg, #fff));
  --panel-hover: color-mix(in oklab, var(--panel-font) 9%, transparent);
  --panel-line: var(--c-border, #d9d9d9);
  --panel-focus: var(--c-primary, #1b78d0);
  /* The plain green and red of lichess have too little contrast for text. */
  --panel-good: color-mix(in oklab, var(--c-good, #629924) 80%, var(--c-clearer, #000));
  --panel-bad: color-mix(in oklab, var(--c-bad, #c33) 80%, var(--c-clearer, #000));
  --panel-good-fill: color-mix(in oklab, var(--c-good, #629924) 80%, #000);
  --panel-good-fill-hover: color-mix(in oklab, var(--c-good, #629924) 68%, #000);
  --panel-bad-fill: color-mix(in oklab, var(--c-bad, #c33) 90%, #000);
  --panel-bad-fill-hover: color-mix(in oklab, var(--c-bad, #c33) 78%, #000);

  border-bottom: 1px solid var(--panel-line);
  color: var(--panel-font);
  font-size: 14px;
  line-height: 1.4;
  text-align: start;
}

#challenge-app .extender button {
  box-sizing: border-box;
  min-height: 44px;
  margin: 0;
  padding: 8px 12px;
  border: 0;
  background: none;
  color: var(--panel-font);
  font: inherit;
  text-transform: none;
  cursor: pointer;
  transition: background-color 150ms;
}

#challenge-app .extender button:focus-visible {
  outline: 2px solid var(--panel-focus);
  outline-offset: -2px;
}

#challenge-app .extender button:disabled {
  opacity: 0.5;
  cursor: progress;
}

#challenge-app .extender .row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  text-align: start;
}

#challenge-app .extender .row:hover:not(:disabled),
#challenge-app .extender .keep:hover {
  background: var(--panel-hover);
}

#challenge-app .extender .grow {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

#challenge-app .extender .name {
  color: var(--panel-strong);
  font-weight: bold;
}

#challenge-app .extender .label,
#challenge-app .extender .rules {
  display: block;
  color: var(--panel-dim);
  font-size: 12px;
}

#challenge-app .extender .rules {
  white-space: pre-wrap;
}

#challenge-app .extender .dim {
  color: var(--panel-dim);
}

#challenge-app .extender .mark {
  flex: none;
  width: 18px;
  color: var(--panel-good);
}

#challenge-app .extender .panel-icon {
  display: block;
  flex: none;
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

#challenge-app .extender .profile .name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

#challenge-app .extender .profiles {
  padding: 4px 0;
  border-block: 1px solid var(--panel-line);
}

#challenge-app .extender .profiles .row {
  align-items: flex-start;
}

#challenge-app .extender .actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 8px 12px;
}

#challenge-app .extender .actions button {
  padding: 4px 6px;
  border: 1px solid var(--panel-line);
  border-radius: 6px;
  font-weight: bold;
}

#challenge-app .extender .actions .accept-matching,
#challenge-app .extender .actions .danger {
  border-color: transparent;
  background: var(--panel-good-fill);
  color: #fff;
}

#challenge-app .extender .actions .accept-matching:hover:not(:disabled) {
  background: var(--panel-good-fill-hover);
}

#challenge-app .extender .actions .danger {
  background: var(--panel-bad-fill);
}

#challenge-app .extender .actions .danger:hover {
  background: var(--panel-bad-fill-hover);
}

#challenge-app .extender .actions .decline-unmatching:hover:not(:disabled) {
  border-color: var(--panel-bad);
  color: var(--panel-bad);
}

#challenge-app .extender p {
  margin: 0;
  padding: 8px 12px 0;
}

#challenge-app .extender .status {
  padding: 0 12px 4px;
  overflow-wrap: anywhere;
}

#challenge-app .extender .status.error {
  color: var(--panel-bad);
}

#challenge-app .extender .preview {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 4px 12px 10px;
  list-style: none;
}

#challenge-app .extender .preview li {
  display: flex;
  gap: 8px;
}

#challenge-app .extender .outcome {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

#challenge-app .extender .verdict {
  flex: none;
  color: var(--panel-good);
  font-size: 12px;
  line-height: 20px;
}

#challenge-app .extender .declined .mark,
#challenge-app .extender .declined .verdict {
  color: var(--panel-bad);
}

#challenge-app .extender .skipped .mark,
#challenge-app .extender .skipped .verdict {
  color: var(--panel-dim);
}

@media (prefers-reduced-motion: reduce) {
  #challenge-app .extender button {
    transition: none;
  }
}
</style>

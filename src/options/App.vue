<template>
  <main class="page">
    <header class="page-header">
      <h1>{{ t('page.title') }}</h1>
      <p class="intro">{{ t('page.intro') }}</p>
    </header>

    <section v-if="collection && current" class="card profile-card" aria-labelledby="profile-heading">
      <h2 id="profile-heading" class="sr-only">{{ t('profile.label') }}</h2>
      <div class="profile-main">
        <label class="field">
          <span class="label">{{ t('profile.label') }}</span>
          <select v-model="currentId">
            <option v-for="profile in collection.state.profiles" :key="profile.id" :value="profile.id">
              {{ profile.name }}{{ profile.id === collection.state.activeId ? ` (${t('profile.active')})` : '' }}
            </option>
          </select>
        </label>
        <label class="field grow">
          <span class="label">{{ t('profile.name') }}</span>
          <input type="text" :value="current.name" @input="edit({ type: 'rename', name: ($event.target as HTMLInputElement).value })" />
        </label>
        <span v-if="current.id === collection.state.activeId" class="badge"><AppIcon name="check" />{{ t('profile.active') }}</span>
        <button v-else type="button" class="primary" @click="edit({ type: 'activate' })">{{ t('profile.use') }}</button>
      </div>
      <div class="toolbar">
        <button type="button" class="ghost" @click="edit({ type: 'add', name: t('profile.defaultName') })"><AppIcon name="plus" />{{ t('profile.new') }}</button>
        <button type="button" class="ghost" @click="edit({ type: 'duplicate', name: t('profile.copyOf', { name: current.name }) })">
          <AppIcon name="copy" />{{ t('profile.duplicate') }}
        </button>
        <button type="button" class="ghost" @click="exportAll"><AppIcon name="download" />{{ t('profile.export') }}</button>
        <button type="button" class="ghost" @click="fileInput?.click()"><AppIcon name="upload" />{{ t('profile.import') }}</button>
        <input ref="fileInput" type="file" accept="application/json,.json" hidden @change="importFile" />
        <span class="spacer"></span>
        <button type="button" class="icon danger" :disabled="collection.state.profiles.length < 2" :aria-label="t('profile.delete')" :title="t('profile.delete')" @click="remove">
          <AppIcon name="trash" />
        </button>
      </div>
      <p v-if="importMessage" class="import-message" :class="{ warning: importFailed }" role="status">{{ importMessage }}</p>
    </section>

    <section v-if="current" class="card" aria-labelledby="rules-heading">
      <h2 id="rules-heading">{{ t('rules.title', { name: current.name }) }}</h2>
      <RuleNode :key="current.id" :node="current.ruleTree" root @change="ruleTree => edit({ type: 'setRules', ruleTree })" />
    </section>

    <section v-if="current" class="card preview" aria-labelledby="preview-heading">
      <h2 id="preview-heading">{{ t('rules.preview') }}</h2>
      <p class="muted">{{ t('rules.previewHint') }}</p>
      <pre>{{ describeRule(current.ruleTree, t) }}</pre>
    </section>

    <div class="actions savebar">
      <span v-if="dirty" class="status dirty"><span class="dot"></span>{{ t('status.unsaved') }}</span>
      <span v-if="issueCount > 0" class="warning" role="status"><AppIcon name="warning" />{{ t('issues.summary', { count: issueCount }, issueCount) }}</span>
      <span class="spacer"></span>
      <button type="button" class="danger ghost" @click="reset">{{ t('profile.reset') }}</button>
      <button type="button" class="primary" @click="save">{{ t('profile.save') }}</button>
    </div>

    <Transition name="toast">
      <div v-if="saved" class="toast saved" role="status"><AppIcon name="check" />{{ t('profile.saved') }}</div>
    </Transition>
  </main>
</template>

<script setup lang="ts">
import { Effect, Option } from 'effect';
import { useI18n } from 'vue-i18n';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { ProfileStore } from '@/challenge/profile-store';
import { currentProfile, editProfiles, isDirty, openProfiles, saveCollection, type ProfileCollection, type ProfileEdit } from '@/challenge/profile-collection';
import { exportProfiles, parseImport } from '@/challenge/profile-format';
import { countIssues, describeRule } from '@/challenge/rule-tree';
import AppIcon from './AppIcon.vue';
import RuleNode from './RuleNode.vue';

const props = defineProps<{ store: ProfileStore['Service'] }>();
const { t } = useI18n();

// The collection is immutable, so every edit replaces it; a shallow ref is enough to notice that.
const collection = shallowRef<ProfileCollection>();
const saved = ref(false);
const fileInput = ref<HTMLInputElement>();
const importMessage = ref('');
const importFailed = ref(false);
const store = props.store;
const dirty = computed(() => collection.value !== undefined && isDirty(collection.value));
const warnOnLeave = (event: BeforeUnloadEvent) => {
  if (dirty.value) event.preventDefault();
};

const issueCount = computed(() => (collection.value ? collection.value.state.profiles.reduce((sum, profile) => sum + countIssues(profile.ruleTree), 0) : 0));
const current = computed(() => (collection.value ? currentProfile(collection.value) : undefined));
const currentId = computed({
  get: () => collection.value?.currentId ?? '',
  set: id => edit({ type: 'select', id }),
});

onMounted(async () => {
  collection.value = openProfiles(await Effect.runPromise(store.load));
  window.addEventListener('beforeunload', warnOnLeave);
});

onBeforeUnmount(() => window.removeEventListener('beforeunload', warnOnLeave));

function edit(change: ProfileEdit) {
  if (collection.value) collection.value = editProfiles(collection.value, change);
}

function remove() {
  if (!current.value || !confirm(t('profile.deleteConfirm', { name: current.value.name }))) return;
  edit({ type: 'remove' });
}

function exportAll() {
  if (!collection.value) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([exportProfiles(collection.value.state.profiles)], { type: 'application/json' }));
  link.download = 'lichess-challenge-profiles.json';
  link.click();
  URL.revokeObjectURL(link.href);
}

const MAX_IMPORT_BYTES = 1_000_000;

// Imported profiles are added to the existing ones and, like every other edit, only stored on "Save".
async function importFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !collection.value) return;

  const imported = file.size <= MAX_IMPORT_BYTES ? parseImport(await file.text()) : Option.none();
  importFailed.value = Option.isNone(imported);
  if (Option.isNone(imported)) {
    importMessage.value = t('profile.importFailed');
    return;
  }

  edit({ type: 'import', profiles: imported.value });
  importMessage.value = t('profile.imported', { count: imported.value.length }, imported.value.length);
}

async function save() {
  if (!collection.value) return;
  collection.value = await Effect.runPromise(saveCollection(collection.value, store, n => t('profile.unnamed', { n })));
  saved.value = true;
  setTimeout(() => (saved.value = false), 2000);
}

async function reset() {
  edit({ type: 'reset' });
  await save();
}
</script>

<style>
.page {
  max-width: 1000px;
  margin: 0 auto;
  padding: 24px 20px 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.page-header h1 {
  margin: 0 0 4px;
  font-size: 1.6rem;
}

.intro,
.muted {
  margin: 0;
  color: var(--muted);
}

.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px;
  box-shadow: var(--shadow);
}

.card h2 {
  margin: 0 0 12px;
  font-size: 1.1rem;
}

.profile-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.profile-main {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field.grow {
  flex: 1;
  min-width: 180px;
}

.label {
  font-size: 0.8rem;
  color: var(--muted);
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ok) 16%, transparent);
  color: var(--ok);
  font-weight: 600;
  text-transform: capitalize;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.spacer {
  flex: 1;
}

.preview pre {
  margin: 8px 0 0;
  padding: 12px;
  overflow: auto;
  font:
    0.9rem/1.5 ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
  background: var(--surface-2);
  border-radius: 8px;
}

.savebar {
  position: sticky;
  bottom: 0;
  z-index: 5;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin: 0 -20px;
  padding: 12px 20px;
  background: color-mix(in srgb, var(--bg) 88%, transparent);
  backdrop-filter: blur(8px);
  border-top: 1px solid var(--border);
}

.status {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--warn);
}

.toast {
  position: fixed;
  right: 24px;
  bottom: 84px;
  z-index: 10;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-radius: 8px;
  background: var(--ok);
  color: var(--accent-contrast);
  font-weight: 600;
  box-shadow: var(--shadow);
}

.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 0.2s,
    transform 0.2s;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>

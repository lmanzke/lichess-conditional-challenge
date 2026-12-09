import { Effect } from 'effect';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { ProfileStore } from '@/challenge/profile-store';
import type { ProfileState } from '@/challenge/profiles';

/** The profiles of the store, kept up to date when they change in another tab or on the options page. */
export const useProfiles = (store: ProfileStore['Service']) => {
  const state = ref<ProfileState>();
  let unsubscribe: (() => void) | undefined;

  const reload = async () => {
    state.value = await Effect.runPromise(store.load);
  };
  const select = async (id: string) => {
    await Effect.runPromise(store.setActive(id));
    await reload();
  };

  onMounted(() => {
    void reload();
    unsubscribe = store.subscribe(() => void reload());
  });
  onBeforeUnmount(() => unsubscribe?.());

  return { state, select };
};

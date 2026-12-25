import { flushPromises, mount } from '@vue/test-utils';
import { Effect, Layer } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChallengeApp from '@/challenge/App.vue';
import OptionsApp from '@/options/App.vue';
import { i18n } from '@/i18n';
import { exportProfiles } from '@/challenge/profile-format';
import { ProfileStore } from '@/challenge/profile-store';
import { newProfile } from '@/challenge/profiles';
import type { ActionNeeds } from '@/challenge/actions';
import { ChallengeInbox } from '@/challenge/inbox';
import type { RuleGroup } from '@/challenge/types';
import { checkTeam } from '@/options/lichess';
import { fakeStorage, lichessLayer } from './helpers';

const rating = (relation: string, value: number): RuleGroup => ({ combinator: 'AND', children: [{ field: 'rating', relation, value, silent: false }] });

vi.mock('@/options/lichess', () => ({ checkTeam: vi.fn() }));

// The storage is shared, each page has a store of its own. `store` is the one of the page that is mounted.
let storage: ReturnType<typeof fakeStorage>;
let store: ProfileStore['Service'];
beforeEach(() => {
  storage = fakeStorage();
  store = ProfileStore.make(storage);
});

describe('challenge panel', () => {
  const challengeHtml = (id: string) =>
    `<div class="challenge"><a class="user-link" href="/@/Bob"></a><form action="/challenge/${id}/accept"></form><button class="accept"></button><button class="decline"></button></div>`;

  const mountPanel = () => {
    document.body.innerHTML = `<div id="root"><div class="challenges">${challengeHtml('abc')}</div></div>`;
    const lichess = lichessLayer({
      incomingChallenges: Effect.succeed([
        { id: 'abc', challenger: { id: 'bob', rating: 1800 }, rated: true, variant: { key: 'standard' }, timeControl: { type: 'clock' }, color: 'random' },
      ]),
    });
    const inbox = ChallengeInbox.layerPage(document.getElementById('root') as HTMLElement).pipe(Layer.provideMerge(lichess));
    const layer = Layer.merge(inbox, ProfileStore.layer(store));
    const runEffect = <A>(effect: Effect.Effect<A, Error, ActionNeeds>) => Effect.runPromise(effect.pipe(Effect.provide(layer)));
    return mount(ChallengeApp, { props: { runEffect, store }, global: { plugins: [i18n] } });
  };

  it('should hide the profile selector with a single profile', async () => {
    const wrapper = mountPanel();
    await flushPromises();
    expect(wrapper.find('.profile').exists()).toBe(false);
  });

  it('should show the profiles with their rules and switch the active one', async () => {
    const [a, b] = [newProfile('Strong', rating('greater', 2000)), newProfile('Everyone')];
    await Effect.runPromise(ProfileStore.make(storage).save({ activeId: a.id, profiles: [a, b] }));
    const wrapper = mountPanel();
    await flushPromises();

    expect(wrapper.find('.profile .name').text()).toBe('Strong');
    expect(wrapper.find('.profiles').exists()).toBe(false);
    await wrapper.find('.profile').trigger('click');
    expect(wrapper.findAll('.profiles .name').map(name => name.text())).toEqual(['Strong', 'Everyone']);
    expect(wrapper.findAll('.profiles .rules').map(rules => rules.text())).toEqual(['Rating greater 2000', 'Rating greater 100']);
    expect(wrapper.findAll('.profiles button').map(button => button.attributes('aria-current'))).toEqual(['true', undefined]);

    await wrapper.findAll('.profiles button')[1].trigger('click');
    await flushPromises();

    expect(wrapper.find('.profiles').exists()).toBe(false);
    expect(wrapper.find('.profile .name').text()).toBe('Everyone');

    expect((await Effect.runPromise(ProfileStore.make(storage).load)).activeId).toBe(b.id);
  });

  it('should accept the matching challenge and report it', async () => {
    const accepted = vi.fn();
    const wrapper = mountPanel();
    document.querySelector('.accept')?.addEventListener('click', accepted);

    await wrapper.find('.accept-matching').trigger('click');
    await flushPromises();

    expect(accepted).toHaveBeenCalledTimes(1);
    expect(wrapper.find('.status').text()).toBe('Accepted a challenge');
  });

  it('should report when nothing matches', async () => {
    const [a] = [newProfile('Strong', rating('greater', 2500))];
    await Effect.runPromise(ProfileStore.make(storage).save({ activeId: a.id, profiles: [a] }));
    const wrapper = mountPanel();

    await wrapper.find('.accept-matching').trigger('click');
    await flushPromises();

    expect(wrapper.find('.status').text()).toBe('No matching challenge');
    expect(wrapper.find('.status').classes()).not.toContain('error');
  });

  it('should only decline all after a confirmation', async () => {
    const [a] = [newProfile('Strong', rating('greater', 2500))];
    await Effect.runPromise(ProfileStore.make(storage).save({ activeId: a.id, profiles: [a] }));
    const declined = vi.fn();
    const wrapper = mountPanel();
    document.querySelector('.decline')?.addEventListener('click', declined);

    await wrapper.find('.decline-unmatching').trigger('click');
    await flushPromises();
    expect(wrapper.find('.confirm').text()).toContain('This cannot be undone.');
    await wrapper.find('.confirm .keep').trigger('click');
    await flushPromises();
    expect(wrapper.find('.confirm').exists()).toBe(false);
    expect(declined).not.toHaveBeenCalled();

    await wrapper.find('.decline-unmatching').trigger('click');
    await wrapper.find('.confirm .danger').trigger('click');
    await flushPromises();
    expect(wrapper.find('.confirm').exists()).toBe(false);
    expect(declined).toHaveBeenCalledTimes(1);
    expect(wrapper.find('.status').text()).toBe('Declined 1 challenge');
  });
});

describe('preview in the challenge panel', () => {
  const challengeHtml = (id: string, user: string) =>
    `<div class="challenge"><a class="user-link" href="/@/${user}"></a><form action="/challenge/${id}/accept"></form><button class="accept"></button><button class="decline"></button></div>`;
  const remote = (id: string, rating: number) => ({
    id,
    challenger: { id, rating },
    rated: true,
    variant: { key: 'standard' },
    timeControl: { type: 'clock' },
    color: 'random',
  });

  const mountPanel = (challenges: ReadonlyArray<[string, string, number]>) => {
    document.body.innerHTML = `<div id="root"><div class="challenges">${challenges.map(([id, user]) => challengeHtml(id, user)).join('')}</div></div>`;
    const lichess = lichessLayer({ incomingChallenges: Effect.succeed(challenges.map(([id, , rating]) => remote(id, rating))) });
    const inbox = ChallengeInbox.layerPage(document.getElementById('root') as HTMLElement).pipe(Layer.provideMerge(lichess));
    const layer = Layer.merge(inbox, ProfileStore.layer(store));
    const runEffect = <A>(effect: Effect.Effect<A, Error, ActionNeeds>) => Effect.runPromise(effect.pipe(Effect.provide(layer)));
    return mount(ChallengeApp, { props: { runEffect, store }, global: { plugins: [i18n] } });
  };

  const clickPreview = async (wrapper: ReturnType<typeof mountPanel>) => {
    await wrapper.find('.toggle-preview').trigger('click');
    await flushPromises();
  };

  const silentBelow: RuleGroup = {
    combinator: 'AND',
    children: [
      { field: 'rating', relation: 'greater_or_equal', value: 1000, silent: true },
      { field: 'rating', relation: 'greater_or_equal', value: 1700, silent: false },
    ],
  };

  it('should list what would happen to each challenge without doing any of it', async () => {
    await Effect.runPromise(ProfileStore.make(storage).save({ activeId: 'p', profiles: [{ id: 'p', name: 'P', ruleTree: silentBelow }] }));
    const wrapper = mountPanel([
      ['a', 'alice', 1650],
      ['b', 'bob', 1800],
      ['c', 'carol', 900],
    ]);
    const clicked = vi.fn();
    document.querySelectorAll('.accept, .decline').forEach(button => button.addEventListener('click', clicked));
    expect(wrapper.find('.preview').exists()).toBe(false);

    await clickPreview(wrapper);

    expect(wrapper.findAll('.preview li').map(li => ['.name', '.verdict', '.rules'].map(part => (li.find(part).exists() ? li.find(part).text() : '')))).toEqual([
      ['alice', 'Decline', 'Rating greater or equal 1700'],
      ['bob', 'Accept', ''],
      ['carol', 'Leave alone', 'Rating greater or equal 1000'],
    ]);
    expect(wrapper.find('.toggle-preview').text()).toBe('1 accept, 1 decline, 1 leave alone');
    expect(clicked).not.toHaveBeenCalled();

    await clickPreview(wrapper);
    expect(wrapper.find('.preview').exists()).toBe(false);
    expect(wrapper.find('.toggle-preview').text()).toBe('Preview');
  });

  it('should drop the preview and the question about declining when the profile is switched', async () => {
    const [a, b] = [newProfile('Strong', rating('greater', 2000)), newProfile('Everyone')];
    await Effect.runPromise(ProfileStore.make(storage).save({ activeId: a.id, profiles: [a, b] }));
    const wrapper = mountPanel([['a', 'alice', 1650]]);
    await flushPromises();
    await clickPreview(wrapper);
    await wrapper.find('.decline-unmatching').trigger('click');
    expect(wrapper.find('.preview').exists()).toBe(true);
    expect(wrapper.find('.confirm').exists()).toBe(true);

    await wrapper.find('.profile').trigger('click');
    await wrapper.findAll('.profiles button')[1].trigger('click');
    await flushPromises();

    expect(wrapper.find('.preview').exists()).toBe(false);
    expect(wrapper.find('.confirm').exists()).toBe(false);
  });

  it('should say so when there is nothing to preview', async () => {
    const wrapper = mountPanel([]);

    await clickPreview(wrapper);

    expect(wrapper.find('.toggle-preview').text()).toBe('No challenges to preview');
  });
});

describe('options page', () => {
  it('should add a profile, rename it and save everything', async () => {
    const wrapper = mount(OptionsApp, { props: { store }, global: { plugins: [i18n] } });
    await flushPromises();

    const buttons = (label: string) => wrapper.findAll('button').find(b => b.text() === label)!;
    await buttons('New').trigger('click');
    await wrapper.find('input[type=text]').setValue('Bullet');
    await buttons('Save').trigger('click');
    await flushPromises();

    const state = await Effect.runPromise(ProfileStore.make(storage).load);
    expect(state.profiles.map(p => p.name)).toEqual(['Default', 'Bullet']);
    expect(wrapper.find('.saved').exists()).toBe(true);
  });

  it('should not revert a profile switched on lichess in the meantime', async () => {
    const [a, b] = [newProfile('A'), newProfile('B')];
    await Effect.runPromise(ProfileStore.make(storage).save({ activeId: a.id, profiles: [a, b] }));
    const wrapper = mount(OptionsApp, { props: { store }, global: { plugins: [i18n] } });
    await flushPromises();

    await Effect.runPromise(ProfileStore.make(storage).setActive(b.id));
    await wrapper
      .findAll('button')
      .find(button => button.text() === 'Save')!
      .trigger('click');
    await flushPromises();

    expect((await Effect.runPromise(ProfileStore.make(storage).load)).activeId).toBe(b.id);
  });

  it('should warn about rules that cannot work, but still save them', async () => {
    const empty = newProfile('Empty', { ...rating('greater', 0), children: [] });
    await Effect.runPromise(ProfileStore.make(storage).save({ activeId: empty.id, profiles: [empty] }));
    const wrapper = mount(OptionsApp, { props: { store }, global: { plugins: [i18n] } });
    await flushPromises();

    expect(wrapper.find('.group .warning').text()).toContain('no rules');
    expect(wrapper.find('.actions .warning').text()).toContain('1 rule may not work');
    await wrapper
      .findAll('button')
      .find(button => button.text() === 'Save')!
      .trigger('click');
    await flushPromises();
    expect((await Effect.runPromise(ProfileStore.make(storage).load)).profiles[0].ruleTree).toMatchObject({ children: [] });
  });

  it('should import profiles from a file and only store them on save', async () => {
    const wrapper = mount(OptionsApp, { props: { store }, global: { plugins: [i18n] } });
    await flushPromises();
    const upload = async (text: string) => {
      const input = wrapper.find('input[type=file]');
      Object.defineProperty(input.element, 'files', { value: [new File([text], 'profiles.json')], configurable: true });
      await input.trigger('change');
      await flushPromises();
    };

    await upload('garbage');
    expect(wrapper.find('.import-message').text()).toContain('not a valid');

    await upload(exportProfiles([newProfile('Imported', rating('greater', 1900))]));
    expect(wrapper.find('.import-message').text()).toContain('Imported 1 profile');
    expect((await Effect.runPromise(ProfileStore.make(storage).load)).profiles.map(p => p.name)).not.toContain('Imported');

    await wrapper
      .findAll('button')
      .find(button => button.text() === 'Save')!
      .trigger('click');
    await flushPromises();
    expect((await Effect.runPromise(ProfileStore.make(storage).load)).profiles.map(p => p.name)).toEqual(['Default', 'Imported']);
  });

  it('should mark unsaved changes until they are saved', async () => {
    const wrapper = mount(OptionsApp, { props: { store }, global: { plugins: [i18n] } });
    await flushPromises();
    expect(wrapper.find('.status.dirty').exists()).toBe(false);

    await wrapper.find('input[type=text]').setValue('Renamed');
    expect(wrapper.find('.status.dirty').text()).toBe('Unsaved changes');

    await wrapper
      .findAll('button')
      .find(button => button.text() === 'Save')!
      .trigger('click');
    await flushPromises();
    expect(wrapper.find('.status.dirty').exists()).toBe(false);
  });

  it('should show a badge for the active profile and a button for the others', async () => {
    const [a, b] = [newProfile('A'), newProfile('B')];
    await Effect.runPromise(ProfileStore.make(storage).save({ activeId: a.id, profiles: [a, b] }));
    const wrapper = mount(OptionsApp, { props: { store }, global: { plugins: [i18n] } });
    await flushPromises();

    expect(wrapper.find('.badge').exists()).toBe(true);
    await wrapper.find('select').setValue(b.id);
    expect(wrapper.find('.badge').exists()).toBe(false);

    await wrapper
      .findAll('button')
      .find(button => button.text() === 'Use this profile')!
      .trigger('click');
    expect(wrapper.find('.badge').exists()).toBe(true);
  });

  it('should preview the rules of the selected profile in words', async () => {
    const wrapper = mount(OptionsApp, { props: { store }, global: { plugins: [i18n] } });
    await flushPromises();

    expect(wrapper.find('.preview pre').text()).toBe('All of:\n  • Rating greater 100');
  });

  it('should label the icon buttons for screen readers', async () => {
    const wrapper = mount(OptionsApp, { props: { store }, global: { plugins: [i18n] } });
    await flushPromises();

    expect(wrapper.find('button[aria-label="Delete"]').exists()).toBe(true);
  });
});

describe('team check in the options page', () => {
  const teamRule = (value: string): RuleGroup => ({ combinator: 'AND', children: [{ field: 'team-name', relation: 'in', value, silent: false }] });

  const mountWithTeam = async (value: string, lookup: typeof checkTeam) => {
    vi.mocked(checkTeam).mockImplementation(lookup);
    await Effect.runPromise(ProfileStore.make(storage).save({ activeId: 'p', profiles: [{ id: 'p', name: 'P', ruleTree: teamRule(value) }] }));
    const wrapper = mount(OptionsApp, { props: { store }, global: { plugins: [i18n] } });
    await flushPromises();
    vi.advanceTimersByTime(700);
    await flushPromises();
    return wrapper;
  };

  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('should show whether each team exists', async () => {
    const wrapper = await mountWithTeam('lichess-swiss;nope', async input => ({
      input,
      result: input === 'nope' ? { status: 'missing' } : { status: 'found', id: input, name: 'Lichess Swiss', members: 1234 },
    }));

    const lines = wrapper.findAll('.team-checks li').map(li => li.text());
    expect(lines).toEqual(['Lichess Swiss, 1234 members', 'No team "nope" found on lichess']);
  });

  it('should offer to use the team id instead of the name', async () => {
    const wrapper = await mountWithTeam('Lichess Swiss', async input => ({
      input,
      result: { status: 'missing' },
      suggestion: { status: 'found', id: 'lichess-swiss', name: 'Lichess Swiss', members: 5 },
    }));

    expect(wrapper.find('.team-checks').text()).toContain('Did you mean "lichess-swiss"');
    await wrapper.find('.team-checks button').trigger('click');
    expect((wrapper.find('.value input[type=text]').element as HTMLInputElement).value).toBe('lichess-swiss');
  });

  it('should say so when lichess could not be asked', async () => {
    const wrapper = await mountWithTeam('x', async input => ({ input, result: { status: 'unknown' } }));
    expect(wrapper.find('.team-checks').text()).toContain('Could not check');
  });

  it('should not leave the same team twice after using a suggestion', async () => {
    const wrapper = await mountWithTeam('lichess-swiss;Lichess Swiss', async input => ({
      input,
      result: input === 'lichess-swiss' ? { status: 'found', id: input, name: 'Lichess Swiss', members: 1 } : { status: 'missing' },
      ...(input === 'lichess-swiss' ? {} : { suggestion: { status: 'found', id: 'lichess-swiss', name: 'Lichess Swiss', members: 1 } }),
    }));

    await wrapper.find('.team-checks button').trigger('click');
    expect((wrapper.find('.value input[type=text]').element as HTMLInputElement).value).toBe('lichess-swiss');
  });
});

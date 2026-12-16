import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createSignal, onMount, createEffect, createMemo, Show } from 'solid-js';
import { auth, setAuthUser, signOut } from '../../stores/auth';
import { desktopAccountsSaved } from '../../desktop/accounts';
import { getMe, patchMe, toAuthUser, uploadAvatar, uploadBanner } from '../../api/users';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Toggle } from '../ui/Toggle';
import { settingsSectionTitle } from './settingsChrome';
import { ProfileMediaEditor } from './ProfileMediaEditor';
import { markdownAndHtmlToSanitizedBioHtml } from '../../lib/profileRichText';
import { formatBirthday } from '../../lib/utils/birthday';
import { t } from '../../i18n';

function getInitialName(): string {
  const u = auth.user;
  return u?.display_name || u?.username || '';
}

export interface ProfileSettingsPageProps {
  onDirtyChange?: (dirty: boolean) => void;
  /** Register so parent can trigger save from header button */
  registerSaveHandler?: (save: () => void) => void;
  onSavingChange?: (saving: boolean) => void;
}

export const ProfileSettingsPage: Component<ProfileSettingsPageProps> = (props) => {
  // Seeded from the signed-in user so a save made before GET /users/@me answers (or after it
  // failed) sends the account's own text back, not empty fields that would clear it.
  const [displayNameDraft, setDisplayNameDraft] = createSignal(getInitialName());
  const [bioDraft, setBioDraft] = createSignal(auth.user?.bio ?? '');
  const [aboutMeDraft, setAboutMeDraft] = createSignal(auth.user?.about_me ?? '');
  const [pronounsDraft, setPronounsDraft] = createSignal(auth.user?.pronouns ?? '');
  // Whether the bio and About Me drafts are known to hold what the server has: set once GET
  // /users/@me (or a save) returns the profile. Until then an empty one is left out of the save
  // rather than sent as a clear, since empty may only mean it was never loaded.
  const [profileLoaded, setProfileLoaded] = createSignal(false);
  const [savingProfile, setSavingProfile] = createSignal(false);
  const [profileError, setProfileError] = createSignal('');
  const [avatarUploading, setAvatarUploading] = createSignal(false);
  const [avatarError, setAvatarError] = createSignal('');
  const [removingAvatar, setRemovingAvatar] = createSignal(false);
  const [bannerUploading, setBannerUploading] = createSignal(false);
  const [bannerError, setBannerError] = createSignal('');
  // The birthday opt-in is its own switch that saves the moment it flips, so it is kept out
  // of the draft above (a discarded profile edit must not silently undo it, and vice versa).
  const [birthday, setBirthday] = createSignal<string | undefined>(undefined);
  const [birthdayOptIn, setBirthdayOptIn] = createSignal(false);
  const [birthdayBusy, setBirthdayBusy] = createSignal(false);
  const [birthdayError, setBirthdayError] = createSignal('');
  const [signingOut, setSigningOut] = createSignal(false);

  function markDirty() {
    props.onDirtyChange?.(true);
  }
  function markClean() {
    props.onDirtyChange?.(false);
  }

  const user = () => auth.user;
  const displayName = () => user()?.display_name || user()?.username || '';

  const bioPreviewHtml = createMemo(() => markdownAndHtmlToSanitizedBioHtml(bioDraft()));
  const birthdayLabel = createMemo(() => formatBirthday(birthday()));

  createEffect(() => {
    props.registerSaveHandler?.(() => saveProfile());
  });

  onMount(() => {
    getMe()
      .then((me) => {
        setDisplayNameDraft(me.display_name || me.username || '');
        setBioDraft(me.bio ?? '');
        setAboutMeDraft(me.about_me ?? '');
        setPronounsDraft(me.pronouns ?? '');
        setBirthday(me.birthday);
        setBirthdayOptIn(me.birthday_opt_in === true);
        setProfileLoaded(true);
        const u = auth.user;
        if (u) setAuthUser({ ...u, ...toAuthUser(me) });
        markClean();
      })
      .catch(() => {
        const u = auth.user;
        setDisplayNameDraft(u?.display_name || u?.username || '');
        setBioDraft(u?.bio ?? '');
        setAboutMeDraft(u?.about_me ?? '');
        setPronounsDraft(u?.pronouns ?? '');
        setBirthday(u?.birthday);
        setBirthdayOptIn(u?.birthday_opt_in === true);
        markClean();
      });
  });

  async function saveProfile() {
    const name = displayNameDraft().trim();
    const bio = bioDraft().trim();
    const about = aboutMeDraft().trim();
    const u = user();
    if (!u) return;
    setProfileError('');
    setSavingProfile(true);
    props.onSavingChange?.(true);
    try {
      // Every field is sent even when empty: an empty string is how the server is told to
      // clear it, while omitting the key would leave whatever was there before (an emptied bio
      // that stayed on the profile). An empty display name falls back to the username. The one
      // exception is a bio or About Me the page never loaded: empty there is not a choice the
      // person made, so the key is left out and the server keeps what it has.
      const loaded = profileLoaded();
      const me = await patchMe({
        display_name: name,
        bio: loaded ? bio : bio || undefined,
        about_me: loaded ? about : about || undefined,
        pronouns: pronounsDraft().trim(),
      });
      setAuthUser({ ...u, ...toAuthUser(me) });
      setProfileLoaded(true);
      // Show what was saved, as the page shows it on open.
      setDisplayNameDraft(me.display_name || me.username || '');
      setBioDraft(me.bio ?? '');
      setAboutMeDraft(me.about_me ?? '');
      setPronounsDraft(me.pronouns ?? '');
      markClean();
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : t('settings.profile.saveFailed'));
    } finally {
      setSavingProfile(false);
      props.onSavingChange?.(false);
    }
  }

  async function toggleBirthdayOptIn(next: boolean) {
    if (birthdayBusy()) return;
    setBirthdayBusy(true);
    setBirthdayError('');
    try {
      const me = await patchMe({ birthday_opt_in: next });
      setBirthdayOptIn(me.birthday_opt_in === true);
      const u = auth.user;
      if (u) setAuthUser({ ...u, ...toAuthUser(me) });
    } catch (err) {
      setBirthdayError(err instanceof Error ? err.message : t('settings.profile.birthdaySaveFailed'));
    } finally {
      setBirthdayBusy(false);
    }
  }

  function copyUserId() {
    if (user()?.id) navigator.clipboard.writeText(user()!.id);
  }

  // ProfileMediaEditor has already checked the type and size.
  async function onAvatarFile(file: File) {
    setAvatarError('');
    setAvatarUploading(true);
    try {
      const me = await uploadAvatar(file);
      const u = auth.user;
      if (u) setAuthUser({ ...u, ...toAuthUser(me) });
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : t('settings.profile.uploadFailed'));
    } finally {
      setAvatarUploading(false);
    }
  }

  // Clearing the avatar puts the default one back (lib/defaultAvatar.ts); nothing is uploaded.
  async function removeAvatar() {
    if (removingAvatar() || avatarUploading()) return;
    setAvatarError('');
    setRemovingAvatar(true);
    try {
      const me = await patchMe({ avatar: '' });
      const u = auth.user;
      // toAuthUser leaves an empty avatar out, and the store merges: say undefined outright.
      if (u) setAuthUser({ ...u, ...toAuthUser(me), avatar: me.avatar || undefined });
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : t('settings.profile.saveFailed'));
    } finally {
      setRemovingAvatar(false);
    }
  }

  async function onBannerFile(file: File) {
    setBannerError('');
    setBannerUploading(true);
    try {
      const me = await uploadBanner(file);
      const u = auth.user;
      if (u) setAuthUser({ ...u, ...toAuthUser(me) });
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : t('settings.profile.uploadFailed'));
    } finally {
      setBannerUploading(false);
    }
  }

  async function handleLogout() {
    if (signingOut()) return;
    setSigningOut(true);
    await signOut();
    // On desktop the account leaves the accounts file with the sign-out; let that write land.
    await desktopAccountsSaved();
    // A fresh page rather than a route change, so nothing the account had in memory (its
    // decrypted messages, members, presence) is still there for whoever signs in next.
    window.location.assign('/login');
  }

  const fieldIcon = 'flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground';
  const fieldCard =
    'flex gap-4 rounded-xl border border-border bg-muted/20 px-4 py-4 transition-colors hover:bg-muted/25';

  return (
    <>
      <div class="flex min-w-0 flex-1 flex-col gap-10">
        <div class="min-w-0 flex-1 space-y-8 max-w-2xl">
          <section class="space-y-3">
            <h3 class={settingsSectionTitle}>
              {t('settings.profile.mediaTitle')}
            </h3>
            <ProfileMediaEditor
              name={displayNameDraft() || displayName()}
              userId={user()?.id ?? ''}
              avatar={auth.user?.avatar}
              banner={auth.user?.banner}
              avatarUploading={avatarUploading()}
              bannerUploading={bannerUploading()}
              onAvatarFile={(file) => void onAvatarFile(file)}
              onBannerFile={(file) => void onBannerFile(file)}
              onInvalidFile={(kind, message) => (kind === 'avatar' ? setAvatarError(message) : setBannerError(message))}
              error={avatarError() || bannerError() || undefined}
              actions={
                <Show when={auth.user?.avatar}>
                  <div class="flex flex-wrap gap-2 pt-1 sm:justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      loading={removingAvatar()}
                      disabled={removingAvatar() || avatarUploading()}
                      onClick={() => void removeAvatar()}
                    >
                      {t('settings.profile.removeAvatar')}
                    </Button>
                  </div>
                </Show>
              }
            />
          </section>

          <section class="space-y-3">
            <h3 class={settingsSectionTitle}>
              {t('settings.profile.detailsTitle')}
            </h3>
            <div class="space-y-2">
              <div class={fieldCard}>
                <div class={fieldIcon}>
                  <Icon class="fa-solid fa-signature text-sm" />
                </div>
                <div class="min-w-0 flex-1 space-y-2">
                  <label class="text-[15px] font-semibold text-foreground">{t('settings.profile.displayName')}</label>
                  <Input
                    value={displayNameDraft()}
                    onInput={(e) => {
                      setDisplayNameDraft(e.currentTarget.value);
                      markDirty();
                    }}
                    disabled={savingProfile()}
                    error={profileError() || undefined}
                    class="rounded-lg border-border bg-background/60"
                  />
                  <p class="text-xs text-muted-foreground">{t('settings.profile.displayNameHint')}</p>
                </div>
              </div>
              <div class={fieldCard}>
                <div class={fieldIcon}>
                  <Icon class="fa-solid fa-venus-mars text-sm" />
                </div>
                <div class="min-w-0 flex-1 space-y-2">
                  <label class="text-[15px] font-semibold text-foreground">{t('settings.profile.pronouns')}</label>
                  <Input
                    value={pronounsDraft()}
                    maxLength={40}
                    placeholder={t('settings.profile.pronounsPlaceholder')}
                    onInput={(e) => {
                      setPronounsDraft(e.currentTarget.value);
                      markDirty();
                    }}
                    disabled={savingProfile()}
                    class="rounded-lg border-border bg-background/60"
                  />
                  <p class="text-xs text-muted-foreground">{t('settings.profile.pronounsHint')}</p>
                </div>
              </div>
              <div class={fieldCard}>
                <div class={fieldIcon}>
                  <Icon class="fa-regular fa-note-sticky text-sm" />
                </div>
                <div class="min-w-0 flex-1 space-y-2">
                  <label class="text-[15px] font-semibold text-foreground">{t('settings.profile.aboutMe')}</label>
                  <Textarea
                    value={aboutMeDraft()}
                    onInput={(e) => {
                      setAboutMeDraft(e.currentTarget.value);
                      markDirty();
                    }}
                    disabled={savingProfile()}
                    rows={2}
                    placeholder={t('settings.profile.aboutMePlaceholder')}
                    class="min-h-[52px] border-border bg-background/60"
                  />
                  <p class="text-xs text-muted-foreground">{t('settings.profile.aboutMeHint')}</p>
                </div>
              </div>
              <div class={fieldCard}>
                <div class={fieldIcon}>
                  <Icon class="fa-solid fa-align-left text-sm" />
                </div>
                <div class="min-w-0 flex-1 space-y-2">
                  <label class="text-[15px] font-semibold text-foreground">{t('settings.profile.bio')}</label>
                  <Textarea
                    value={bioDraft()}
                    onInput={(e) => {
                      setBioDraft(e.currentTarget.value);
                      markDirty();
                    }}
                    disabled={savingProfile()}
                    rows={10}
                    placeholder={t('settings.profile.bioPlaceholder')}
                    class="min-h-[200px] border-border bg-background/60"
                  />
                  <p class="text-xs text-muted-foreground">{t('settings.profile.bioHint')}</p>
                  <Show when={bioPreviewHtml()}>
                    <div class="rounded-lg border border-border bg-muted/25 px-3 py-3">
                      <p class="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {t('common.preview')}
                      </p>
                      <div
                        class="bio-preview text-sm leading-relaxed text-foreground [&_a]:text-primary [&_a]:underline [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:border [&_pre]:border-border [&_pre]:bg-muted/50 [&_pre]:p-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                        // eslint-disable-next-line solid/no-innerhtml -- DOMPurify-sanitised in lib/profileRichText.ts
                        innerHTML={bioPreviewHtml()}
                      />
                    </div>
                  </Show>
                </div>
              </div>
              <div class={fieldCard}>
                <div class={fieldIcon}>
                  <Icon class="fa-solid fa-at text-sm" />
                </div>
                <div class="min-w-0 flex-1 space-y-2">
                  <label class="text-[15px] font-semibold text-foreground">{t('settings.profile.username')}</label>
                  <p class="rounded-lg border border-border/80 bg-background/50 px-3 py-2.5 font-mono text-sm text-muted-foreground" dir="ltr">
                    {user()?.username}
                  </p>
                  <p class="text-xs text-muted-foreground">{t('settings.profile.usernameHint')}</p>
                </div>
              </div>
            </div>
          </section>

          <section class="space-y-3">
            <h3 class={settingsSectionTitle}>
              {t('settings.profile.birthdayTitle')}
            </h3>
            <div class={fieldCard}>
              <div class={fieldIcon}>
                <Icon class="fa-solid fa-cake-candles text-sm" />
              </div>
              <div class="min-w-0 flex-1 space-y-1">
                <p class="text-[15px] font-semibold text-foreground">{t('settings.profile.birthdayShow')}</p>
                <p class="text-xs leading-snug text-muted-foreground">{t('settings.profile.birthdayShowHint')}</p>
                <p class="text-xs text-muted-foreground">
                  <Show
                    when={birthdayLabel()}
                    fallback={<span>{t('settings.profile.birthdayNone')}</span>}
                  >
                    {(date) => t('settings.profile.birthdayYours', { date: date() })}
                  </Show>
                </p>
                <Show when={birthdayError()}>
                  <p class="text-xs text-destructive">{birthdayError()}</p>
                </Show>
              </div>
              <div class="flex shrink-0 items-center self-center">
                <Toggle
                  checked={birthdayOptIn()}
                  disabled={birthdayBusy()}
                  label={t('settings.profile.birthdayShow')}
                  onChange={(on) => void toggleBirthdayOptIn(on)}
                />
              </div>
            </div>
          </section>

          <section class="space-y-3">
            <h3 class={settingsSectionTitle}>
              {t('settings.profile.accountTitle')}
            </h3>
            <div class="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={copyUserId}>
                <Icon class="fa-regular fa-copy me-2 text-xs" />
                {t('userArea.copyUserId')}
              </Button>
            </div>
            <div class="pt-1">
              <Button variant="destructive" size="md" loading={signingOut()} onClick={() => void handleLogout()}>
                <Icon class="fa-solid fa-right-from-bracket me-2" />
                {t('settings.profile.logOut')}
              </Button>
            </div>
          </section>
        </div>
      </div>
    </>
  );
};

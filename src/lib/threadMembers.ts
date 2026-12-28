import { createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js';
import { listThreadMembers, type ThreadMember } from '../api/threads';
import { onStargateEvent } from '../services/stargate/client';
import { stargateEventInnerRecord } from '../stores/spaceSync';
import { stargate } from '../stores/stargate';

type Loaded = { threadId: string; list?: ThreadMember[]; error?: unknown };

/** Who is in a thread, kept up to date while it is open. Asks for nothing while `threadId` is
 * undefined, and never answers with the thread before it. */
export function createThreadMembers(threadId: () => string | undefined) {
  const [loaded, setLoaded] = createSignal<Loaded>();
  const id = createMemo(threadId);
  const current = createMemo(() => {
    const l = loaded();
    return l && l.threadId === id() ? l : undefined;
  });

  let asked = 0;
  /** An answer is on its way, and may have been written before a change that has arrived since. */
  let pending = false;
  let changed = false;
  function load() {
    const thread = id();
    const mine = ++asked;
    changed = false;
    pending = !!thread;
    if (!thread) return;
    listThreadMembers(thread).then(
      (list) => {
        if (mine !== asked) return;
        if (changed) return load();
        pending = false;
        setLoaded({ threadId: thread, list });
      },
      (error) => {
        if (mine !== asked) return;
        pending = false;
        // A list already on screen beats an error about asking for it again.
        if (!current()?.list) setLoaded({ threadId: thread, error });
      }
    );
  }
  function change(added: ThreadMember[], removed: string[]) {
    const now = current();
    if (!now?.list) return;
    const have = new Set(now.list.map((m) => m.user_id));
    setLoaded({ threadId: now.threadId, list: [...now.list.filter((m) => !removed.includes(m.user_id)), ...added.filter((m) => !have.has(m.user_id))] });
  }
  createEffect(on(id, load));
  // Changes made while the connection was down were never announced here.
  createEffect(on(() => stargate.ready, (ready) => ready && load(), { defer: true }));

  onCleanup(
    onStargateEvent((evt) => {
      if (evt.t !== 'THREAD_MEMBERS_UPDATE') return;
      const d = stargateEventInnerRecord(evt);
      if (!d || String(d.room_id ?? '') !== id()) return;
      if (pending) changed = true;
      const added = Array.isArray(d.added_members) ? (d.added_members as { user_id?: unknown; joined_at?: unknown }[]) : [];
      change(
        added.map((a) => ({ user_id: String(a.user_id ?? ''), joined_at: String(a.joined_at ?? '') })).filter((a) => a.user_id),
        Array.isArray(d.removed_member_ids) ? d.removed_member_ids.map(String) : []
      );
    })
  );
  onCleanup(() => asked++);

  return {
    /** Undefined until it is known. */
    list: () => current()?.list,
    ids: createMemo(() => {
      const list = current()?.list;
      return list && new Set(list.map((m) => m.user_id));
    }),
    error: () => current()?.error,
    /** Show a change made here at once; the gateway says so too. */
    change,
    retry: () => {
      setLoaded(undefined);
      load();
    },
  };
}

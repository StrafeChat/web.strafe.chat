# Context menus and action dropdowns

Use `showContextMenu` for context-click/long-press actions and `showMenuAt` for a button's
action dropdown. Both use the single `ContextMenu` host in the app shell. Menus are one
session: opening a new one dismisses the previous menu. Ordinary actions stay in caller
order, destructive actions follow, and Copy ID remains last. The order and separators
apply inside a submenu too.

An item can supply live getters for its label, checked/disabled/visible state and range
value. Use `checkType: 'checkbox'` for independent toggles, not radio choices. A range
item uses the native input for Left/Right and Home/End; Up/Down move between menu controls.
Set `keepOpen` for a choice or asynchronous action that must remain visible. Close an
asynchronous action with its original session ID so its completion cannot dismiss a
different menu. The menu's optional `valid` predicate handles targets disappearing.

Desktop uses anchored, viewport-clamped panels and supports hover, arrow keys and nested
submenus. The phone sheet uses the same item stack and provides a Back row, thumb-sized
actions, and the existing quick-reaction header. Logical directions follow RTL. Escape
returns from a submenu or dismisses the menu; Tab leaves it.

This host owns **context actions**, not every floating UI surface: search/mention
suggestions, select/listbox controls, multi-select, emoji pickers, dialogs and the inline
player's fullscreen-specific playback controls retain their own interaction semantics.
Use the shared theme tokens for their comparable styles rather than presenting them as
action menus.

Regression fixtures: `npm run check:menu-language`, `npm run check:menu-entry-points`,
and `npm run check:voice-menu`.

/** Tek kısayol haritası (DESIGN §5.5). Metinler `common:shortcuts.*`; `@ad` tuş adı çevrilir. */
export type ShortcutContext = 'studio' | 'host' | 'display' | 'play'

export interface ShortcutRow {
  keys: string[]
  /** `common:shortcuts.rows.<id>` */
  id: string
}

export interface ShortcutGroup {
  id: 'global' | ShortcutContext
  rows: ShortcutRow[]
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    id: 'global',
    rows: [
      { keys: ['?'], id: 'help' },
      { keys: ['Esc'], id: 'close' },
    ],
  },
  {
    id: 'studio',
    rows: [
      { keys: ['Alt+Q', 'Alt+T', 'Alt+H'], id: 'studio_nav' },
      { keys: ['Alt+K'], id: 'studio_join' },
      { keys: ['/'], id: 'studio_search' },
      { keys: ['N'], id: 'studio_new' },
      { keys: ['P'], id: 'studio_play' },
      { keys: ['Ctrl+Enter'], id: 'editor_add' },
      { keys: ['Alt+↑', 'Alt+↓'], id: 'editor_move_focus' },
      { keys: ['Alt+D'], id: 'editor_duplicate' },
      { keys: ['Alt+1…6'], id: 'editor_correct' },
      { keys: ['Ctrl+S'], id: 'editor_save' },
    ],
  },
  {
    id: 'host',
    rows: [
      { keys: ['@space'], id: 'host_primary' },
      { keys: ['P', 'L', '+', 'O', 'N', 'E', 'G'], id: 'host_actions' },
      { keys: ['A–F', '↑', '↓'], id: 'host_team_answer' },
      { keys: ['Delete'], id: 'host_delete_answer' },
      { keys: ['M'], id: 'host_panel' },
      { keys: ['W'], id: 'host_open_display' },
      { keys: ['Q'], id: 'host_pair' },
      { keys: ['Alt+S'], id: 'host_studio' },
    ],
  },
  {
    id: 'display',
    rows: [
      { keys: ['F'], id: 'display_fullscreen' },
      { keys: ['@space', 'Enter'], id: 'display_start' },
    ],
  },
  { id: 'play', rows: [{ keys: ['A–F'], id: 'play_option' }] },
]

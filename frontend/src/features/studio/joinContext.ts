import { useOutletContext } from 'react-router'

/** Kabuğun sayfalara verdiği eylemler. */
export interface ShellActions {
  /** "Oyuna katıl" penceresini açar. */
  openJoin: () => void
  /** Geri bildirim penceresini açar. */
  openFeedback: () => void
}

export function useShellActions(): ShellActions {
  return useOutletContext<ShellActions>()
}

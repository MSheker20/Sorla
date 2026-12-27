import { useOutletContext } from 'react-router'

/** Kabuğun sayfalara verdiği eylemler. */
export interface ShellActions {
  /** "Oyuna katıl" penceresini açar. */
  openJoin: () => void
}

export function useShellActions(): ShellActions {
  return useOutletContext<ShellActions>()
}

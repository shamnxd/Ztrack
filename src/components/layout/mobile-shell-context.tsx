import { createContext, useContext } from 'react'

export interface MobileShellActions {
  readonly openCreateSheet: () => void
  readonly openSearchSheet: () => void
}

const noop = () => {}

export const MobileShellActionsContext = createContext<MobileShellActions>({
  openCreateSheet: noop,
  openSearchSheet: noop,
})

export function useMobileShellActions(): MobileShellActions {
  return useContext(MobileShellActionsContext)
}

'use client'

// Moving between pages does not draw the menu again, so after a switch in another tab the menu can name one business
// while the page below belongs to another. When that happens the whole page is loaded again.
import { createContext, useContext, useEffect } from 'react'

const InMenu = createContext<number | null>(null)

/** Goes around the workspace, with the business its menu was drawn for. */
export function MenuBusiness({ id, children }: { id: number; children: React.ReactNode }) {
  return <InMenu.Provider value={id}>{children}</InMenu.Provider>
}

/** Goes in every page, with the business the page was drawn for. */
export function SameBusiness({ id }: { id: number }) {
  const shown = useContext(InMenu)
  useEffect(() => {
    if (shown !== null && shown !== id) window.location.reload()
  }, [shown, id])
  return null
}

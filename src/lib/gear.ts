import { useAuth } from './auth'
import { gearOf, type GearSlot } from './cosmetics'

/** Ausgerüstetes Spielesaal-Design des eingeloggten Spielers (auf dem eigenen Handy) */
export function useGear(slot: GearSlot): string {
  const { profile } = useAuth()
  return gearOf(profile?.gear, slot)
}

import type { GameKind } from '../pages/match/types'
import type { LocalRules } from './engine'
import { shipsRules } from './ships/rules'
import { schockenRules } from './schocken/rules'
import { maumauRules } from './maumau/rules'
import { slfRules } from './slf/rules'

export const LOCAL_RULES: Record<GameKind, LocalRules> = { ships: shipsRules, schocken: schockenRules, maumau: maumauRules, slf: slfRules }

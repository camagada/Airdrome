// auroraState.js
//
// Shared reactive state coordinating Aurora Orbital colors between Playing and Sidebar.

import { reactive } from 'vue'
import { DEFAULT_AURORA_PALETTE } from './auroraColors'

export var auroraState = reactive({
  active: false,
  c1: DEFAULT_AURORA_PALETTE.c1,
  c2: DEFAULT_AURORA_PALETTE.c2,
  c3: DEFAULT_AURORA_PALETTE.c3
})

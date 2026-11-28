import handler from '../../api/voice-luis-live.js'
import { adapt } from '../_lib/vercelAdapter.js'

// Pages Function for /api/voice-luis-live (all methods; the handler enforces method rules).
export const onRequest = adapt(handler)

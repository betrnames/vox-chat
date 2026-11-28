import handler from '../../api/voice-dispatch.js'
import { adapt } from '../_lib/vercelAdapter.js'

// Pages Function for /api/voice-dispatch (all methods; the handler enforces method rules).
export const onRequest = adapt(handler)

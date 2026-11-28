import handler from '../../api/voice.js'
import { adapt } from '../_lib/vercelAdapter.js'

// Pages Function for /api/voice (all methods; the handler enforces method rules).
export const onRequest = adapt(handler)

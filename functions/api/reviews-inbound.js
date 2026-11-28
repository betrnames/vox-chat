import handler from '../../api/reviews-inbound.js'
import { adapt } from '../_lib/vercelAdapter.js'

// Pages Function for /api/reviews-inbound (all methods; the handler enforces method rules).
export const onRequest = adapt(handler)

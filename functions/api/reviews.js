import handler from '../../api/reviews.js'
import { adapt } from '../_lib/vercelAdapter.js'

// Pages Function for /api/reviews (all methods; the handler enforces method rules).
export const onRequest = adapt(handler)

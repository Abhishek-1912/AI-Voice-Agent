import { deleteRoute } from '@/lib/api'
import { deleteAiCaller } from '@/lib/deletion'

export const DELETE = deleteRoute(deleteAiCaller, 'Deleted an AI employee')

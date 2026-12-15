import { deleteRoute } from '@/lib/api'
import { deleteCall } from '@/lib/deletion'

export const DELETE = deleteRoute(deleteCall, 'Deleted a call')
